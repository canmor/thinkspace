import { conversation, snapshot } from "./domain.mjs";
import { addTopic, segmentPath, targetKey } from "./topics.mjs";
import { matchesBaseline } from "./artifact.mjs";

// Resolve only the explicitly selected cards. An endpoint, not the owner
// alone, distinguishes two segments of the same conversation.
export async function reviewSources(w, ids, evaluate) {
  if (ids.length < 2 || new Set(ids).size !== ids.length)
    throw Error("Choose at least two different sources.");
  const attachments = [];
  for (const id of ids) {
    const segment = w.segments.find((s) => s.id === id);
    if (segment) {
      const path = segmentPath(w, segment);
      if (!path.length) throw Error("An empty Topic has no messages to capture.");
      attachments.push(snapshot(segment.conversationId, "conversation", path));
    } else {
      const art = w.artifacts.find((a) => a.promoted && a.id === id);
      if (!art) throw Error("Source unavailable. Select the sources again.");
      attachments.push(snapshot(id, "artifact", [await evaluate(art)]));
    }
  }
  return {
    workspace: w.id,
    ids: [...ids],
    attachments,
    destination: crypto.randomUUID(),
    draftRevision: crypto.randomUUID(),
  };
}

// Called on the write queue's private copy before a single conditional save.
export function createDiscussion(w, review, title) {
  const { ids, attachments } = review;
  if (
    review.workspace !== w.id ||
    !title.trim() ||
    ids.length < 2 ||
    ids.length !== attachments.length ||
    new Set(ids).size !== ids.length
  )
    throw Error("Check the destination and sources.");
  for (const [i, id] of ids.entries()) {
    const ref = attachments[i];
    const segment = w.segments.find((s) => s.id === id);
    const art = w.artifacts.find((a) => a.promoted && a.id === id);
    const fixed = ref.values[0];
    if (
      segment &&
      fixed &&
      ref.representation === "conversation" &&
      segment.conversationId === ref.source &&
      JSON.stringify(segmentPath(w, segment)) === JSON.stringify(ref.values)
    )
      continue;
    if (
      art &&
      ref.representation === "artifact" &&
      id === ref.source &&
      art.source === fixed?.source &&
      matchesBaseline(art, fixed)
    )
      continue;
    throw Error("A selected source changed. Cancel and review the sources again.");
  }
  if (w.conversations.some((c) => c.id === review.destination))
    throw Error("Discussion already exists. Reopen the saved draft.");
  const node = { ...conversation(title.trim()), id: review.destination };
  const target = { kind: "conversation", id: node.id };
  w.conversations.push(node);
  addTopic(w, node, ids[0]);
  w.drafts[targetKey(target)] = {
    target,
    revision: review.draftRevision,
    text: "",
    attachments: structuredClone(attachments),
  };
  return target;
}
