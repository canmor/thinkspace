import React, { useEffect, useRef, useState } from "react";
import { validateFrame } from "../src/admission/policy";
import { segmentMessages } from "../../workspace/topics.mjs";
import { Entry, excerpt, kind, name } from "./context";

export function projection(art) {
  try {
    validateFrame({ items: art.projection, state: art.state });
  } catch {
    return "Preview unavailable";
  }
  return art.projection
    .map(({ type, props, binding }) => {
      if (type === "Text") return props.text;
      if (type === "Control")
        return props.label + " · " + (props.choices?.[art.state[binding]] ?? art.state[binding]);
      if (type === "Metric") return [props.label, props.value].join(" ");
      if (type === "Table") return props.values.map((v) => v.label + " " + v.score.toFixed(2)).join(", ");
      return props.label || type;
    })
    .join("   /   ")
    .slice(0, 180);
}

function Modal({ children, close, title }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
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
  const results = list.map((row, i) => ({
    label: row.name,
    detail: "Workspace " + (i + 1),
    action: () => switchTo(row.id),
  }));
  if (w) {
    for (const [i, s] of w.segments.entries()) {
      const last = segmentMessages(w, s).at(-1);
      results.push({
        label: name(w, s.conversationId),
        detail: "Topic " + (i + 1) + " · " + kind(w, s) + " · " + (last ? excerpt(last) : "Empty"),
        action: () => locate(s.id),
      });
    }
    for (const a of w.artifacts.filter((a) => a.promoted))
      results.push({
        label: name(w, a.id),
        detail: "Artifact · Revision " + a.revision + " · " + projection(a),
        action: () => locate(a.id),
      });
    if (w.fork)
      results.push({ label: name(w, w.fork.id), detail: "Branch draft", action: () => locate(w.fork.id) });
  }
  const matches = results.filter((r) =>
    (r.label + " " + r.detail).toLowerCase().includes(query.trim().toLowerCase()),
  );
  function choose(row) {
    close();
    row.action();
  }
  return (
    <Modal close={close} title="Quick search">
      <input
        type="search"
        autoFocus
        placeholder="Find a workspace, Topic or Artifact"
        aria-label="Find"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && matches.length) choose(matches[0]);
        }}
      />
      <div className="matches">
        {matches.map((r, i) => (
          <button key={i} onClick={() => choose(r)}>
            <b>{r.label}</b>
            <small>{r.detail}</small>
          </button>
        ))}
        {!matches.length && <p>No matches</p>}
      </div>
      <footer>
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
          Create discussion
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
