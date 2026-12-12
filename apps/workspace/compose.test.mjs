import assert from "node:assert/strict";
import test from "node:test";
import { append, compile, conversation, workspace } from "./domain.mjs";
import { addTopic, forkTopic, place, targetKey, upgrade } from "./topics.mjs";
import { createDiscussion, reviewSources } from "./compose.mjs";

function fixture() {
  const w = upgrade(workspace("Research"));
  const a = w.conversations[0],
    b = conversation("Alternative");
  w.conversations.push(b);
  addTopic(w, b);
  append(a, "user", "A");
  append(b, "user", "B");
  return { w, a, b };
}

test("empty, duplicate, absent and failed captures leave all sources untouched", async () => {
  const { w, a, b } = fixture();
  const empty = conversation("Empty");
  w.conversations.push(empty);
  addTopic(w, empty);
  w.artifacts.push({ id: "art", promoted: true });
  const before = structuredClone(w);
  for (const ids of [[], [a.id], [a.id, a.id], [a.id, empty.id], [b.id, "unknown"]])
    await assert.rejects(reviewSources(w, ids), /different sources|empty Topic|unavailable/);
  await assert.rejects(
    reviewSources(w, [a.id, "art"], async () => {
      throw Error("Admission failed");
    }),
    /Admission failed/,
  );
  assert.deepEqual(w, before);
});

test("review rejects a changed path or changed values before allocating anything", async () => {
  const { w, a, b } = fixture();
  const art = { id: "art", promoted: true, source: "source", revision: 1, state: { weight: 40 } };
  w.artifacts.push(art);
  const review = await reviewSources(w, [a.id, b.id, art.id], async (a) => a);
  function rejected() {
    const before = structuredClone(w);
    assert.throws(() => createDiscussion(w, review, "Comparison"), /source changed/);
    assert.deepEqual(w, before);
  }
  art.state.weight = 80;
  rejected();
  art.state.weight = 40;
  append(b, "user", "later");
  rejected();
});

test("two selected segments keep their own endpoints and the compiler deduplicates only at send", async () => {
  const { w, a, b } = fixture();
  const answer = append(a, "assistant", "First");
  append(a, "user", "Later");
  const fork = { id: crypto.randomUUID(), conversationId: a.id, anchor: answer.id };
  place(w, fork.id);
  forkTopic(w, fork);
  const shared = w.segments.find((s) => s.endAtMessageId === answer.id);
  const review = await reviewSources(w, [shared.id, a.id, b.id]);
  const original = structuredClone(w.conversations);
  const target = createDiscussion(w, review, "Independent");
  const dest = w.conversations.at(-1);
  const refs = w.drafts[targetKey(target)].attachments;
  assert.deepEqual(
    refs.map((r) => r.values),
    [a.messages.slice(0, 2), a.messages, b.messages],
  );
  assert.equal(dest.parent, null);
  assert.deepEqual(w.conversations.slice(0, -1), original);
  append(a, "user", "After confirmation");
  const envelope = compile(w, dest, 64000, refs);
  assert.deepEqual(
    envelope.included.slice(1).map((e) => e.values),
    [a.messages.slice(0, 2), [a.messages[2]], b.messages],
  );
  assert.equal(envelope.excluded.length, 2);
});
