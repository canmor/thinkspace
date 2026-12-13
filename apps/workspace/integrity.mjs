import { history } from "./domain.mjs";
import { segmentMessages, targetExists, targetKey } from "./topics.mjs";
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const string = (v) => typeof v === "string" && v.length > 0;
const state = (v) => object(v) && Object.values(v).every(Number.isSafeInteger);
const check = (ok, field) => {
  if (!ok) throw Error("Invalid workspace: " + field);
};
export function compatibility(a) {
  check(
    a.protocol === "oui@1.2.0" &&
      a.catalog === "1.1" &&
      (a.policy ?? "1.5.0") === "1.5.0",
    "unsupported artifact protocol, catalog or policy",
  );
}
export function validateWorkspace(w, id = w?.id) {
  check(
    [1, 2].includes(w?.schema) && string(id) && w.id === id && string(w.name),
    "identity or schema",
  );
  check(
    Array.isArray(w.conversations) &&
      w.conversations.length &&
      Array.isArray(w.artifacts) &&
      Array.isArray(w.generations) &&
      (w.schema === 1 ? object(w.positions) : object(w.placements)),
    "collections",
  );
  const ids = new Set();
  function unique(item) {
    check(
      string(item?.id) && !ids.has(item.id),
      "duplicate or missing identity",
    );
    ids.add(item.id);
  }
  for (const g of w.generations) {
    unique(g);
    check(
      Array.isArray(g.messages) && g.messages.every((m) => string(m.content)),
      "generation messages",
    );
  }
  for (const c of w.conversations) {
    unique(c);
    check(
      string(c.title) &&
        Array.isArray(c.messages) &&
        Array.isArray(c.references),
      "conversation",
    );
    for (const m of c.messages) {
      unique(m);
      check(
        m.conversation === c.id &&
          ["assistant", "user"].includes(m.role) &&
          string(m.content),
        "message",
      );
      if (m.role === "assistant") {
        let envelope;
        try {
          envelope = JSON.parse(m.content);
        } catch {
          throw Error("Invalid workspace: assistant envelope");
        }
        check(
          envelope?.version === "2b1" &&
            Array.isArray(envelope.blocks) &&
            envelope.blocks.length > 0 &&
            envelope.blocks.length <= 8 &&
            envelope.blocks.every((b) =>
              b?.type === "text"
                ? string(b.text)
                : b?.type === "ui" &&
                  string(b.source) &&
                  Array.isArray(b.state) &&
                  b.state.every(
                    (s) => string(s.name) && Number.isSafeInteger(s.value),
                  ),
            ),
          "assistant envelope",
        );
        const views = envelope.blocks.filter((b) => b.type === "ui");
        check(
          views.length === (m.artifact ? 1 : 0) &&
            (!m.artifact ||
              w.artifacts.some(
                (a) => a.id === m.artifact && a.origin?.message === m.id,
              )),
          "message artifact",
        );
      }
    }
  }
  const nodes = [...w.conversations, ...w.artifacts];
  for (const a of w.artifacts) {
    unique(a);
    compatibility(a);
    check(
      string(a.title) &&
        typeof a.promoted === "boolean" &&
        Array.isArray(a.versions) &&
        a.revision === a.versions.length + 1,
      "artifact revision",
    );
    const m = w.conversations
      .find((c) => c.id === a.origin?.conversation)
      ?.messages.find((m) => m.id === a.origin.message);
    check(
      m?.artifact === a.id &&
        m.role === "assistant" &&
        JSON.parse(m.content).blocks[a.origin.block]?.type === "ui",
      "artifact origin",
    );
    for (const [i, v] of [...a.versions, a].entries())
      check(
        v.revision === i + 1 &&
          string(v.source) &&
          state(v.state) &&
          Array.isArray(v.projection) &&
          w.generations.some((g) => g.id === v.generation),
        "revision content or generation",
      );
  }
  for (const c of w.conversations) {
    history(w, c);
    for (const r of c.references) {
      unique(r);
      validateReference(w, r);
    }
  }
  if (w.schema === 2) {
    validateCanvas(w, unique);
    return;
  }
  for (const [key, p] of Object.entries(w.positions))
    check(
      nodes.some((n) => n.id === key) &&
        Number.isFinite(p?.x) &&
        Number.isFinite(p.y),
      "graph position",
    );
}

function validateReference(w, r) {
  check(Array.isArray(r.values), "snapshot values");
  if (r.representation === "artifact") {
    const a = w.artifacts.find((a) => a.id === r.source),
      v = r.values[0];
    check(
      a?.promoted &&
        r.values.length === 1 &&
        Number.isInteger(v?.revision) &&
        v.revision >= 1 &&
        v.revision <= a.revision &&
        state(v.state) &&
        Array.isArray(v.projection) &&
        v.protocol === a.protocol,
      "artifact snapshot",
    );
    compatibility({ ...a, ...v });
  } else {
    const source = w.conversations.find((n) => n.id === r.source);
    check(
      source && ["conversation", "message"].includes(r.representation),
      "reference source",
    );
    const messages = history(w, source);
    check(
      r.representation !== "message" || r.values.length === 1,
      "message snapshot",
    );
    check(
      r.values.every((m, i) => {
        const original =
          r.representation === "conversation"
            ? messages[i]
            : messages.find((o) => o.id === m.id);
        return (
          original &&
          original.id === m.id &&
          original.content === m.content &&
          original.role === m.role &&
          original.conversation === m.conversation
        );
      }),
      "historical snapshot",
    );
  }
}

function validExecution({ model, configuration: config }) {
  if (config?.protocol === "responses-2b1") {
    const fields = ["model", "provider", "protocol", "registration", "stream", "store"];
    if (config.provider === "api") fields.push("max_output_tokens");
    return config.model === model && ["api", "chatgpt"].includes(config.provider) &&
      /^[0-9a-f-]{36}$/.test(config.registration) && config.stream === true && config.store === false &&
      (config.provider !== "api" || config.max_output_tokens === 2048) &&
      Object.keys(config).every(field => fields.includes(field));
  }
  return config?.arm?.model === model && Number.isSafeInteger(config.arm.tokens) &&
    Number.isSafeInteger(config.seed);
}

function validateCanvas(w, unique) {
  check(Array.isArray(w.segments) && object(w.drafts) && Array.isArray(w.requests), "canvas collections");
  if (w.fork !== null) {
    unique(w.fork);
    const c = w.conversations.find(c => c.id === w.fork.conversationId);
    check(c && history(w, c).some(m => m.id === w.fork.anchor && m.role === "assistant"), "fork anchor");
  }
  for (const segment of w.segments) {
    const c = w.conversations.find(c => c.id === segment.conversationId);
    check(c, "segment owner");
    if (segment.id !== c.id) unique(segment);
    const messages = segmentMessages(w, segment);
    for (const anchor of [segment.startAfterMessageId, segment.endAtMessageId])
      check(anchor === null || c.messages.some(m => m.id === anchor && m.role === "assistant"), "segment anchor");
    check(segment.endAtMessageId === null
      ? segment.id === c.id && segment.appendTargetId === c.id
      : segment.id !== c.id && segment.appendTargetId === null && messages.length > 0,
    "segment role");
  }
  for (const c of w.conversations) {
    const segments = w.segments.filter(s => s.conversationId === c.id);
    check(segments.length && segments.at(-1).endAtMessageId === null &&
      segments.every((s, i) => s.startAfterMessageId === (i ? segments[i - 1].endAtMessageId : null) &&
        (s.endAtMessageId !== null || i === segments.length - 1)) &&
      segments.flatMap(s => segmentMessages(w, s)).every((m, i) => m === c.messages[i]) &&
      segments.reduce((total, s) => total + segmentMessages(w, s).length, 0) === c.messages.length,
    "segment coverage or order");
    if (c.parent)
      check(w.segments.some(s => s.endAtMessageId === c.parent.message), "branch segment boundary");
  }
  const placed = [...w.segments, ...w.artifacts, ...(w.fork ? [w.fork] : [])];
  check(Object.keys(w.placements).length === placed.length && placed.every(({ id }) => {
    const p = w.placements[id]?.position;
    return Number.isFinite(p?.x) && Number.isFinite(p.y);
  }), "canvas placement");
  for (const [key, draft] of Object.entries(w.drafts)) {
    check(targetExists(w, draft?.target) && key === targetKey(draft.target) &&
      string(draft.revision) && typeof draft.text === "string" && Array.isArray(draft.attachments),
    "draft target or revision");
    for (const ref of draft.attachments) {
      unique(ref);
      validateReference(w, ref);
    }
  }
  const keys = new Set();
  const inFlight = ["accepted", "running"];
  check(w.requests.filter(r => inFlight.includes(r.status)).length <= 1, "workspace execution concurrency");
  for (const r of w.requests) {
    unique(r);
    check(string(r.submissionKey) && !keys.has(r.submissionKey) && string(r.draftRevision) &&
      string(r.prompt) && Array.isArray(r.attachments) && object(r.originalTarget) &&
      targetExists(w, r.target) && r.target.kind !== "fork" &&
      ["accepted", "running", "succeeded", "failed", "interrupted", "conflict"].includes(r.status) &&
      Array.isArray(r.attempts) && Array.isArray(r.input?.messages) &&
      r.input.context?.version === 2 && string(r.input.model) &&
      validExecution(r.input),
    "request input or execution");
    keys.add(r.submissionKey);
    const c = w.conversations.find(c => c.id === r.conversation);
    check(c && (r.target.kind === "conversation" ?
      c.id === r.target.id && c.messages.some(m => m.id === r.userMessage && m.role === "user" && m.content === r.prompt) :
      w.artifacts.find(a => a.id === r.target.id)?.origin.conversation === c.id && object(r.refinement)),
    "request message or refinement");
    for (const a of r.attempts) {
      unique(a);
      check(["running", "succeeded", "failed", "interrupted", "conflict"].includes(a.status) &&
        (!a.generation || w.generations.some(g => g.id === a.generation)), "attempt");
    }
    check(r.status === "accepted" ? !r.attempts.length :
      r.status === "interrupted" && !r.attempts.length || r.attempts.at(-1)?.status === r.status,
    "request attempt status");
  }
}
