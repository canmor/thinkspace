import { isDeepStrictEqual as equal } from "node:util";
import { matchesBaseline } from "./artifact.mjs";
import { append, history } from "./domain.mjs";
import { checkPublication } from "./submission.mjs";
import { execute, prepare } from "./generate.mjs";
import { forkTopic, place, targetExists, targetKey, upgrade } from "./topics.mjs";

export const pending = status => status === "accepted" || status === "running";

export function requestOperations(store, provider) {
  const generate = typeof provider === "function" ? provider : provider.generate;
  // The persisted attempt owns the slot. This map retains its single provider
  // promise and result across transport and publication retries in this process.
  const results = new Map();
  function read(id) {
    const record = store.read(id);
    return record.value.schema === 2 ? record : save(record, upgrade(record.value));
  }
  function save(record, value = record.value) {
    return { value, revision: store.save(value, record.revision) };
  }
  function find(w, id) {
    const request = w.requests.find(r => r.id === id);
    if (!request) throw Error("Request unavailable");
    return request;
  }
  function recover() {
    for (const { id } of store.list()) {
      let record;
      try {
        record = store.read(id);
      } catch {
        // Preserve unreadable rows for inspection. Opening one reports the error.
        continue;
      }
      for (const r of record.value.requests || []) {
        if (!pending(r.status)) continue;
        r.status = "interrupted";
        const attempt = r.attempts.at(-1);
        if (attempt) {
          attempt.status = r.status;
          attempt.diagnostic = "Workspace server restarted before the result was saved";
        }
        save(record);
      }
    }
  }
  async function accept({ id, submissionKey, draft, context, baseline, selection }) {
    const record = read(id), w = record.value;
    const { target, text, revision, attachments } = draft;
    if (typeof submissionKey !== "string" || !submissionKey)
      throw Error("Missing submission key");
    const previous = w.requests.find(r => r.submissionKey === submissionKey);
    if (previous) {
      if (!equal([target, text, revision, attachments], [
        previous.originalTarget, previous.prompt, previous.draftRevision, previous.attachments,
      ])) throw Error("Submission key already belongs to different input");
      return { record, request: previous };
    }
    if (w.requests.some(r => pending(r.status)))
      throw Error("A request is already in progress in this workspace");
    if (!targetExists(w, target) || !equal(w.drafts[targetKey(target)], draft))
      throw Error("The saved draft changed. Check its text and materials before sending.");

    const a = target.kind === "refine" && w.artifacts.find(a => a.id === target.id);
    if (baseline && (!a || !matchesBaseline(a, baseline) || a.source !== baseline.source))
      throw Error("Refinement preview changed. Review the current artifact before sending.");
    const fork = target.kind === "fork";
    const c = fork ? forkTopic(w, w.fork) : w.conversations.find(
      c => c.id === (a ? a.origin.conversation : target.id),
    );
    const refinement = a ? { id: a.id, revision: a.revision, source: a.source, state: a.state } : null;
    // A preview of a prospective branch uses its draft ID until acceptance.
    if (fork && context) {
      const first = context.included[0];
      if (first?.representation !== "history" || first.source !== target.id || first.snapshot !== target.id)
        throw Error("Fork preview changed");
      context = { ...context, included: [
        { ...first, source: c.id, snapshot: c.id }, ...context.included.slice(1),
      ] };
    }
    const input = await prepare(w, c, text, { refinement, context }, attachments,
      provider.snapshot && (() => provider.snapshot(selection)));
    const historyBoundary = history(w, c).at(-1)?.id ?? null;
    const userMessage = a ? null : append(c, "user", text).id;
    const request = {
      id: crypto.randomUUID(), submissionKey, draftRevision: revision,
      originalTarget: target, target: fork ? { kind: "conversation", id: c.id } : target,
      prompt: text, attachments, input, historyBoundary, userMessage, refinement,
      conversation: c.id, status: "accepted", attempts: [],
    };
    delete w.drafts[targetKey(target)];
    if (fork) w.fork = null;
    w.requests.push(request);
    return { record: save(record), request };
  }
  function run({ id, requestId, retry = false, previousAttemptId = null }) {
    let record = read(id);
    const w = record.value, request = find(w, requestId);
    let attempt = request.attempts.at(-1);
    if (request.status === "running" && results.has(attempt?.id)) {
      return { record, attemptId: attempt.id };
    }
    if (request.status !== "accepted") {
      if (!retry || !["failed", "interrupted"].includes(request.status) ||
          (attempt?.id ?? null) !== previousAttemptId)
        return { record };
    }
    if (w.requests.some(r => r.id !== request.id && pending(r.status)))
      throw Error("A request is already in progress in this workspace");
    if (request.refinement && !matchesBaseline(w.artifacts.find(a => a.id === request.target.id), request.refinement)) {
      const conflict = "Artifact revision or values changed. No provider call made. Create a revised request.";
      // Reject stale retries without rewriting the existing failure. An accepted
      // first start must also release its pending slot if a slider moved.
      if (request.status === "accepted") {
        request.status = "conflict";
        request.attempts.push({ id: crypto.randomUUID(), status: "conflict", diagnostic: conflict });
        record = save(record);
      }
      return { record, conflict };
    }
    attempt = { id: crypto.randomUUID(), status: "running" };
    request.attempts.push(attempt);
    request.status = "running";
    record = save(record);
    const stream = { text: "", listeners: new Set() };
    const result = execute(request.input, generate, text => {
      stream.text = text;
      for (const send of stream.listeners) send(text);
    }).then(generation => ({
      ...generation, instruction: request.prompt, conversation: request.conversation,
      ...(request.refinement ? { artifact: request.target.id, baseRevision: request.refinement.revision } : {}),
    }));
    results.set(attempt.id, { result, stream });
    return { record, attemptId: attempt.id };
  }
  async function result({ id, requestId, attemptId }, progress) {
    const request = find(read(id).value, requestId);
    if (request.status !== "running" || request.attempts.at(-1)?.id !== attemptId)
      return null;
    const pending = results.get(attemptId);
    if (!pending) throw Error("Provider result is unavailable");
    if (!progress) return pending.result;
    if (pending.stream.text) progress(pending.stream.text);
    pending.stream.listeners.add(progress);
    try { return await pending.result; }
    finally { pending.stream.listeners.delete(progress); }
  }
  async function finish({ id, requestId, attemptId, candidate }) {
    const starting = read(id);
    const initial = find(starting.value, requestId);
    if (initial.status !== "running" || initial.attempts.at(-1)?.id !== attemptId)
      return starting;
    const attemptResult = results.get(attemptId);
    const generation = await attemptResult?.result;
    if (generation && initial.input.configuration.protocol && !candidate?.diagnostic) {
      try {
        await checkPublication(initial, generation, candidate);
      } catch {
        candidate = { category: "admission", diagnostic: "Completed response did not match the admitted result." };
      }
    }
    const record = read(id);
    const w = record.value, request = find(w, requestId), attempt = request.attempts.at(-1);
    if (request.status !== "running" || attempt?.id !== attemptId)
      return record;
    if (!generation) throw Error("Provider result is unavailable");
    const frame = candidate?.frame && {
      source: candidate.frame.source, state: candidate.frame.state, projection: candidate.frame.projection,
    };
    const art = request.refinement && w.artifacts.find(a => a.id === request.target.id);
    let diagnostic = candidate?.diagnostic;
    if (!diagnostic && (!generation.raw || (art && !frame)))
      diagnostic = generation.diagnostic || "Missing admitted candidate";
    let status = diagnostic ? "failed" : "succeeded";
    if (request.refinement && !matchesBaseline(art, request.refinement)) {
      status = "conflict";
      diagnostic = "Artifact changed while refinement was running. Submit a new refinement from its current state.";
    } else if (!diagnostic) {
      if (art) {
        art.versions.push({
          revision: art.revision, source: art.source, state: art.state,
          projection: art.projection, generation: art.generation,
        });
        Object.assign(art, frame, { revision: art.revision + 1, generation: generation.id });
      } else {
        const node = w.conversations.find(c => c.id === request.conversation);
        const message = append(node, "assistant", generation.raw);
        Object.assign(message, { generation: generation.id, replyTo: request.userMessage });
        if (frame) {
          const id = crypto.randomUUID();
          w.artifacts.push({
            ...frame, id, title: "Interactive artifact", revision: 1,
            generation: generation.id, versions: [], protocol: "oui@1.2.0", catalog: "1.1",
            origin: { conversation: node.id, message: message.id, block: candidate.block },
            promoted: false,
          });
          place(w, id);
          message.artifact = id;
        }
      }
    }
    if (diagnostic) {
      attempt.diagnostic = diagnostic;
      if (candidate?.category) attempt.category = candidate.category;
    }
    w.generations.push(diagnostic ? { ...generation, failure: diagnostic } : generation);
    Object.assign(attempt, { status, generation: generation.id });
    request.status = status;
    const latest = save(record);
    results.delete(attemptId);
    return latest;
  }
  return { read, recover, accept, run, result, finish };
}
