import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon, modifier } from "./icons";
import { validateFrame } from "../src/admission/policy";
import { segmentMessages } from "../../workspace/topics.mjs";
import { Entry, excerpt, kind, name } from "./context";

export function projection(art) {
  try {
    validateFrame({ items: art.projection, state: art.state });
  } catch {
    return "Preview unavailable";
  }
  const text = art.projection
    .map(({ type, props, binding }) => {
      if (type === "Text") return props.text;
      if (type === "Control")
        return props.label + " · " + (props.choices?.[art.state[binding]] ?? art.state[binding]);
      if (type === "Metric") return [props.label, props.value].join(" ");
      if (type === "Table") return props.values.map((v) => v.label + " " + v.score.toFixed(2)).join(", ");
      return props.label || type;
    })
    .join("   /   ");
  return text.length > 180 ? text.slice(0, 179).trimEnd() + "…" : text;
}

export function Modal({ children, close, title, className }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}

export function CheckCreation({ check }) {
  return (
    <Modal title="Creation not yet verified" close={() => {}}>
      <p>The save may have succeeded. Check the local server connection, then check the saved destination.
        This only reads the workspace and will not send a request.</p>
      <footer><button className="primary" onClick={check}>Check again</button></footer>
    </Modal>
  );
}

export function Search({ list, w, close, locate, switchTo }) {
  const [query, setQuery] = useState("");
  const resultsRef = useRef(null);
  const results = list.map((row, i) => ({
    icon: "workspace", label: row.name,
    detail: "Workspace " + (i + 1),
    action: () => switchTo(row.id),
  }));
  if (w) {
    for (const [i, s] of w.segments.entries()) {
      const last = segmentMessages(w, s).at(-1);
      results.push({
        icon: "topic", label: name(w, s.conversationId),
        detail: "Topic " + (i + 1) + " · " + kind(w, s) + " · " + (last ? excerpt(last) : "Empty"),
        action: () => locate(s.id),
      });
    }
    for (const a of w.artifacts.filter((a) => a.promoted))
      results.push({
        icon: "artifact", label: name(w, a.id),
        detail: "Artifact · Revision " + a.revision + " · " + projection(a),
        action: () => locate(a.id),
      });
    if (w.fork)
      results.push({ icon: "branch", label: name(w, w.fork.id), detail: "Branch draft", action: () => locate(w.fork.id) });
  }
  const matches = results.filter((r) =>
    (r.label + " " + r.detail).toLowerCase().includes(query.trim().toLowerCase()),
  );
  function choose(row) {
    close();
    row.action();
  }
  return (
    <Modal close={close} title="Quick search" className="search">
      <div className="search-field">
        <Icon name="search" size={19} />
        <input
          type="search"
          autoFocus
          placeholder="Title or excerpt"
          aria-label="Find"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              e.preventDefault();
              close();
            }
            if (e.key === "Enter" && matches.length) choose(matches[0]);
            if (e.key === "ArrowDown" && matches.length) {
              e.preventDefault();
              resultsRef.current.firstElementChild.focus();
            }
          }}
        />
      </div>
      <div ref={resultsRef} className="matches" onKeyDown={e => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const next = e.key === "ArrowDown" ? e.target.nextElementSibling : e.target.previousElementSibling;
          (next || e.currentTarget.closest("dialog").querySelector("input")).focus();
        }
      }}>
        {matches.map((r, i) => (
          <button key={i} onClick={() => choose(r)}>
            <Icon name={r.icon} size={18} />
            <b>{r.label}</b>
            <small>{r.detail}</small>
          </button>
        ))}
        {!matches.length && <p role="status">No matches. Try a shorter title or an excerpt.</p>}
      </div>
      <footer>
        <small>Use the arrow keys to choose a result. Enter opens it.</small>
        <button onClick={close}>Cancel</button>
      </footer>
    </Modal>
  );
}

export function Compose({ w, review, close, confirm }) {
  const [title, setTitle] = useState("Synthesis " + (w.conversations.length + 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal close={() => !busy && close()} title="New discussion">
      <label>
        Destination in {w.name}
        <input value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
      </label>
      <p>These fixed copies will be attached to the first draft. The original Topics stay independent.</p>
      {review.attachments.map((ref) => (
        <Entry key={ref.id} w={w} entry={ref} />
      ))}
      <footer>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={busy || !title.trim()}
          onClick={async () => {
            setBusy(true);
            try {
              await confirm(title);
            } catch (e) {
              setError(e.message);
              setBusy(false);
            }
          }}
        >
          {busy ? "Creating…" : "Create discussion"}
        </button>
      </footer>
    </Modal>
  );
}

export function Mark() {
  return (
    <svg className="mark" width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path
        d="M6 7h7v7H6zM15 14h7v7h-7zM13 10h5v4M9 14v4h6"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Welcome() {
  return (
    <div className="welcome">
      <div className="welcome-mark" aria-hidden="true">
        <svg width="188" height="64" viewBox="0 0 188 64" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M20 32h50m48 0h14c14 0 6-20 20-20h12m-46 20h14c14 0 6 20 20 20h12" />
          <rect x="7" y="25" width="14" height="14" rx="4" fill="var(--paper)" />
          <rect x="164" y="5" width="14" height="14" rx="4" fill="var(--paper)" />
          <rect x="164" y="45" width="14" height="14" rx="4" fill="var(--mint)" stroke="var(--teal)" />
        </svg>
        <Mark />
      </div>
      <h2>What are you thinking about?</h2>
      <p>Start with a question. Branch into new topics as you go.</p>
    </div>
  );
}

export function SendHint() {
  return <small className="send-hint"><kbd>{modifier} Enter</kbd> to send</small>;
}

export function WorkspaceMenu({ list, current, disabled, switchTo, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const menu = ref.current;
    const trigger = document.querySelector('[aria-controls="workspaces"]');
    function outside(event) {
      if (!menu.contains(event.target) && !trigger.contains(event.target)) close();
    }
    function escape(event) {
      if (event.key === "Escape") {
        close();
        trigger.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [close]);
  return (
    <aside id="workspaces" className="sidebar" ref={ref} aria-label="Workspaces">
      <h2>Workspaces</h2>
      {list.map((row, i) => (
        <button key={row.id} disabled={disabled} aria-current={current === row.id}
          onClick={() => { switchTo(row.id); close(); }}>
          <Icon name={current === row.id ? "check" : "workspace"} />
          <span>{row.name}</span><small>{i+1}</small>
        </button>
      ))}
      {children}
    </aside>
  );
}
