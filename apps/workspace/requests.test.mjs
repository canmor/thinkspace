import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { openStore } from "./store.mjs";
import { requestOperations } from "./requests.mjs";
import { append, history, snapshot, workspace } from "./domain.mjs";
import { place, segmentAt, targetKey, upgrade } from "./topics.mjs";
import { validateWorkspace } from "./integrity.mjs";

const assistant = text => JSON.stringify({ version: "2b1", blocks: [{ type: "text", text }] });

async function fixture(t, provider) {
  const folder = await mkdtemp(join(tmpdir(), "thinkspace-requests-"));
  const path = join(folder, "work.sqlite");
  const store = openStore(path);
  t.after(async () => { store.close(); await rm(folder, { recursive: true, force: true }); });
  return { store, path, ops: requestOperations(store, provider) };
}
function saveDraft(store, id, target, text, attachments = []) {
  const r = store.read(id), w = r.value;
  const draft = { target, revision: crypto.randomUUID(), text, attachments };
  w.drafts[targetKey(target)] = draft;
  store.save(w, r.revision);
  return { id, submissionKey: draft.revision, draft };
}
function fork(store, id, c, anchor) {
  const r = store.read(id);
  r.value.fork = { id: crypto.randomUUID(), conversationId: c.id, anchor };
  place(r.value, r.value.fork.id);
  store.save(r.value, r.revision);
  return saveDraft(store, id, { kind: "fork", id: r.value.fork.id }, "Continue the earlier answer");
}
const command = (id, requestId, attemptId) => ({ id, requestId, attemptId });
const pause = () => Promise.withResolvers();

test("AC-09/10/12/13/14/15/16: fork is atomic, retries reuse input and cuts preserve ownership", async t => {
  const calls = [];
  const { store, path, ops } = await fixture(t, (messages, configuration) => {
    const gate = pause();
    calls.push({ messages, configuration, gate });
    return gate.promise;
  });
  const w = upgrade(workspace("Topic transaction"));
  const c = w.conversations[0], first = append(c, "assistant", assistant("first"));
  append(c, "user", "late question");
  const second = append(c, "assistant", assistant("late answer"));
  store.save(w, 0);
  const intended = fork(store, w.id, c, first.id);
  const db = new DatabaseSync(path);
  t.after(() => db.close());
  const original = store.read(w.id);
  db.exec("CREATE TRIGGER deny_update BEFORE UPDATE ON workspace BEGIN SELECT RAISE(ABORT, 'injected save failure'); END");
  await assert.rejects(ops.accept(intended), /injected save failure/);
  assert.deepEqual(store.read(w.id), original);
  assert.equal(calls.length, 0);
  db.exec("DROP TRIGGER deny_update");

  const concurrent = await Promise.allSettled([ops.accept(intended), ops.accept(intended)]);
  const accepted = concurrent.filter(result => result.status === "fulfilled");
  const rejected = concurrent.filter(result => result.status === "rejected");
  assert.equal(accepted.length, 1);
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].reason.message, /changed/i);
  const { request, record } = accepted[0].value;
  assert.equal(record.value.requests.length, 1);
  assert.equal(record.value.conversations.length, 2);
  assert.equal(record.value.segments.length, 3);
  const corruptions = [
    w => { w.segments[0].endAtMessageId = "unowned"; },
    w => { w.segments[1].startAfterMessageId = null; },
    w => { [w.segments[0], w.segments[1]] = [w.segments[1], w.segments[0]]; },
    w => { delete w.placements[w.segments[0].id]; },
  ];
  for (const corrupt of corruptions) {
    const bad = structuredClone(record.value);
    corrupt(bad);
    assert.throws(() => validateWorkspace(bad), /segment|placement/);
  }
  assert.equal(calls.length, 0);
  const branch = record.value.conversations.at(-1);
  assert.deepEqual(history(record.value, branch).map(m => m.content), [first.content, intended.draft.text]);
  assert.deepEqual(record.value.conversations[0].messages, c.messages);
  assert.equal(request.input.messages.at(-1).content, intended.draft.text);
  assert.deepEqual(request.input.context.included[0].values.map(m => m.id), [first.id]);
  assert.equal((await ops.accept(intended)).request.id, request.id);
  await assert.rejects(ops.accept({ ...intended, draft: { ...intended.draft, text: "mismatch" } }), /different input/);

  const { attemptId } = ops.run({ id: w.id, requestId: request.id });
  assert.equal(ops.run({ id: w.id, requestId: request.id }).attemptId, attemptId);
  calls[0].gate.reject(Error("test provider disconnected"));
  const failed = await ops.result(command(w.id, request.id, attemptId));
  await ops.finish({ ...command(w.id, request.id, attemptId), candidate: { diagnostic: failed.diagnostic } });
  const retry = ops.run({ id: w.id, requestId: request.id, retry: true, previousAttemptId: attemptId });
  assert.notEqual(retry.attemptId, attemptId);
  assert.deepEqual(calls[1].messages, calls[0].messages);
  assert.deepEqual(calls[1].configuration, calls[0].configuration);
  const old = await ops.finish({ ...command(w.id, request.id, attemptId), candidate: {} });
  assert.equal(old.value.requests[0].status, "running");
  calls[1].gate.resolve({ raw: assistant("branch reply") });
  const winning = { ...command(w.id, request.id, retry.attemptId), candidate: { frame: null } };
  const restored = await ops.finish(winning);
  assert.deepEqual(await ops.finish(winning), restored);
  assert.deepEqual(restored.value.conversations.at(-1).messages.map(m => m.role), ["user", "assistant"]);
  assert.equal(restored.value.requests[0].attempts.length, 2);

  let next = await ops.accept(fork(store, w.id, c, first.id));
  assert.equal(next.record.value.segments.filter(s => s.endAtMessageId === first.id).length, 1);
  const stop = r => {
    const run = ops.run({ id: w.id, requestId: r.id });
    calls.at(-1).gate.resolve({ diagnostic: "scheduled failure" });
    return ops.finish({ ...command(w.id, r.id, run.attemptId), candidate: { diagnostic: "scheduled failure" } });
  };
  await stop(next.request);
  next = await ops.accept(fork(store, w.id, c, second.id));
  assert.equal(segmentAt(next.record.value, second.id).startAfterMessageId, first.id);
  await stop(next.request);
  const changed = store.read(w.id).value.conversations.find(item => item.id === branch.id);
  next = await ops.accept(fork(store, w.id, changed, changed.messages.at(-1).id));
  assert.equal(next.record.value.conversations.at(-1).parent.conversation, branch.id);
  assert.deepEqual(next.record.value.conversations[0].messages, c.messages);
});

test("AC-18: acceptance and result write failures recover only durable state", async t => {
  const gate = pause();
  let calls = 0;
  const { store, path, ops } = await fixture(t, () => { calls++; return gate.promise; });
  const w = upgrade(workspace("Recovery"));
  const target = { kind: "conversation", id: w.conversations[0].id };
  store.save(w, 0);
  const draft = saveDraft(store, w.id, target, "Submitted");
  const first = await ops.accept(draft);
  assert.equal(first.record.value.drafts[targetKey(target)], undefined);
  assert.equal((await ops.accept(draft)).request.id, first.request.id);
  const nextDraft = saveDraft(store, w.id, target, "Next draft");
  const { attemptId } = ops.run({ id: w.id, requestId: first.request.id });
  gate.resolve({ raw: assistant("salvageable") });
  const attempt = { ...command(w.id, first.request.id, attemptId), candidate: { frame: null } };
  const db = new DatabaseSync(path);
  t.after(() => db.close());
  db.exec("CREATE TRIGGER deny_update BEFORE UPDATE ON workspace BEGIN SELECT RAISE(ABORT, 'disk error'); END");
  await assert.rejects(ops.finish(attempt), /disk error/);
  assert.equal((await ops.result(attempt)).raw, assistant("salvageable"));
  db.exec("DROP TRIGGER deny_update");
  const opened = openStore(path);
  t.after(() => opened.close());
  const reboot = requestOperations(opened, () => { calls++; throw Error("unexpected invocation"); });
  reboot.recover();
  const recovered = reboot.read(w.id).value;
  assert.equal(recovered.requests[0].status, "interrupted");
  assert.deepEqual(recovered.drafts[targetKey(target)], nextDraft.draft);
  assert.equal(recovered.conversations[0].messages.length, 1);
  assert.equal(calls, 1);
  assert.ok(!(await reboot.result(attempt)));

  const recoverable = upgrade(workspace("Saved on explicit retry"));
  const nextTarget = { kind: "conversation", id: recoverable.conversations[0].id };
  store.save(recoverable, 0);
  const accepted = await ops.accept(saveDraft(store, recoverable.id, nextTarget, "Save this reply"));
  const id = accepted.request.id;
  const resumed = ops.run({ id: recoverable.id, requestId: id });
  const publication = { ...command(recoverable.id, id, resumed.attemptId), candidate: { frame: null } };
  db.exec("CREATE TRIGGER deny_update BEFORE UPDATE ON workspace BEGIN SELECT RAISE(ABORT, 'disk error'); END");
  await assert.rejects(ops.finish(publication), /disk error/);
  db.exec("DROP TRIGGER deny_update");
  assert.equal((await ops.finish(publication)).value.requests[0].status, "succeeded");
  assert.equal(calls, 2);
});

test("AC-19/21: migration preserves old captures and originals, validates new captures and budget", async t => {
  const calls = [];
  const { store, path, ops } = await fixture(t, messages => {
    calls.push(messages);
    return { raw: assistant("Migrated reply " + calls.length) };
  });
  const baseline = JSON.parse(await readFile(new URL("./evidence/acceptance-final/journey.json", import.meta.url))).workspace;
  store.save(baseline, 0);
  const db = new DatabaseSync(path);
  t.after(() => db.close());
  const oldRow = store.read(baseline.id);
  db.exec("CREATE TRIGGER deny_migration BEFORE UPDATE ON workspace BEGIN SELECT RAISE(ABORT, 'injected migration failure'); END");
  assert.throws(() => ops.read(baseline.id), /injected migration failure/);
  assert.deepEqual(store.read(baseline.id), oldRow);
  db.exec("DROP TRIGGER deny_migration");
  const migratedRecord = ops.read(baseline.id);
  const migrated = migratedRecord.value;
  assert.equal(migratedRecord.revision, oldRow.revision + 1);
  assert.deepEqual(ops.read(baseline.id), migratedRecord);
  for (const key of ["conversations", "generations", "artifacts"])
    assert.deepEqual(baseline[key], migrated[key]);
  for (const [id, position] of Object.entries(baseline.positions))
    assert.deepEqual(migrated.placements[id].position, position);
  const c = [...migrated.conversations].reverse().find(c => c.references.some(r => r.representation === "artifact"));
  const approved = c.references.find(r => r.representation === "artifact");
  const target = { kind: "conversation", id: c.id };
  const corrupted = snapshot(approved.source, "artifact", approved.values);
  corrupted.values[0].projection = [];
  await assert.rejects(ops.accept(saveDraft(store, baseline.id, target, "test", [corrupted])), /validated frame/);
  assert.equal(store.read(baseline.id).value.requests.length, 0);
  assert.equal(calls.length, 0);
  async function complete(request) {
    const { attemptId } = ops.run({ id: baseline.id, requestId: request.id });
    const attempt = command(baseline.id, request.id, attemptId);
    await ops.result(attempt);
    const done = await ops.finish({ ...attempt, candidate: { frame: null } });
    assert.equal(done.value.requests.at(-1).status, "succeeded");
    return done.value.conversations.find(node => node.id === c.id).messages.at(-1);
  }
  const attachment = snapshot(approved.source, "artifact", approved.values);
  const first = (await ops.accept(saveDraft(store, baseline.id, target, "first migrated request", [attachment]))).request;
  assert.equal(first.input.context.version, 2);
  assert.ok(first.input.context.included.some(e => e.snapshot === approved.id && e.scope === "persistent"));
  assert.ok(first.input.context.included.some(e => e.snapshot === attachment.id && e.scope === "attachment"));
  const firstReply = await complete(first);
  const second = (await ops.accept(saveDraft(store, baseline.id, target, "second migrated request"))).request;
  assert.ok(second.input.context.included.some(e => e.snapshot === approved.id && e.scope === "persistent"));
  assert.ok(second.input.context.included.some(e => e.snapshot === attachment.id && e.scope === "historical"));
  assert.ok(!second.input.context.included.some(e => e.scope === "attachment"));
  assert.deepEqual(second.input.context.included.find(e => e.scope === "history").values.at(-1), firstReply);
  const secondReply = await complete(second);
  assert.equal(secondReply.content, assistant("Migrated reply 2"));
  assert.deepEqual(calls, [first.input.messages, second.input.messages]);
  const over = store.read(baseline.id);
  append(over.value.conversations.find(n => n.id === c.id), "user", "x".repeat(64000));
  store.save(over.value, over.revision);
  await assert.rejects(ops.accept(saveDraft(store, baseline.id, target, "over budget")), /byte budget/);
  assert.deepEqual(store.read(baseline.id).value.generations.slice(0, baseline.generations.length), baseline.generations);
  assert.equal(calls.length, 2);
});

test("pre-upgrade retry keeps baseline system input and a new request uses compact guidance", async t => {
  const calls = [];
  const {store,ops} = await fixture(t, (messages,configuration) => {
    calls.push({messages,configuration});
    return {status:"truncated",diagnostic:"Incomplete output: length"};
  });
  const w = upgrade(workspace("Saved input"));
  const target = {kind:"conversation",id:w.conversations[0].id};
  store.save(w,0);
  const {request} = await ops.accept(saveDraft(store,w.id,target,"Keep two decimals."));
  // Construct a pre-upgrade SQLite fixture before the first execution.
  const record = store.read(w.id);
  const baseline = JSON.parse(await readFile(new URL(
    "./evidence/recovery/raw/B03-1701-baseline.json",import.meta.url)));
  record.value.requests[0].input.messages[0] = baseline.messages[0];
  store.save(record.value,record.revision);
  let previousAttemptId = null;
  for (const retry of [false,true]) {
    const {attemptId} = ops.run({id:w.id,requestId:request.id,retry,previousAttemptId});
    assert.notEqual(attemptId,previousAttemptId);
    await ops.finish({...command(w.id,request.id,attemptId),candidate:{category:"provider"}});
    previousAttemptId = attemptId;
  }
  assert.deepEqual(calls[0],calls[1]);
  assert.deepEqual(calls[1].messages[0],baseline.messages[0]);
  const failed = store.read(w.id).value.requests[0];
  assert.equal(failed.attempts.length,2);
  assert.equal(failed.status,"failed");
  const revised = await ops.accept(saveDraft(store,w.id,target,request.prompt+" Use simple expressions."));
  assert.notEqual(revised.request.id,failed.id);
  assert.notEqual(revised.request.userMessage,failed.userMessage);
  assert.deepEqual(revised.record.value.requests[0],failed);
  assert.notDeepEqual(revised.request.input.messages[0],baseline.messages[0]);
  assert.equal(revised.record.value.artifacts.length,0);
  assert.equal(revised.record.value.generations.length,2);
  assert.equal(calls.length,2);
});

test("R7-02: stale initial and interrupted refinements spend no provider call or pending slot", async t => {
  let calls = 0;
  const {store,ops} = await fixture(t, () => { calls++; return {diagnostic:"unexpected call"}; });
  const w = upgrade(JSON.parse(await readFile(
    new URL("./evidence/acceptance-final/journey.json", import.meta.url))).workspace);
  store.save(w,0);
  const target = {kind:"refine",id:w.artifacts[0].id};
  const accept = async () => (await ops.accept(saveDraft(store,w.id,target,"Keep controls"))).request;
  const accepted = await accept();
  const changeState = () => {
    const record = store.read(w.id);
    record.value.artifacts[0].state.a++;
    store.save(record.value,record.revision);
  };
  changeState();
  const start = ops.run({id:w.id,requestId:accepted.id});
  assert.match(start.conflict,/No provider call/);
  assert.equal(start.attemptId,undefined);
  const stopped = start.record.value.requests.at(-1);
  assert.equal(stopped.status,"conflict");
  assert.deepEqual(stopped.input,accepted.input);
  assert.equal(stopped.attempts[0].generation,undefined);
  assert.equal(calls,0);

  // Restore a valid frame for another acceptance, then simulate restart before run.
  const restored = store.read(w.id);
  restored.value.artifacts[0].state = w.artifacts[0].state;
  store.save(restored.value,restored.revision);
  const interrupted = await accept();
  ops.recover();
  changeState();
  const before = store.read(w.id);
  assert.equal(before.value.requests.at(-1).status,"interrupted");
  const blocked = ops.run({id:w.id,requestId:interrupted.id,retry:true});
  assert.match(blocked.conflict,/No provider call/);
  assert.deepEqual(store.read(w.id),before);
  assert.equal(calls,0);
});

test("stale context cannot accept a request or split a previewed fork", async t => {
  const {store,ops} = await fixture(t, () => assert.fail("unexpected provider call"));
  const w = upgrade(workspace("Preview gate"));
  const c = w.conversations[0];
  const m = append(c,"assistant",assistant("Earlier decision"));
  store.save(w,0);
  const intended = fork(store,w.id,c,m.id);
  const before = store.read(w.id);
  const id = intended.draft.target.id;
  const context = {version:2,included:[{source:id,snapshot:id,representation:"history",
    scope:"history",values:[]}],excluded:[]};
  await assert.rejects(ops.accept({...intended,context}),/Inspected context differs/);
  assert.deepEqual(store.read(w.id),before);
  context.included[0].values.push(m);
  const {request} = await ops.accept({...intended,context});
  assert.deepEqual(request.input.context.included[0],{...context.included[0],
    source:request.target.id,snapshot:request.target.id});
  assert.equal(context.included[0].source,id);
});
