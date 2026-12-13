import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { chromium, expect } from "@playwright/test";
import { ranking } from "../tests/oracles.mjs";
import { design } from "../generation/v2/oracles.mjs";

const output = process.argv[2] && resolve(process.argv[2]);
if (!output || process.argv.length !== 3) throw Error("Supply a fresh evidence output directory");
if (!process.env.OPENAI_API_KEY && !process.env.OPENAI_TOKEN) throw Error("Load the authorized provider credential in the server environment");
await mkdir(output, { mode: 0o700 });
const scratch = await mkdtemp(join(tmpdir(), "thinkspace-product-01-"));
const database = join(scratch, "workspace.sqlite");
const report = { shots: {}, node: process.version, startedAt: new Date().toISOString(), observations: {}, browserErrors: [], timings: [] };
const write = (name, data) => writeFile(join(output, name), JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
const note = (name, value) => { report.observations[name] = value; console.log(name); };
const prompts = {
  explore: "Architecture Decision Exploration for a fictional offline-first research notes desktop app. Compare Native Hybrid, Tauri, and Electron for native experience, lightweight runtime, and delivery efficiency. Explain one key trade-off per alternative and how we could validate it. Text only, at most 160 words. No external research.",
  matrix: "Build an interactive B03 decision matrix. Native Hybrid has synthetic scores [9,8,7], Tauri [7,8,8], Electron [6,4,10] for native experience, lightweight runtime, and delivery efficiency respectively. Three independent numeric sliders 0–100 default to [40,25,35]. Show all alternatives sorted by score descending. Divide the weighted sum by the sum of the weights and display two decimals. All weights zero means an empty ranking. Label scores synthetic. Use a single interactive UI block, with optional brief text.",
  compactMatrix: "Build the same interactive weighted decision matrix with Native Hybrid [9,8,7], Tauri [7,8,8], and Electron [6,4,10]. Three independent integer 0–100 sliders labelled Native experience, Lightweight runtime, and Delivery efficiency initially use [40,25,35]. Show synthetic scores normalized by total weight, sorted descending, with an empty ranking at all-zero. Keep the OpenUI program compact. Use plain numeric quotients in the Table, with no custom rounding logic or extra presentation requirements. Return a single UI block.",
  capture: "Read the artifact snapshot attached to this request. Report its three weights and top-ranked alternative and score. Mark this text-only answer CAPTURE-READBACK. Cite the captured revision and distinguish the saved snapshot from any later live edits.",
  fork: "Explore the counterfactual that minimal initial delivery time dominates this decision. Using the inherited alternatives and synthetic scores, say which option would lead with weights [0,0,100] and give one validation experiment. Text only and begin with COUNTERFACTUAL.",
  original: "Continue the original decision under a hard requirement for native experience. Use weights [100,0,0] on the benchmark matrix. Start with NATIVE-CHECKPOINT and state the leader, its score, and a concrete acceptance test. Text only.",
  compose: "Compare the current attached Artifact capture with the attached NATIVE-CHECKPOINT message from the original branch and with this branch’s delivery-only result. Give each leader and score, and identify which came from the artifact, which from the other branch, and which from this branch. Text only. Do not merge the three assumptions.",
  refine: "Keep the same slider binding names, exact labels, ranges, defaults, synthetic score rows, formula, sorting, and empty result for zero weights. Only change the matrix title or add a short note saying 'Synthetic assumptions for discussion'. Return a single updated UI block.",
  restore: "After reopening this workspace, give a text-only handoff that names the delivery-only recommendation and the comparison with the original branch. Start with RESTORED-CHECKPOINT and give a concrete next experiment.",
};
let stage = "startup", server, browser, context, page, port;
let workspaceId;
const closed = child => child.exitCode === null && child.signalCode === null
  ? (child.kill(), once(child, "exit")) : Promise.resolve();
async function startBackend(requestedPort = 0) {
  const module = new URL("../../workspace/server.mjs", import.meta.url).href;
  const adapter = new URL("./legacy-provider.mjs", import.meta.url).href;
  const code = `import { legacyProvider } from ${JSON.stringify(adapter)};
    import { serve } from ${JSON.stringify(module)};
    const server = await serve({ provider: legacyProvider, path: process.argv[1], port: Number(process.argv[2]) });
    console.log(server.address().port);`;
  server = spawn(process.execPath, ["--input-type=module", "-e", code, database, String(requestedPort)],
    { stdio: ["ignore", "pipe", "inherit"] });
  const lines = createInterface({ input: server.stdout });
  const result = await Promise.race([
    once(lines, "line").then(([line]) => Number(line)),
    once(server, "exit").then(() => { throw Error("Trusted backend stopped during startup"); }),
  ]);
  lines.close();
  return result;
}
function stored() {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const row = db.prepare("SELECT revision, document FROM workspace WHERE id=?").get(workspaceId);
    return { revision: row.revision, value: JSON.parse(row.document) };
  } finally { db.close(); }
}
const saved = () => stored().value;
function observe(page) {
  page.on("pageerror", error => report.browserErrors.push(error.message));
  page.on("response", async response => {
    if (!response.url().endsWith("/api")) return;
    const req = response.request();
    const { op, requestId, retry } = req.postDataJSON();
    if (!["accept", "run", "result", "finish"].includes(op)) return;
    const json = await response.json().catch(() => null);
    const timing = req.timing();
    report.timings.push({
      op, requestId: requestId ?? json?.request?.id, retry, http: response.status(),
      elapsedMs: Math.round(timing.responseEnd), status: json?.request?.status ??
        json?.value?.requests?.find(r => r.id === requestId)?.status,
      diagnostic: json?.error,
    });
  });
}
const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
const card = (title, kind = "Conversation") => page.locator(".topic-card")
  .filter({ has: page.locator(".node-heading strong").getByText(title, { exact: true }) })
  .filter({ has: page.locator(".node-heading small").getByText(kind, { exact: true }) });
const heading = node => node.locator(".node-heading strong");
const choose = async node => { await button("Fit View").click(); await heading(node).click(); };
const message = scope => scope.getByRole("textbox", { name: "Message", exact: true });
const attach = scope => scope.getByRole("list", { name: "Attachments for this request" });
const shot = async name => {
  report.shots[name] = new Date().toISOString();
  await page.screenshot({ path: join(output, name + ".png") });
};
const latest = () => saved().requests.at(-1);
const ended = status => ["succeeded", "failed", "conflict", "interrupted"].includes(status);
const waitEnd = async id => {
  await expect.poll(() => ended(saved().requests.find(r => r.id === id)?.status), { timeout: 165000 }).toBe(true);
  const r = saved().requests.find(r => r.id === id);
  console.log(stage, r.status, r.attempts.at(-1)?.diagnostic ?? "");
  return r;
};
async function send(scope, text, { pending, refine = false } = {}) {
  const existing = saved().requests.length;
  const field = refine ? scope.getByRole("textbox", { name: "Refinement request", exact: true }) : message(scope);
  await field.fill(text);
  await button(refine ? "Regenerate artifact" : "Send message", scope).click();
  await expect.poll(() => saved().requests.length).toBe(existing + 1);
  const id = latest().id;
  if (pending && !ended(latest().status)) await pending();
  return waitEnd(id);
}
function evidence() {
  const { revision, value: w } = stored();
  return {
    revision,
    requests: w.requests.map(r => ({
      id: r.id, target: r.target, originalTarget: r.originalTarget, historyBoundary: r.historyBoundary,
      userMessage: r.userMessage, attachments: r.attachments.map(a => a.id),
      configuration: r.input.configuration,
      input: { systemPromptSha256: createHash("sha256").update(r.input.messages[0].content).digest("hex"),
        providerUserMessages: r.input.messages.slice(1) },
      publication: r.status,
      attempts: r.attempts.map(a => {
        const g = w.generations.find(g => g.id === a.generation);
        return { ...a, provider: g && {
          status: g.status ?? (g.raw ? "complete-content" : undefined), diagnostic: g.diagnostic,
          latencyMs: g.latencyMs, usage: g.usage, raw: g.raw, candidateFailure: g.failure,
        }};
      }),
    })),
    conversations: w.conversations.map(c => ({ ...c, messages: c.messages.map(({id, role, replyTo, generation}) => ({ id, role, replyTo, generation })) })),
    segments: w.segments, placements: w.placements, drafts: w.drafts,
    artifacts: w.artifacts.map(({id, origin, revision, state, versions}) => ({ id, origin, revision, state, priorRevisions: versions.map(v => v.revision) })),
  };
}
try {
  port = await startBackend();
  const origin = "http://127.0.0.1:" + port;
  browser = await chromium.launch();
  report.chromium = browser.version();
  context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    ...(process.env.THINKSPACE_RECORD === "1" && { recordVideo: { dir: output, size: { width: 1152, height: 768 } } }),
  });
  page = await context.newPage();
  observe(page);
  page.setDefaultTimeout(8000);
  await page.goto(origin);
  await page.getByRole("textbox", { name: "Workspace name", exact: true }).fill("Architecture Decision Exploration");
  await button("Create workspace").click();
  await expect(card("Exploration")).toBeVisible();
  workspaceId = await page.getByRole("combobox", { name: "Workspace", exact: true }).inputValue();
  const topic = card("Exploration");
  const root = saved().conversations[0].id;
  const focus = page.getByRole("region", { name: "Focus", exact: true });
  const draft = (id = root) => saved().drafts["conversation:" + id];

  stage = "01 explore";
  const explored = await send(topic, prompts.explore);
  note(stage, { status: explored.status });
  await shot("01-exploration");

  stage = "02 generate matrix";
  let matrix = await send(topic, prompts.matrix);
  if (matrix.status === "failed") {
    await shot("02a-admission-failure");
    await button("Retry original request", topic).last().click();
    await expect.poll(() => latest().attempts.length).toBe(2);
    matrix = await waitEnd(matrix.id);
  }
  if (!saved().artifacts[0]) matrix = await send(topic, prompts.compactMatrix);
  const inline = topic.getByRole("slider");
  note(stage, { status: matrix.status, admittedArtifact: Boolean(saved().artifacts[0]), renderedControls: await inline.count() });
  if (!saved().artifacts[0]) throw Error("Real model attempts did not publish an interactive Artifact");
  await expect(inline).toHaveCount(3);
  const initial = saved().artifacts[0];
  const plan = design("B03", { items: initial.projection, state: initial.state });
  const binding = plan.units[0].c?.binding;
  const ordered = plan.units.map(({c}) => c?.binding);
  assert.ok(binding && ordered.every(Boolean), "Generated controls could not be mapped to B03 roles");
  const slider = scope => scope.getByRole("slider").nth(initial.projection.filter(i => i.type === "Control").findIndex(i => i.binding === binding));
  const art = () => saved().artifacts.find(a => a.id === initial.id);
  const sample = () => {
    const weights = ordered.map(key => art().state[key]);
    return { weights, expected: ranking(weights), actual: art().projection.filter(i => i.type === "Table").map(i => i.props.values) };
  };
  report.observations[stage].samples = [sample()];
  report.observations[stage].designIssues = plan.issues;
  report.observations[stage].visibleTables = await topic.getByRole("table").allTextContents();
  await shot("02-inline-matrix");

  stage = "03 canvas edit";
  await slider(topic).fill("60");
  await expect.poll(() => art().state[binding]).toBe(60);
  report.observations["02 generate matrix"].samples.push(sample());
  await button("Open as workspace artifact", topic).click();
  const artifact = page.getByTestId("rf__node-" + initial.id);
  await expect(slider(artifact)).toHaveValue("60");
  note(stage, { binding, value: 60, promoted: art().promoted });

  stage = "04 focus round trip";
  await message(topic).fill("Draft decision rationale");
  await expect.poll(() => draft()?.text).toBe("Draft decision rationale");
  await choose(artifact);
  await expect(button("Writing to Exploration")).toBeVisible();
  await button("Open Focus", artifact).click();
  await expect(slider(focus)).toHaveValue("60");
  await slider(focus).fill("70");
  await expect.poll(() => art().state[binding]).toBe(70);
  await shot("03-independent-focus");
  await button("Close Focus", focus).click();
  await expect(slider(artifact)).toHaveValue("70");
  await expect(message(topic)).toHaveValue("Draft decision rationale");
  note(stage, { focusState: 70, canvasState: 70, draft: draft().text });

  stage = "05 capture and asynchronous publication";
  await button("Attach to current request", artifact).click();
  await expect.poll(() => draft()?.attachments[0]?.values[0]?.state[binding]).toBe(70);
  const capture = draft().attachments[0];
  await slider(artifact).fill("80");
  await expect(topic.getByText("Source changed since capture")).toBeVisible();
  await shot("04-fixed-capture");
  const captured = await send(topic, prompts.capture, { pending: async () => {
    await expect(topic.getByText("Waiting for reply")).toBeVisible();
    await message(topic).fill("Original branch follow-up draft");
    await shot("05-waiting-and-draft");
  }});
  const savedCapture = captured.input.context.included.find(e => e.snapshot === capture.id);
  assert.equal(savedCapture.values[0].state[binding], 70);
  assert.equal(art().state[binding], 80);
  note(stage, { status: captured.status, submitted: savedCapture.values[0].state, live: art().state,
    material: savedCapture.snapshot, continuationDraft: draft()?.text });
  const anchor = saved().conversations[0].messages.find(m => m.replyTo === matrix.userMessage);
  assert.ok(anchor && saved().conversations[0].messages.at(-1).id !== anchor.id, "No later assistant answer after the matrix anchor");

  stage = "06 fork intermediate assistant answer";
  const matrixArticle = topic.locator("article").filter({ has: button("Open current workspace artifact") });
  await button("Branch here", matrixArticle).click();
  const forkDraft = card("Branch of Exploration", "Fork draft");
  await expect(message(forkDraft)).toBeVisible();
  await shot("06-fork-draft");
  const forked = await send(forkDraft, prompts.fork);
  const child = saved().conversations.at(-1);
  assert.equal(child.parent.message, anchor.id);
  assert.equal(forked.input.context.included[0].values.at(-1).id, anchor.id);
  assert.ok(!forked.input.context.included.some(entry => entry.snapshot === capture.id));
  assert.deepEqual(art().origin, initial.origin);
  const continuation = card("Exploration", "Continuation");
  const shared = card("Exploration", "Shared history");
  const branch = card("Branch of Exploration", "Branch");
  await button("Fit View").click();
  await expect(heading(shared)).toBeInViewport();
  await expect(heading(continuation)).toBeInViewport();
  await expect(heading(branch)).toBeInViewport();
  await shot("07-segmented-branches");
  note(stage, { status: forked.status, anchor: anchor.id, branch: child.id, laterCaptureExcluded: true });

  stage = "07 continue original and new branch";
  await choose(continuation);
  await expect(message(continuation)).toHaveValue("Original branch follow-up draft");
  const original = await send(continuation, prompts.original, { pending: async () => {
    await choose(branch);
    await message(branch).fill("Cross-source follow-up draft");
    note("Foreign target pending", { ownerWaitingDetails: await continuation.getByText("Waiting for reply").count(),
      childWaitingDetails: await branch.getByText("Waiting for reply").count(),
      childGenericBusy: await branch.getByText("One request at a time. You can keep editing.").count() });
  }});
  const originalAnswer = saved().conversations[0].messages.find(m => m.replyTo === original.userMessage);
  assert.ok(originalAnswer, "Original branch returned no assistant answer");
  assert.equal(originalAnswer.conversation, root);
  await choose(branch);
  await expect(message(branch)).toHaveValue("Cross-source follow-up draft");
  note(stage, { original: original.id, originalAnswer: originalAnswer.id, branchDraft: draft(child.id)?.text });

  stage = "08 compose context";
  await branch.getByText("Context inspector", { exact: true }).click();
  const selector = branch.getByLabel("Attach a conversation or message");
  await expect(selector).toBeVisible();
  const pickerOptions = await selector.getByRole("option").allTextContents();
  const checkpoint = pickerOptions.filter(option => /Assistant.*NATIVE-CHECKPOINT/i.test(option));
  assert.equal(checkpoint.length,1);
  await selector.selectOption({label:checkpoint[0]});
  await button("Attach to current request",page.getByRole("dialog")).click();
  await choose(artifact);
  await button("Attach to current request", artifact).click();
  await expect(attach(branch).locator("li")).toHaveCount(2);
  await choose(branch);
  await shot("08-two-context-sources");
  const composed = await send(branch, prompts.compose);
  const scopes = composed.input.context.included.map(({ source, scope, representation, values }) => ({
    source, scope, representation, ids: values.map(v => v.id).filter(Boolean),
    ...(representation === "artifact" && { state: values[0].state }),
  }));
  assert.ok(scopes.some(s => s.scope === "attachment" && s.representation === "artifact" && s.state[binding] === 80));
  assert.ok(scopes.some(s => s.scope === "attachment" && s.representation === "message" && s.ids.includes(originalAnswer.id)));
  note(stage, { request: composed.id, status: composed.status, scopes, pickerOptions });

  stage = "08b refine";
  await choose(artifact);
  await button("Refine artifact", artifact).click();
  const refined = await send(artifact, prompts.refine, { refine: true });
  assert.deepEqual(art().state, { ...initial.state, [binding]: 80 });
  note(stage, { status: refined.status, revision: art().revision,
    diagnostic: refined.attempts.at(-1)?.diagnostic, sample: sample() });
  await shot("09-refinement");

  stage = "09 restore and continue";
  await choose(branch);
  await message(branch).fill(prompts.restore);
  await expect.poll(() => draft(child.id)?.text).toBe(prompts.restore);
  const before = stored();
  await closed(server);
  await startBackend(port);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Architecture Decision Exploration", exact: true })).toBeVisible();
  const firstSelection = await page.locator(".topic-card.is-selected .node-heading strong").allTextContents();
  assert.deepEqual(stored(), before);
  await choose(branch);
  await expect(message(branch)).toHaveValue(prompts.restore);
  await shot("10-restored-draft");
  const restored = await send(branch, prompts.restore);
  note(stage, { documentsEqualBeforeContinuing: true, selectionAfterReload: firstSelection, status: restored.status });
  await shot("11-restored-answer");
} catch (error) {
  report.failure = { stage, message: error.message };
  console.error(stage, error.message);
  process.exitCode = 1;
  if (page && !page.isClosed()) await shot("stopped").catch(() => {});
} finally {
  if (workspaceId) await write("requests.json", evidence());
  if (context) {
    const video = page?.video();
    await context.close();
    if (video) report.video = await video.path().then(path => path.split("/").at(-1));
  }
  if (browser) await browser.close();
  if (server) await closed(server);
  report.finishedAt = new Date().toISOString();
  await write("journey.json", report);
  console.log("Evidence saved to", output);
}
