import { branch, history } from "./domain.mjs";

export function targetKey(target) {
  return target.kind + ":" + target.id;
}

export function targetExists(w, target) {
  if (!target) return false;
  switch (target.kind) {
    case "conversation": return w.conversations.some(c => c.id === target.id);
    case "refine": return w.artifacts.some(a => a.id === target.id && a.promoted);
    case "fork": return w.fork?.id === target.id;
    default: return false;
  }
}

export function place(w, id, near, side = 1) {
  const anchor = w.placements[near]?.position;

  const occupied = Object.entries(w.placements)
    .filter(([key]) => key !== id)
    .map(([, placement]) => placement.position);
  if (anchor) {
    for (const offset of [side, -side, side * 2, -side * 2]) {
      const position = { x: anchor.x + offset * 455, y: anchor.y };
      if (!occupiedAt(position)) {
        w.placements[id] = { position };
        return;
      }
    }
    const position = { x: anchor.x + side * 455, y: anchor.y };
    while (occupiedAt(position)) position.y += 610;
    w.placements[id] = { position };
    return;
  }
  // Grow the free grid two columns and a row at a time. Reuse gaps left by
  // manual moves without changing the placement of any existing object.
  for (let row = 0; ; row++) {
    for (let y = 0; y <= row; y++) {
      for (let x = y === row ? 0 : 2 * row; x < 2 * row + 2; x++) {
        const position = { x: x * 455, y: y * 610 };
        if (!occupiedAt(position)) {
          w.placements[id] = { position };
          return;
        }
      }
    }
  }

  function occupiedAt(position) {
    return occupied.some(p => Math.abs(p.x - position.x) < 425 && Math.abs(p.y - position.y) < 580);
  }
}

export function addTopic(w, node, near) {
  w.segments.push({
    id: node.id, conversationId: node.id, startAfterMessageId: null,
    endAtMessageId: null, appendTargetId: node.id,
  });
  place(w, node.id, near);
}

export function segmentMessages(w, segment) {
  const messages = w.conversations.find(c => c.id === segment.conversationId).messages;
  const after = segment.startAfterMessageId;
  const end = segment.endAtMessageId;
  return messages.slice(
    after ? messages.findIndex(m => m.id === after) + 1 : 0,
    end ? messages.findIndex(m => m.id === end) + 1 : undefined,
  );
}

// A Topic path includes inherited history and every earlier segment of its
// owner, up to and including this segment's closing answer.
export function segmentPath(w, segment) {
  const owner = w.conversations.find(c => c.id === segment.conversationId);
  const path = history(w, owner);
  if (!segment.endAtMessageId) return path;
  const end = path.findIndex(m => m.id === segment.endAtMessageId && m.conversation === owner.id);
  if (end < 0) throw Error("Missing Topic endpoint");
  return path.slice(0, end + 1);
}

export function segmentAt(w, message) {
  return w.segments.find(s => segmentMessages(w, s).some(m => m.id === message));
}

function cut(w, anchor, preservePosition = false) {
  const segment = segmentAt(w, anchor);
  if (!segment) throw Error("Missing branch anchor");
  if (segment.endAtMessageId === anchor) return segment;
  const shared = {
    ...segment, id: crypto.randomUUID(), endAtMessageId: anchor, appendTargetId: null,
  };
  segment.startAfterMessageId = anchor;
  w.segments.splice(w.segments.indexOf(segment), 0, shared);
  if (preservePosition) place(w, shared.id, segment.id, -1);
  else {
    w.placements[shared.id] = w.placements[segment.id];
    place(w, segment.id, shared.id);
  }
  return shared;
}

export function forkTopic(w, fork) {
  const parent = w.conversations.find(c => c.id === fork.conversationId);
  const anchor = parent && history(w, parent).find(m => m.id === fork.anchor && m.role === "assistant");
  if (!anchor) throw Error("Missing completed assistant answer");
  const child = branch(w, parent, anchor.id);
  const shared = cut(w, anchor.id);
  addTopic(w, child);
  w.placements[child.id] = w.placements[fork.id];
  delete w.placements[fork.id];
  // The draft can have been moved next to its source before the split.
  if (w.placements[child.id].position.x === w.placements[shared.id].position.x &&
      w.placements[child.id].position.y === w.placements[shared.id].position.y)
    place(w, child.id, shared.id);
  return child;
}

export function upgrade(w) {
  if (w.schema === 2) return w;
  const next = {
    ...w, schema: 2, segments: [], placements: {}, drafts: {}, fork: null, requests: [],
  };
  for (const c of w.conversations) addTopic(next, c);
  for (const a of w.artifacts) place(next, a.id);
  for (const [id, position] of Object.entries(w.positions))
    next.placements[id] = { position };
  for (const c of w.conversations)
    if (c.parent) cut(next, c.parent.message, true);
  delete next.positions;
  return next;
}
