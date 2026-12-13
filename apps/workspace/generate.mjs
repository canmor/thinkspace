import { conditional } from "../genui-lab/workspace/compact.mjs";
import { prompt } from "../genui-lab/generation/v2/plan.mjs";
import { compile } from "./domain.mjs";

import { submissionInstruction } from "./submission.mjs";
const arm = {
  wire: "structured",
  tokens: 2048,
  examples: true,
  ground: true,
};
export async function generate(
  w,
  conversation,
  instruction,
  provider,
  handoff,
) {
  return execute(await prepare(w, conversation, instruction, handoff), provider);
}

export async function prepare(w, conversation, instruction, handoff, attachments, selection) {
  if (
    typeof instruction !== "string" ||
    !instruction.trim() ||
    Buffer.byteLength(instruction) > 16000
  )
    throw Error("Enter a request within 16000 bytes");
  const context = compile(w, conversation, 64000, attachments);
  const system = prompt(arm, "oui")[0];
  system.content += "\n" + conditional;
  const content = await submissionInstruction(
    w,
    conversation,
    context,
    instruction,
    handoff,
  );
  if (Buffer.byteLength(content) > 16000)
    throw Error("Refinement exceeds instruction budget");
  const messages = [
    system,
    { role: "user", content: JSON.stringify({ context }) },
    { role: "user", content },
  ];
  // Keep the measured lab input for injected fixtures and archived experiments.
  const configuration = selection?.() ?? { arm: { model: "gpt-6.2-sol", ...arm }, seed: 1701 };
  return {
    model: configuration.model ?? configuration.arm.model,
    configuration,
    context,
    messages,
  };
}

export async function execute(input, provider, progress) {
  let result;
  try {
    result = await provider(structuredClone(input.messages), structuredClone(input.configuration), progress);
  } catch (error) {
    result = { status: "retryable-error", diagnostic: error?.message || String(error) };
  }
  return {
    ...result,
    id: crypto.randomUUID(),
    model: input.model,
    context: input.context,
    messages: input.messages,
  };
}
