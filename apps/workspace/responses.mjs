import { isDeepStrictEqual } from "node:util";
import schema from "../genui-lab/generation/v2/schema.json" with { type: "json" };
import { ProviderError, readJSON, remoteFailure } from "./provider-errors.mjs";
import { resource } from "./siwc.mjs";

const headers = (credential) => ({
  Authorization: "Bearer " + credential,
  "Content-Type": "application/json",
});
export async function discover(fetcher, credential, provider, signal) {
  const timeout = AbortSignal.timeout(20_000);
  const body = await readJSON(
    await fetcher(resource + "/models", {
      headers: headers(credential),
      redirect: "error",
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    }),
  );
  const models =
    provider === "chatgpt"
      ? body.models?.filter((m) => m.visibility === "list").map((m) => ({ id: m.slug, name: m.display_name }))
      : body.data?.map((m) => ({ id: m.id, name: m.id }));
  const visible = models?.filter(
    (m) =>
      typeof m.id === "string" &&
      /^[\w.:-]{1,200}$/.test(m.id) &&
      typeof m.name === "string" &&
      m.name &&
      m.name.length <= 200,
  );
  if (!visible?.length) throw new ProviderError("ineligible");
  return visible;
}

export function configuration(provider, registration, model) {
  return {
    provider,
    registration,
    model,
    protocol: "responses-2b1",
    stream: true,
    store: false,
    ...(provider === "api" && { max_output_tokens: 2048 }),
  };
}

// A preview is only the leading prose string. Never return a JSON fragment,
// a source field or any model-provided markup to a renderer.
function preview(raw) {
  const match =
    /^\s*\{\s*"version"\s*:\s*"2b1"\s*,\s*"blocks"\s*:\s*\[\s*\{\s*"type"\s*:\s*"text"\s*,\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(
      raw,
    );
  if (!match) return;
  try {
    return JSON.parse('"' + match[1] + '"');
  } catch {
    /* unfinished escape */
  }
}

async function* events(body) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "",
    size = 0;
  for await (const bytes of body) {
    if ((size += bytes.byteLength) > 4_000_000) throw new ProviderError("incomplete");
    buffer += decoder.decode(bytes, { stream: true });
    for (;;) {
      const boundary = /\r?\n\r?\n/.exec(buffer);
      if (!boundary) break;
      const lines = buffer.slice(0, boundary.index).split(/\r?\n/);
      buffer = buffer.slice(boundary.index + boundary[0].length);
      const data = lines
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (data === "[DONE]") return;
      if (data) yield JSON.parse(data);
    }
  }
}

function completed(response) {
  if (response?.status !== "completed" || response.error || !Array.isArray(response.output))
    throw new ProviderError("incomplete");
  const messages = response.output.filter((item) => item.type === "message");
  const parts = messages.flatMap((m) => m.content);
  if (parts.some((p) => p?.type === "refusal")) throw new ProviderError("refused");
  if (
    messages.length !== 1 ||
    (messages[0].status && messages[0].status !== "completed") ||
    parts.length !== 1 ||
    parts[0]?.type !== "output_text" ||
    typeof parts[0].text !== "string" ||
    !parts[0].text ||
    Buffer.byteLength(parts[0].text) > 64000
  )
    throw new ProviderError("incomplete");
  const usage = {};
  for (const key of ["input_tokens", "output_tokens", "total_tokens"]) {
    const count = response.usage?.[key];
    if (Number.isSafeInteger(count) && count >= 0) usage[key] = count;
  }
  return { raw: parts[0].text, status: "completed", usage };
}

export async function respond(fetcher, credential, config, messages, progress, signal) {
  const start = performance.now();
  const timeout = AbortSignal.timeout(150_000);
  const response = await fetcher(resource + "/responses", {
    method: "POST",
    redirect: "error",
    headers: headers(credential),
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    body: JSON.stringify({
      model: config.model,
      instructions: messages[0].content,
      input: messages.slice(1),
      store: false,
      stream: true,
      ...(config.provider === "api" && { max_output_tokens: config.max_output_tokens }),
      text: { format: { type: "json_schema", name: "restricted_blocks_v2", strict: true, schema } },
    }),
  });
  if (!response.ok) await readJSON(response);
  let partial = "";
  try {
    for await (const event of events(response.body)) {
      switch (event.type) {
        case "response.output_text.delta": {
          if (typeof event.delta !== "string") throw new ProviderError("interrupted");
          partial += event.delta;
          if (partial.length > 64000) throw new ProviderError("incomplete");
          const text = preview(partial);
          if (text) progress?.(text);
          break;
        }
        case "response.failed":
          throw remoteFailure(response, event.response);
        case "error":
          throw remoteFailure(response, event);
        case "response.incomplete":
          throw new ProviderError("incomplete");
        case "response.completed":
          return { ...completed(event.response), latencyMs: Math.round(performance.now() - start) };
      }
    }
  } catch (e) {
    if (e instanceof ProviderError) throw e;
  }
  throw new ProviderError("interrupted");
}

// Explicit, metered compatibility check. It uses the production schema and
// request flags but no workspace messages, saved references or personal data.
export async function verifyModel(fetcher, credential, config, signal) {
  const expected = { version: "2b1", blocks: [{ type: "text", text: "Ready" }] };
  const result = await respond(
    fetcher,
    credential,
    config,
    [
      { role: "system", content: "Return the requested JSON object exactly." },
      { role: "user", content: JSON.stringify(expected) },
    ],
    null,
    signal,
  );
  let value;
  try {
    value = JSON.parse(result.raw);
  } catch {
    /* unsupported format */
  }
  if (!isDeepStrictEqual(value, expected)) throw new ProviderError("unsupported");
  return result.usage;
}
