import { legacyProvider } from "./legacy-provider.mjs";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { serve } from "../../workspace/server.mjs";

const out = process.argv[2],
  live = process.argv[3] === "--live";
await mkdir(out);
const source = await readFile(new URL("../fixtures/B03.oui", import.meta.url), "utf8");
const ui = { type: "ui", source, state: [] };
const text = (text) => ({ type: "text", text });
const response = (...blocks) => ({ raw: JSON.stringify({ version: "2b1", blocks }) });
const gate = Promise.withResolvers(),
  calls = [],
  events = [];
const options = {
  path: join(out, "private.sqlite"),
  port: 0,
  provider: async (messages) => {
    calls.push(messages);
    const prompt = messages.at(-1).content;
    if (prompt === "Interactive matrix") return response(ui);
    if (prompt === "Compare alternatives") return response(text("Native Hybrid, Tauri or Electron"), ui);
    if (prompt === "Check native only") return gate.promise;
    if (prompt === "Inject failure") throw Error("Controlled failure");
    return response(text("Delivery first · Electron"));
  },
};
let server = await serve(options);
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
  events.push(name);
  await page.waitForTimeout(320);
  await page.screenshot({ path: join(out, name + ".png") });
};
const send = async (scope, prompt, status = "succeeded") => {
  const count = (await read()).requests.length;
  await editor(scope).fill(prompt);
  await button(scope, "Send message").click();
  await expect
    .poll(async () => (await read()).requests[count]?.status, { timeout: live ? 90000 : 8000 })
    .toBe(status);
};
const pick = async (selector, pattern) => {
  const matches = (await selector.locator("option:enabled").allTextContents()).filter((s) => pattern.test(s));
  assert.equal(matches.length, 1, JSON.stringify(matches));
  await selector.selectOption({ label: matches[0] });
};
const select = async (scope) => {
  const role = await scope.locator(".node-heading small").innerText();
  const pattern = role === "Artifact" ? /Interactive artifact/ : new RegExp(" · " + role + "$");
  await pick(page.getByLabel("Locate object"), pattern);
  await page.waitForTimeout(240);
};
const transform = () => page.locator(".react-flow__viewport").evaluate((el) => el.style.transform);
const inspector = (scope) =>
  scope
    .locator("details")
    .filter({ has: page.getByText("Context inspector", { exact: true }) })
    .first();
const topic = card("Conversation"),
  artifact = card("Artifact"),
  child = card("Branch"),
  original = card("Continuation");
const activity = page.getByLabel("Activity", { exact: true });
const dialog = page.getByRole("dialog");

// The last reply is plain text. Only the two earlier interactive answers grow.
async function checkLateHistory(historical) {
  await button(topic, "Collapse").click();
  await expect(topic.locator(".messages")).toHaveCount(0);
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage;
    const pending = [];
    Worker.prototype.postMessage = function (message, ...args) {
      if (message.kind !== "open") return post.call(this, message, ...args);
      pending.push(() => post.call(this, message, ...args));
    };
    window.releaseHistory = () => {
      Worker.prototype.postMessage = post;
      delete window.releaseHistory;
      pending.forEach(send => send());
    };
  });
  if (historical) await pick(activity, /· Delivery priority ·/);
  else await button(topic, "Expand").click();
  await expect(topic.locator(".messages .validating")).toHaveCount(2);
  const target = topic.locator(".messages article.assistant").nth(historical ? 2 : 4);
  await expect(target).toBeInViewport();
  await page.evaluate(() => window.releaseHistory());
  await expect(topic.locator(".messages .stack table")).toHaveCount(2);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(target).toBeInViewport({ ratio: 0.95, timeout: 1000 });
  await page.screenshot({ path: join(out, historical ? "history.png" : "latest.png") });
  events.push(historical ? "Activity anchor preserved" : "Latest reply preserved");
}
try {
  await page.goto("http://127.0.0.1:" + port);
  await page.getByLabel("Workspace name").fill("Architecture Decision Exploration");
  await button(page, "Create workspace").click();
  await expect(topic).toBeVisible();
  await send(topic, "Compare alternatives");
  await send(topic, "Interactive matrix");
  await button(topic, "Open as workspace artifact").last().click();
  await expect(artifact.getByRole("slider").first()).toBeVisible();
  await select(topic);
  await send(topic, "Delivery priority");
  await send(topic, "Repeat delivery priority");
  await topic.locator(".messages").evaluate((el) => (el.scrollTop = 0));
  await send(topic, "Check native only", "running");
  await expect.poll(() => topic.locator(".messages").evaluate((el) => el.scrollTop)).toBe(0);
  gate.resolve(response(text("NATIVE-CHECKPOINT · Native Hybrid 9.00")));
  await expect(topic.locator(".messages")).toContainText("NATIVE-CHECKPOINT");
  assert.equal(await topic.locator(".messages").evaluate((el) => el.scrollTop), 0);
  await button(topic, "Latest ↓").click();
  await expect.poll(() => topic.locator(".messages").evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect.poll(async () => (await read()).requests.at(-1).status).toBe("succeeded");
  if (!live) {
    await checkLateHistory(false);
    await checkLateHistory(true);
  }
  await button(topic, "Branch here").nth(1).click();
  const fork = card("Fork draft");
  await send(fork, "Delivery branch");
  await select(child);
  await editor(child).fill("Compare the two checkpoints");
  await select(original);
  await expect(button(page, "Writing to Branch of Exploration")).toBeVisible();
  const beforePreview = await read();
  await button(original, "Preview full path").click();
  await expect(dialog.locator("details > summary").filter({ hasText: /· #/ })).toHaveCount(10);
  await shot("01-full-path");
  await button(dialog, "Cancel").click();
  await button(original, "Preview message").last().click();
  await expect(dialog).toContainText("NATIVE-CHECKPOINT");
  await button(dialog, "Cancel").click();
  assert.deepEqual(await read(), beforePreview);
  await button(original, "Preview full path").click();
  await button(dialog, "Attach to current request").click();
  await expect(child.locator(".attachments li")).toHaveCount(1);
  await button(page, "Writing to Branch of Exploration").click();
  await child.getByText("Context inspector", { exact: true }).click();
  const selector = child.getByLabel("Attach a conversation or message");
  await expect(selector).toBeVisible();
  await expect(inspector(child).getByText(/Omitted · Duplicate message/)).toHaveCount(4);
  const pathDraft = Object.values((await read()).drafts).find((d) => d.attachments.length);
  assert.deepEqual(pathDraft.attachments[0].values, beforePreview.conversations[0].messages);
  await button(child, "Remove attachment").click();
  await expect(child.locator(".attachments li")).toHaveCount(0);
  events.push("Canvas path captured ten messages, four inherited duplicates omitted");
  await button(page, "Writing to Branch of Exploration").click();
  const choices = (await selector.locator("option:enabled").allTextContents()).filter((s) =>
    /C1 .*Assistant/.test(s),
  );
  assert.equal(choices.length, 5);
  assert.equal(new Set(choices).size, 5);
  assert.ok(
    choices.some((s) => s.includes("Interactive + text")) &&
      choices.some((s) => s.includes("Interactive response")),
  );
  assert.equal(choices.filter((s) => s.includes("Delivery first")).length, 2);
  events.push(choices);
  await pick(selector, /Assistant.*NATIVE-CHECKPOINT/);
  await dialog.locator("summary").first().click();
  await shot("02-message");
  await button(dialog, "Attach to current request").click();
  await select(artifact);
  await button(artifact, "Attach to current request").click();
  await expect(child.locator(".attachments li")).toHaveCount(2);
  await artifact.getByRole("slider").first().fill("80");
  await expect(child.locator(".attachments")).toContainText("Source changed since capture");
  await button(page, "Writing to Branch of Exploration").click();
  const panel = inspector(child);
  await expect(panel).toContainText("Inherited history · 4");
  await expect(panel).toContainText("Native experience");
  await panel.locator(".entry").last().scrollIntoViewIfNeeded();
  await shot("03-inspector");
  await child.locator(".attachments .changed").scrollIntoViewIfNeeded();
  await shot("03-values");
  const preview = JSON.parse(
    await panel
      .getByText("Compiled context JSON", { exact: true })
      .locator("..")
      .locator("pre")
      .textContent(),
  );
  await select(original);
  await button(page, "Writing to Branch of Exploration").click();
  await send(child, "Compare the two checkpoints");
  const accepted = (await read()).requests.at(-1);
  assert.deepEqual(preview, accepted.input.context);
  assert.deepEqual(preview, JSON.parse(calls.at(-1)[1].content).context);
  const attachments = preview.included.filter((e) => e.scope === "attachment");
  assert.deepEqual(
    attachments.map((e) => e.representation),
    ["message", "artifact"],
  );
  assert.deepEqual(attachments[0].values, [(await read()).conversations[0].messages.at(-1)]);
  assert.equal(attachments[1].values[0].state.a, 40);
  events.push({ previewMatchesProvider: true, captured: 40, live: (await read()).artifacts[1].state.a });
  await expect(panel).toContainText("Historical evidence");
  await child.getByText("Context inspector", { exact: true }).click();
  // Hold the transport after the provider has returned, before publication.
  const release = Promise.withResolvers();
  await page.route("**/api", async (route) => {
    if (route.request().postDataJSON().op === "result") await release.promise;
    await route.continue();
  });
  await select(original);
  await send(original, "Compare delivery risk", "running");
  await select(child);
  const followup = "Which path should we validate first? Cite the captured native weight. Text only.";
  await editor(child).fill(followup);
  await expect(button(original, "Waiting")).toBeVisible();
  await shot("04-waiting");
  const before = await transform();
  release.resolve();
  await expect(activity).toContainText("New reply · Exploration · C1 · Continuation · Compare delivery risk");
  await expect(editor(child)).toBeFocused();
  assert.equal(await transform(), before);
  await expect(page.locator(".focus")).toHaveCount(0);
  await shot("05-reply");
  await pick(activity, /New reply.*Compare delivery risk/);
  await expect(original.locator(".messages article").last()).toBeInViewport();
  await shot("05-result");
  await pick(activity, /New reply.*Compare alternatives/);
  await expect(card("Shared history").locator(".messages article").nth(1)).toBeInViewport();
  await expect(activity).toContainText("Viewed · Exploration · C1 · Continuation · Compare delivery risk");
  await expect(editor(child)).toHaveValue(followup);
  await button(page, "Writing to Branch of Exploration").click();
  await shot("06-return");
  const document = await read(),
    view = await transform();
  await new Promise((resolve) => server.close(resolve));
  server = await serve({ ...options, port, provider: live ? legacyProvider : options.provider });
  await page.reload();
  await expect(editor(child)).toHaveValue(followup);
  await expect.poll(transform).toBe(view);
  assert.deepEqual(await read(), document);
  await shot("07-resume");
  await send(child, followup);
  const after = await read();
  assert.deepEqual(
    after.requests
      .at(-1)
      .input.context.included.filter((e) => e.scope === "historical")
      .map((e) => e.values),
    attachments.map((e) => e.values),
  );
  events.push({
    provider: live ? "live final turn" : "controlled",
    reply: after.conversations[1].messages.at(-1).content,
  });
  await shot("08-continued");
  if (!live) {
    await select(original);
    await send(original, "Inject failure", "failed");
    await expect(activity).toContainText("Failed · Exploration");
    await select(child);
    await editor(child).fill("Saved branch draft");
    await expect
      .poll(async () => Object.values((await read()).drafts).some((d) => d.text === "Saved branch draft"))
      .toBe(true);
    const saved = await read();
    await page.evaluate(() =>
      localStorage.setItem(
        "thinkspace.view.1." + localStorage.workspace,
        JSON.stringify({
          active: { kind: "fork", id: "gone" },
          selected: "gone",
          focus: "gone",
          viewport: { x: 1, y: 2, zoom: -1 },
        }),
      ),
    );
    await page.reload();
    await expect(button(page, "Writing to Exploration")).toBeVisible();
    await pick(page.getByLabel("Resume draft"), /Saved branch draft/);
    await expect(editor(child)).toHaveValue("Saved branch draft");
    assert.deepEqual(await read(), saved);
    events.push("Failure visible and invalid location recovered without a write");
  }
  assert.deepEqual(errors, []);
  events.push("Passed");
} catch (error) {
  events.push(error.message, errors);
  await shot("stopped");
  throw error;
} finally {
  await writeFile(join(out, "observations.json"), JSON.stringify(events, null, 2));
  await context.close();
  await browser.close();
  server.close();
}
