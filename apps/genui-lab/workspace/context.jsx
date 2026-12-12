import React, { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { decodeEnvelope } from "../src/envelope";
import { compile, history } from "../../workspace/domain.mjs";
import { segmentAt } from "../../workspace/topics.mjs";

export function kind(w, s) {
  if (s.endAtMessageId) return "Shared history";
  const branch = w.conversations.find((c) => c.id === s.conversationId)?.parent;
  if (s.startAfterMessageId) return branch ? "Branch continuation" : "Continuation";
  return branch ? "Branch" : "Conversation";
}
export function name(w, id) {
  const c = w.conversations.findIndex((c) => c.id === id);
  if (c >= 0) return w.conversations[c].title + " · C" + (c + 1);
  const a = w.artifacts.filter((a) => a.promoted);
  const index = a.findIndex((a) => a.id === id);
  return index >= 0
    ? a[index].title + " · A" + (index + 1)
    : w.fork?.id === id
      ? "Fork of " + name(w, w.fork.conversationId)
      : "Unavailable source";
}
export function excerpt(m) {
  let text = m.content,
    type = "";
  if (m.role === "assistant") {
    try {
      const { blocks, view } = decodeEnvelope(m.content);
      text = blocks
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join(" ");
      if (view) type = text ? "Interactive + text · " : "Interactive response";
    } catch {
      return "Response unavailable";
    }
  }
  text = text.replace(/\s+/g, " ").trim();
  return type + (text.length > 85 ? text.slice(0, 85) + "…" : text);
}
export function label(w, m) {
  const c = w.conversations.find((c) => c.id === m.conversation);
  const s = segmentAt(w, m.id);
  return [
    name(w, m.conversation),
    s && kind(w, s),
    "#" + (c ? c.messages.findIndex((v) => v.id === m.id) + 1 : "?"),
    m.role === "assistant" ? "Assistant" : "User",
    excerpt(m),
  ]
    .filter(Boolean)
    .join(" · ");
}
function Message({ w, m }) {
  let body;
  try {
    body =
      m.role === "user"
        ? m.content
        : decodeEnvelope(m.content).blocks.map((b, i) =>
            b.type === "text" ? (
              <p key={i}>{b.text}</p>
            ) : (
              <details key={i}>
                <summary>Original interactive specification and initial overrides</summary>
                <pre>
                  {b.source}
                  {"\n"}
                  {JSON.stringify(b.state)}
                </pre>
              </details>
            ),
          );
  } catch {
    body = "Cannot decode this response.";
  }
  return (
    <details>
      <summary>{label(w, m)}</summary>
      <div className="source-body">{body}</div>
    </details>
  );
}
export function Values({ value, title = "Captured" }) {
  return (
    <div className="values">
      <b>
        {title} · Revision {value.revision}
      </b>
      {Object.keys(value.state).map(key => {
        const field = displayField(value, key);
        return (
          <span key={key}>
            {field.label} <strong>{field.value}</strong>
          </span>
        );
      })}
      <details>
        <summary>Specification, state and output</summary>
        <pre>
          {JSON.stringify(value.state)}
          {"\n"}
          {value.source}
          {"\n"}
          {JSON.stringify(value.projection, null, 2)}
        </pre>
      </details>
    </div>
  );
}
// Match by binding and resolve labels against each revision. A renamed
// control or a changed set of choices must not hide the captured value.
function displayField(artifact, key) {
  const props = artifact.projection?.find(i => i.type === "Control" && i.binding === key)?.props;
  const raw = artifact.state[key];
  return { label: props?.label || key, value: props?.choices?.[raw] ?? raw ?? "—" };
}

export function ValueComparison({ capture, live }) {
  const keys = new Set([...Object.keys(capture.state), ...Object.keys(live.state)]);
  return (
    <div className="comparison">
      <table aria-label="Captured and live values">
        <thead><tr><th scope="col">Parameter</th><th scope="col">Captured</th><th scope="col">Live</th></tr></thead>
        <tbody>
          <tr><th scope="row">Revision</th><td>{capture.revision}</td><td>{live.revision}</td></tr>
          {[...keys].map(key => {
            const before = displayField(capture, key);
            const now = displayField(live, key);
            return <tr key={key}>
              <th scope="row">{before.label}{before.label !== now.label && " → " + now.label}</th>
              <td>{before.value}</td>
              <td className={before.value !== now.value ? "different" : ""}>{now.value}</td>
            </tr>;
          })}
        </tbody>
      </table>
      <details>
        <summary>Specification, state and output</summary>
        <Values value={capture}/>
        <Values value={live} title="Live"/>
      </details>
    </div>
  );
}

export function Live({ watch, current, title }) {
  const art = useSyncExternalStore(watch, current);
  return art && <Values value={art} title={title || "Live"} />;
}
const scopes = {
  historical: "Historical evidence",
  persistent: "Persistent reference",
  attachment: "Explicit attachment",
};
export function Entry({ w, entry: e }) {
  const art = e.representation === "artifact";
  return (
    <div className="entry">
      <b>
        {scopes[e.scope] || "Snapshot"} · {name(w, e.source)}
      </b>
      <div>
        {art
          ? "Artifact"
          : e.representation === "message"
            ? "Individual message"
            : "Conversation path · fixed snapshot"}
      </div>
      {e.values.length === 0 && <small>No additional values</small>}
      {e.values.map((v, i) => (art ? <Values key={i} value={v} /> : <Message w={w} key={v.id} m={v} />))}
    </div>
  );
}
export function Envelope({ w, context, submitted = false }) {
  if (!context) return <p>Context unavailable</p>;
  return (
    <div className="envelope">
      <b>{submitted ? "Submitted · fixed at acceptance" : "Draft preview · before sending"}</b>
      {context.included.map((e, i) =>
        e.representation !== "history" ? (
          <Entry key={i} w={w} entry={e} />
        ) : (
          <React.Fragment key={i}>
            {[true, false].map((inherited) => {
              const messages = e.values.filter((m) => (m.conversation !== e.source) === inherited);
              return (
                <details key={String(inherited)}>
                  <summary>
                    {inherited ? "Inherited" : "Current"} history · {messages.length}
                  </summary>
                  {messages.map((m) => (
                    <Message key={m.id} w={w} m={m} />
                  ))}
                </details>
              );
            })}
          </React.Fragment>
        ),
      )}
      {context.excluded.map((x, i) => {
        const m = w.conversations.flatMap((c) => c.messages).find((m) => m.id === x.message);
        return (
          <p key={i}>
            Omitted · {x.reason} · {m && label(w, m)}
          </p>
        );
      })}
      <details>
        <summary>Compiled context JSON</summary>
        <pre>{JSON.stringify(context, null, 2)}</pre>
      </details>
    </div>
  );
}
// The prospective child has no own messages or references. Only its history
// container receives a new identity when the server accepts the fork.
export function draftContext(w, target, attachments) {
  const art = target.kind === "refine" && w.artifacts.find((a) => a.id === target.id);
  const node =
    target.kind === "fork"
      ? {
          id: w.fork.id,
          parent: { conversation: w.fork.conversationId, message: w.fork.anchor },
          messages: [],
          references: [],
        }
      : w.conversations.find((c) => c.id === (art ? art.origin.conversation : target.id));
  return compile(w, node, 64000, attachments);
}
export function Inspector({ w, target, draft, preview, attachArtifact, disabled, children }) {
  const [open, setOpen] = useState(false);
  let output;
  if (open) {
    try {
      output = <Envelope w={w} context={draftContext(w, target, draft.attachments)} />;
    } catch (e) {
      output = <p role="alert">{e.message}</p>;
    }
  }
  return (
    <details className="inspector" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Context inspector</summary>
      {open && (
        <>
          <small>Destination · {name(w, target.id)}</small>
          <label>
            Attach a conversation or message
            <select
              disabled={disabled}
              value=""
              onChange={(event) => {
                const [id, mid] = JSON.parse(event.target.value);
                const path = history(
                  w,
                  w.conversations.find((c) => c.id === id),
                );
                preview(id, mid ? [path.find((m) => m.id === mid)] : path, Boolean(mid));
              }}
            >
              <option value="" disabled>
                Choose a snapshot
              </option>
              {w.conversations.map((c) => (
                <optgroup key={c.id} label={name(w, c.id)}>
                  <option value={JSON.stringify([c.id])}>
                    {name(w, c.id)} · Full current conversation · {history(w, c).length} messages
                  </option>
                  {c.messages.map((m) => (
                    <option key={m.id} value={JSON.stringify([c.id, m.id])}>
                      {label(w, m)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {w.artifacts.some(a=>a.promoted) && <label>Capture an Artifact
            <select value="" disabled={disabled} onChange={event=>attachArtifact(w.artifacts.find(a=>a.id===event.target.value))}>
              <option value="" disabled>Attach current values…</option>
              {w.artifacts.filter(a=>a.promoted).map(a=><option key={a.id} value={a.id}>{name(w,a.id)} · Revision {a.revision}</option>)}
            </select>
          </label>}
          {children}
          {output}
        </>
      )}
    </details>
  );
}
export function Preview({ w, source, close, attach, disabled }) {
  const dialog = useRef(null);
  useLayoutEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={dialog} onCancel={close} aria-labelledby="preview-title">
      <h2 id="preview-title">
        {source.single
          ? "Individual message"
          : source.historical
            ? "Historical path"
            : "Full current conversation"}{" "}
        · {name(w, source.id)}
        {!source.single && <> · {source.values.length} messages</>}
      </h2>
      <p>
        {source.single
          ? "Original message only. Live Artifact changes are separate."
          : "All segments and inherited messages through the last entry shown. This preview is fixed."}
      </p>
      {!source.single && source.values.length > 0 && <p>Through {label(w, source.values.at(-1))}</p>}
      {source.values.map((m) => (
        <Message key={m.id} w={w} m={m} />
      ))}
      <footer>
        <span>{source.replace ? "Replace snapshot for" : "Attach to"} <b>{name(w, source.target.id)}</b></span>
        <button onClick={close}>Cancel</button>
        <button className="primary" disabled={disabled} onClick={attach}>
          {source.replace ? "Replace with full path" : "Attach to current request"}
        </button>
      </footer>
    </dialog>
  );
}
