import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { workspace } from "./domain.mjs";
import { prepare } from "./generate.mjs";
import { describeFailure, recoveryText } from "../genui-lab/workspace/recovery.mjs";

test("new acceptance uses the conditional T13 guidance without benchmark input", async () => {
  const w = workspace("Seedlings");
  const instruction = "Build an interactive tray planner.";
  const input = await prepare(w, w.conversations[0], instruction);
  const measured = JSON.parse(await readFile(new URL(
    "./evidence/recovery/review/text/T13-1701-conditional.json", import.meta.url)));
  assert.deepEqual(input.messages[0], measured.messages[0]);
  assert.doesNotMatch(input.messages[0].content, /B03|Tauri|Electron|Native Hybrid/);
  assert.equal(input.messages.at(-1).content, instruction);
  assert.deepEqual(input.configuration, {arm:measured.arm,seed:measured.seed});
});

test("diagnostics distinguish stages and editable suggestions keep requirements", () => {
  for (const [category, diagnostic, generation, title] of [
    ["provider", "HTTP 503", {}, "Provider request failed"],
    ["provider", "", {status:"truncated"}, "Output cut short"],
    [undefined, "Incomplete output: length", {}, "Output cut short"],
    ["envelope", "parse error", {raw:"{"}, "Unreadable response"],
    [undefined, "Static expansion budget", {raw:"candidate"}, "Calculation too complex"],
    ["admission", "Statement budget", {raw:"candidate"}, "Artifact rejected"],
    ["evaluation", "Division by zero", {raw:"candidate"}, "Preview failed"],
    ["revision", "Ambiguous control migration", {raw:"candidate"}, "Incompatible revision"],
  ]) {
    const request = {prompt:"Retain all fees and show two decimals.",status:"failed",attempts:[{category,diagnostic}]};
    const original = structuredClone(request);
    assert.equal(describeFailure(request,generation)[0],title);
    const text = recoveryText(request,generation);
    assert.ok(text.startsWith(original.prompt));
    if (generation.status === "truncated" || diagnostic === "Static expansion budget")
      assert.match(text, /requested format/);
    assert.deepEqual(request,original);
  }
});

test("R7-01: truncation and malformed envelopes preserve text-only intent", () => {
  const prompt = "What is a gutter? Answer in one sentence.";
  for (const generation of [{status:"truncated"}, {raw:'{"version":"2b1"'}]) {
    const revised = recoveryText({prompt, attempts:[{category:"envelope"}]}, generation);
    assert.ok(revised.startsWith(prompt + "\n\n"));
    assert.match(revised, /requested format/);
    assert.doesNotMatch(revised, /interface|control|calculation|display|\bui\b/i);
  }
});

test("R7-01: refinement advice respects the original instruction and explains conflicts separately", () => {
  const request = {prompt:'Change the label to "Price".', refinement:{}, attempts:[
    {category:"revision", diagnostic:"Ambiguous control migration: price"},
  ]};
  const generation = {raw:"candidate"};
  assert.equal(recoveryText(request,generation),request.prompt);
  assert.match(describeFailure(request,generation)[1], /Review conflicting instructions/);
  request.attempts.push({category:"admission",diagnostic:"Static expansion budget"});
  assert.match(recoveryText(request,generation), /simple calculations/);
  assert.doesNotMatch(recoveryText({...request,refinement:null},generation), /calculations/);
});

test("T13 matched restraint receipts contain only a single sentence and identical paired inputs", async () => {
  for (const seed of [1701,1702]) {
    const [prior,adopted] = await Promise.all(["compact","conditional"].map(async strategy =>
      JSON.parse(await readFile(new URL(
        `./evidence/recovery/review/text/T13-${seed}-${strategy}.json`,import.meta.url)))));
    assert.deepEqual(prior.messages.slice(1),adopted.messages.slice(1));
    assert.deepEqual(prior.arm,adopted.arm);
    for (const row of [prior,adopted]) {
      assert.equal(row.seed,seed);
      const {version,blocks} = JSON.parse(row.response.raw);
      assert.equal(version,"2b1");
      assert.equal(blocks.length,1);
      assert.equal(blocks[0].type,"text");
      assert.match(blocks[0].text,/^[^.!?]+\.$/);
      assert.match(blocks[0].text,/binding|spine/i);
    }
  }
});

test("missing credentials give server-side setup guidance without asking for a browser secret", () => {
  const [title, guidance] = describeFailure({
    status: "failed", attempts: [{ diagnostic: "Set OPENAI_API_KEY in the local backend environment" }],
  }, { status: "retryable-error" });
  assert.equal(title, "Provider key missing");
  assert.match(guidance, /OPENAI_API_KEY.*server environment/);
});
