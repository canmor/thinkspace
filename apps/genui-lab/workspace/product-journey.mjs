import { legacyProvider } from "./legacy-provider.mjs";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { serve } from "../../workspace/server.mjs";

const out = process.argv[2],
  live = process.argv[3] === "--live";
await mkdir(out, { mode: 0o700 });
const path = join(out, "private.sqlite");
const calls = [];
const prompts = [
  "In one short sentence, propose a time budget for a two-hour design workshop. Text only.",
  "Create a small interactive workshop planner. Return one UI block. Use a single integer slider binding minutes named Discussion minutes, range 0 to 100, initially 40. Show a Metric for remaining minutes equal to 120 minus the slider. No table or other controls.",
  "In one short sentence, suggest an alternative for a remote team. Text only.",
  "Use both attached sources. State the captured discussion minutes and give one remote workshop recommendation in a sentence. Text only.",
];
const options = { path, port: 0, provider: legacyProvider };
if (!live)
  options.provider = async (messages) => {
    calls.push(messages);
    await new Promise((resolve) => setTimeout(resolve, 45));
    const blocks =
      messages.at(-1).content === prompts[1]
        ? [
            {
              type: "ui",
              state: [],
              source:
                'root = Stack([duration, remaining])\n$minutes = 40\nduration = Control("Discussion minutes", 0, 100, [], $minutes)\nremaining = Metric("Time remaining", 120 - $minutes)',
            },
          ]
        : [{ type: "text", text: "Reserve time for independent sketches and a final vote." }];
    return { raw: JSON.stringify({ version: "2b1", blocks }) };
  };
let server = await serve(options);
const port = server.address().port;
const db = new DatabaseSync(path);
const read = () => JSON.parse(db.prepare("SELECT document FROM workspace").get()?.document || "null");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 820 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(7000);
const btn = (s, name) => s.getByRole("button", { name, exact: true });
const selected = page.locator(".topic-card.is-selected");
const dialog = page.getByRole("dialog");
const locate = async (id) => {
  await page.getByLabel("Locate object").selectOption(id);
  await page.waitForTimeout(250);
};
const shot = async (name) => {
  await page.waitForTimeout(280);
  await page.screenshot({ path: join(out, name + ".png") });
};
async function submit(i) {
  if (i === 0) {
    await page.getByLabel("First question").fill(prompts[i]);
    await page.reload();
    await expect(page.getByLabel("First question")).toHaveValue(prompts[i]);
    await btn(page, "↑ Start thinking").click();
  } else {
    await selected.locator("textarea").fill(prompts[i]);
    await btn(selected, "Send message").click();
  }
  await expect
    .poll(() => read()?.requests[i]?.status, { timeout: live ? 165000 : 10000 })
    .toMatch(/succeeded|failed|conflict|interrupted/);
  const r = read().requests[i];
  console.log(i + 1, r.status, r.attempts.length);
  assert.equal(r.status, "succeeded");
  assert.equal(r.attempts.length, 1);
  if (!live) assert.deepEqual(calls[i], r.input.messages);
  return r;
}
const report = { live };
try {
  await page.goto("http://127.0.0.1:" + port);
  await shot("start");
  await submit(0);
  const root = read().conversations[0];
  assert.equal(read().artifacts.length, 0);
  await submit(1);
  const art = read().artifacts[0];
  assert.ok(art);
  const slider = selected.getByRole("slider").first();
  await expect(slider).toHaveValue("40");
  await slider.fill("50");
  await expect.poll(() => Object.values(read().artifacts[0].state)).toEqual([50]);
  await btn(selected, "Open as workspace artifact").click();
  await expect(slider).toHaveValue("50");
  assert.equal(read().artifacts[0].id, art.id);
  await slider.fill("40");
  await expect.poll(() => Object.values(read().artifacts[0].state)).toEqual([40]);
  await btn(selected, "Collapse").click();
  await expect(selected.getByRole("slider")).toHaveCount(0);
  await btn(selected, "Expand").click();
  await expect(slider).toHaveValue("40");
  await locate(root.id);
  const prior = read();
  await btn(selected, "Branch here").first().click();
  await btn(selected, "Cancel fork draft").click();
  await expect.poll(read).toEqual(prior);
  await locate(root.id);
  await btn(selected, "Branch here").first().click();
  await expect(selected).toContainText("Fork draft");
  await submit(2);
  const child = read().conversations[1];
  assert.equal(child.parent.message, root.messages[1].id);
  assert.deepEqual(read().conversations[0].messages, prior.conversations[0].messages);
  await locate(child.id);
  await selected.locator("textarea").fill("Keep this independent draft");
  await expect
    .poll(() => read().drafts["conversation:" + child.id]?.text)
    .toBe("Keep this independent draft");
  if (!live) {
    await selected.getByText("Context inspector", { exact: true }).click();
    await selected.getByLabel("Capture an Artifact").selectOption(art.id);
    const refs = () => read().drafts["conversation:" + child.id].attachments;
    await expect.poll(() => refs()[0]?.values[0]?.state).toEqual(art.state);
    await btn(selected, "Remove attachment").click();
    await expect.poll(refs).toEqual([]);
    await btn(selected, "Collapse").click();
    await expect(selected).toContainText("Draft available");
    await page.reload();
    await expect(selected).toContainText("Draft available");
    await expect(selected.locator("textarea")).toHaveCount(0);
    await btn(selected, "Expand").click();
    await expect(selected.locator("textarea")).toHaveValue("Keep this independent draft");
  }
  const before = read();
  const pick = () => selected.getByRole("button", { name: /Select for composition/ }).click();
  await pick();
  await expect(btn(page, "Create discussion with selected sources")).toBeDisabled();
  await locate(art.id);
  await pick();
  await expect(btn(page, "Writing to Branch of Exploration")).toBeVisible();
  assert.deepEqual(read(), before);
  const create = btn(page, "Create discussion with selected sources");
  await create.click();
  await expect(dialog.locator(".entry")).toHaveCount(2);
  await expect(dialog).toContainText("40");
  await dialog.evaluate(el => el.scrollTop = el.scrollHeight);
  await shot("review");
  await btn(dialog, "Cancel").click();
  assert.deepEqual(read(), before);
  await create.click();
  if (!live) {
    db.exec(
      "CREATE TRIGGER reject_composition BEFORE UPDATE ON workspace BEGIN SELECT RAISE(ABORT,'Injected composition failure'); END",
    );
    await btn(dialog, "Create discussion").click();
    await expect(dialog.getByRole("alert")).toContainText("Injected composition failure");
    assert.deepEqual(read(), before);
    assert.equal(calls.length, 3);
    db.exec("DROP TRIGGER reject_composition");
    report.rollback = true;
  }
  await btn(dialog, "Create discussion").click();
  await expect(dialog).toHaveCount(0);
  const after = read(),
    dest = after.conversations[2],
    draft = after.drafts["conversation:" + dest.id];
  assert.equal(dest.parent, null);
  assert.deepEqual(after.conversations.slice(0, 2), before.conversations);
  for (const [id, pos] of Object.entries(before.placements)) assert.deepEqual(after.placements[id], pos);
  assert.deepEqual(
    draft.attachments.map((r) => r.source),
    [child.id, art.id],
  );
  assert.deepEqual(draft.attachments[0].values, [...root.messages, ...child.messages]);
  assert.deepEqual(draft.attachments[1].values[0].state, art.state);
  await locate(art.id);
  await slider.fill("80");
  await expect.poll(() => Object.values(read().artifacts[0].state)).toEqual([80]);
  await locate(dest.id);
  await expect(selected).toContainText("Source changed since capture");
  await selected.getByText("Context inspector", { exact: true }).click();
  const preview = JSON.parse(
    await selected
      .getByText("Compiled context JSON", { exact: true })
      .locator("..")
      .locator("pre")
      .textContent(),
  );
  const result = await submit(3);
  assert.deepEqual(result.input.context, preview);
  assert.deepEqual(JSON.parse(result.input.messages[1].content).context, preview);
  assert.deepEqual(result.attachments, draft.attachments);
  report.fixed = draft.attachments[1].values[0].state;
  report.current = read().artifacts[0].state;
  if (!live) report.context = preview;
  const saved = read();
  await new Promise((resolve) => server.close(resolve));
  server = await serve({ ...options, port });
  await page.reload();
  await expect(selected).toContainText(dest.title);
  assert.deepEqual(read(), saved);
  assert.equal(read().requests.length, 4);
  if (!live) assert.equal(calls.length, 4);
  await shot("reopen");
  assert.deepEqual(errors, []);
  report.reopened = true;
} finally {
  const w = read();
  report.requests = w?.requests.map((r) => ({
    id: r.id,
    status: r.status,
    model: r.input.model,
    attempts: r.attempts.length,
    category: r.attempts.at(-1)?.category,
    latencyMs: w.generations.find((g) => g.id === r.attempts.at(-1)?.generation)?.latencyMs,
  }));
  await writeFile(join(out, "receipt.json"), JSON.stringify(report, null, 2));
  await browser.close();
  db.close();
  server.close();
}
