import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium, expect } from "@playwright/test";
import { serve } from "../../workspace/server.mjs";

const out = process.argv[2];
if (!out || process.argv.length !== 3)
  throw Error("Supply a fresh output directory for the deterministic Canvas journey");
await mkdir(out);
const directory = await mkdtemp(join(tmpdir(), "thinkspace-canvas-"));
const database = join(directory, "workspace.sqlite");
const calls = [];
const captures = {};
const observed = {};
const matrixQuestion = "Compare with the attached matrix after editing";
let server, browser;
const source = await readFile(new URL("../fixtures/B03.oui", import.meta.url), "utf8");
const envelope = blocks => ({ raw: JSON.stringify({ version: "2b1", blocks }) });
const text = message => envelope([{ type: "text", text: message }]);
const ui = code => envelope([{ type: "ui", source: code, state: [] }]);
async function provider(messages, configuration) {
  const instruction = messages.at(-1).content;
  const gate = Promise.withResolvers();
  calls.push({ instruction, messages, configuration, gate });
  if (instruction === "Create the weighting matrix" || instruction === "Create a second matrix") return ui(source);
  if (instruction.startsWith("Reject candidate")) return ui("invalid");
  if (instruction.startsWith("Refine after change")) return gate.promise;
  if (instruction.startsWith("Refine before switching")) return gate.promise;
  if (instruction.startsWith("Refine successfully")) return ui(source.replace("Synthetic scores.", "Illustrative assumptions."));
  if (instruction === matrixQuestion || instruction === "Wait for the original conversation")
    return gate.promise;
  return text("Reply to " + instruction);
}
const closed = server => new Promise(resolve => server.close(resolve));

try {
  const options = { path: database, port: 0, provider };
  server = await serve(options);
  const port = server.address().port;
  const origin = "http://127.0.0.1:" + port;
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      postMessage(message, ...options) {
        const slider = window.sliderGate;
        if (slider && !slider.release && message.kind === "change" &&
            message.key === "a" && message.value === slider.weight) {
          slider.release = () => {
            delete window.sliderGate;
            super.postMessage(message, ...options);
          };
          return;
        }
        const gate = window.captureGate;
        if (gate && !gate.waiting && message.kind === "open" && message.state?.a === gate.weight) {
          gate.waiting = true;
          gate.release = fail => {
            delete window.captureGate;
            if (fail) this.dispatchEvent(new MessageEvent("message", {
              data: { error: "Injected capture Worker failure" },
            }));
            else super.postMessage(message, ...options);
          };
          return;
        }
        super.postMessage(message, ...options);
      }
    };
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", error => console.error("Browser error", error.message));
  page.on("pageerror", error => errors.push(error.message));
  const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
  const card = (title, type) => page.locator(".topic-card").filter({
    has: page.locator(".node-heading strong").getByText(title, { exact: true }),
  }).filter(type ? { has: page.locator(".node-heading small").getByText(type, { exact: true }) } : {});
  const heading = scope => scope.locator(".node-heading strong");
  const answer = (scope, text) => scope.locator("article").filter({
    has: page.getByText(text, { exact: true }),
  });
  const choose = async scope => {
    await button("Fit View").click();
    await heading(scope).click();
  };
  const message = scope => scope.getByRole("textbox", { name: "Message", exact: true });
  const attachments = scope => scope.getByRole("list", { name: "Attachments for this request" });
  const focus = page.getByRole("region", { name: "Focus", exact: true });
  const take = name => page.screenshot({ path: join(out, name + ".png") });
  const saved = () => page.evaluate(async () => {
    const res = await fetch("/api", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "read", id: localStorage.getItem("workspace") }),
    });
    if (!res.ok) throw Error(await res.text());
    return (await res.json()).value;
  });
  const status = async state => expect.poll(async () => (await saved()).requests.at(-1)?.status).toBe(state);
  const waitFor = async instruction => expect.poll(() => calls.some(call => call.instruction.startsWith(instruction))).toBe(true);
  const draft = async (id, kind = "conversation") => (await saved()).drafts[kind + ":" + id];
  const captureGate = async (scope, weight, start, { fail = false, editDuringSave } = {}) => {
    const before = await saved(), providerCalls = calls.length;
    await page.evaluate(weight => { window.captureGate = { weight }; }, weight);
    await start.click();
    await page.waitForFunction(() => window.captureGate?.waiting);
    const send = button("Send message", scope);
    // Native click honors disabled, unlike dispatching the handler directly.
    const enabled = await send.isEnabled();
    await send.evaluate(element => element.click());
    if (enabled) {
      await expect.poll(async () => (await saved()).requests.length).toBe(before.requests.length + 1);
      const stale = (await saved()).requests.at(-1);
      assert.fail("Accepted before the capture Worker completed: " +
        JSON.stringify(stale.attachments.map(ref => ref.values[0].state.a)));
    }
    await expect(scope.getByText("Capturing attachment…", { exact: true })).toBeVisible();
    assert.deepEqual((await saved()).drafts, before.drafts);
    assert.deepEqual((await saved()).requests, before.requests);
    assert.equal(calls.length, providerCalls);
    if (editDuringSave) {
      const releaseSave = Promise.withResolvers();
      let savingCapture = false;
      const delayCaptureSave = async route => {
        if (!savingCapture && route.request().postDataJSON().op === "save") {
          savingCapture = true;
          await releaseSave.promise;
        }
        await route.continue();
      };
      await page.route("**/api", delayCaptureSave);
      try {
        await page.evaluate(() => window.captureGate.release(false));
        await expect.poll(() => savingCapture).toBe(true);
        await message(scope).fill(editDuringSave);
        await expect(send).toBeDisabled();
      } finally {
        releaseSave.resolve();
        await page.unrouteAll({ behavior: "wait" });
      }
    } else {
      await page.evaluate(fail => window.captureGate.release(fail), fail);
    }
    if (fail) {
      await expect(scope.getByRole("alert")).toContainText("Injected capture Worker failure");
      await expect(send).toBeDisabled();
      await send.evaluate(element => element.click());
      assert.deepEqual((await saved()).drafts, before.drafts);
      assert.deepEqual((await saved()).requests, before.requests);
      assert.equal(calls.length, providerCalls);
    } else {
      await expect(send).toBeEnabled();
    }
  };
  const send = async (scope, prompt, outcome = "succeeded") => {
    const expectedCount = (await saved()).requests.length + 1;
    await message(scope).focus();
    await message(scope).fill(prompt);
    await expect(message(scope)).toHaveValue(prompt);
    await button("Send message", scope).click();
    await expect.poll(async () => (await saved()).requests.length).toBe(expectedCount);
    await status(outcome);
  };
  const sendWithHeldReceipt = async (scope, prompt, nextText, beforeAccept) => {
    const releaseSave = Promise.withResolvers(), releaseReceipt = Promise.withResolvers();
    let saving = false, receipt;
    await page.route("**/api", async route => {
      const input = route.request().postDataJSON();
      if (beforeAccept && input.op === "save" && !saving &&
          Object.values(input.value.drafts).some(d => d.text === prompt)) {
        saving = true;
        await releaseSave.promise;
      }
      if (input.op !== "accept" || receipt) return route.continue();
      const response = await route.fetch();
      receipt = { input, status: response.status(), body: await response.json() };
      await releaseReceipt.promise;
      await route.fulfill({ response });
    });
    try {
      await message(scope).fill(prompt);
      if (beforeAccept) await expect.poll(() => saving).toBe(true);
      await button("Send message", scope).click();
      if (beforeAccept) {
        await message(scope).fill(beforeAccept);
        await expect(message(scope)).toHaveValue(beforeAccept);
        releaseSave.resolve();
      }
      await expect.poll(() => Boolean(receipt)).toBe(true);
      assert.equal(receipt.input.draft.text, prompt, "Send changed the submitted text after the click");
      assert.equal(receipt.status, 200, JSON.stringify(receipt.body));
      await message(scope).fill(nextText);
      await expect(message(scope)).toHaveValue(nextText);
      return receipt.body.request;
    } finally {
      releaseSave.resolve();
      releaseReceipt.resolve();
      await page.unrouteAll({ behavior: "wait" });
    }
  };

  await page.goto(origin);
  await button("Create workspace").click();
  await expect(card("Exploration")).toBeVisible();
  const c = card("Exploration");
  await send(c, "Create the weighting matrix");
  const matrix = c.getByRole("slider").first();
  await expect(matrix).toBeVisible();
  const worker = page.workers().at(-1);
  assert.equal(await worker.evaluate(async () => {
    const blocked = new Promise(resolve => self.addEventListener("securitypolicyviolation",
      e => resolve(e.effectiveDirective), { once: true }));
    try { await fetch("/index.html"); return "allowed"; } catch { return blocked; }
  }), "connect-src");
  await button("Open as workspace artifact", c).click();
  const b = card("Interactive artifact");
  const slider = b.getByRole("slider").first();
  await expect(slider).toBeVisible();
  const initial = await saved();
  const cId = initial.conversations[0].id, bId = initial.artifacts[0].id;
  await message(c).focus();
  await message(c).fill("Compare the matrix from Canvas");
  await heading(b).click();
  await expect(page.getByRole("button", { name: "Writing to Exploration" })).toBeVisible();
  await slider.fill("60");
  await expect.poll(async () => (await saved()).artifacts[0].state.a).toBe(60);
  await captureGate(c, 60, button("Attach to current request", b), {
    editDuringSave: "Compare the matrix while saving the attachment",
  });
  await expect.poll(async () => (await draft(cId))?.attachments[0]?.values[0].state.a).toBe(60);
  await expect(c.getByRole("list", { name: "Attachments for this request" })).toContainText('"a":60');
  await expect.poll(async () => (await draft(cId)).text).toBe("Compare the matrix while saving the attachment");
  await slider.fill("70");
  await expect(c.getByText("Source changed since capture")).toBeVisible();
  assert.equal((await draft(cId)).attachments[0].values[0].state.a, 60);
  await take("01-canvas-capture");
  observed["AC-01"] = "Send waited for the attachment Worker and draft write. A concurrent text edit kept the new attachment on Exploration.";
  observed["AC-02"] = "Live a=70, stored capture a=60 and source-change warning visible.";

  await button("Open Focus", c).click();
  await expect(message(focus)).toHaveValue("Compare the matrix while saving the attachment");
  await expect(attachments(focus)).toContainText('"a":60');
  await message(focus).fill("Compare with the attached matrix");
  await heading(b).click();
  await expect(focus.getByRole("heading", { name: "Exploration" })).toBeVisible();
  await button("Attach to current request", b).click();
  await expect(attachments(focus).locator("li")).toHaveCount(2);
  await expect(attachments(focus)).toContainText('"a":70');
  await button("Close Focus", focus).click();
  await expect(focus).toHaveCount(0);
  await expect(message(c)).toHaveValue("Compare with the attached matrix");
  await expect(button("Writing to Exploration")).toBeVisible();
  await expect(attachments(c).locator("li")).toHaveCount(2);
  await expect(attachments(c)).toContainText('"a":70');
  await button("Remove attachment", attachments(c).locator("li").filter({ has: page.locator(".values").filter({hasText: "Captured"}).filter({hasText: '"a":70'}) })).click();
  await expect.poll(async () => (await draft(cId)).attachments.map(ref => ref.values[0].state.a)).toEqual([60]);
  observed["AC-04"] = "Canvas text and a=60 appeared in Focus. Focus changed the text and added a=70, and Canvas reopened with both changes.";

  await expect(c.getByText("Source changed since capture")).toBeVisible();
  await captureGate(c, 70, button("Update to current", c), { fail: true });
  assert.equal((await draft(cId)).attachments[0].values[0].state.a, 60);
  await button("Discard invalid capture", c).click();
  const beforeFailedWrite = await saved(), callsBeforeFailedWrite = calls.length;
  const captureDb = new DatabaseSync(database);
  try {
    captureDb.exec("CREATE TRIGGER deny_capture BEFORE UPDATE ON workspace BEGIN SELECT RAISE(ABORT, 'Injected capture write failure'); END");
    await button("Update to current", c).click();
    await expect(c.getByRole("alert")).toContainText("Injected capture write failure");
    await expect(button("Send message", c)).toBeDisabled();
    await expect(attachments(c)).toContainText('"a":60');
    assert.deepEqual(await saved(), beforeFailedWrite);
    assert.equal(calls.length, callsBeforeFailedWrite);
  } finally {
    captureDb.exec("DROP TRIGGER IF EXISTS deny_capture");
    captureDb.close();
  }
  await button("Discard invalid capture", c).click();
  observed["AC-21"] = "Injected a Worker failure and a draft write failure during update. Send stayed disabled, with the old draft intact and zero additional Provider calls.";

  const firstSubmission = await sendWithHeldReceipt(c, matrixQuestion,
    "Next draft while waiting", "Next draft before acceptance");
  await waitFor(matrixQuestion);
  await status("running");
  await expect.poll(async () => (await draft(cId))?.text).toBe("Next draft while waiting");
  const delayed = calls.find(call => call.instruction === matrixQuestion);
  captures["AC-02/06"] = delayed.messages;
  const attach = JSON.parse(delayed.messages[1].content).context.included.find(e => e.scope === "attachment");
  assert.equal(attach.values[0].state.a, 60);
  const accepted = (await saved()).requests.at(-1);
  assert.equal(accepted.id, firstSubmission.id);
  assert.equal(accepted.attachments.length, 1);
  assert.equal(accepted.attachments[0].values[0].state.a, 60);
  assert.deepEqual((await draft(cId)).attachments, []);
  await heading(b).click();
  const matrixBeforeMove = (await saved()).placements[bId].position;
  const moving = await heading(b).boundingBox();
  await page.mouse.move(moving.x + 15, moving.y + moving.height / 2);
  await page.mouse.down();
  await page.mouse.move(moving.x + 73, moving.y + moving.height / 2 + 28, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await saved()).placements[bId].position).not.toEqual(matrixBeforeMove);
  const moved = (await saved()).placements[bId].position;
  const delaySave = async route => {
    if (route.request().postDataJSON().op === "save")
      await new Promise(resolve => setTimeout(resolve, 100));
    await route.continue();
  };
  await page.route("**/api", delaySave);
  await slider.scrollIntoViewIfNeeded();
  const track = await slider.boundingBox();
  const y = track.y + track.height / 2;
  await page.evaluate(() => {
    window.toolbarMutations = 0;
    window.toolbarObserver = new MutationObserver(records => { window.toolbarMutations += records.length; });
    window.toolbarObserver.observe(document.querySelector(".workspace-tools"),
      { subtree: true, childList: true, characterData: true, attributes: true });
  });
  await page.mouse.move(track.x + track.width * 0.7, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width - 1, y, { steps: 10 });
  await page.mouse.up();
  await expect(slider).toHaveValue("100");
  await expect.poll(async () => (await saved()).artifacts[0].state.a).toBe(100);
  assert.equal(await page.evaluate(() => {
    window.toolbarObserver.disconnect();
    return window.toolbarMutations;
  }), 0, "slider drag refreshed unrelated workspace controls");
  await page.unrouteAll({ behavior: "wait" });
  delayed.gate.resolve(text("The attached matrix used a=60."));
  await status("succeeded");
  assert.deepEqual((await saved()).placements[bId].position, moved);
  assert.equal((await saved()).artifacts[0].state.a, 100);
  await expect(message(c)).toHaveValue("Next draft while waiting");
  observed["AC-06"] = "Send kept its clicked text while a save was delayed. Edits before acceptance and during its held receipt became the next draft without the sent attachment.";
  observed["AC-17"] = "The new drag coordinates, slider state and assistant message all survived.";

  const lostReceipt = [];
  const dropAcceptResponse = async route => {
    const input = route.request().postDataJSON();
    if (input.op !== "accept" || input.draft.text !== "Anchor answer") return route.continue();
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    lostReceipt.push({ input, request: (await response.json()).request });
    if (lostReceipt.length === 1) await route.abort("failed");
    else await route.fulfill({ response });
  };
  await page.route("**/api", dropAcceptResponse);
  await send(c, "Anchor answer");
  await page.unroute("**/api", dropAcceptResponse);
  assert.equal(lostReceipt.length, 2);
  assert.deepEqual(lostReceipt[1], lostReceipt[0]);
  assert.equal((await saved()).requests.at(-1).id, lostReceipt[0].request.id);
  const anchorCalls = calls.filter(call => call.instruction === "Anchor answer");
  assert.equal(anchorCalls.length, 1);
  assert.deepEqual(JSON.parse(anchorCalls[0].messages[1].content).context.included
    .filter(entry => entry.snapshot === firstSubmission.attachments[0].id)
    .map(entry => entry.scope), ["historical"]);
  observed["AC-15"] = "The accepting HTTP response was dropped after SQLite commit. The browser replayed the identical key and received the same request, with one Provider call.";
  const anchor = (await saved()).conversations[0].messages.at(-1).id;
  await message(c).fill("Later materials");
  await heading(b).click();
  await button("Attach to current request", b).click();
  await expect(attachments(c)).toContainText('"a":100');
  await slider.fill("75");
  await expect(c.getByText("Source changed since capture")).toBeVisible();
  await captureGate(c, 75, button("Update to current", c));
  await expect(c.getByRole("list", { name: "Attachments for this request" })).toContainText('"a":75');
  await button("Send message", c).click();
  await waitFor("Later materials");
  await status("succeeded");
  await choose(b);
  await slider.fill("78");
  await expect.poll(async () => (await saved()).artifacts[0].state.a).toBe(78);
  const later = calls.find(call => call.instruction === "Later materials");
  captures["AC-03"] = later.messages;
  const inputs = JSON.parse(later.messages[1].content).context.included;
  assert.equal(inputs.find(e => e.scope === "attachment").values[0].state.a, 75);
  assert.equal((await saved()).requests.at(-1).attachments[0].values[0].state.a, 75);
  assert.equal(await draft(cId), undefined);
  assert.ok(inputs.some(e => e.scope === "historical" && e.values[0]?.state?.a === 60));
  observed["AC-03"] = "Send was disabled while the update Worker was paused. The accepted request captured 75, the earlier request stayed at 60, and no attachment leaked into a later draft.";

  await message(c).fill("Keep this original draft");
  await expect.poll(async () => (await draft(cId))?.text).toBe("Keep this original draft");
  const beforeFork = await saved();
  const anchorArticle = answer(c, "Reply to Anchor answer");
  const laterArticle = answer(c, "Reply to Later materials");
  await button("Branch here", anchorArticle).click();
  const f = card("Branch of Exploration", "Fork draft");
  await expect(f).toBeVisible();
  const firstFork = (await saved()).fork;
  assert.equal(firstFork.anchor, anchor);
  await message(f).fill("Discard this draft");
  await expect.poll(async () => (await draft(firstFork.id, "fork"))?.text).toBe("Discard this draft");
  await choose(c);
  await button("Branch here", laterArticle).click();
  await button("Keep existing draft").click();
  assert.deepEqual((await saved()).fork, firstFork);
  await expect(message(f)).toHaveValue("Discard this draft");
  await choose(c);
  await button("Branch here", laterArticle).click();
  await button("Replace fork draft").click();
  const laterAnchor = beforeFork.conversations[0].messages.at(-1).id;
  await expect.poll(async () => (await saved()).fork?.anchor).toBe(laterAnchor);
  assert.equal(await draft(firstFork.id, "fork"), undefined);
  await expect(message(f)).toHaveValue("");
  await button("Cancel fork draft", f).click();
  await expect(f).toHaveCount(0);
  const afterCancel = await saved();
  for (const field of ["conversations", "segments", "placements", "drafts", "requests"])
    assert.deepEqual(afterCancel[field], beforeFork[field]);
  observed["AC-07"] = "Keeping, replacing and canceling fork drafts left the original Topic, draft and requests intact.";

  await button("Branch here", anchorArticle).click();
  await choose(b);
  await button("Attach to current request", b).click();
  await expect(attachments(f)).toContainText('"a":78');
  const acceptedFork = await sendWithHeldReceipt(f, "Follow the anchor into a branch", "Branch draft to remember");
  await status("succeeded");
  const forked = await saved();
  const child = forked.conversations.at(-1);
  const continued = card("Exploration", "Continuation");
  const shared = card("Exploration", "Shared history");
  const childCard = card(child.title, "Branch");
  await expect(shared).toHaveCount(1);
  await expect(continued).toHaveCount(1);
  await expect(childCard).toBeVisible();
  const forkInput = calls.find(call => call.instruction === "Follow the anchor into a branch");
  captures["AC-09/11"] = forkInput.messages;
  const current = JSON.parse(forkInput.messages[1].content).context.included;
  assert.equal(current[0].values.at(-1).id, anchor);
  assert.ok(!current[0].values.some(m => m.content === "Later materials"));
  assert.deepEqual(current.filter(e => e.representation === "artifact" && e.scope === "historical").map(e => e.values[0].state.a), [60]);
  const forkCapture = acceptedFork.attachments[0];
  assert.equal(forkCapture.values[0].state.a, 78);
  await expect.poll(async () => (await draft(child.id))?.text).toBe("Branch draft to remember");
  assert.deepEqual((await draft(child.id)).attachments, []);
  assert.deepEqual(forked.artifacts[0].origin, initial.artifacts[0].origin);
  observed["AC-09"] = "Three Canvas nodes appeared. The submitted history ended at its original anchor.";
  observed["AC-11"] = "Only the earlier 60 capture survived the anchor cutoff.";
  observed["AC-12"] = "The Artifact origin stayed at the original message and conversation IDs.";
  observed["AC-20"] = "Canvas-only capture, send and fork all completed with Focus closed.";
  await button("Fit View").click();
  await expect(heading(shared)).toBeInViewport();
  await expect(heading(continued)).toBeInViewport();
  await expect(heading(childCard)).toBeInViewport();
  await take("02-canvas-fork");

  await page.getByRole("button", { name: "Writing to " + child.title }).click();
  await choose(b);
  await button("Attach to current request", b).click();
  await expect(attachments(childCard)).toContainText('"a":78');
  const freshCapture = (await draft(child.id)).attachments[0];
  assert.notEqual(freshCapture.id, forkCapture.id);
  await send(childCard, "Branch draft to remember");
  const followup = calls.find(call => call.instruction === "Branch draft to remember");
  const followupContext = JSON.parse(followup.messages[1].content).context.included;
  assert.deepEqual(followupContext.filter(entry => entry.snapshot === forkCapture.id).map(entry => entry.scope), ["historical"]);
  assert.deepEqual(followupContext.filter(entry => entry.snapshot === freshCapture.id).map(entry => entry.scope), ["attachment"]);
  assert.equal(calls.filter(call => call.instruction === "Follow the anchor into a branch").length, 1);
  assert.equal(calls.filter(call => call.instruction === "Branch draft to remember").length, 1);
  observed["AC-18/Fork"] = "Typing during the first fork receipt saved the text alone on the child. A new explicit selection remained an attachment and the earlier selection appeared only in history.";
  await message(childCard).fill("Branch draft to remember");
  await page.getByRole("button", { name: "Writing to " + child.title }).click();
  // Select the shared prefix then open its history at the anchor.
  await choose(shared);
  await button("Branch here", answer(shared, "Reply to Anchor answer")).click();
  await message(f).fill("Second fork draft");
  await choose(childCard);
  await message(childCard).focus();
  await choose(f);
  await button("Cancel fork draft", f).click();
  await expect(page.getByRole("button", { name: "Writing to " + child.title })).toBeVisible();
  await expect.poll(async () => (await draft(child.id))?.text).toBe("Branch draft to remember");
  observed["AC-08"] = "Cancel preserved the intentionally chosen branch input target and draft.";

  await choose(continued);
  await send(continued, "Wait for the original conversation", "running");
  await choose(childCard);
  await message(childCard).fill("Edit branch while original waits");
  await expect(button("Send message", childCard)).toBeDisabled();
  await waitFor("Wait for the original conversation");
  calls.find(call => call.instruction === "Wait for the original conversation").gate.resolve(text("Reply belongs to the original."));
  await status("succeeded");
  const returned = await saved();
  assert.equal(returned.conversations[0].messages.at(-1).content, text("Reply belongs to the original.").raw);
  assert.equal(returned.drafts["conversation:" + child.id].text, "Edit branch while original waits");
  observed["AC-05"] = "Original reply returned to Exploration while the branch draft was active.";

  await choose(continued);
  await send(continued, "Create a second matrix");
  await button("Open as workspace artifact", continued).click();
  const otherId = (await saved()).artifacts.at(-1).id;
  const other = page.getByTestId("rf__node-" + otherId);
  await expect(other.getByRole("slider").first()).toBeVisible();
  page.once("dialog", dialog => dialog.accept("Second matrix"));
  await button("Rename node").click();
  await expect(other.getByText("Second matrix", { exact: true })).toBeVisible();

  // Refine the first matrix while choosing and attaching a different live Artifact.
  const firstMatrix = page.getByTestId("rf__node-" + bId);
  await choose(firstMatrix);
  await button("Open Focus", firstMatrix).click();
  await button("Refine artifact", focus).click();
  await choose(other);
  await expect(page.getByRole("button", { name: "Refining Interactive artifact" })).toBeVisible();
  await button("Attach to current request", other).click();
  await expect.poll(async () => (await draft(bId, "refine"))?.attachments[0]?.source).toBe(otherId);
  const refine = focus.getByRole("textbox", { name: "Refinement request", exact: true });
  const regenerate = button("Regenerate artifact", focus);
  await refine.fill("Reject candidate");
  await regenerate.click();
  await status("failed");
  assert.equal((await saved()).artifacts[0].revision, 1);
  assert.equal((await saved()).requests.at(-1).target.id, bId);
  assert.equal((await saved()).requests.at(-1).attachments[0].source, otherId);
  const rejected = (await saved()).requests.at(-1);
  const fixed = rejected.attachments[0];
  assert.equal(fixed.values[0].state.a, 40);
  await other.getByRole("slider").first().fill("67");
  await expect.poll(async () => (await saved()).artifacts.at(-1).state.a).toBe(67);
  await refine.fill("Keep this draft");
  await expect(button("Create revised request", focus)).toBeDisabled();
  const priorCall = calls.at(-1);
  await button("Retry original request", focus).click();
  await expect.poll(async () => (await saved()).requests.at(-1).attempts.length).toBe(2);
  await status("failed");
  const retried = (await saved()).requests.at(-1);
  assert.equal(retried.id, rejected.id);
  assert.deepEqual(retried.input, rejected.input);
  assert.notEqual(retried.attempts[0].id, retried.attempts[1].id);
  assert.deepEqual(calls.at(-1).messages, priorCall.messages);
  assert.deepEqual(calls.at(-1).configuration, priorCall.configuration);
  await expect(refine).toHaveValue("Keep this draft");
  // No other UI action between the slider commit and the eligibility check.
  const baseline = retried.refinement.state.a;
  const changedWeight = baseline + 1;
  const checkEligibility = async (scope, view) => {
    const before = await saved(), count = calls.length;
    const retry = button("Retry original request", scope);
    const reason = scope.getByText(/Retry is unavailable/);
    const weight = scope.getByRole("slider").first();
    await expect(retry).toBeEnabled();
    await weight.fill(String(changedWeight));
    await expect.poll(async () => (await saved()).artifacts[0].state.a).toBe(changedWeight);
    await expect(retry).toHaveCount(0);
    await expect(reason).toBeVisible();
    await take("r7-slider-" + view);
    const changed = (await saved()).artifacts[0];
    await weight.fill(String(baseline));
    await expect.poll(async () => (await saved()).artifacts[0].state.a).toBe(baseline);
    await expect(retry).toBeEnabled();
    await expect(reason).toHaveCount(0);
    assert.deepEqual(await saved(), before);
    assert.equal(calls.length, count);
    observed["R7-02a/" + view] = { baseline, changedWeight, restored:baseline,
      retryVisible:[true,false,true], providerCalls:calls.length-count, documentRestored:true };
    return changed;
  };
  await checkEligibility(focus, "focus");
  await button("Close Focus", focus).click();
  await choose(firstMatrix);
  const changedArtifact = await checkEligibility(firstMatrix, "canvas");
  await button("Open Focus", firstMatrix).click();

  // A second writer commits an admitted frame after this tab offered retry.
  const post = async data => {
    const response = await page.request.post(origin + "/api", { headers: { origin }, data });
    assert.ok(response.ok());
    return response.json();
  };
  const raceBefore = await post({ op:"read", id:initial.id });
  const raceCalls = calls.length;
  const concurrent = structuredClone(raceBefore.value);
  concurrent.artifacts[0] = changedArtifact;
  await expect(button("Retry original request", focus)).toBeEnabled();
  await post({ op:"save", revision:raceBefore.revision, value:concurrent });
  await button("Retry original request", focus).click();
  await expect(page.getByRole("alert").filter({hasText:"No provider call made"})).toBeVisible();
  await expect(button("Retry original request", focus)).toHaveCount(0);
  assert.deepEqual(await saved(), concurrent);
  assert.equal(calls.length, raceCalls);
  await expect(focus.getByRole("slider").first()).toHaveValue(String(changedWeight));
  observed["R7-02a/race"] = { conflictVisible:true, committedWeight:changedWeight,
    providerCalls:calls.length-raceCalls, documentUnchanged:true };
  await take("r7-retry-conflict");
  await button("Dismiss").click();
  await focus.getByRole("slider").first().fill(String(baseline));
  await expect(button("Retry original request", focus)).toBeEnabled();
  assert.deepEqual(await saved(), raceBefore.value);

  const rejectStale = async () => {
    const before = await saved(), count = calls.length;
    const result = await post({ op:"run", id:before.id, requestId:retried.id,
      retry:true, previousAttemptId:retried.attempts.at(-1).id });
    assert.match(result.conflict, /No provider call/);
    assert.equal(result.attemptId, undefined);
    assert.deepEqual(await saved(), before);
    assert.equal(calls.length, count);
  };
  await refine.fill("Refine after change");
  await regenerate.click();
  await waitFor("Refine after change");
  await focus.getByRole("slider").first().fill("82");
  await expect.poll(async () => (await saved()).artifacts[0].state.a).toBe(82);
  calls.find(call => call.instruction.startsWith("Refine after change")).gate.resolve(ui(source));
  await status("conflict");
  assert.equal((await saved()).artifacts[0].state.a, 82);
  const earlier = focus.locator(".failure").filter({ hasText:"Reject candidate" });
  await earlier.locator("summary").first().click();
  await expect(earlier.getByText(/Retry is unavailable/)).toBeVisible();
  await expect(button("Retry original request", earlier)).toHaveCount(0);
  await refine.fill("Preserve this too");
  await expect.poll(async () => (await draft(bId, "refine"))?.text).toBe("Preserve this too");
  await rejectStale();
  await expect(button("Create revised request", earlier)).toBeDisabled();
  await refine.fill("");
  await button("Create revised request", earlier).click();
  await expect.poll(async () => (await draft(bId, "refine"))?.attachments).toEqual([fixed]);
  await expect(focus.getByText("Source changed since capture")).toBeVisible();
  await take("r7-stale");
  const beforeReopen = await saved();
  await closed(server);
  server = await serve({ ...options, port });
  await page.reload();
  await expect(firstMatrix).toBeVisible();
  await expect(focus).toBeVisible();
  await expect(refine).toHaveValue(/^Reject candidate/);
  assert.deepEqual((await draft(bId,"refine")).attachments, [fixed]);
  assert.deepEqual((await saved()).requests, beforeReopen.requests);
  await refine.fill("Refine successfully");
  await regenerate.click();
  await status("succeeded");
  assert.equal((await saved()).artifacts[0].revision, 2);
  const revised = (await saved()).requests.at(-1);
  assert.notEqual(revised.id, rejected.id);
  assert.equal(revised.refinement.state.a, 82);
  assert.deepEqual(revised.attachments, [fixed]);
  const submitted = JSON.parse(calls.at(-1).messages[1].content).context.included;
  assert.deepEqual(submitted.filter(e => e.scope === "attachment"), [{
    source:otherId, snapshot:fixed.id, representation:"artifact", scope:"attachment", values:fixed.values,
  }]);
  assert.deepEqual((await saved()).requests.find(r => r.id === rejected.id), retried);
  // Restore the old parameters to isolate revision drift from state drift.
  await focus.getByRole("slider").first().fill(String(retried.refinement.state.a));
  await expect.poll(async () => (await saved()).artifacts[0].state).toEqual(retried.refinement.state);
  await rejectStale();
  await expect(earlier.locator("summary").first()).toContainText("Artifact changed");
  await focus.getByRole("slider").first().fill("82");
  await expect.poll(async () => (await saved()).artifacts[0].state.a).toBe(82);
  observed["R7-02"] = { rejected:retried.id, revised:revised.id, snapshot:fixed.id,
    captured:fixed.values[0].state.a, sourceNow:67, acceptedState:revised.refinement.state.a,
    matchingRetry:true, staleProviderCalls:0, restartMatched:true };
  observed["AC-22"] = "Invalid revision failed, a concurrent change caused conflict, and a later valid revision preserved 82.";
  await take("03-artifact-refinement");
  await button("Close Focus", focus).click();

  // A failed conversation already owns the capture through its user message.
  await choose(continued);
  await message(continued).focus();
  await choose(other);
  await button("Attach to current request", other).click();
  await expect.poll(async () => (await draft(cId))?.attachments[0]?.source).toBe(otherId);
  await choose(continued);
  await send(continued, "Reject candidate with capture", "failed");
  const failedChat = (await saved()).requests.at(-1);
  const [chatCapture] = failedChat.attachments;
  await button("Create revised request", continued).click();
  await expect(message(continued)).toHaveValue(/^Reject candidate with capture/);
  await expect.poll(async () => (await draft(cId))?.attachments).toEqual([]);
  await send(continued, "Explain the captured weights");
  const chatRevision = (await saved()).requests.at(-1);
  const historyEntries = JSON.parse(calls.at(-1).messages[1].content).context.included;
  const retained = historyEntries.filter(e => e.snapshot === chatCapture.id);
  assert.equal(retained.length, 1);
  assert.equal(retained[0].scope, "historical");
  assert.deepEqual(retained[0].values, chatCapture.values);
  assert.deepEqual(chatRevision.attachments, []);
  observed["R7-conversation"] = { failed:failedChat.id, revised:chatRevision.id,
    snapshot:chatCapture.id, historical:retained.length, newAttachments:chatRevision.attachments.length };

  const firstWorkspaceId = (await saved()).id;
  const workspacePicker = page.getByRole("combobox", { name: "Workspace", exact: true });
  const createWorkspace = button("Create workspace");
  await button("Workspace sidebar").click();
  await page.getByRole("textbox", { name: "Workspace name", exact: true }).fill("Workspace switch destination");
  await createWorkspace.click();
  await expect(page.getByRole("heading", { name: "Workspace switch destination", exact: true })).toBeVisible();
  const destination = await saved();
  await workspacePicker.selectOption(firstWorkspaceId);
  const reopenRefine = async () => {
    await choose(firstMatrix);
    await button("Open Focus", firstMatrix).click();
    await button("Refine artifact", focus).click();
  };
  await reopenRefine();
  const submissionText = "Refine before switching workspaces";
  const followupText = "Keep this refinement follow-up in its original workspace";
  await refine.fill(submissionText);
  await expect.poll(async () => (await draft(bId, "refine"))?.text).toBe(submissionText);
  await page.evaluate(() => { window.sliderGate = { weight: 83 }; });
  await focus.getByRole("slider").first().fill("83");
  await page.waitForFunction(() => Boolean(window.sliderGate?.release));
  const beforeSwitch = await saved();
  const previousProviderCalls = calls.length;
  await regenerate.click();
  await refine.fill(followupText);
  await expect(refine).toHaveValue(followupText);
  if (await workspacePicker.isEnabled()) {
    // On the old build, leaving unmounts the Slider worker and drops the new text.
    await workspacePicker.selectOption(destination.id);
    await expect(workspacePicker).toHaveValue(destination.id);
    await workspacePicker.selectOption(firstWorkspaceId);
    await reopenRefine();
    assert.equal(await refine.inputValue(), followupText, "Switching lost the refinement follow-up");
  }
  await expect(workspacePicker).toBeDisabled();
  await button("Workspace sidebar").click();
  await expect(createWorkspace).toBeDisabled();
  await button("Workspace sidebar").click();
  await expect(page.getByText("Workspace switching pauses while submitting.", { exact: true })).toBeVisible();
  assert.equal(calls.length, previousProviderCalls);
  assert.equal((await saved()).requests.length, beforeSwitch.requests.length);
  await page.evaluate(() => window.sliderGate.release());
  // The held Worker changed the reviewed baseline. Preserve the newer text
  // under the usual rejected-acceptance rule, then explicitly resubmit at 83.
  await expect(page.locator(".workspace-error")).toContainText("Refinement preview changed");
  await expect(workspacePicker).toBeEnabled();
  await expect.poll(async () => (await draft(bId, "refine"))?.text).toBe(followupText);
  assert.equal((await saved()).requests.length, beforeSwitch.requests.length);
  assert.equal(calls.length, previousProviderCalls);
  await expect(focus.getByRole("slider").first()).toHaveValue("83");
  await refine.fill(submissionText);
  await regenerate.click();
  await refine.fill(followupText);
  await waitFor(submissionText);
  await expect(workspacePicker).toBeEnabled();
  await workspacePicker.selectOption(destination.id);
  await expect(workspacePicker).toHaveValue(destination.id);
  assert.deepEqual(await saved(), destination);
  const attempt = calls.find(call => call.instruction.startsWith(submissionText));
  attempt.gate.resolve(ui(source));
  await workspacePicker.selectOption(firstWorkspaceId);
  await status("succeeded");
  const returnedWorkspace = await saved();
  const submission = returnedWorkspace.requests.at(-1);
  assert.equal(submission.prompt, submissionText);
  assert.equal(submission.refinement.state.a, 83);
  assert.equal(returnedWorkspace.requests.length, beforeSwitch.requests.length + 1);
  assert.equal(calls.length, previousProviderCalls + 1);
  await reopenRefine();
  await expect(refine).toHaveValue(followupText);
  const restoredFollowup = await draft(bId, "refine");
  assert.equal(restoredFollowup.text, followupText);
  assert.deepEqual(restoredFollowup.attachments, []);
  const providerCallsAfterReturn = calls.length;
  observed["AC-06/workspace"] = "Workspace selection and creation waited for refinement acceptance. The destination stayed unchanged, and reopening the source restored the follow-up text after exactly one Provider call.";

  const unsavedText = "Retry this draft before leaving the workspace";
  const refuseDraft = async route => {
    const input = route.request().postDataJSON();
    if (input.op === "save" && input.value.drafts["refine:" + bId]?.text === unsavedText)
      await route.fulfill({ status: 400, json: { error: "Injected draft save failure" } });
    else await route.continue();
  };
  await page.route("**/api", refuseDraft);
  await refine.fill(unsavedText);
  const workspaceAlert = page.locator(".workspace-error");
  await expect(workspaceAlert).toContainText("Injected draft save failure");
  await page.unrouteAll({ behavior: "wait" });
  await workspacePicker.selectOption(destination.id);
  await expect(workspaceAlert).toContainText("A draft has not been saved");
  await expect(workspacePicker).toHaveValue(firstWorkspaceId);
  await expect(refine).toHaveValue(unsavedText);
  const editableAfterRejectedSave = await refine.inputValue();
  const savedBeforeRetry = await draft(bId, "refine");
  assert.deepEqual(savedBeforeRetry, restoredFollowup);
  await button("Save draft again", focus).click();
  await expect.poll(async () => (await draft(bId, "refine"))?.text).toBe(unsavedText);
  await workspacePicker.selectOption(destination.id);
  await expect(workspacePicker).toHaveValue(destination.id);
  assert.deepEqual(await saved(), destination);
  await workspacePicker.selectOption(firstWorkspaceId);
  await reopenRefine();
  await expect(refine).toHaveValue(unsavedText);
  const savedAfterRetry = await draft(bId, "refine");
  assert.equal(savedAfterRetry.text, unsavedText);
  assert.equal(calls.length, providerCallsAfterReturn);
  observed["AC-06/workspaceSaveFailure"] = "A rejected draft write kept the source workspace and its editable text visible. Retrying the save allowed navigation and the text reopened unchanged.";
  await button("Close Focus", focus).click();

  await choose(continued);
  await button("Branch here", answer(continued, "Reply belongs to the original.")).click();
  await message(f).fill("Resume this fork after restart");
  const unsubmitted = (await saved()).fork;
  await choose(other);
  await button("Attach to current request", other).click();
  await expect.poll(async () => (await draft(unsubmitted.id, "fork"))?.attachments[0]?.source).toBe(otherId);
  const durable = await saved();
  const callsBeforeRestart = calls.length;
  await closed(server);
  server = await serve({ ...options, port });
  await page.reload();
  await expect(card("Exploration", "Continuation")).toBeVisible();
  const afterRestart = await saved();
  assert.deepEqual(afterRestart, durable);
  await choose(f);
  await expect(message(f)).toHaveValue("Resume this fork after restart");
  await expect(f.getByRole("list", { name: "Attachments for this request" })).toContainText("Second matrix");
  assert.equal(calls.length, callsBeforeRestart);
  observed["AC-18"] = "The saved ForkDraft, anchor and second Artifact capture reopened with the rest of the workspace and made no Provider call.";
  assert.deepEqual(errors, []);
  await page.setViewportSize({ width: 430, height: 900 });
  await expect(page.getByRole("button", { name: "Writing to Branch of Exploration", exact:true })).toBeVisible();
  await choose(continued);
  await message(continued).focus();
  await button("Writing to Exploration").click();
  await expect(continued).toBeInViewport({ ratio: 0.95 });
  await take("04-narrow-canvas");
  await writeFile(join(out, "journey.json"), JSON.stringify({
    run: { completedAt: new Date().toISOString(), node: process.version, chromium: browser.version(), provider: "controlled" },
    observed, captures,
    workspaceNavigation: {
      sourceWorkspace: firstWorkspaceId,
      destinationWorkspace: destination.id,
      destinationMatched: true,
      beforeSubmission: { requests: beforeSwitch.requests.length, providerCalls: previousProviderCalls },
      afterReturn: {
        requests: returnedWorkspace.requests.length,
        providerCalls: providerCallsAfterReturn,
        submission: { id: submission.id, prompt: submission.prompt, status: submission.status },
        savedDraft: restoredFollowup,
      },
      rejectedDraftWrite: { editableText: editableAfterRejectedSave, savedBeforeRetry, savedAfterRetry },
    },
    restart: {
      workspace: afterRestart.id,
      requestsBefore: durable.requests.length,
      requestsAfter: afterRestart.requests.length,
      providerCallsBefore: callsBeforeRestart,
      providerCallsAfter: calls.length,
    },
    readback: {
      conversations: durable.conversations.map(c => ({ id: c.id, parent: c.parent, messages: c.messages.map(m => ({
        id: m.id, conversation: m.conversation, role: m.role, generation: m.generation,
      })) })),
      segments: durable.segments, placements: durable.placements,
      drafts: durable.drafts, fork: durable.fork, artifacts: durable.artifacts.map(a => ({ id: a.id, origin: a.origin, revision: a.revision, state: a.state })),
      requests: durable.requests.map(r => ({ id: r.id, draftRevision: r.draftRevision, target: r.target, status: r.status, attempts: r.attempts })),
    },
    providerCalls: calls.length, restartMatched: true, workerPolicy: "connect-src",
    providerInputs: calls.map(({ instruction, messages, configuration }) => ({ instruction, messages, configuration })),
  }, null, 2) + "\n");
  console.log("Canvas journey passed", calls.length, "controlled Provider calls");
} catch (error) {
  await browser?.contexts()[0]?.pages()[0]?.screenshot({ path: join(out, "failure.png") }).catch(() => {});
  await writeFile(join(out, "failure.txt"), String(error.stack || error) + "\n");
  throw error;
} finally {
  if (browser) await browser.close();
  if (server?.listening) await closed(server);
  await rm(directory, { recursive: true, force: true });
}
