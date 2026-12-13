import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { providers } from "./providers.mjs";
import { openVault } from "./vault.mjs";
import { configuration, respond } from "./responses.mjs";
import { authorize, exchange, resource } from "./siwc.mjs";
import { synthetic, stream, delta, complete, prose, encode } from "./provider-fixture.mjs";
import { requestOperations } from "./requests.mjs";
import { openStore } from "./store.mjs";
import { workspace } from "./domain.mjs";
import { upgrade, targetKey } from "./topics.mjs";

const origin = "http://127.0.0.1:4178";
const input = [
  { role: "system", content: "instructions" },
  { role: "user", content: "question" },
];
const error = (kind) => (e) => e.kind === kind;
const folder = (t) => {
  const dir = mkdtempSync(join(tmpdir(), "thinkspace-providers-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
function fixture(t) {
  const fake = synthetic(),
    dir = folder(t);
  const open = () => {
    const vault = openVault(dir, null);
    const save = vault.save;
    vault.save = (next) => {
      if (fake.failSave?.()) throw Error("synthetic-storage-secret");
      save(next);
      if (fake.failFlush?.()) throw Error("synthetic-storage-secret");
    };
    return providers(vault, fake.fetch);
  };
  const runtime = {
    fake,
    accounts: open(),
    dir,
    restart() {
      this.accounts.close();
      this.accounts = open();
    },
  };
  t.after(() => runtime.accounts.close());
  return runtime;
}
async function start(f, id, consent) {
  const { url } = await f.accounts.action({ action: "authorize", id, consent }, origin);
  const query = new URL(url).searchParams;
  f.fake.nonce = query.get("nonce");
  return {
    query,
    callback: new URLSearchParams({
      code: "synthetic",
      state: query.get("state"),
      ...(!id && { client_id: "issued_client" }),
    }),
  };
}
async function login(f, id) {
  const { callback } = await start(f, id);
  await f.accounts.callback(callback);
  return f.accounts.view().accounts.at(-1).id;
}
async function activate(f, id, model = "s1") {
  const list = await f.accounts.action({ action: "models", id });
  assert.deepEqual(
    list.accounts.find((a) => a.id === id).models.map((m) => m.id),
    ["s2", "s1"],
  );
  await f.accounts.action({ action: "select", id, model });
  return f.accounts.snapshot({ id, model });
}

test("dynamic registration, single-use state, PKCE, separate identity and explicit reconsent", async (t) => {
  const f = fixture(t);
  const initial = await start(f);
  const q = initial.query;
  assert.equal(q.get("client_id"), "dynamic_agent_client");
  assert.equal(q.get("agent_name_hint"), "Thinkspace");
  assert.equal(q.get("redirect_uri"), origin + "/auth/callback");
  assert.equal(q.get("resource"), resource);
  assert.match(q.get("ext_agent_host_id"), /^urn:uuid:/);
  await assert.rejects(f.accounts.callback(new URLSearchParams("state=wrong")), error("authentication"));
  initial.callback.set("error", "access_denied");
  await assert.rejects(f.accounts.callback(initial.callback), error("declined"));
  assert.equal(f.fake.calls.length, 0);
  f.fake.scope = "openid email";
  f.fake.identityOnly = true;
  const { callback, query } = await start(f);
  callback.set("scope", "resource.invoke chatgpt.tokens.use.direct");
  await f.accounts.callback(callback);
  await assert.rejects(f.accounts.callback(callback), error("authentication"));
  const [account] = f.accounts.view().accounts;
  assert.ok(account.signedIn && !account.plan);
  const grant = f.fake.grants[0];
  assert.equal(grant.client_id, "issued_client");
  assert.equal(
    createHash("sha256").update(grant.code_verifier).digest("base64url"),
    query.get("code_challenge"),
  );
  assert.equal(grant.redirect_uri, query.get("redirect_uri"));
  await assert.rejects(f.accounts.action({ action: "models", id: account.id }), error("consent"));
  f.restart();
  const retry = await start(f, account.id, true);
  assert.equal(retry.query.get("client_id"), "issued_client");
  assert.equal(retry.query.get("ext_agent_host_id"), q.get("ext_agent_host_id"));
  assert.equal(retry.query.get("prompt"), "consent");
  assert.ok(!retry.query.has("agent_name_hint"));
  f.fake.identityOnly = false;
  f.fake.scope = "openid resource.invoke chatgpt.tokens.use.direct";
  await f.accounts.callback(retry.callback);
  assert.ok(f.accounts.view().accounts[0].plan);
  assert.equal(f.accounts.view().active, null);
  assert.ok(!f.fake.calls.some((c) => c.url.startsWith(resource)));
});

test("issuer, audience, nonce, signature, expiry, subject and issued client are bound", async (t) => {
  const f = fixture(t);
  const id = await login(f);
  const before = f.accounts.view().accounts;
  for (const claims of [
    { iss: "other" },
    { aud: "other" },
    { nonce: "other" },
    { exp: 5 },
    { sub: "other" },
  ]) {
    f.fake.claims = claims;
    const { callback } = await start(f, id);
    await assert.rejects(f.accounts.callback(callback), error("authentication"));
  }
  f.fake.claims = {};
  f.fake.badSignature = true;
  await assert.rejects(login(f, id), error("authentication"));
  const { callback } = await start(f, id);
  callback.set("client_id", "swapped");
  await assert.rejects(f.accounts.callback(callback), error("authentication"));
  const pending = authorize(origin, "host");
  await assert.rejects(
    exchange(f.fake.fetch, pending, new URLSearchParams({ state: pending.state, code: "abc" })),
    error("authentication"),
  );
  assert.deepEqual(f.accounts.view().accounts, before);
});

test("encrypted owner-only state restores, rejects wrong keys, concurrent owners and insecure modes", (t) => {
  const dir = folder(t),
    key = randomBytes(32),
    vault = openVault(dir, () => Buffer.from(key));
  const path = join(dir, "accounts.json");
  vault.save({ accounts: ["synthetic-secret"] });
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.ok(!readFileSync(path, "utf8").includes("synthetic-secret"));
  assert.throws(() => openVault(dir, () => key), error("storage"));
  vault.close();
  assert.throws(() => openVault(dir, () => randomBytes(32)), error("storage"));
  const restored = openVault(dir, () => Buffer.from(key));
  assert.deepEqual(restored.state.accounts, ["synthetic-secret"]);
  restored.close();
  chmodSync(path, 0o644);
  assert.throws(() => openVault(dir, () => key), error("storage"));
});

test("rotating credentials serialize across requests, survive restart and stop on revoked refresh", async (t) => {
  const f = fixture(t);
  f.fake.ttl = 1;
  const id = await login(f);
  f.fake.ttl = 3600;
  await Promise.all([
    f.accounts.action({ action: "models", id }),
    f.accounts.action({ action: "models", id }),
  ]);
  assert.equal(f.fake.grants.length, 2);
  assert.equal(f.fake.grants[1].refresh_token, "synthetic-renew-1");
  assert.ok(!("scope" in f.fake.grants[1]));
  const config = await activate(f, id);
  f.restart();
  const result = await f.accounts.generate(input, config);
  assert.equal(result.status, "completed");
  assert.equal(f.fake.calls.at(-1).bearer, "Bearer synthetic-access-2");
  assert.doesNotMatch(
    JSON.stringify([result, f.accounts.view(), config]),
    /synthetic-(access|renew)|issued_client|test-sub/,
  );
  f.fake.ttl = 1;
  await login(f, id);
  f.fake.grantError = "invalid_grant";
  await assert.rejects(f.accounts.action({ action: "models", id }), error("expired"));
  f.restart();
  assert.equal(f.accounts.view().accounts[0].signedIn, false);
  assert.equal((await f.accounts.generate(input, config)).status, "expired");
});

test("plan eligibility, usage lock after deltas, temporary errors, no automatic API fallback and sign-out", async (t) => {
  const f = fixture(t);
  await f.accounts.action({ action: "addKey", key: "synthetic-key" });
  const id = await login(f);
  await assert.rejects(f.accounts.action({ action: "select", id, model: "s0" }), error("ineligible"));
  const config = await activate(f, id);
  const wire = f.fake.calls.at(-1).body;
  assert.deepEqual(Object.keys(wire).sort(), ["input", "instructions", "model", "store", "stream", "text"]);
  assert.equal(wire.text.format.strict, true);
  assert.ok(wire.stream && !wire.store);
  assert.ok(Array.isArray(wire.input));
  f.fake.responses.push(() =>
    stream(delta(prose("provisional")), {
      type: "response.failed",
      response: { error: { code: "subscription_sharing_usage_limit_exceeded", message: "synthetic-secret" } },
    }),
  );
  const failed = await f.accounts.generate(input, config);
  assert.equal(failed.status, "limit");
  assert.ok(!failed.raw && !JSON.stringify(failed).includes("synthetic-secret"));
  const count = f.fake.calls.length;
  f.restart();
  assert.equal((await f.accounts.generate(input, config)).status, "limit");
  assert.equal(f.fake.calls.length, count);
  await f.accounts.action({ action: "resume", id });
  for (const [status, code, kind] of [
    [403, "subscription_sharing_user_not_eligible", "ineligible"],
    [400, "subscription_sharing_unsupported_capability", "unsupported"],
    [503, "subscription_sharing_usage_unavailable", "unavailable"],
    [401, null, "authentication"],
  ]) {
    f.fake.responses.push(() =>
      Response.json(code ? { error: { code } } : { detail: "synthetic-access-1" }, { status }),
    );
    const result = await f.accounts.generate(input, config);
    assert.equal(result.providerError, kind);
    if (kind === "ineligible")
      assert.throws(() => f.accounts.snapshot({ id, model: "s1" }), error("settings"));
    assert.doesNotMatch(JSON.stringify(result), /synthetic-access/);
    assert.equal(f.fake.calls.at(-1).bearer, "Bearer synthetic-access-1");
  }
  f.fake.revokeStatus = 503;
  const state = await f.accounts.action({ action: "logout", id });
  assert.equal(f.fake.revoked, 2);
  assert.match(state.notice, /not confirmed/);
  assert.equal(state.active, null);
  assert.equal((await f.accounts.generate(input, config)).status, "expired");
  f.restart();
  assert.equal((await start(f, id)).query.get("client_id"), "issued_client");
});

test("split UTF-8 SSE previews only prose, terminal output and safe numeric usage win", async () => {
  const seen = [],
    raw = prose("你好 world");
  const config = configuration("api", "unused", "model");
  const result = await respond(
    async () => stream(delta(raw.slice(0, -9)), delta(raw.slice(-9)), complete(raw)),
    "fake",
    config,
    input,
    (t) => seen.push(t),
  );
  assert.equal(result.raw, raw);
  assert.deepEqual(result.usage, { input_tokens: 10, output_tokens: 12, total_tokens: 22 });
  assert.equal(seen.at(-1), "你好 world");
  const ui = '{"version":"2b1","blocks":[{"type":"ui","source":"secret';
  for (const [terminal, kind] of [
    [null, "interrupted"],
    [{ type: "response.incomplete" }, "incomplete"],
    [{ type: "response.failed" }, "failed"],
    [{ type: "error", code: "server_error" }, "unavailable"],
    [{ type: "response.completed", response: { status: "incomplete" } }, "incomplete"],
  ]) {
    await assert.rejects(
      respond(
        async () => stream(delta(ui), ...(terminal ? [terminal] : [])),
        "fake",
        config,
        input,
        () => assert.fail(),
      ),
      error(kind),
    );
  }
});

test("BYOK acceptance freezes registration and model through settings changes, replay, failure and retry", async (t) => {
  const f = fixture(t),
    path = join(f.dir, "workspace.sqlite");
  const store = openStore(path);
  t.after(() => store.close());
  const ops = requestOperations(store, f.accounts);
  const w = upgrade(workspace("Synthetic"));
  const target = { kind: "conversation", id: w.conversations[0].id };
  const draft = { target, text: "Original", revision: "one", attachments: [] };
  w.drafts[targetKey(target)] = draft;
  store.save(w, 0);
  const submission = { id: w.id, submissionKey: "key", draft };
  await assert.rejects(ops.accept(submission), error("settings"));
  const add = async (key, model) => {
    const state = await f.accounts.action({ action: "addKey", key });
    const id = state.accounts.at(-1).id;
    await f.accounts.action({ action: "select", id, model });
    return { id, model };
  };
  const first = await add("synthetic-key-A", "api-A");
  submission.selection = first;
  const { request } = await ops.accept(submission);
  const second = await add("synthetic-key-B", "api-B");
  assert.deepEqual((await ops.accept(submission)).request.input, request.input);
  assert.throws(() => f.accounts.snapshot(first), error("changed"));
  assert.equal(f.accounts.snapshot(second).model, "api-B");
  const run = { id: w.id, requestId: request.id };
  f.fake.responses.push(() => stream(delta(prose("discard")), { type: "response.incomplete" }));
  const { attemptId } = ops.run(run);
  const failed = await ops.finish({ ...run, attemptId, candidate: { block: -1 } });
  assert.equal(failed.value.requests[0].status, "failed");
  assert.equal(failed.value.artifacts.length, 0);
  assert.doesNotMatch(JSON.stringify(failed), /discard|synthetic-key/);
  const attempt = ops.run({ ...run, retry: true, previousAttemptId: attemptId });
  assert.notEqual(attempt.attemptId, attemptId);
  const done = await ops.finish({ ...run, ...attempt, candidate: { block: -1 } });
  assert.deepEqual(done.value.requests[0].input, request.input);
  assert.equal(done.value.requests[0].status, "succeeded");
  for (const call of f.fake.calls.slice(-2)) {
    assert.equal(call.bearer, "Bearer synthetic-key-A");
    assert.equal(call.body.model, "api-A");
    assert.equal(call.body.max_output_tokens, 2048);
    assert.deepEqual(call.body.input, request.input.messages.slice(1));
  }
  await f.accounts.action({ action: "logout", id: first.id });
  assert.equal((await f.accounts.generate(input, request.input.configuration)).status, "expired");
  assert.doesNotMatch(JSON.stringify(done), /synthetic-key/);
});

test("failed verification never selects a model or spends the other account's balance", async (t) => {
  const f = fixture(t);
  const id = await login(f);
  const original = await activate(f, id);
  const other = (await f.accounts.action({ action: "addKey", key: "synthetic-key" })).accounts.at(-1);
  for (const reply of [
    () => stream(complete('{"version":"2b1","blocks":[{"type":"text","text":"Ready","extra":true}]}')),
    () => stream(delta(prose("Ready"))),
    () => Response.json({ error: { code: "unsupported_parameter" } }, { status: 400 }),
  ]) {
    f.fake.responses.push(reply);
    await assert.rejects(f.accounts.action({ action: "select", id: other.id, model: "api-A" }));
    assert.equal(f.fake.calls.at(-1).bearer, "Bearer synthetic-key");
    assert.deepEqual(f.accounts.snapshot({ id, model: "s1" }), original);
  }
  const selected = await f.accounts.action({ action: "select", id: other.id, model: "api-A" });
  assert.equal(selected.active, other.id);
  const before = f.fake.calls.filter((c) => c.url.endsWith("/responses")).length;
  await f.accounts.action({ action: "switch", id, model: "s1" });
  assert.equal(f.fake.calls.filter((c) => c.url.endsWith("/responses")).length, before);
  assert.deepEqual(f.accounts.snapshot({ id, model: "s1" }), original);
  f.fake.listError = () => Response.json({ error: { code: "invalid_api_key" } }, { status: 401 });
  await assert.rejects(f.accounts.action({ action: "models", id: other.id }), error("expired"));
  assert.equal(f.accounts.view().accounts.at(-1).signedIn, false);
  assert.equal(f.accounts.view().active, id);
});

test("two workspaces with the same email keep separate grants and logout stops an in-flight stream", async (t) => {
  const f = fixture(t);
  const id = await login(f);
  const original = await activate(f, id);
  const { callback } = await start(f);
  callback.set("client_id", "other_registration");
  await f.accounts.callback(callback);
  const other = f.accounts.view().accounts.at(-1);
  assert.notEqual(other.id, id);
  assert.notEqual(other.label, f.accounts.view().accounts[0].label);
  await activate(f, other.id, "s2");
  const waiting = Promise.withResolvers();
  f.fake.responses.push(
    (_, { signal }) =>
      new Response(
        new ReadableStream({
          start(controller) {
            signal.addEventListener("abort", () => controller.error(Error("aborted")));
            controller.enqueue(encode(delta(prose("transient"))));
          },
        }),
      ),
  );
  const result = f.accounts.generate(input, original, waiting.resolve);
  await waiting.promise;
  assert.equal(f.fake.calls.at(-1).bearer, "Bearer synthetic-access-1");
  await f.accounts.action({ action: "logout", id });
  assert.equal((await result).status, "expired");
  assert.equal(f.accounts.view().active, other.id);
  assert.equal((await start(f, id)).query.get("client_id"), "issued_client");
  assert.equal((await start(f, other.id)).query.get("client_id"), "other_registration");
});

test("publication rejects an unvalidated frame even beside a completed stream", async (t) => {
  const f = fixture(t),
    store = openStore(join(f.dir, "workspace.sqlite"));
  t.after(() => store.close());
  const ops = requestOperations(store, f.accounts);
  const id = await login(f);
  await activate(f, id);
  const w = upgrade(workspace("Review"));
  const target = { kind: "conversation", id: w.conversations[0].id };
  const draft = { target, text: "Interactive", revision: "one", attachments: [] };
  w.drafts[targetKey(target)] = draft;
  store.save(w, 0);
  const { request } = await ops.accept({
    id: w.id,
    draft,
    submissionKey: "one",
    selection: { id, model: "s1" },
  });
  const source = 'root = Metric("Total", 1)';
  const ui = { type: "ui", source, state: [] };
  f.fake.responses.push(() => stream(complete(JSON.stringify({ version: "2b1", blocks: [ui] }))));
  const run = { id: w.id, requestId: request.id };
  const { attemptId } = ops.run(run);
  const candidate = { block: 0, frame: { source, state: {}, projection: [] } };
  const done = await ops.finish({ ...run, attemptId, candidate });
  assert.equal(done.value.requests[0].status, "failed");
  assert.equal(done.value.requests[0].attempts[0].category, "admission");
  assert.equal(done.value.artifacts.length, 0);
  assert.equal(done.value.conversations[0].messages.length, 1);
});

function advanceToRefresh(t) {
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 3550_000);
}

const secrets = /synthetic-(access|renew|key|storage-secret)|issued_client|test-sub/;
async function assertBlocked(f, config, guidance) {
  const { registration: id, model } = config;
  const before = f.fake.calls.length;
  const view = f.accounts.view();
  const account = view.accounts.find((a) => a.id === id);
  assert.equal(account.signedIn, false);
  assert.equal(account.model, null);
  assert.match(account.recovery, guidance);
  assert.throws(() => f.accounts.snapshot({ id, model }));
  for (const action of ["models", "select", "switch"]) {
    await assert.rejects(f.accounts.action({ action, id, model }), (e) => e.message === account.recovery);
  }
  const retry = await f.accounts.generate(input, config);
  assert.equal(retry.diagnostic, account.recovery);
  assert.ok(!retry.raw);
  assert.doesNotMatch(JSON.stringify([view, retry]), secrets);
  assert.equal(f.fake.calls.length, before);
}

for (const transition of ["rotation", "logout"]) {
  test("R10-01 failed write after " + transition + " isolates the registration across restart", async (t) => {
    const f = fixture(t);
    const other = (await f.accounts.action({ action: "addKey", key: "synthetic-key" })).accounts[0];
    await f.accounts.action({ action: "select", id: other.id, model: "api-A" });
    const api = f.accounts.snapshot({ id: other.id, model: "api-A" });
    const id = await login(f);
    const config = await activate(f, id);
    const rotating = transition === "rotation";
    const guidance = rotating ? /sign in again/i : /disconnect.*ChatGPT/i;
    if (rotating) {
      advanceToRefresh(t);
      f.fake.failSave = () => f.fake.grants.length === 2;
      const result = await f.accounts.generate(input, config);
      assert.equal(f.fake.grants.length, 2);
      assert.equal(f.fake.grants.at(-1).grant_type, "refresh_token");
      const calls = f.fake.calls.length;
      await f.accounts.generate(input, config);
      assert.equal(f.fake.calls.length, calls, "A failed rotation must not retry the outgoing refresh token");
      assert.match(result.diagnostic, guidance);
      assert.doesNotMatch(JSON.stringify(result), secrets);
    } else {
      f.fake.revokeStatus = 503;
      f.fake.failSave = () => f.fake.revoked > 0;
      const failure = await f.accounts.action({ action: "logout", id }).catch((e) => e);
      const calls = f.fake.calls.length;
      await f.accounts.generate(input, config);
      assert.equal(f.fake.calls.length, calls, "Logout must not reenable the outgoing credential");
      assert.match(failure.message, guidance);
      assert.equal(f.fake.revoked, 2);
    }
    const count = f.fake.calls.length;
    await assertBlocked(f, config, guidance);
    const durable = JSON.parse(readFileSync(join(f.dir, "accounts.json"), "utf8")).state;
    assert.ok(durable.accounts.find((a) => a.id === id).session === null);
    f.fake.failSave = null;
    f.restart();
    await assertBlocked(f, config, guidance);
    assert.equal(f.fake.calls.length, count);
    assert.equal((await f.accounts.generate(input, api)).status, "completed");
    assert.equal(f.fake.calls.at(-1).bearer, "Bearer synthetic-key");
    f.fake.claims = { sub: "different" };
    await assert.rejects(login(f, id), error("authentication"));
    await assertBlocked(f, config, guidance);
    f.fake.claims = {};
    await login(f, id);
    await activate(f, id);
    f.restart();
    assert.equal((await f.accounts.generate(input, config)).status, "completed");
    assert.equal(f.fake.grants.filter((g) => g.grant_type === "refresh_token").length, rotating ? 1 : 0);
    assert.doesNotMatch(JSON.stringify(f.accounts.view()), secrets);
  });
}

test("R10-01 failed confirmation after rename blocks the original retry without another provider call", async (t) => {
  const f = fixture(t);
  const id = await login(f);
  await activate(f, id);
  const c = conversation(t, f, id);
  advanceToRefresh(t);
  let injected = false;
  f.fake.failFlush = () => {
    if (injected || f.fake.grants.length !== 2) return false;
    injected = true;
    return true;
  };
  const key = await c.run();
  const first = await c.ops.result(key);
  assert.ok(injected);
  assert.equal(first.status, "reconnect");
  await c.ops.finish({ ...key, candidate: { diagnostic: first.diagnostic } });
  const calls = f.fake.calls.length;
  const retry = c.ops.run({ ...key, retry: true, previousAttemptId: key.attemptId });
  const attempt = { ...key, attemptId: retry.attemptId };
  const result = await c.ops.result(attempt);
  assert.equal(result.status, "reconnect");
  await c.ops.finish({ ...attempt, candidate: { diagnostic: result.diagnostic } });
  const stored = c.read();
  assert.equal(stored.requests[0].attempts.length, 2);
  assert.equal(stored.requests[0].status, "failed");
  assert.doesNotMatch(JSON.stringify(stored), secrets);
  f.restart();
  await assertBlocked(f, stored.requests[0].input.configuration, /sign in again/i);
  assert.equal(f.fake.calls.length, calls);
});

test("R10-01 unwritable marker blocks locally and discloses unconfirmed sign-out", async (t) => {
  const f = fixture(t);
  const id = await login(f);
  const config = await activate(f, id);
  f.fake.failSave = () => true;
  const count = f.fake.calls.length;
  const logout = f.accounts.action({ action: "logout", id });
  const failure = logout.catch((e) => e);
  assert.throws(() => f.accounts.snapshot({ id, model: "s1" }));
  assert.match((await failure).message, /sign-out.*not confirmed/i);
  await assertBlocked(f, config, /repair.*disconnect/i);
  assert.equal(f.fake.calls.length, count);
  f.fake.failSave = null;
  await f.accounts.action({ action: "addKey", key: "synthetic-key" });
  f.restart();
  await assertBlocked(f, config, /disconnect/i);
});

test("R10-01 refresh cannot start without a saved recovery record", async (t) => {
  const f = fixture(t);
  const id = await login(f);
  const config = await activate(f, id);
  advanceToRefresh(t);
  f.fake.failSave = () => true;
  const count = f.fake.calls.length;
  assert.equal((await f.accounts.generate(input, config)).status, "reconnect");
  await assertBlocked(f, config, /sign in again/i);
  assert.equal(f.fake.calls.length, count);
});

test("R10-01 failed API key removal disables the key until removal can be saved", async (t) => {
  const f = fixture(t);
  const {
    accounts: [{ id }],
  } = await f.accounts.action({ action: "addKey", key: "synthetic-key" });
  await f.accounts.action({ action: "select", id, model: "api-A" });
  const config = f.accounts.snapshot({ id, model: "api-A" });
  f.fake.failSave = () => true;
  await assert.rejects(f.accounts.action({ action: "logout", id }), error("removeKey"));
  await assertBlocked(f, config, /remove the key/i);
  f.fake.failSave = null;
  await f.accounts.action({ action: "logout", id });
  f.restart();
  assert.equal(f.accounts.view().accounts.length, 0);
  assert.equal((await f.accounts.generate(input, config)).status, "expired");
});

test("R10-02 a quota rejection during refresh still requires explicit Resume", async (t) => {
  const f = fixture(t);
  const id = await login(f);
  const config = await activate(f, id);
  advanceToRefresh(t);
  f.fake.grantError = "subscription_sharing_usage_limit_exceeded";
  assert.equal((await f.accounts.generate(input, config)).status, "limit");
  const count = f.fake.calls.length;
  f.fake.grantError = null;
  f.restart();
  assert.equal((await f.accounts.generate(input, config)).status, "limit");
  assert.equal(f.fake.calls.length, count);
  await f.accounts.action({ action: "resume", id });
  assert.equal((await f.accounts.generate(input, config)).status, "completed");
});

function conversation(t, f, id) {
  const store = openStore(join(f.dir, crypto.randomUUID() + ".sqlite"));
  t.after(() => store.close());
  const ops = requestOperations(store, f.accounts);
  const w = upgrade(workspace("Review"));
  const target = { kind: "conversation", id: w.conversations[0].id };
  store.save(w, 0);
  async function run(destination = target) {
    const { value, revision } = store.read(w.id);
    const draft = { target: destination, text: "Question", revision: crypto.randomUUID(), attachments: [] };
    value.drafts[targetKey(destination)] = draft;
    store.save(value, revision);
    const { request } = await ops.accept({
      id: w.id,
      draft,
      submissionKey: draft.revision,
      selection: { id, model: "s1" },
    });
    const key = { id: w.id, requestId: request.id };
    return { ...key, attemptId: ops.run(key).attemptId };
  }
  function promote() {
    const { value, revision } = store.read(w.id);
    value.artifacts[0].promoted = true;
    store.save(value, revision);
    return value;
  }
  return { ops, run, promote, read: () => store.read(w.id).value };
}

for (const [condition, code, expected] of [
  ["quota", "subscription_sharing_usage_limit_exceeded", "limit"],
  ["consent", "chatpass_v2_scope_not_authorized", "consent"],
  ["old access token", "token_expired", "expired"],
  ["new grant", "subscription_sharing_usage_limit_exceeded", "expired"],
]) {
  test("R10-02 held T1 stream after " + condition + " change", async (t) => {
    const f = fixture(t);
    await f.accounts.action({ action: "addKey", key: "synthetic-key" });
    const id = await login(f);
    const config = await activate(f, id);
    const first = conversation(t, f, id);
    let held;
    f.fake.responses.push(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              held = controller;
              controller.enqueue(encode(delta(prose("provisional"))));
            },
          }),
        ),
    );
    const started = Promise.withResolvers();
    const key = await first.run();
    const pending = first.ops.result(key, started.resolve);
    assert.equal(await started.promise, "provisional");
    assert.equal(f.fake.calls.at(-1).bearer, "Bearer synthetic-access-1");
    if (condition === "new grant") {
      await login(f, id);
      await activate(f, id);
    } else {
      advanceToRefresh(t);
      const second = conversation(t, f, id);
      const done = await second.ops.finish({
        ...(await second.run()),
        candidate: { block: -1, frame: null },
      });
      assert.equal(done.value.requests[0].status, "succeeded");
      assert.equal(f.fake.grants.at(-1).grant_type, "refresh_token");
    }
    assert.equal(f.fake.calls.at(-1).bearer, "Bearer synthetic-access-2");
    held.enqueue(encode({ type: "response.failed", response: { error: { code } } }));
    held.close();
    const result = await pending;
    assert.equal(result.status, expected);
    assert.ok(!result.raw);
    await first.ops.finish({ ...key, candidate: { diagnostic: result.diagnostic } });
    const persisted = first.read();
    assert.equal(persisted.requests[0].status, "failed");
    assert.equal(persisted.conversations[0].messages.length, 1);
    assert.equal(persisted.artifacts.length, 0);
    assert.doesNotMatch(JSON.stringify(persisted), /provisional|synthetic-access/);
    const count = f.fake.calls.length;
    f.restart();
    assert.equal(f.accounts.view().active, id);
    if (expected !== "expired") {
      assert.throws(() => f.accounts.snapshot({ id, model: "s1" }), error(expected));
      assert.equal((await f.accounts.generate(input, config)).status, expected);
      assert.equal(f.fake.calls.length, count);
      if (expected === "consent") return;
      await f.accounts.action({ action: "resume", id });
    }
    assert.deepEqual(f.accounts.snapshot({ id, model: "s1" }), config);
    assert.equal((await f.accounts.generate(input, config)).status, "completed");
    assert.equal(f.fake.calls.length, count + 1);
    assert.equal(f.fake.calls.at(-1).bearer, "Bearer synthetic-access-2");
  });
}

test("R10-03 direct finish validates the full envelope before durable text publication", async (t) => {
  const f = fixture(t);
  const id = await login(f);
  await activate(f, id);
  const c = conversation(t, f, id);
  const text = { type: "text", text: "ok" };
  for (const raw of [
    prose("界".repeat(5334)),
    prose("   "),
    JSON.stringify({ version: "2b1", blocks: [{ ...text, extra: true }] }),
    JSON.stringify({ version: "2b1", blocks: [{ type: "unknown" }] }),
    JSON.stringify({ version: "old", blocks: [text] }),
  ]) {
    f.fake.responses.push(() => stream(complete(raw)));
    const key = await c.run();
    await c.ops.finish({ ...key, candidate: { block: -1, frame: null } });
    const stored = c.read();
    assert.equal(stored.requests.at(-1).status, "failed");
    assert.equal(stored.requests.at(-1).attempts[0].category, "admission");
    assert.equal(stored.artifacts.length, 0);
    assert.ok(stored.conversations[0].messages.every((m) => m.role === "user"));
  }
  f.fake.responses.push(() => stream(complete(prose("ok"))));
  await c.ops.finish({ ...(await c.run()), candidate: { block: -1, frame: null } });
  assert.equal(c.read().requests.at(-1).status, "succeeded");
  assert.equal(c.read().conversations[0].messages.at(-1).content, prose("ok"));
});

test("R10-03 duplicate overrides cannot mutate an Artifact and a valid refinement migrates state", async (t) => {
  const f = fixture(t);
  const id = await login(f);
  await activate(f, id);
  const c = conversation(t, f, id);
  async function publish(total, state, target) {
    const source =
      'root = Stack([duration, remaining])\n$a = 40\nduration = Control("Discussion minutes", 0, 100, [], $a)\nremaining = Metric("Time remaining", ' +
      total +
      " - $a)";
    const projection = [
      {
        type: "Control",
        binding: "a",
        props: { label: "Discussion minutes", min: 0, max: 100, choices: [], value: 67 },
      },
      { type: "Metric", props: { label: "Time remaining", value: total - 67 } },
    ];
    const raw = JSON.stringify({ version: "2b1", blocks: [{ type: "ui", source, state }] });
    f.fake.responses.push(() => stream(complete(raw)));
    const candidate = { block: 0, frame: { source, state: { a: 67 }, projection } };
    await c.ops.finish({ ...(await c.run(target)), candidate });
    return c.read();
  }
  await publish(120, [{ name: "a", value: 67 }]);
  const initial = c.promote();
  assert.equal(initial.requests[0].status, "succeeded");
  const target = { kind: "refine", id: initial.artifacts[0].id };
  const rejected = await publish(
    150,
    [
      { name: "a", value: 31 },
      { name: "a", value: 25 },
    ],
    target,
  );
  assert.equal(rejected.requests.at(-1).status, "failed");
  assert.equal(rejected.requests.at(-1).attempts[0].category, "admission");
  assert.deepEqual(rejected.artifacts, initial.artifacts);
  assert.deepEqual(rejected.conversations, initial.conversations);
  const refined = await publish(150, [{ name: "a", value: 25 }], target);
  assert.equal(refined.requests.at(-1).status, "succeeded");
  assert.equal(refined.artifacts[0].revision, 2);
  assert.equal(refined.artifacts[0].state.a, 67);
  assert.equal(refined.artifacts[0].projection[1].props.value, 83);
});
