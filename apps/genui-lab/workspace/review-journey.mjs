import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium, expect } from "@playwright/test";
import { serve } from "../../workspace/server.mjs";

const out = process.argv[2];
await mkdir(out, { mode: 0o700 });
const path = join(out, "private.sqlite");
const calls = [];
const source =
  'root = Stack([duration, remaining])\n$a = 40\nduration = Control("Discussion minutes", 0, 100, [], $a)\nremaining = Metric("Time remaining", 120 - $a)';
const server = await serve({
  port: 0,
  path,
  provider: async (messages) => {
    calls.push(messages);
    return { raw: JSON.stringify({ version: "2b1", blocks: [{ type: "ui", source, state: [] }] }) };
  },
});
const db = new DatabaseSync(path, { readOnly: true });
const browser = await chromium.launch();
const results = {};
const rows = () =>
  db
    .prepare("SELECT document FROM workspace ORDER BY rowid")
    .all()
    .map((r) => JSON.parse(r.document));
async function run(name, test) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const start = rows().length,
    count = calls.length;
  const read = () => rows()[start];
  const done = Promise.withResolvers();
  try {
    await page.addInitScript(() => {
      const NativeWorker = window.Worker;
      window.Worker = class extends NativeWorker {
        postMessage(message, ...options) {
          const gate = window.sliderGate;
          if (
            gate &&
            !gate.release &&
            message.kind === "change" &&
            message.key === "a" &&
            message.value === gate.weight
          ) {
            gate.release = () => {
              delete window.sliderGate;
              super.postMessage(message, ...options);
            };
            return;
          }
          super.postMessage(message, ...options);
        }
      };
    });
    await page.goto("http://127.0.0.1:" + server.address().port);
    const button = (label, scope = page) => scope.getByRole("button", { name: label, exact: true });
    const card = page.locator(".topic-card.is-selected");
    const locate = async (id) => {
      const picker = page.getByLabel("Locate object");
      await picker.focus();
      await picker.selectOption(id);
      await page.waitForTimeout(240);
    };
    const slider = card.getByRole("slider").first();
    async function setup(promote = true) {
      await page.getByLabel("First question").fill("Interactive schedule");
      await button("↑ Start thinking").click();
      await expect(slider).toHaveValue("40");
      if (promote) {
        await button("Open as workspace artifact", card).click();
        await expect(card.locator(".node-heading")).toContainText("Interactive artifact");
      }
      const art = read().artifacts[0],
        root = read().conversations[0].id;
      await button("＋ Topic").click();
      await expect(card.locator(".node-heading")).toContainText("Topic 2");
      const writer = read().conversations[1].id;
      await card.locator("textarea").fill("Keep writing here");
      await expect.poll(() => read().drafts["conversation:" + writer]?.text).toBe("Keep writing here");
      await locate(promote ? art.id : root);
      await expect(slider).toHaveValue("40");
      return { art, root, writer };
    }
    const result = await test({ page, setup, button, card, slider, read, locate, done, start, count });
    assert.deepEqual(errors, []);
    assert.equal(calls.length - count, 1);
    results[name] = { ...result, providerCalls: calls.length - count };
  } catch (e) {
    results[name] = {
      failure: e.message.replace(/\x1b\[[0-9;]*m/g, "").slice(0, 430),
      state: read()?.artifacts[0]?.state,
      workspaces: rows().length - start,
      conversations: read()?.conversations.length,
    };
    await page.screenshot({ path: join(out, name + ".png") });
    process.exitCode = 1;
  } finally {
    done.resolve();
    await page.close();
    console.log(name, results[name]);
  }
}
try {
  for (const promoted of [true, false])
    await run(
      promoted ? "held-worker" : "inline-worker",
      async ({ page, setup, card, slider, locate, read, button }) => {
        const ids = await setup(promoted);
        await page.evaluate(() => (window.sliderGate = { weight: 68 }));
        await slider.fill("68");
        await page.waitForFunction(() => !!window.sliderGate.release);
        await locate(ids.writer);
        await page.waitForTimeout(100);
        await page.evaluate(() => window.sliderGate.release());
        await expect.poll(() => read().artifacts[0].state.a, { timeout: 2800 }).toBe(68);
        await expect(card.locator("textarea")).toHaveValue("Keep writing here");
        await locate(promoted ? ids.art.id : ids.root);
        await expect(slider).toHaveValue("68");
        await expect(page.locator(".workspace-error")).toHaveCount(0);
        await expect(button("Writing to Topic 2")).toBeVisible();
        return { state: read().artifacts[0].state };
      },
    );
  await run("held-save", async ({ page, setup, slider, locate, read, done, button }) => {
    const { art, writer } = await setup();
    const held = Promise.withResolvers();
    await page.route("**/api", async (route) => {
      const input = route.request().postDataJSON();
      if (input.op === "save" && input.value.artifacts[0]?.state.a === 61) {
        held.resolve();
        await done.promise;
      }
      await route.continue();
    });
    await slider.fill("61");
    await Promise.race([
      held.promise,
      page.waitForTimeout(3500).then(() => {
        throw Error("Save was not held");
      }),
    ]);
    await slider.fill("76");
    await locate(writer);
    await page.waitForTimeout(120);
    done.resolve();
    await expect.poll(() => read().artifacts[0].state.a, { timeout: 2700 }).toBe(76);
    await locate(art.id);
    await expect(slider).toHaveValue("76");
    assert.equal(read().drafts["conversation:" + writer].text, "Keep writing here");
    await expect(page.locator(".workspace-error")).toHaveCount(0);
    return { state: read().artifacts[0].state };
  });
  await run("workspace-switch", async ({ page, setup, button, slider, locate, read, start }) => {
    const { writer, art } = await setup();
    const workspace = page.getByLabel("Workspace", { exact: true });
    const original = read().id;
    await button("Workspace sidebar").click();
    await button("Create workspace").click();
    await expect.poll(() => rows().length).toBe(start + 2);
    const other = rows().at(-1);
    await expect(workspace).toHaveValue(other.id);
    await workspace.selectOption(original);
    await locate(art.id);
    await page.evaluate(() => (window.sliderGate = { weight: 77 }));
    await slider.fill("77");
    await page.waitForFunction(() => !!window.sliderGate.release);
    await workspace.selectOption(other.id);
    await page.waitForTimeout(100);
    await page.evaluate(() => window.sliderGate.release());
    await expect(workspace).toHaveValue(other.id);
    assert.deepEqual(rows().at(-1), other);
    await workspace.selectOption(original);
    await expect(slider).toHaveValue("77");
    assert.equal(read().drafts["conversation:" + writer].text, "Keep writing here");
    await expect(page.locator(".workspace-error")).toHaveCount(0);
    return { state: read().artifacts[0].state };
  });
  await run("zoom", async ({ page, setup, slider, locate, read }) => {
    const { writer, art } = await setup();
    await locate(writer);
    await page.getByRole("button", { name: /zoom in/i }).click();
    const other = page.locator(".artifact-node").getByRole("slider");
    await expect(other).toHaveValue("40");
    await page.evaluate(() => (window.sliderGate = { weight: 73 }));
    await other.fill("73");
    await page.waitForFunction(() => !!window.sliderGate.release);
    await page.getByRole("button", { name: /zoom out/i }).click();
    await page.waitForTimeout(120);
    await page.evaluate(() => window.sliderGate.release());
    await expect.poll(() => read().artifacts[0].state.a).toBe(73);
    await expect(other).toHaveCount(0);
    await locate(art.id);
    await expect(slider).toHaveValue("73");
    await expect(page.locator(".workspace-error")).toHaveCount(0);
    return { state: read().artifacts[0].state };
  });
  await run("failed-save", async ({ page, setup, button, card, slider, read, done }) => {
    const { writer } = await setup();
    await slider.fill("55");
    await expect.poll(() => read().artifacts[0].state.a).toBe(55);
    const held = Promise.withResolvers();
    await page.route("**/api", async (route) => {
      const body = route.request().postDataJSON();
      if (body.op !== "save" || body.value.artifacts[0]?.state.a !== 81) return route.continue();
      held.resolve();
      await done.promise;
      await route.fulfill({ status: 400, json: { error: "Injected slider save failure" } });
    });
    await slider.fill("81");
    await Promise.race([
      held.promise,
      page.waitForTimeout(3500).then(() => {
        throw Error("Save was not held");
      }),
    ]);
    await button("Attach to current request", card).click();
    done.resolve();
    await expect(page.locator(".workspace-error")).toContainText("Injected slider save failure");
    await expect(slider).toHaveValue("55");
    await expect(button("Discard invalid capture")).toBeVisible();
    const draft = read().drafts["conversation:" + writer];
    assert.deepEqual(draft.attachments, []);
    assert.equal(draft.text, "Keep writing here");
    assert.equal(read().artifacts[0].state.a, 55);
    return { state: read().artifacts[0].state, attachments: draft.attachments.length };
  });
  for (const reject of [true, false]) {
    await run(reject ? "mobile-activity" : "mobile-resume", async ({ page, setup, card, button, read, done }) => {
      const { writer } = await setup();
      await button("Open Focus", card).click();
      const pane = page.locator(".focus");
      await button("Refine artifact", pane).click();
      await page.setViewportSize({ width: 375, height: 812 });
      const activity = page.getByLabel("Activity", { exact: true });
      const destination = button("Refining Interactive artifact");
      await expect(destination).toBeVisible();
      let held = false;
      await page.route("**/api", async route => {
        const body = route.request().postDataJSON();
        if (body.op !== "save" || body.value.artifacts[0]?.state.a !== 67) return route.continue();
        held = true;
        await done.promise;
        if (reject) return route.fulfill({ status: 400, json: { error: "Mobile save rejected" } });
        return route.continue();
      });
      await pane.getByRole("slider").fill("67");
      await expect.poll(() => held).toBe(true);
      if (reject) await activity.selectOption("0");
      else await page.getByLabel("Resume draft").selectOption("0");
      // Allow a complete render while the outgoing save is still pending.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const pending = { unread: (await activity.textContent()).includes("New reply"), refining: await destination.isVisible() };
      done.resolve();
      if (reject) {
        await expect(page.locator(".workspace-error")).toContainText("Mobile save rejected");
        await expect(pane.getByRole("slider")).toHaveValue("40");
        await expect(activity).toContainText("New reply", { timeout: 500 });
        await page.screenshot({ path: join(out, "unread.png") });
        await button("Dismiss").click();
        await activity.selectOption("0");
        await expect(pane).toHaveCount(0);
        await expect(activity).toContainText("Viewed");
      } else {
        await expect(pane).toHaveCount(0);
        const editor = card.locator("textarea");
        await expect(editor).toHaveAttribute("data-editor", writer);
        await expect(editor).toBeFocused();
        await expect(editor).toHaveValue("Keep writing here");
        await expect(editor).toBeInViewport({ ratio: 0.99 });
        await page.screenshot({ path: join(out, "resume.png") });
      }
      assert.deepEqual(pending, { unread: true, refining: true });
      assert.equal(read().artifacts[0].state.a, reject ? 40 : 67);
      return { pending, saved: read().artifacts[0].state.a };
    });
  }
  await run("focus-preview", async ({ page, setup, card, button, read }) => {
    const { art, writer } = await setup();
    await button("Attach to current request", card).click();
    const fixed = () => read().drafts["conversation:" + writer].attachments[0];
    await expect.poll(() => fixed()?.values[0].state.a).toBe(40);
    const before = fixed();
    await button("Open Focus", card).click();
    const preview = card.locator(".overview");
    await expect(preview).toContainText("Time remaining 80");
    await page.evaluate(() => {
      window.mutations = 0;
      new MutationObserver((records) => (window.mutations += records.length)).observe(
        document.querySelector(".workspace-tools"),
        { subtree: true, childList: true, characterData: true, attributes: true },
      );
    });
    await page.locator(".focus").getByRole("slider").fill("80");
    await expect.poll(() => read().artifacts[0].state.a).toBe(80);
    await expect(preview).toContainText("Discussion minutes · 80", { timeout: 1500 });
    await expect(preview).toContainText("Time remaining 40");
    const mutations = await page.evaluate(() => window.mutations);
    assert.equal(mutations, 0);
    assert.deepEqual(fixed(), before);
    assert.equal(read().artifacts[0].revision, art.revision);
    await page.screenshot({ path: join(out, "preview.png") });
    return { preview: await preview.innerText(), fixed: fixed().values[0].state, mutations };
  });
  await run("uncommitted-create", async ({ page, button, read, start, count }) => {
    const attempts = [];
    await page.route("**/api", async (route) => {
      const body = route.request().postDataJSON();
      if (body.op === "create") {
        attempts.push(body);
        if (attempts.length === 1) return route.abort("failed");
      }
      await route.continue();
    });
    const input = page.getByLabel("First question");
    await input.fill("Retry this question");
    await button("↑ Start thinking").click();
    await expect(page.locator(".workspace-error")).toContainText("No saved destination");
    await expect(input).toHaveValue("Retry this question");
    assert.equal(rows().length, start);
    assert.equal(calls.length, count);
    await button("↑ Start thinking").click();
    await expect.poll(() => read()?.requests[0]?.status).toBe("succeeded");
    assert.equal(attempts.length, 2);
    assert.deepEqual(attempts[1], attempts[0]);
    assert.equal(read().id, attempts[0].id);
    return { writes: attempts.length, workspaces: rows().length - start };
  });
  await run("create", async ({ page, button, read, start, count, card }) => {
    await page.route("**/api", async (route) => {
      if (route.request().postDataJSON().op !== "create") return route.continue();
      assert.equal((await route.fetch()).status(), 200);
      await route.abort("failed");
    });
    await page.getByLabel("First question").fill("Keep my first question");
    await button("↑ Start thinking").click();
    await expect(card.locator("textarea")).toHaveValue("Keep my first question", { timeout: 2500 });
    assert.equal(rows().length, start + 1);
    assert.equal(calls.length, count);
    assert.equal(Object.keys(read().drafts).length, 1);
    await button("Send message", card).click();
    await expect.poll(() => read().requests[0]?.status).toBe("succeeded");
    assert.equal(read().requests.length, 1);
    return { workspaces: rows().length - start, requests: read().requests.length };
  });
  await run("unknown-create", async ({ page, button, card, read, start, count }) => {
    let dropped = false,
      writes = 0;
    await page.route("**/api", async (route) => {
      const body = route.request().postDataJSON();
      if (body.op === "create") {
        writes++;
        assert.equal((await route.fetch()).status(), 200);
        dropped = true;
        return route.abort("failed");
      }
      if (dropped && body.op === "list") return route.abort("failed");
      return route.continue();
    });
    await page.getByLabel("First question").fill("Survive uncertain receipt");
    await button("↑ Start thinking").click();
    await expect(button("Check again")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(button("Check again")).toBeVisible();
    await page.reload();
    await expect(button("Check again")).toBeVisible();
    dropped = false;
    await button("Check again").click();
    await expect(card.locator("textarea")).toHaveValue("Survive uncertain receipt");
    assert.equal(rows().length, start + 1);
    assert.equal(writes, 1);
    assert.equal(calls.length, count);
    await button("Send message", card).click();
    await expect.poll(() => read().requests[0]?.status).toBe("succeeded");
    return { writes, requests: read().requests.length };
  });
  await run("missing-compose-workspace", async ({ page, setup, button, read }) => {
    await setup();
    const before = read();
    await page.evaluate(() => sessionStorage.setItem("thinkspace.creation.1", JSON.stringify({
      workspace: crypto.randomUUID(), destination: crypto.randomUUID(),
    })));
    let offline = true;
    const operations = [];
    await page.route("**/api", async route => {
      const { op } = route.request().postDataJSON();
      operations.push(op);
      if (offline) return route.abort("failed");
      return route.continue();
    });
    await page.reload();
    await expect(button("Check again")).toBeVisible();
    assert.ok(await page.evaluate(() => sessionStorage.getItem("thinkspace.creation.1")));
    offline = false;
    await button("Check again").click();
    await expect(page.getByLabel("Workspace", { exact: true })).toHaveValue(before.id);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".workspace-error")).toContainText("could not be found");
    assert.equal(await page.evaluate(() => sessionStorage.getItem("thinkspace.creation.1")), null);
    await page.screenshot({ path: join(out, "missing.png") });
    await page.reload();
    await expect(page.getByLabel("Workspace", { exact: true })).toHaveValue(before.id);
    await expect(button("Check again")).toHaveCount(0);
    assert.ok(operations.every(op => ["list", "read"].includes(op)));
    assert.deepEqual(read(), before);
    return { operations };
  });
  await run("compose", async ({ page, setup, button, card, read, locate }) => {
    const { root } = await setup();
    const pick = () => card.getByRole("button", { name: /Select for composition/ }).click();
    await pick();
    await locate(root);
    await pick();
    await button("Create discussion with selected sources").click();
    const before = read();
    let writes = 0,
      checking = false;
    await page.route("**/api", async (route) => {
      const body = route.request().postDataJSON();
      if (body.op === "save" && body.value.conversations.length === 3) {
        writes++;
        assert.equal((await route.fetch()).status(), 200);
        checking = true;
        return route.abort("failed");
      }
      if (checking && body.op === "read") return route.abort("failed");
      return route.continue();
    });
    await button("Create discussion").click();
    await expect(button("Check again")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(button("Check again")).toBeVisible();
    await page.screenshot({ path: join(out, "unknown.png") });
    checking = false;
    await button("Check again").click();
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 2500 });
    assert.equal(writes, 1);
    const w = read();
    assert.equal(w.conversations.length, 3);
    assert.deepEqual(w.conversations.slice(0, 2), before.conversations);
    assert.equal(Object.keys(w.drafts).length, 2);
    for (const [key, draft] of Object.entries(before.drafts)) assert.deepEqual(w.drafts[key], draft);
    const dest = w.conversations[2];
    await expect(card.locator("textarea")).toHaveAttribute("data-editor", dest.id);
    assert.equal(w.drafts["conversation:" + dest.id].attachments.length, 2);
    return { writes, destination: dest.id, conversations: w.conversations.length };
  });
} finally {
  await writeFile(join(out, "results.json"), JSON.stringify(results, null, 2) + "\n");
  await browser.close();
  db.close();
  server.close();
}
