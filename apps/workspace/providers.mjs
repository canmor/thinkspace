import { isDeepStrictEqual as equal } from "node:util";
import { allowed, authorize, exchange, renew, revoke } from "./siwc.mjs";
import { configuration, discover, respond, verifyModel } from "./responses.mjs";
import { ProviderError, safeError } from "./provider-errors.mjs";

// One local owner per vault. Serialize settings and rotating token updates,
// while allowing separate workspaces to stream concurrently.
export function providers(vault, fetcher = fetch) {
  let state = vault.state,
    pending,
    notice,
    queue = Promise.resolve();
  const catalogs = new Map(),
    sessions = new Map();
  const serial = (task) => {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  };
  function commit(next) {
    vault.save(next);
    state = next;
  }
  function find(id) {
    const account = state.accounts.find((a) => a.id === id);
    if (!account) throw new ProviderError("expired");
    return account;
  }
  function update(account, activate = false) {
    const accounts = state.accounts.map((a) => (a.id === account.id ? account : a));
    if (!accounts.includes(account)) accounts.push(account);
    commit({ accounts, active: activate ? account.id : state.active });
  }
  function invalidate(id) {
    sessions.get(id)?.abort();
    sessions.delete(id);
    catalogs.delete(id);
  }
  function check(account) {
    if (!account.session) throw new ProviderError("expired");
    if (account.provider === "chatgpt" && (!allowed(account.session) || account.denied))
      throw new ProviderError("consent");
    if (account.paused) throw new ProviderError("limit");
  }
  function markFailure(account, reason, model) {
    const error = safeError(reason);
    const current = state.accounts.find((a) => a.id === account.id);
    if (current?.session === account.session) {
      if (error.kind === "expired") {
        invalidate(account.id);
        update({ ...current, session: null, model: null });
      } else if (model && current.model === model && ["unsupported", "ineligible"].includes(error.kind)) {
        update({ ...current, model: null });
      } else if (error.kind === "limit") update({ ...current, paused: true });
      else if (error.kind === "consent" && account.provider === "chatgpt")
        update({ ...current, denied: true, model: null });
    }
    throw error;
  }
  async function access(id) {
    let account = find(id);
    check(account);
    if (account.provider === "chatgpt" && account.session.expires <= Date.now() + 60_000) {
      let session;
      try {
        session = await renew(fetcher, account);
      } catch (e) {
        markFailure(account, e);
      }
      account = { ...account, session };
      update(account);
      check(account);
    }
    if (!sessions.has(id)) sessions.set(id, new AbortController());
    return { account, credential: account.session.access, signal: sessions.get(id).signal };
  }
  function view() {
    if (pending && pending.expires <= Date.now()) {
      pending = null;
      notice = new ProviderError("authentication").message;
    }
    return {
      active: state.active,
      pending: Boolean(pending),
      notice,
      accounts: state.accounts.map((a) => ({
        id: a.id,
        provider: a.provider,
        label: (a.email || (a.provider === "api" ? "API key" : "ChatGPT")) + " · " + a.id.slice(0, 8),
        signedIn: Boolean(a.session),
        plan: allowed(a.session) && !a.denied,
        paused: Boolean(a.paused),
        model: a.model,
        welcome: Boolean(a.welcome),
        models: catalogs.get(a.id),
        usage: a.usage,
      })),
    };
  }
  function start(origin, id, consent) {
    const account = id ? find(id) : null;
    if (account && account.provider !== "chatgpt") throw new ProviderError("settings");
    pending = authorize(origin, vault.host, account, consent);
    notice = null;
    return { url: pending.url };
  }
  async function callback(query) {
    if (!pending || query.get("state") !== pending.state) throw new ProviderError("authentication");
    const attempt = pending;
    try {
      const result = await exchange(fetcher, attempt, query);
      const previous = state.accounts.find((a) => a.client === result.client);
      if (previous && previous.subject !== result.subject) throw new ProviderError("authentication");
      const id = previous?.id ?? crypto.randomUUID();
      const plan = allowed(result.session);
      invalidate(id);
      update({
        ...previous,
        id,
        provider: "chatgpt",
        ...result,
        denied: false,
        model: null,
        welcome: plan && !previous?.welcomed,
      });
      notice = plan ? "Signed in. Choose a model to verify." : new ProviderError("consent").message;
    } catch (e) {
      notice = safeError(e).message;
      throw safeError(e);
    } finally {
      pending = null;
    }
  }
  async function action(input, origin) {
    const { action, id, model } = input;
    notice = null;
    if (action === "authorize") return start(origin, id, input.consent === true);
    if (action === "cancel") pending = null;
    else if (action === "addKey") {
      const credential = input.key;
      if (typeof credential !== "string" || !/^[!-~]{8,512}$/.test(credential))
        throw new ProviderError("authentication");
      let models;
      try {
        models = await discover(fetcher, credential, "api");
      } catch (e) {
        if (e.kind === "expired") throw new ProviderError("authentication");
        throw e;
      }
      const account = {
        id: crypto.randomUUID(),
        provider: "api",
        session: { access: credential, scopes: [] },
      };
      update(account);
      catalogs.set(account.id, models);
    } else {
      const account = find(id);
      if (action === "logout") {
        pending = null;
        invalidate(id);
        const confirmed = account.provider === "api" || (await revoke(fetcher, account));
        const accounts =
          account.provider === "api"
            ? state.accounts.filter((a) => a.id !== id)
            : state.accounts.map((a) =>
                a.id === id ? { ...a, session: null, model: null, welcome: false } : a,
              );
        commit({ accounts, active: state.active === id ? null : state.active });
        notice = confirmed
          ? "Disconnected locally."
          : "Signed out locally. Remote revocation was not confirmed. Disconnect Thinkspace in ChatGPT settings.";
      } else if (action === "welcome") update({ ...account, welcome: false, welcomed: true });
      else if (action === "resume") update({ ...account, paused: false });
      else if (action === "models" || action === "select" || action === "switch") {
        const { account: current, credential, signal } = await access(id);
        try {
          if (action === "select" && !catalogs.get(id)?.some((m) => m.id === model))
            throw new ProviderError("ineligible");
          // Recheck membership on activation, even if another tab loaded a list.
          catalogs.delete(id);
          const models = await discover(fetcher, credential, current.provider);
          catalogs.set(id, models);
          const retained = current.model && models.some((m) => m.id === current.model);
          if (current.model && !retained) update({ ...current, model: null });
          if (action === "switch") {
            if (!retained || current.model !== model) throw new ProviderError("ineligible");
            update(current, true);
          } else if (action === "select") {
            if (!models.some((m) => m.id === model)) throw new ProviderError("ineligible");
            const usage = await verifyModel(
              fetcher,
              credential,
              configuration(current.provider, id, model),
              signal,
            );
            update({ ...current, model, usage }, true);
          }
        } catch (e) {
          markFailure(current, e, model);
        }
      } else throw new ProviderError("settings");
    }
    return view();
  }

  function snapshot(selection) {
    if (!state.active) throw new ProviderError("settings");
    const account = find(state.active);
    check(account);
    if (!account.model) throw new ProviderError("settings");
    if (selection?.id !== account.id || selection.model !== account.model) throw new ProviderError("changed");
    return configuration(account.provider, account.id, account.model);
  }
  async function generate(messages, config, progress) {
    try {
      if (!config.registration) throw new ProviderError("legacy");
      const { account, credential, signal } = await serial(() => access(config.registration));
      if (!equal(config, configuration(account.provider, account.id, config.model)))
        throw new ProviderError("changed");
      let result;
      try {
        result = await respond(fetcher, credential, config, messages, progress, signal);
        if (signal.aborted) throw new ProviderError("expired");
      } catch (e) {
        await serial(() =>
          markFailure(account, signal.aborted ? new ProviderError("expired") : e, config.model),
        );
      }
      return result;
    } catch (e) {
      const error = safeError(e);
      return { status: error.kind, diagnostic: error.message, providerError: error.kind, info: error.info };
    }
  }
  return {
    view,
    snapshot,
    generate,
    action: (input, origin) =>
      serial(() => action(input, origin)).catch((e) => {
        throw safeError(e);
      }),
    callback: (query) => serial(() => callback(query)),
    close() {
      for (const controller of sessions.values()) controller.abort();
      vault.close();
    },
  };
}
