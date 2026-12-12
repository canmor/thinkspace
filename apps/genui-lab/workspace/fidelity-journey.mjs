import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { serve } from "../../workspace/server.mjs";
import { openStore } from "../../workspace/store.mjs";
import { append, branch, conversation, snapshot, workspace } from "../../workspace/domain.mjs";
import { upgrade } from "../../workspace/topics.mjs";

const out = process.argv[2];
await mkdir(out);
const source = await readFile(new URL("../fixtures/B03.oui", import.meta.url), "utf8");
const text = (value) => JSON.stringify({ version: "2b1", blocks: [{ type: "text", text: value }] });
const matrix = JSON.stringify({ version: "2b1", blocks: [{ type: "ui", source, state: [] }] });
const raw = workspace("Review corrections");
const root = raw.conversations[0];
function fill(c, count) {
  for (let i = 1; i <= count; i++) {
    append(c, "user", c.title + " question " + i);
    append(c, "assistant", text(c.title + " answer " + i));
  }
}
fill(root, 5);
const child = branch(raw, root, root.messages[3].id);
child.title = "Delivery";
fill(child, 2);
const legacy = snapshot(root.id, "conversation", root.messages.slice(0, 6));
const later = branch(raw, root, root.messages[7].id);
later.title = "Later";
later.references.push(legacy);
branch(raw, child, child.messages[1].id);
for (const title of ["Middle", "Tail", "Inherited", "Pending", "Matrix"])
  raw.conversations.push(conversation(title));
const pending = raw.conversations.find((c) => c.title === "Pending");
pending.references.push(snapshot(root.id, "message", [root.messages[9]]));
const path = join(out, "workspace.sqlite");
const store = openStore(path);
store.save(upgrade(raw), 0);
const read = () => store.read(raw.id).value;
const calls = [],
  events = [],
  errors = [];
const server = await serve({
  path,
  port: 0,
  provider: async (messages) => {
    calls.push(messages);
    return { raw: messages.at(-1).content.startsWith("Matrix") ? matrix : text("Recorded") };
  },
});
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 960 } });
page.setDefaultTimeout(5000);
page.on("pageerror", (e) => errors.push(e.message));
const btn = (scope, name) => scope.getByRole("button", { name, exact: true });
const card = (title) =>
  page
    .locator(".topic-card")
    .filter({ has: page.locator(".node-heading strong").getByText(title, { exact: true }) });
async function locate(prefix) {
  const select = page.getByLabel("Locate object");
  const options = (await select.locator("option:enabled").allTextContents()).filter((x) =>
    x.startsWith(prefix),
  );
  assert.equal(options.length, 1, prefix);
  await select.selectOption({ label: options[0] });
  await page.waitForTimeout(230);
  return page.locator(".topic-card.is-selected");
}
const editor = (scope) => scope.getByRole("textbox", { name: "Message", exact: true });
const compiled = async (scope) =>
  JSON.parse(
    await scope
      .locator(".envelope")
      .last()
      .getByText("Compiled context JSON", { exact: true })
      .locator("..")
      .locator("pre")
      .textContent(),
  );
const finished = async (n) => {
  await expect.poll(() => read().requests[n]?.status).toBe("succeeded");
  const r = read().requests[n];
  assert.deepEqual(calls[n], r.input.messages);
  assert.deepEqual(JSON.parse(calls[n][1].content).context, r.input.context);
  return r;
};
async function pathCase(destination, location, owner, expected, included) {
  const n = calls.length;
  await locate(destination === "Delivery" ? "Delivery · C2 · Branch continuation" : destination + " ·");
  const dest = card(destination).filter({ has: page.locator("textarea") });
  await editor(dest).fill("Use " + destination);
  const selected = await locate(location);
  await selected.getByRole("button", { name: /^Preview (historical|full) path$/ }).click();
  const dialog = page.getByRole("dialog");
  const entries = await dialog.locator(".source-body").allTextContents();
  assert.deepEqual(
    entries,
    expected.map((m) => (m.role === "user" ? m.content : JSON.parse(m.content).blocks[0].text)),
  );
  await expect(dialog.getByRole("heading")).toContainText(expected.length + " messages");
  await expect(dialog.getByRole("heading")).toContainText(
    location.includes("Shared") ? "Historical path" : "Full current conversation",
  );
  await expect(dialog.getByText(/^Through /)).toContainText(entries.at(-1));
  await btn(dialog, "Attach to current request").click();
  await expect(dest.locator(".attachments li")).toHaveCount(1);
  const target = raw.conversations.find((c) => c.title === destination);
  const key = "conversation:" + target.id;
  await expect.poll(() => read().drafts[key]?.attachments.length).toBe(1);
  const ref = read().drafts[key].attachments[0];
  assert.equal(ref.source, owner.id);
  assert.equal(ref.representation, "conversation");
  assert.deepEqual(ref.values, expected);
  await btn(page, "Writing to " + destination).click();
  await dest.getByText("Context inspector", { exact: true }).click();
  await expect(dest.locator(".envelope").last()).toBeVisible();
  const preview = await compiled(dest);
  assert.deepEqual(
    preview.excluded.map((x) => x.message),
    expected.slice(0, expected.length - included.length).map((m) => m.id),
  );
  await btn(dest, "Send message").click();
  const r = await finished(n);
  assert.deepEqual(r.attachments, [ref]);
  assert.deepEqual(r.input.context, preview);
  assert.deepEqual(
    preview.included.filter((x) => x.scope === "attachment"),
    [
      {
        source: owner.id,
        snapshot: ref.id,
        representation: "conversation",
        scope: "attachment",
        values: included,
      },
    ],
  );
  assert.deepEqual(read().conversations[0].messages, root.messages);
  assert.deepEqual(read().conversations[2].references, [legacy]);
  events.push({
    location,
    destination,
    preview: entries.length,
    omitted: preview.excluded.length,
    provider: included.length,
  });
}
async function race(refine) {
  const title = refine ? "Matrix" : "Pending";
  await locate(title + " ·");
  let scope = card(title);
  if (refine) {
    await editor(scope).fill("Matrix initial");
    const n = calls.length;
    await btn(scope, "Send message").click();
    await finished(n);
    await btn(scope, "Open as workspace artifact").click();
    scope = card("Interactive artifact");
    await btn(scope, "Refine artifact").click();
  }
  const field = refine ? scope.getByRole("textbox", { name: "Refinement request" }) : editor(scope);
  const send = btn(scope, refine ? "Regenerate artifact" : "Send message");
  const prompt = refine ? "Matrix revised" : "Use reviewed sources";
  await field.fill(prompt);
  await scope.getByText("Context inspector", { exact: true }).click();
  await expect(scope.locator(".envelope")).toBeVisible();
  const initial = await compiled(scope);
  const baseline = scope.locator(".values").filter({ hasText: "Refinement baseline" });
  if (refine) await expect(baseline).toContainText("Native experience 40");
  else assert.equal(initial.included.filter((e) => e.scope === "persistent").length, 1);
  let paused = false;
  const release = Promise.withResolvers();
  const attempts = [];
  await page.route("**/api", async (route) => {
    const input = route.request().postDataJSON();
    if (input.op === "accept") attempts.push(input);
    if (
      input.op === "save" &&
      (refine
        ? input.value.artifacts[0].state.a === 80
        : !input.value.conversations.find((c) => c.title === title).references.length)
    ) {
      paused = true;
      await release.promise;
    }
    await route.continue();
  });
  const n = calls.length;
  if (refine) await scope.getByRole("slider").first().fill("80");
  else await scope.getByRole("button", { name: /Remove persistent snapshot/ }).click();
  await expect.poll(() => paused).toBe(true);
  try {
    assert.deepEqual(await compiled(scope), initial);
    await send.click();
    await expect(send).toBeDisabled();
  } finally {
    release.resolve();
  }
  await expect.poll(() => calls.length > n || attempts.length > 0).toBe(true);
  await expect
    .poll(async () => calls.length > n || (await page.locator(".workspace-error").count()) > 0)
    .toBe(true);
  events.push({
    title,
    providerCallsAfterClick: calls.length - n,
    reviewed: refine ? 40 : initial.included.map((e) => e.scope),
    sentToGate: refine ? attempts[0].baseline.state.a : attempts[0].context.included.map((e) => e.scope),
  });
  assert.equal(calls.length, n);
  await expect(page.locator(".workspace-error")).toContainText(/review/i);
  assert.equal(read().requests.length, n);
  assert.deepEqual(attempts[0].context, initial);
  assert.deepEqual(
    read().drafts[attempts[0].draft.target.kind + ":" + attempts[0].draft.target.id],
    attempts[0].draft,
  );
  await expect(field).toHaveValue(prompt);
  if (refine) {
    assert.equal(attempts[0].baseline.state.a, 40);
    await expect(baseline).toContainText("Native experience 80");
  }
  const updated = await compiled(scope);
  if (!refine)
    assert.equal(
      updated.included.some((e) => e.scope === "persistent"),
      false,
    );
  await scope.getByText("Context inspector", { exact: true }).click();
  await send.click();
  const r = await finished(n);
  assert.deepEqual(updated, r.input.context);
  if (refine) {
    assert.equal(r.refinement.state.a, 80);
    assert.deepEqual(JSON.parse(calls[n].at(-1).content.split("\n").at(-1)), {
      source,
      state: r.refinement.state,
    });
  }
  await page.unrouteAll({ behavior: "wait" });
  events.push({
    title,
    rejectedCalls: 0,
    draftPreserved: true,
    reviewedResendCalls: 1,
    accepted: refine ? r.refinement.state.a : "no persistent reference",
  });
}
try {
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.getByLabel("Workspace", { exact: true }).selectOption({ label: raw.name });
  await expect(card("Delivery").first()).toBeVisible();
  if (!process.argv[3]) {
    await pathCase(
      "Delivery",
      "Exploration · C1 · Shared history through #4",
      root,
      root.messages.slice(0, 4),
      [],
    );
    await pathCase(
      "Middle",
      "Exploration · C1 · Shared history through #8",
      root,
      root.messages.slice(0, 8),
      root.messages.slice(0, 8),
    );
    await pathCase("Tail", "Exploration · C1 · Continuation", root, root.messages, root.messages);
    const inherited = [...root.messages.slice(0, 4), ...child.messages.slice(0, 2)];
    await pathCase("Inherited", "Delivery · C2 · Shared history through #2", child, inherited, inherited);
  }
  if (process.argv[3] !== "slider") await race(false);
  await race(true);
  assert.deepEqual(errors, []);
  events.push("Passed");
} catch (error) {
  events.push(error.message, errors);
  await page.screenshot({ path: join(out, "stopped.png") });
  throw error;
} finally {
  await writeFile(join(out, "results.json"), JSON.stringify(events, null, 2));
  await browser.close();
  server.close();
  store.close();
}
