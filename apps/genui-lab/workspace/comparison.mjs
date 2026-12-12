import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { serve } from "../../workspace/server.mjs";

const out = process.argv[2];
await mkdir(out);
const source = await readFile(new URL("../fixtures/B03.oui", import.meta.url), "utf8");
const ui = { type: "ui", source, state: [] };
const text = (text) => ({ type: "text", text });
const response = (...blocks) => ({ raw: JSON.stringify({ version: "2b1", blocks }) });

const options = {
  path: join(out, "private.sqlite"),
  port: 0,
  provider: async (messages) => {
    const prompt = messages.at(-1).content;

    if (prompt === "Compare alternatives") return response(text("Native Hybrid, Tauri or Electron"), ui);

    if (prompt === "Inject failure") throw Error("Controlled failure");
    return response(text("Delivery first · Electron"));
  },
};
const server = await serve(options);
const port = server.address().port;
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1440, height: 960 },
  recordVideo: { dir: out, size: { width: 1440, height: 960 } },
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(6000);
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const card = (name) =>
  page
    .locator(".topic-card")
    .filter({ has: page.locator(".node-heading small").getByText(name, { exact: true }) });
const editor = (scope) => scope.getByRole("textbox", { name: "Message", exact: true });
const read = () =>
  page.evaluate(
    async () =>
      (
        await (
          await fetch("/api", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ op: "read", id: localStorage.workspace }),
          })
        ).json()
      ).value,
  );
const shot = async (name) => {
  await page.waitForTimeout(320);
  await page.screenshot({ path: join(out, name + ".png") });
};
const send = async (scope, prompt, status = "succeeded") => {
  const count = (await read()).requests.length;
  await editor(scope).fill(prompt);
  await button(scope, "Send message").click();
  await expect.poll(async () => (await read()).requests[count]?.status, { timeout: 8000 }).toBe(status);
};
const topic = card("Conversation"),
  artifact = card("Artifact"),
  dialog = page.getByRole("dialog");
try {
  await page.goto("http://127.0.0.1:" + port);
  await button(page, "Create workspace").click();
  await expect(editor(topic)).toBeVisible();
  await shot("empty");
  await send(topic, "Compare alternatives");
  await shot("single");
  await button(topic, "Open as workspace artifact").click();
  await expect(artifact.getByRole("slider").first()).toBeVisible();
  await page.getByRole("button", { name: /fit view/i }).click();
  await shot("exploration");
  await button(topic, "Open Focus").click();
  const focus = page.locator(".focus");
  await focus.getByText("Context inspector", { exact: true }).click();
  await focus.getByText("Draft preview · before sending", { exact:true }).scrollIntoViewIfNeeded();
  await shot("focus");
  await send(focus, "Inject failure", "failed");
  await editor(focus).fill("Compare delivery risks next");
  await expect
    .poll(async () => Object.values((await read()).drafts).some((d) => d.text.includes("risks")))
    .toBe(true);
  await page.reload();
  await expect(editor(focus)).toHaveValue("Compare delivery risks next");
  await editor(focus).scrollIntoViewIfNeeded();
  await shot("resume");
  await button(page, "Close Focus").click();
  const { conversation } = await import("../../workspace/domain.mjs");
  const { addTopic } = await import("../../workspace/topics.mjs");
  const post = (data) =>
    page.evaluate(async (body) => {
      const r = await fetch("/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw Error(await r.text());
      return r.json();
    }, data);
  const record = await post({ op: "read", id: (await read()).id });
  for (let i = 1; i <= 30; i++) {
    const c = conversation("Design study " + i);
    record.value.conversations.push(c);
    addTopic(record.value, c);
  }
  await post({ ...record, op: "save" });
  await page.reload();
  await expect(page.locator(".topic-card")).toHaveCount(32);
  await page.getByRole("button", { name: /fit view/i }).click();
  await shot("mature");
  if (process.argv[3] !== "--baseline") {
    await expect(page.locator(".overview-only")).toHaveCount(31);
    const before = await read();
    const pane = page.locator(".react-flow__pane");
    const view = () => page.locator(".react-flow__viewport").evaluate((el) => el.style.transform);
    const old = await view();
    await pane.dragTo(pane, { sourcePosition: { x: 15, y: 15 }, targetPosition: { x: 105, y: 60 } });
    await expect.poll(view).not.toBe(old);
    for (let i = 0; i < 3; i++) await page.getByRole("button", { name: /zoom in/i }).click();
    await expect(page.locator(".topic-card.preview")).toHaveCount(31);
    await page.keyboard.press("Meta+k");
    await dialog.getByRole("searchbox").fill("Native experience");
    await expect(dialog.getByText(/Interactive artifact/)).toHaveCount(1);
    await page.keyboard.press("Escape");
    const start = Date.now();
    await page.keyboard.press("Control+k");
    await dialog.getByRole("searchbox").fill("study 29");
    await dialog.getByText(/Design study 29/).click();
    await expect(page.locator(".is-selected textarea")).toBeVisible();
    console.log("32 objects: shortcut to mounted target", Date.now() - start, "ms");
    await shot("located");
    await expect(page.locator(".target-label")).toContainText("Exploration");
    assert.deepEqual(await read(), before);
    await expect(
      editor(topic.filter({ has: page.locator(".node-heading strong", { hasText: "Exploration" }) })),
    ).toHaveValue("Compare delivery risks next");
  }
  assert.deepEqual(errors, []);
} finally {
  await context.close();
  await browser.close();
  server.close();
}
