import React, { useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "./product";
import { Icon } from "./icons";
import "./accounts.css";

export function UsageLink({ provider }) {
  return (
    <a
      className="usage-link"
      target="_blank"
      rel="noreferrer"
      href={
        provider === "chatgpt" ? "https://chatgpt.com/settings/usage" : "https://platform.openai.com/usage"
      }
    >
      Manage usage
    </a>
  );
}

export function Execution({ request, generation }) {
  const config = request?.input.configuration;
  if (!config?.registration) return null;
  return (
    <p className="execution">
      {config.provider === "api" ? "API billing" : "ChatGPT plan"} · {config.registration.slice(0, 8)} ·{" "}
      {config.model}
      {generation?.usage?.total_tokens !== undefined &&
        " · " + generation.usage.total_tokens + " tokens"}{" "}
      <UsageLink provider={config.provider} />
    </p>
  );
}

export function useModelSettings(api) {
  const [settings, set] = useState(null);
  const [open, show] = useState(false);
  const [error, fail] = useState("");
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    try {
      const result = await api("settings");
      if (n === seq.current) set(result);
    } catch {
      fail("Could not load model settings. Check the local server.");
    }
  }, [api]);
  async function list() {
    const { rows, settings } = await api("list", { settings: true });
    set(settings);
    return rows;
  }
  useEffect(() => {
    if (!settings?.pending) return;
    const timer = setInterval(refresh, 900);
    return () => clearInterval(timer);
  }, [settings?.pending, refresh]);
  const active = settings?.accounts?.find((a) => a.id === settings.active);
  const ready =
    active?.signedIn && active.model && !active.paused && (active.provider === "api" || active.plan);
  const showSettings = () => {
    show(true);
    void refresh();
  };
  const controlled = settings?.controlled;
  return {
    list,
    refresh,
    controlled,
    ready,
    showSettings,
    selection: ready ? { id: active.id, model: active.model } : undefined,
    button: !controlled && (
      <button
        className="models-trigger"
        aria-label="Model settings"
        onClick={showSettings}
        title={active ? active.label + " · " + (active.model || "Select model") : "Model settings"}
      >
        <Icon name="account" size={18} />
        <span>{active?.model || "Set up model"}</span>
        <Icon name="down" size={13} />
      </button>
    ),
    billing: !controlled && settings && (
      <div className="billing">
        <button onClick={showSettings}>
          {ready
            ? (active.provider === "api" ? "API billing" : "Using ChatGPT plan") + " · " + active.model
            : active?.paused
              ? "Usage paused"
              : "Choose a model"}
        </button>
        {active && <UsageLink provider={active.provider} />}
      </div>
    ),
    modal: open && (
      <Settings
        settings={settings}
        api={api}
        refresh={refresh}
        error={error}
        fail={fail}
        close={() => {
          show(false);
          fail("");
        }}
      />
    ),
  };
}

function Settings({ settings, api, refresh, close, error, fail }) {
  const key = useRef(null);
  const [busy, setBusy] = useState("");
  const [adding, setAdding] = useState(false);
  const welcome = settings?.accounts?.find((a) => a.welcome);
  const pending = settings?.pending;
  async function act(action, fields = {}) {
    if (busy) return;
    fail("");
    setBusy(action);
    let tab,
      selected = false;
    try {
      if (action === "authorize") {
        tab = window.open("about:blank", "_blank");
        if (!tab) throw Error("Allow the authorization tab to open and try again.");
        tab.opener = null;
      }
      const result = await api("account", { action, ...fields });
      if (tab) tab.location.replace(result.url);
      if (action === "addKey") setAdding(false);
      selected = action === "select" || action === "switch";
    } catch (e) {
      tab?.close();
      fail(e.message);
    } finally {
      await refresh();
      setBusy("");
      if (selected) close();
    }
  }
  if (welcome)
    return (
      <Modal title="ChatGPT plan authorized" close={() => act("welcome", { id: welcome.id })}>
        <p>{welcome.label}</p>
        <p>
          When you choose this account, eligible requests use your ChatGPT plan or credits. You can review app
          limits in ChatGPT settings.
        </p>
        {error && <p role="alert">{error}</p>}
        <footer>
          <UsageLink provider="chatgpt" />
          <button className="primary" disabled={!!busy} onClick={() => act("welcome", { id: welcome.id })}>
            Got it
          </button>
        </footer>
      </Modal>
    );
  return (
    <Modal
      className="model-settings"
      title="Model settings"
      close={() => {
        if (!busy) close();
      }}
    >
      <p>Choose how to pay for new requests. Retries keep the original account and model.</p>
      {settings?.accounts?.map((account) => (
        <Account
          key={account.id}
          account={account}
          active={account.id === settings.active}
          act={act}
          disabled={!!busy || pending}
        />
      ))}
      <section>
        <h3>ChatGPT plan</h3>
        <p>Authorize eligible usage with your plan or credits. Sign in with OpenAI in a new tab.</p>
        <button className="primary" disabled={!!busy || pending} onClick={() => act("authorize")}>
          Continue with ChatGPT
        </button>
        {pending && (
          <p>
            Waiting for OpenAI… <button onClick={() => act("cancel")}>Cancel sign-in</button>
          </p>
        )}
      </section>
      <section>
        <h3>OpenAI API key</h3>
        <p>Uses separate API billing. Your key stays with this local server.</p>
        {adding ? (
          <>
            <label>
              API key
              <input
                ref={key}
                type="password"
                autoComplete="off"
                spellCheck="false"
                maxLength={512}
                placeholder="Paste your OpenAI key"
              />
            </label>
            <button
              className="primary"
              disabled={!!busy}
              onClick={() => {
                const value = key.current.value.trim();
                key.current.value = "";
                void act("addKey", { key: value });
              }}
            >
              Connect key
            </button>
            <button disabled={!!busy} onClick={() => setAdding(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button className="outline" disabled={!!busy || pending} onClick={() => setAdding(true)}>
            Add API key
          </button>
        )}
      </section>
      <footer>
        {error && !settings?.accounts?.some((a) => a.recovery === error) ? (
          <p role="alert">{error}</p>
        ) : (
          <small role="status">
            {busy === "select"
              ? "Verifying model…"
              : busy
                ? "Connecting…"
                : settings?.notice || "No automatic billing changes."}
          </small>
        )}
        <button className="outline" disabled={!!busy} onClick={close}>
          Done
        </button>
      </footer>
    </Modal>
  );
}

function Account({ account, active, act, disabled }) {
  const { provider, id, label, signedIn, plan, model, models, paused, usage } = account;
  const [choice, choose] = useState("");
  const api = provider === "api";
  const selected = models?.some((m) => m.id === choice) ? choice : "";
  return (
    <section className="registration">
      <div className="account-title">
        <strong>{label}</strong>
        {active && <small>Active</small>}
      </div>
      <div className="account-state">
        {account.recovery
          ? "Connection disabled"
          : api
            ? signedIn
              ? "API billing · Connected"
              : "API key revoked"
            : !signedIn
              ? "Signed out"
              : "Signed in · Plan use " + (plan ? "authorized" : "disabled")}
        {model && " · " + model}
      </div>
      {account.recovery && <p role="alert">{account.recovery}</p>}
      <div className="account-actions">
        {!api && (
          <button disabled={disabled} onClick={() => act("authorize", { id, consent: signedIn && !plan })}>
            {!signedIn ? "Sign in again" : plan ? "Reauthorize" : "Enable plan use"}
          </button>
        )}
        <UsageLink provider={provider} />
        {(api || signedIn || account.recovery) && (
          <button disabled={disabled} onClick={() => act("logout", { id })}>
            {api ? "Remove key" : account.recovery ? "Retry local sign-out" : "Sign out"}
          </button>
        )}
      </div>
      {paused && signedIn ? (
        <p>
          Usage paused. Check limits first.{" "}
          <button className="outline" disabled={disabled} onClick={() => act("resume", { id })}>
            Resume requests
          </button>
        </p>
      ) : (
        signedIn &&
        (api || plan) && (
          <>
            {!active && model && (
              <button className="outline" disabled={disabled} onClick={() => act("switch", { id, model })}>
                Use this account · {model}
              </button>
            )}
            <div className="model-row">
              {models && (
                <select
                  aria-label={"Model for " + label}
                  disabled={disabled}
                  value={selected}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Select a model</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
              <button className="outline" disabled={disabled} onClick={() => act("models", { id })}>
                {models ? "Refresh list" : "Load models"}
              </button>
            </div>
            {models && (
              <small>
                Listed by OpenAI. Verification sends one short test using
                {api ? " API billing" : " your plan or credits"} to check streaming and structured output.
              </small>
            )}
            {selected && (
              <button
                className="primary verify"
                disabled={disabled}
                onClick={() => act("select", { id, model: selected })}
              >
                Verify and use model
              </button>
            )}
            {usage?.total_tokens != null && (
              <small>Last verification used {usage.total_tokens} tokens.</small>
            )}
          </>
        )
      )}
    </section>
  );
}
