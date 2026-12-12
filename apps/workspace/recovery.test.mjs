import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { workspace } from "./domain.mjs";
import { prepare } from "./generate.mjs";
import { describeFailure, recoveryText } from "../genui-lab/workspace/recovery.mjs";

test("new acceptance uses the measured system guidance without benchmark input", async () => {
  const w = workspace("Seedlings");
  const instruction = "Build an interactive tray planner.";
  const input = await prepare(w, w.conversations[0], instruction);
  const measured = JSON.parse(await readFile(new URL(
    "./evidence/recovery/raw/T11-1701-compact.json", import.meta.url)));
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
      assert.match(text, /compact/);
    assert.deepEqual(request,original);
  }
});
