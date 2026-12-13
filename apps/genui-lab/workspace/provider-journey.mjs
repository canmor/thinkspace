import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium, expect } from "@playwright/test";
import { serve } from "../../workspace/server.mjs";
import { providers } from "../../workspace/providers.mjs";
import { openVault } from "../../workspace/vault.mjs";
import { synthetic, stream, complete, delta, encode, prose } from "../../workspace/provider-fixture.mjs";

const out = process.argv[2];
await mkdir(out, { mode: 0o700 });
const path = join(out, "private.sqlite"),
  fake = synthetic();
const launch = (port) => {
  const vault = openVault(join(out, "runtime"), null);
  const save = vault.save;
  vault.save = (next) => {
    if (fake.failSave?.()) throw Error("synthetic-storage-secret");
    save(next);
  };
  return serve({ path, port, accounts: providers(vault, fake.fetch) });
};
let server = await launch(0);
const port = server.address().port,
  origin = "http://127.0.0.1:" + port;
const db = new DatabaseSync(path, { readOnly: true });
const read = () => JSON.parse(db.prepare("SELECT document FROM workspace").get()?.document || "null");
const close = () => new Promise((resolve) => server.close(resolve));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.setDefaultTimeout(7000);
const button = (name) => page.getByRole("button", { name, exact: true });
const shot = (name) => page.screenshot({ path: join(out, name + ".png") });
const status = async (value) => expect.poll(() => read()?.requests.at(-1)?.status).toBe(value);
const editor = page.getByLabel("Message", { exact: true });
async function send(text) {
  await editor.fill(text);
  await button("Send message").click();
  await expect.poll(() => read().requests.at(-1)?.prompt).toBe(text);
}
const key = "synthetic-key-only";
try {
  await page.goto(origin);
  const hostile = await fetch(origin + "/api", {
    method: "POST",
    headers: { origin: "https://example.invalid", "content-type": "application/json" },
    body: JSON.stringify({ op: "account", action: "addKey", key }),
  });
  assert.equal(hostile.status, 400);
  assert.equal(fake.calls.length, 0);
  await page.getByLabel("First question").fill("Hello");
  await button("↑ Start thinking").click();
  assert.equal(read(), null);
  await expect(button("Continue with ChatGPT")).toBeVisible();
  await shot("setup");
  // Intercept only the synthetic browser. All provider HTTP is injected server-side.
  let decline = true;
  await page.context().route("https://auth.openai.com/**", async (route) => {
    const q = new URL(route.request().url()).searchParams;
    assert.equal(q.get("redirect_uri"), origin + "/auth/callback");
    fake.nonce = q.get("nonce");
    const params = new URLSearchParams({
      state: q.get("state"),
      ...(decline ? { error: "access_denied" } : { code: "synthetic-code", client_id: "issued_client" }),
    });
    await route.fulfill({ status: 302, headers: { location: origin + "/auth/callback?" + params } });
  });
  async function login(label = "Continue with ChatGPT") {
    const popup = page.waitForEvent("popup");
    await button(label).click();
    const tab = await popup;
    await tab.waitForURL(origin + (decline ? "/auth/stopped" : "/auth/finished"));
    await tab.close();
  }
  await login();
  await expect(page.getByText(/Authorization declined/)).toBeVisible();
  assert.equal(fake.calls.length, 0);
  decline = false;
  await login();
  await button("Got it").click();
  await button("Load models").click();
  const picker = page.getByRole("combobox", { name: /Model for/ });
  await expect(picker.locator("option")).toHaveText(["Select a model", "Second", "First"]);
  await picker.selectOption("s1");
  await shot("plan");
  await button("Verify and use model").click();
  await expect(page.getByText(/Using ChatGPT plan/)).toBeVisible();
  let controller;
  fake.responses.push(
    () =>
      new Response(
        new ReadableStream({
          start(c) {
            controller = c;
            c.enqueue(encode(delta('{"version":"2b1","blocks":[{"type":"text","text":"Hello there')));
          },
        }),
      ),
  );
  await button("↑ Start thinking").click();
  await expect(page.locator(".stream-preview")).toHaveText("Hello there");
  const waiting = read();
  assert.equal(waiting.requests[0].status, "running");
  assert.equal(waiting.conversations[0].messages.length, 1);
  assert.equal(waiting.artifacts.length, 0);
  assert.ok(!JSON.stringify(waiting).includes("Hello there"));
  await shot("stream");
  controller.enqueue(encode(complete(prose("Hello there!"))));
  controller.close();
  await status("succeeded");
  const source =
    'root = Stack([duration, remaining])\n$a = 40\nduration = Control("Discussion minutes", 0, 100, [], $a)\nremaining = Metric("Time remaining", 120 - $a)';
  const ui = JSON.stringify({ version: "2b1", blocks: [{ type: "ui", source, state: [] }] });
  fake.responses.push(() => stream(delta(ui), { type: "response.incomplete" }));
  await send("An interrupted schedule");
  await status("failed");
  await expect(page.getByText("Incomplete generation", { exact: true })).toBeVisible();
  assert.equal(read().artifacts.length, 0);
  assert.ok(!JSON.stringify(read()).includes("Discussion minutes"));
  fake.responses.push(() => stream(complete(ui)));
  await button("Retry original request").click();
  await status("succeeded");
  await expect(page.getByRole("slider")).toHaveValue("40");
  await page.getByRole("slider").fill("67");
  await expect.poll(() => read().artifacts[0]?.state.a).toBe(67);
  assert.equal(read().requests[1].attempts.length, 2);
  await shot("artifact");
  const original = read();
  await button("Model settings").click();
  await button("Add API key").click();
  await page.getByLabel("API key", { exact: true }).fill(key);
  await button("Connect key").click();
  await page.getByRole("combobox", { name: /Model for API key/ }).selectOption("api-B");
  await page.setViewportSize({ width: 375, height: 812 });
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth));
  await shot("mobile");
  await button("Verify and use model").click();
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  assert.deepEqual(read(), original);
  await close();
  server = await launch(port);
  await page.reload();
  await expect(page.getByText(/API billing · api-B/)).toBeVisible();
  await expect(page.getByRole("slider")).toHaveValue("67");
  assert.deepEqual(read(), original);
  fake.responses.push(() => stream(complete(prose("A new answer"))));
  await send("Use the newly selected model");
  await status("succeeded");
  assert.equal(read().requests.at(-1).input.model, "api-B");
  assert.equal(read().requests[0].input.model, "s1");
  assert.equal(fake.calls.at(-1).bearer, "Bearer " + key);
  assert.equal(read().artifacts[0].state.a, 67);
  const browserStorage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  assert.doesNotMatch(
    JSON.stringify(read()) + browserStorage,
    /synthetic-(key|access|renew)|test@example|issued_client/,
  );
  await button("Model settings").click();
  await button("Remove key").click();
  await button("Sign out").click();
  await expect(button("Sign in again")).toBeVisible();
  assert.equal(fake.revoked, 1);
  await login("Sign in again");
  await expect(button("Load models")).toBeVisible();
  fake.revokeStatus = 503;
  fake.failSave = () => fake.revoked > 1;
  await button("Sign out").click();
  const recovery = page.locator(".registration [role=alert]");
  await expect(recovery).toContainText("Disconnect Thinkspace in ChatGPT settings");
  assert.equal(fake.revoked, 3);
  const calls = fake.calls.length;
  fake.failSave = null;
  await close();
  server = await launch(port);
  await page.reload();
  await button("Model settings").click();
  await expect(recovery).toContainText("Sign-out not confirmed");
  await expect(button("Load models")).toHaveCount(0);
  await expect(button("Sign in again")).toBeVisible();
  assert.doesNotMatch(await dialog.innerText(), /synthetic-(access|renew|storage-secret)|issued_client/);
  await button("Retry local sign-out").click();
  await expect(recovery).toHaveCount(0);
  await expect(dialog).toContainText("Remote revocation was not confirmed");
  assert.equal(fake.calls.length, calls);
  await button("Done").click();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: decline, verified plan, transient prose, interrupted UI, admitted retry, BYOK switch, restart, removal, logout, failed sign-out recovery",
  );
} finally {
  await browser.close();
  db.close();
  await close();
}
