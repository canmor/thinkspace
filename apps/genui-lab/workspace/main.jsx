import {Entry, Envelope, Inspector, Preview, Values, Live, draftContext, kind, name as sourceName} from "./context";
import {Navigation, Messages, activity, restore, persist, summary} from "./navigation";
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ReactFlow, Background, Controls, Handle, Position, useReactFlow, ReactFlowProvider } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./workspace.css";
import { compatibility } from "../../workspace/integrity.mjs";
import { migrateControls, matchesBaseline } from "../../workspace/artifact.mjs";
import { RestrictedClient } from "../src/admission/client";
import { Surface, ArtifactBoundary } from "../src/surface";
import { describeFailure, recoveryText } from "./recovery.mjs";
import { decodeEnvelope } from "../src/envelope";
import {
  conversation,
  history,
  snapshot,
} from "../../workspace/domain.mjs";

import {
  addTopic, place, segmentAt, segmentMessages, segmentPath, targetExists, targetKey,
} from "../../workspace/topics.mjs";

async function api(op, data = {}) {
  const response = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...data }),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
async function evaluate(source, state) {
  const client = new RestrictedClient();
  try {
    return await client.request({
      kind: "open",
      protocol: "oui",
      source,
      ...(state ? { state } : {}),
    });
  } finally {
    client.close();
  }
}
async function artifactValue(art, version = art, state = version.state) {
  compatibility(art);
  const frame = await evaluate(version.source, state);
  return {
    revision: version.revision,
    protocol: art.protocol,
    catalog: art.catalog,
    policy: "1.5.0",
    source: version.source,
    state: frame.state,
    projection: frame.items,
  };
}
function RevisionDetails({ title, children, reveal }) {
  const [open, setOpen] = useState(Boolean(reveal));
  return (
    <details open={reveal || undefined} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{title}</summary>
      {open && children}
    </details>
  );
}
function MessageBlocks({ message, render }) {
  try {
    return decodeEnvelope(message.content).blocks.map(render);
  } catch (e) {
    return <p role="alert">Historical response unavailable: {e.message}</p>;
  }
}
function checkRenderer(frame) {
  const root = createRoot(document.createElement("div"));
  let failure;
  try {
    flushSync(() =>
      root.render(
        <ArtifactBoundary
          onFailure={(message) => {
            failure = message;
          }}
        >
          <Surface frame={frame} change={() => {}} />
        </ArtifactBoundary>,
      ),
    );
    if (failure) throw Error(failure);
  } finally {
    root.unmount();
  }
}
function Interactive({ artifact, onChange, onChangeFrame, onError, disabled }) {
  const [frame, setFrame] = useState(null),
    session = React.useRef(null);
  const dragging = React.useRef(false);
  const pending = React.useRef(new Map());
  const [epoch, reopen] = useState(0);
  useEffect(() => {
    let active = true;
    setFrame(null);
    const client = new RestrictedClient();
    session.current = client;
    client
      .request({
        kind: "open",
        protocol: "oui",
        source: artifact.source,
        state: artifact.state,
      })
      .then((f) => {
        if (active) setFrame(f);
      })
      .catch((e) => {
        if (active) onError(e.message);
      });
    return () => {
      active = false;
      if (session.current === client) session.current = null;
      client.close();
    };
  }, [artifact.id, artifact.revision, epoch]);
  if (!frame) return <p>Validating artifact…</p>;
  function change(key, value) {
    pending.current.set(key, value);
    if (dragging.current) return;
    onChange(async () => {
      dragging.current = true;
      try {
        while (pending.current.size) {
          const [binding, latest] = pending.current.entries().next().value;
          pending.current.delete(binding);
          if (!session.current) break;
          const next = await session.current.request({
            kind: "change", key: binding, value: latest,
          });
          setFrame(next);
          await onChangeFrame(next);
        }
      } catch (error) {
        pending.current.clear();
        reopen(n => n + 1);
        throw error;
      } finally {
        dragging.current = false;
      }
    });
  }
  return (
    <fieldset disabled={disabled && !dragging.current}>
      <ArtifactBoundary onFailure={onError}>
        <Surface frame={frame} change={change} />
      </ArtifactBoundary>
    </fieldset>
  );
}
const inProgress = r => ["accepted", "running"].includes(r.status);
const sameTarget = (a, b) => a?.kind === b?.kind && a?.id === b?.id;

function CanvasNode({ data, selected }) {
  return (
    <div className={"topic-card" + (selected ? " is-selected" : "")}>
      <Handle type="target" position={Position.Left} />
      <div className="node-heading">
        <strong>{data.title}</strong>
        <small>{data.kind}</small>
        <button className="nodrag" onClick={data.focus}>Open Focus</button>
      </div>
      <div className="overview">
        {data.status && <button className="nodrag" onClick={e => { e.stopPropagation(); data.visit(); }}>{data.status}</button>}
        {data.draft && <small>Draft available</small>}
        {!data.content && <div>{data.summary}</div>}
      </div>
      {data.content && <div className="node-content nodrag nowheel nopan" onClick={event => event.stopPropagation()}>{data.content}</div>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { topic: CanvasNode };

function Reveal({ id, group, positions }) {
  const flow = useReactFlow();
  useEffect(() => {
    if (!id) return;
    const p = positions[id]?.position;
    if (!p) return;
    const frame = requestAnimationFrame(() => {
      if (group && innerWidth >= 700) {
        flow.fitView({ nodes: group.map(id => ({ id })), maxZoom: 1, padding: 0.14, duration: 180 });
      } else {
        flow.setCenter(p.x + 195, p.y + Math.min(300, innerHeight * 0.31), { zoom: 1, duration: 180 });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [id, flow]);
  return null;
}

function Canvas({ w, selected, reveal, select, move, focus, render, items, drafts, visit, viewport }) {
  const [drag, setDrag] = useState(null);
  const [measurements, setMeasurements] = useState({});
  const nodes = [
    ...w.segments.map(s => ({
      id: s.id,
      title: w.conversations.find(c => c.id === s.conversationId).title,
      kind: kind(w,s), summary: summary(segmentMessages(w,s)),
    })),
    ...w.artifacts.filter(a => a.promoted).map(a => ({ ...a, kind: "Artifact", summary: "Revision " + a.revision + " · " + sourceName(w,a.origin.conversation) })),
    ...(w.fork ? [{ id: w.fork.id, title: "Branch of " + w.conversations.find(c => c.id === w.fork.conversationId).title, kind: "Fork draft", summary: "From " + sourceName(w,w.fork.conversationId) }] : []),
  ];
  function badge(id) {
    const item = items.find(i => i.id === id && i.waiting) || items.find(i => i.id === id && i.unseen);
    return {status:item?.state, visit:() => visit(item), draft:drafts.some(d => d.target.id === id)};
  }
  const links = [];
  for (const s of w.segments) {
    if (s.startAfterMessageId)
      links.push([segmentAt(w, s.startAfterMessageId).id, s.id, "continues"]);
  }
  for (const c of w.conversations) {
    if (c.parent) links.push([segmentAt(w, c.parent.message).id, c.id, "branch"]);
    for (const ref of c.references) {
      const source = ref.representation === "message" ? segmentAt(w, ref.values[0].id)?.id : ref.source;
      if (source) links.push([source, c.id, "context"]);
    }
  }
  for (const a of w.artifacts.filter(a => a.promoted))
    links.push([segmentAt(w, a.origin.message).id, a.id, "derived"]);
  if (w.fork) links.push([segmentAt(w, w.fork.anchor).id, w.fork.id, "draft"]);
  return (
    <ReactFlow
      nodeTypes={nodeTypes}
      nodes={nodes.map(n => ({
        id: n.id, type: "topic", selected: n.id === selected,
        className: n.kind === "Artifact" ? "artifact-node" : "",
        data: { ...n, ...badge(n.id), content: render(n.id), focus: () => focus(n.id) },
        dragHandle: ".node-heading",
        measured: measurements[n.id],
        position: n.id === drag?.id ? drag.position : w.placements[n.id].position,
      }))}
      edges={links.map(([source, target, label], i) => ({
        id: JSON.stringify([source, target, label, i]), source, target, label,
        markerEnd: { type: "arrowclosed" },
        style: { strokeDasharray: label === "context" || label === "draft" ? "5 3" : undefined },
      }))}
      onMoveEnd={(_,viewport) => persist(w.id,{viewport})}
      defaultViewport={viewport || { x: 20, y: 20, zoom: 1 }}
      minZoom={0.3}
      onNodeClick={(_, n) => select(n.id)}
      onNodesChange={changes => {
        const measured = changes.filter(change => change.type === "dimensions" && change.dimensions);
        if (measured.length)
          setMeasurements(previous => {
            const next = { ...previous };
            for (const { id, dimensions } of measured) next[id] = dimensions;
            return next;
          });
      }}
      onNodeDrag={(_, n) => setDrag({ id: n.id, position: n.position })}
      onNodeDragStop={(_, n) => {
        move(n.id, n.position).finally(() => setDrag(null));
      }}
    >
      <Reveal id={reveal.id} group={reveal.group} key={reveal.sequence} positions={w.placements} />
      <Controls />
      <Background />
    </ReactFlow>
  );
}

function emptyDraft(target) {
  return { target, revision: null, text: "", attachments: [] };
}
function composerLabel(target) {
  return target.kind === "refine" ? "Refinement request" : "Message";
}

async function admitResult(request, generation) {
  let category = "provider";
  try {
    if (!generation.raw) throw Error(generation.diagnostic || "No complete model response");
    category = "envelope";
    const { blocks, view, state } = decodeEnvelope(generation.raw);
    category = "admission";
    let frame = view ? await evaluate(view.source, state) : null;
    if (request.refinement) {
      category = "revision";
      if (!view) throw Error("Revision has no UI");
      category = "evaluation";
      const previous = await evaluate(request.refinement.source, request.refinement.state);
      category = "revision";
      const migrated = migrateControls(previous, frame);
      category = "evaluation";
      frame = await evaluate(view.source, migrated);
    }
    category = "evaluation";
    if (frame) checkRenderer(frame);
    return {
      block: blocks.findIndex(b => b.type === "ui"),
      frame: frame ? { source: view.source, state: frame.state, projection: frame.items } : null,
    };
  } catch (error) {
    if (category === "admission" && /Division by zero|Numeric operands|Boolean condition|Runtime deadline|Worker failed/.test(error.message))
      category = "evaluation";
    return { diagnostic: error.message, category };
  }
}
function CapturedSource({ artifact, capture, watch, current, update, disabled }) {
  const live = useSyncExternalStore(watch, current) || artifact;
  if (!live || matchesBaseline(live, capture)) return null;
  return <><small className="changed">Source changed since capture</small>
    <Values value={live} title="Live"/><button onClick={update} disabled={disabled}>Update to current</button></>;
}

function RequestStatus({ w, request: r, generation, older, busy, occupied, error, capturing, revise, run, watch, current }) {
  const waiting = inProgress(r);
  const [title, guidance] = waiting ? ["Waiting for reply"] : describeFailure(r, generation);
  const retryable = r.status === "failed" || r.status === "interrupted";
  // Slider commits notify subscribers without rerendering App. Only a change
  // in eligibility needs to refresh this panel, not each new frame.
  const stale = useSyncExternalStore(watch, () =>
    retryable && Boolean(r.refinement) && !matchesBaseline(current(), r.refinement));
  const canRetry = retryable && !stale;
  return (
    <details data-result={r.id} className={waiting ? "request-status" : "request-status failure"}
      open={!older || waiting}>
      <summary>{older && !waiting ? "Earlier request · " : ""}{title}{stale && " · Artifact changed"}</summary>
      {waiting ? <>
        <p>{r.prompt}</p>
        {error && <button onClick={() => run(false)}>
          {r.status === "running" ? "Save result again" : "Start accepted request"}
        </button>}
      </> : <>
        <p role="status">{r.refinement ? "This attempt left the artifact unchanged." : "No artifact was created."} {guidance}</p>
        {stale && (
          <p>The revision or values changed. Retry is unavailable. Create a revised request using the current artifact.</p>
        )}
        <div className="composer-actions">
          {canRetry &&
            <button disabled={busy} onClick={() => run(true)}>Retry original request</button>}
          <button disabled={busy || occupied || capturing}
            onClick={revise}>Create revised request</button>
        </div>
        <small>{canRetry && "Retry repeats the saved input. "}
          {occupied ? "Finish or clear the current draft before revising." :
            "Review and edit the new draft before sending with current context."}</small>
        <details>
          <summary>Original request · {r.attempts.length} attempt{r.attempts.length === 1 ? "" : "s"}</summary>
          <p>{r.prompt}</p>
          {r.attempts.map(a => <p key={a.id}>{a.diagnostic}</p>)}
        </details>
      </>}
      <details>
        <summary>Submitted context</summary>
        <Envelope w={w} context={r.input.context} submitted/>
      </details>
    </details>
  );
}

// Read the same committed revision as the inspector, even when it is closed.
// Slider saves intentionally bypass App. Bind the click to this render.
function SendButton({ watch, current, send, disabled, refine }) {
  const artifact = useSyncExternalStore(watch, current);
  return <button className="primary" disabled={disabled} onClick={() => send(artifact)}>
    {refine ? "Regenerate artifact" : "Send message"}
  </button>;
}

function App() {
  const [record, setRecord] = useState(null);
  const [source,setSource] = useState(null);
  const [seen,setSeen] = useState([]);
  const initial = useRef(null);
  const [list, setList] = useState([]);
  const [selected, select] = useState("");
  const [active, setActive] = useState(null);
  const [focus, setFocus] = useState(null);
  const [reveal, setReveal] = useState({ id: null, sequence: 0 });
  const [name, setName] = useState("Architecture Exploration");
  const [optimistic, setOptimistic] = useState({});
  const [accepting, setAccepting] = useState(null);
  const [error, setError] = useState("");
  const [forkPrompt, setForkPrompt] = useState(null);
  const [captures, setCaptures] = useState({});
  const captureOperations = useRef({});
  const committed = useRef(null);
  const edits = useRef({});
  const writes = useRef(Promise.resolve());
  const executions = useRef(new Set());
  const conflictFrames = useRef(new Map());
  const sending = useRef(null);
  const subscribers = useRef(new Set());
  const watchArtifact = React.useCallback(callback => {
    subscribers.current.add(callback);
    return () => subscribers.current.delete(callback);
  }, []);
  const w = record && committed.current?.value;
  const busy = accepting !== null || Boolean(w?.requests.some(inProgress));

  useEffect(() => {
    if (w) persist(w.id,{active,selected,focus,seen});
  },[w?.id,active,selected,focus,seen]);
  function visit(item) {
    if (!item.waiting) setSeen(prev => [...new Set([...prev,item.token])]);
    select(item.id);
    setReveal(prev => ({id:item.id,sequence:prev.sequence+1,item}));
  }
  useEffect(() => {
    const item = reveal.item;
    if (!item && !reveal.editor) return;
    const frame = requestAnimationFrame(() => {
      const el = reveal.editor
        ? Array.from(document.querySelectorAll("[data-editor]")).find(el => el.dataset.editor === reveal.id)
        : Array.from(document.querySelectorAll("[data-result]")).find(el =>
            el.dataset.result === (item.message || item.request));
      if (!el) return;
      if (el.tagName === "DETAILS") el.open = true;
      if (item) el.animate([{backgroundColor:"#ffe5a6"},{backgroundColor:"transparent"}], { duration:1800 });
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        if (parent.matches("details")) parent.open = true;
        if (parent.matches(".messages,.node-content,.focus"))
          parent.scrollTop += (el.getBoundingClientRect().top - parent.getBoundingClientRect().top) /
            (parent.getBoundingClientRect().width / parent.offsetWidth) - 8;
      }
    });
    return () => cancelAnimationFrame(frame);
  },[reveal]);
  function show(id, editor = false) {
    select(id);
    setReveal(prev => ({ id, editor, sequence: prev.sequence + 1 }));
  }
  function apply(next, notify = true) {
    if (next.value.id !== committed.current?.value.id ||
        next.revision < committed.current.revision) return;
    committed.current = next;
    if (notify) setRecord(next);
    for (const callback of subscribers.current) callback();
  }
  function enqueue(fn) {
    const result = writes.current.then(fn);
    writes.current = result.catch(error => setError(error.message));
    return result;
  }
  function edit(fn, notify = true) {
    return enqueue(async () => {
      const base = committed.current;
      const next = structuredClone(base.value);
      const result = fn(next);
      const { revision } = await api("save", { value: next, revision: base.revision });
      apply({ value: next, revision }, notify);
      return result;
    });
  }
  function open(next) {
    committed.current = next;
    conflictFrames.current.clear();
    setRecord(next);
    const view = restore(next.value);
    initial.current = view.viewport;
    setSeen(view.seen);
    setSource(null);
    setActive(view.active);
    select(view.selected);
    setReveal(prev => ({id:view.viewport ? null : view.active.id,sequence:prev.sequence+1}));
    setFocus(view.focus);
    edits.current = {};
    setOptimistic({});
    captureOperations.current = {};
    setCaptures(captureOperations.current);
    setForkPrompt(null);
    setError("");
    try { localStorage.setItem("workspace", next.value.id); } catch { setError("Browser storage unavailable. Reopen workspaces manually."); }
  }
  function changeWorkspace(load) {
    function checkDrafts() {
      if (sending.current) throw Error("Workspace switching pauses while submitting.");
      const current = committed.current?.value;
      if (current && Object.values(edits.current).some(draft => targetExists(current, draft.target)))
        throw Error("A draft has not been saved. Choose Save draft again before switching workspaces.");
    }

    return enqueue(async () => {
      checkDrafts();
      const next = await load();
      checkDrafts();
      open(next);
    }).catch(() => {});
  }
  useEffect(() => {
    enqueue(async () => {
      const rows = await api("list");
      setList(rows);
      let last;
      try { last = localStorage.getItem("workspace"); } catch { return; }
      if (rows.some(row => row.id === last)) open(await api("read", { id: last }));
    });
  }, []);

  function currentDraft(target, value = w) {
    const key = targetKey(target);
    return edits.current[key] || value?.drafts[key] || emptyDraft(target);
  }
  function updateDraft(target, change) {
    const key = targetKey(target);
    const submission = sending.current?.key === key ? sending.current : null;
    const isTextEdit = Object.hasOwn(change, "text");
    if (submission && !isTextEdit) return;
    const base = submission ? emptyDraft(target) : currentDraft(target, committed.current.value);
    const draft = { ...base, target, ...change, revision: crypto.randomUUID() };
    edits.current = { ...edits.current, [key]: draft };
    setOptimistic(edits.current);
    const saved = submission
      ? submission.enqueued.then(() => saveDraft(draft, true, submission.workspaceId))
      : saveDraft(draft, captureOperations.current[key]?.pending && isTextEdit);
    saved.catch(() => {});
    return saved;
  }
  function saveDraft(draft, keepSavedAttachments = false, workspaceId = committed.current.value.id) {
    const key = targetKey(draft.target);
    return edit(next => {
      if (next.id !== workspaceId) throw Error("The draft's workspace changed.");
      const target = persistedTarget(draft.target);
      const destination = targetKey(target);
      next.drafts[destination] = {
        ...draft,
        target,
        attachments: keepSavedAttachments ? next.drafts[destination]?.attachments ?? [] : draft.attachments,
      };
    }).then(() => {
      const redirected = targetKey(persistedTarget(draft.target));
      const next = { ...edits.current };
      for (const id of new Set([key, redirected])) {
        if (next[id]?.revision === draft.revision) delete next[id];
      }
      edits.current = next;
      setOptimistic(next);
    });
  }

  async function perform(id, request, retry = false) {
    const key = id + ":" + request.id;
    if (executions.current.has(key)) return;
    executions.current.add(key);
    try {
      const { attemptId } = await enqueue(async () => {
        const result = await api("run", {
          id, requestId: request.id, retry,
          previousAttemptId: request.attempts.at(-1)?.id ?? null,
        });
        if (result.conflict && committed.current.value.id === id) {
          // Another writer may have changed state without changing the content
          // revision. Reopen only this surface with the server's committed frame.
          conflictFrames.current.set(request.target.id, result.record.revision);
          setError(result.conflict);
        }
        apply(result.record);
        return result;
      });
      if (!attemptId) return;
      const generation = await api("result", { id, requestId: request.id, attemptId });
      if (!generation) return;
      const candidate = await admitResult(request, generation);
      try {
        await enqueue(async () => apply(await api("finish", {
          id, requestId: request.id, attemptId, candidate,
        })));
      } catch (error) {
        setError("Result has not been saved. Choose Save result again. " + error.message);
      }
    } catch (error) {
      setError(error.message);
    } finally {
      executions.current.delete(key);
    }
  }
  // A reopened tab can finish an attempt still retained by this server. The server
  // marks unfinished attempts interrupted on process restart before serving reads.
  useEffect(() => {
    for (const r of w?.requests.filter(inProgress) || []) void perform(w.id, r);
  }, [w?.id]);

  function send(target, draft, artifact) {
    const key = targetKey(target);
    if (sending.current || busy || captureOperations.current[key]) return;
    // Fix the displayed input before waiting for any earlier writes or Worker
    // operations. The server still recompiles and compares at acceptance.
    const id = w.id;
    let input;
    try {
      input = { id, submissionKey: draft.revision, draft,
        context: draftContext(w, target, draft.attachments) };
      if (target.kind === "refine") {
        const { revision, state, source } = artifact;
        input.baseline = { revision, state, source };
      }
    } catch (error) {
      setError(error.message);
      return;
    }
    const enqueued = Promise.withResolvers();
    sending.current = { key, workspaceId: id, enqueued: enqueued.promise };
    setAccepting(key);
    setError("");
    const accept = () => enqueue(async () => {
      if (committed.current.value.id !== id) throw Error("The active workspace changed");
      let result;
      try {
        result = await api("accept", input).catch(async original => {
          const latest = await api("read", { id });
          if (!latest.value.requests.some(r => r.submissionKey === draft.revision)) throw original;
          return api("accept", input);
        });
      } catch (error) {
        const later = edits.current[key];
        if (later && later.revision !== draft.revision) {
          const attachments = committed.current.value.drafts[key]?.attachments ?? [];
          edits.current = { ...edits.current, [key]: { ...later, attachments } };
          setOptimistic(edits.current);
        }
        throw error;
      }
      const anchor = committed.current.value.fork?.anchor;
      apply(result.record);
      if (target.kind === "fork") {
        const child = result.request.target.id;
        forkRedirect.current.set(target.id, result.request.target);
        const later = edits.current[key];
        if (later && later.revision !== draft.revision) {
          const next = { ...edits.current };
          delete next[key];
          next[targetKey(result.request.target)] = { ...later, target: result.request.target };
          edits.current = next;
          setOptimistic(next);
        }
        setActive(previous => sameTarget(previous, target) ? result.request.target : previous);
        select(previous => previous === target.id ? child : previous);
        setFocus(previous => previous === target.id ? child : previous);
        const segment = segmentAt(result.record.value, anchor);
        setReveal(previous => previous.id === target.id ? {
          id: child, sequence: previous.sequence + 1,
          group: [child, segment?.id, segment?.conversationId].filter(Boolean),
        } : previous);
      }
      void perform(id, result.request);
    });
    // Slider changes can enqueue writes of their own. Wait for them before
    // reserving acceptance, then let subsequent draft saves queue behind it.
    const queueAcceptance = () => {
      const accepted = accept();
      enqueued.resolve();
      return accepted;
    };
    const interaction = interactions.current.get(target.id);
    const accepted = interaction ? interaction.then(queueAcceptance, queueAcceptance) : queueAcceptance();
    accepted.catch(() => {}).finally(() => {
      sending.current = null;
      setAccepting(null);
    });
  }

  const forkRedirect = useRef(new Map());
  // Remap queued typing that happened before acceptance acknowledged the new target.
  function persistedTarget(target) {
    return target.kind === "fork" ? forkRedirect.current.get(target.id) || target : target;
  }

  function startFork(c, message) {
    const existing = committed.current.value.fork;
    if (existing && (existing.anchor !== message || existing.conversationId !== c.id)) {
      setForkPrompt({ conversationId: c.id, anchor: message });
      return;
    }
    createFork({ conversationId: c.id, anchor: message }, existing);
  }
  function createFork(anchor, existing, replace = false) {
    setForkPrompt(null);
    if (existing && !replace) {
      show(existing.id);
      setActive({ kind: "fork", id: existing.id });
      return;
    }
    edit(next => {
      if (next.fork) {
        if (!replace || next.fork.id !== existing?.id) throw Error("Another fork draft is open");
        discardFork(next, next.fork.id);
      }
      const id = crypto.randomUUID();
      next.fork = { id, ...anchor };
      place(next, id, segmentAt(next, anchor.anchor).id);
      return id;
    }).then(id => {
      show(id);
      setActive({ kind: "fork", id });
      if (replace) setFocus(prev => prev === existing.id ? id : prev);
    }).catch(() => {});
  }
  function discardFork(next, id) {
    next.fork = null;
    delete next.placements[id];
    delete next.drafts[targetKey({ kind: "fork", id })];
  }
  function cancel(fork) {
    edit(next => {
      if (next.fork?.id !== fork.id) throw Error("Fork draft has already changed");
      discardFork(next, fork.id);
    }).then(() => {
      const source = segmentAt(committed.current.value, fork.anchor).id;
      select(prev => prev === fork.id ? source : prev);
      setFocus(prev => prev === fork.id ? source : prev);
      setActive(prev => sameTarget(prev, { kind: "fork", id: fork.id })
        ? { kind: "conversation", id: fork.conversationId } : prev);
      setReveal(prev => prev.id === fork.id ? { id: source, sequence: prev.sequence + 1 } : prev);
    }).catch(() => {});
  }

  const interactions = useRef(new Map());
  function editFrame(artifact, fn) {
    const key = artifact.id;
    if (interactions.current.has(key)) return;
    const task = fn().catch(error => setError(error.message)).finally(() => interactions.current.delete(key));
    interactions.current.set(key, task);
  }
  function interactive(artifact, frozen = false) {
    return (
      <Interactive
        key={[artifact.id, artifact.revision, conflictFrames.current.get(artifact.id)].join(":")}
        artifact={artifact}
        onChange={fn => editFrame(artifact, fn)}
        onChangeFrame={frame => edit(next => {
          const target = next.artifacts.find(a => a.id === artifact.id);
          if (target.revision !== artifact.revision) throw Error("Artifact revision changed");
          target.state = frame.state;
          target.projection = frame.items;
        }, false)}
        onError={setError}
        disabled={frozen}
      />
    );
  }

  async function capture(target, source, replace) {
    const key = targetKey(target);
    if (captureOperations.current[key]?.pending || sending.current?.key === key) return;
    const operation = { pending: true };
    setCapture(key, operation);
    const isCurrent = () => captureOperations.current[key] === operation;
    try {
      await interactions.current.get(source.id);
      if (!isCurrent()) return;
      const art = committed.current.value.artifacts.find(a => a.id === source.id);
      const reference = snapshot(art.id, "artifact", [await artifactValue(art)]);
      if (!isCurrent() || !targetExists(committed.current.value, target)) return;
      const attachments = await edit(next => {
        if (!isCurrent() || !targetExists(next, target)) throw Error("The attachment target changed.");
        const draft = next.drafts[key] || emptyDraft(target);
        const updated = replace
          ? draft.attachments.map(ref => ref.id === replace ? reference : ref)
          : [...draft.attachments, reference];
        next.drafts[key] = { ...draft, attachments: updated, revision: crypto.randomUUID() };
        return updated;
      });
      // A text edit queued during the capture keeps the committed attachment set.
      if (isCurrent() && edits.current[key]) {
        edits.current = { ...edits.current, [key]: { ...edits.current[key], attachments } };
        setOptimistic(edits.current);
      }
    } catch (error) {
      if (isCurrent() && targetExists(committed.current.value, target))
        setCapture(key, { error: error.message });
    } finally {
      if (isCurrent()) setCapture(key);
    }
  }

  function setCapture(key, operation) {
    const next = { ...captureOperations.current };
    if (operation) next[key] = operation;
    else delete next[key];
    captureOperations.current = next;
    setCaptures(next);
  }

  function requestStatus(target, draft) {
    const requests = w.requests.filter(r => sameTarget(r.target, target));
    const occupied = Boolean(draft.text || draft.attachments.length);
    return requests.slice().reverse().filter(r => r.status !== "succeeded").map(r => {
      const attempt = r.attempts.at(-1);
      const generation = w.generations.find(g => g.id === attempt?.generation);
      const revise = event => {
        const current = currentDraft(target, committed.current.value);
        if (current.text || current.attachments.length || captureOperations.current[targetKey(target)] || sending.current) return;
        const field = event.currentTarget.closest(".composer").querySelector("textarea");
        // Conversation captures already travel in accepted history. A refinement
        // has no user message, so its fixed attachments must be copied explicitly.
        updateDraft(target, {
          text: recoveryText(r, generation),
          attachments: r.refinement ? structuredClone(r.attachments) : [],
        });
        field.focus();
        field.scrollIntoView({ block: "nearest" });
      };
      return (
        <RequestStatus w={w} key={r.id + ":" + r.status} request={r} generation={generation}
          older={r !== requests.at(-1)} busy={busy} occupied={occupied} error={error}
          capturing={Boolean(captures[targetKey(target)])} revise={revise}
          run={retry => perform(w.id, r, retry)} watch={watchArtifact}
          current={() => committed.current.value.artifacts.find(a => a.id === r.target.id)} />
      );
    });
  }

  function composer(target, title) {
    const key = targetKey(target);
    const draft = optimistic[key] || w.drafts[key] || emptyDraft(target);
    const capturing = captures[key]?.pending;
    const failedCapture = captures[key]?.error;
    const attachmentsBusy = capturing || accepting === key;
    return (
      <div className="composer">
        {requestStatus(target, draft)}
        <label>
          {composerLabel(target)}
          <textarea data-editor={target.id}
            value={draft.text}
            placeholder={target.kind === "fork" ? "Continue from this answer…" : "Write to " + title + "…"}
            onFocus={() => setActive(prev => sameTarget(prev, target) ? prev : target)}
            onChange={e => updateDraft(target, { text: e.target.value })}
          />
        </label>
        <ul className="attachments" aria-label="Attachments for this request">
          {draft.attachments.map(ref => {
            const art = w.artifacts.find(a => a.id === ref.source);
            const value = ref.values[0];
            return (
              <li key={ref.id}>
                {art && <strong>{sourceName(w,art.id)}</strong>}
                {art ? <Values value={value}/> : <Entry w={w} entry={{...ref,scope:"attachment"}}/>}
                {art && <CapturedSource artifact={art} capture={value} watch={watchArtifact}
                  current={() => committed.current.value.artifacts.find(a => a.id === art.id) || null}
                  update={() => capture(target, art, ref.id)} disabled={attachmentsBusy} />}
                <button disabled={attachmentsBusy} onClick={() => updateDraft(target, { attachments: draft.attachments.filter(r => r.id !== ref.id) })}>Remove attachment</button>
              </li>
            );
          })}
        </ul>
        {failedCapture && (
          <div role="alert">
            {failedCapture} <button onClick={() => setCapture(key)}>Discard invalid capture</button>
          </div>
        )}
        <div className="composer-actions">
          <SendButton watch={watchArtifact} refine={target.kind === "refine"}
            current={() => target.kind === "refine" ? committed.current.value.artifacts.find(a => a.id === target.id) : null}
            disabled={Boolean(busy || captures[key] || !draft.text.trim())}
            send={artifact => { setActive(target); send(target, draft, artifact); }}/>
          {capturing && <small role="status">Capturing attachment…</small>}
          {busy && <small>One request at a time. You can keep editing.</small>}
          {optimistic[key] && (
            <button disabled={attachmentsBusy} onClick={() => saveDraft(optimistic[key]).catch(() => {})}>Save draft again</button>
          )}
        </div>
      </div>
    );
  }

  function messageView(c, message, frozen = false, canonical = false) {
    const art = w.artifacts.find(a => a.id === message.artifact);
    return (
      <article key={message.id} data-result={canonical ? message.id : undefined}>
        <strong className="message-role">{message.role === "assistant" ? "Assistant" : "You"}</strong>
        <button className="source-link" onClick={() => preview(active,message.conversation,[message],true)}>Preview message</button>
        {message.role === "user" ? <p>{message.content}</p> : (
          <>
            <MessageBlocks message={message} render={(block, i) => {
              if (block.type === "text") return <p key={i}>{block.text}</p>;
              const historical = frozen || art.promoted || c.id !== message.conversation ||
                c.messages.filter(m => m.role === "assistant").at(-1)?.id !== message.id;
              const original = {
                ...art, id: message.id, revision: 1, source: block.source,
                state: block.state.length ? Object.fromEntries(block.state.map(e => [e.name, e.value])) : undefined,
              };
              return (
                <div key={i}>
                  <small>{historical ? "Original response · read only" : "Interactive working copy"}</small>
                  {interactive(historical ? original : art, historical)}
                </div>
              );
            }} />
            <RevisionDetails title="Submitted context">
              <Envelope w={w} submitted context={w.generations.find(g => g.id === message.generation)?.context}/>
            </RevisionDetails>
            <button onClick={() => startFork(c, message.id)}>Branch here</button>
            {art && (
              <button onClick={() => Promise.resolve(interactions.current.get(art.id)).then(() => edit(next => {
                next.artifacts.find(a => a.id === art.id).promoted = true;
              })).then(() => show(art.id)).catch(() => {})}>
                {art.promoted ? "Open current workspace artifact" : "Open as workspace artifact"}
              </button>
            )}
          </>
        )}
      </article>
    );
  }

  function preview(target,id,values,single,historical = false) {
    setSource({target,id,values,single,historical});
  }
  function contextInspector(c,target) {
    const key = targetKey(target);
    return <Inspector key={key} w={w} target={target} draft={currentDraft(target)}
      disabled={captures[key]?.pending || accepting === key}
      preview={(...args) => preview(target,...args)}>
      {c?.references.map(ref => <button key={ref.id} onClick={() => edit(next => {
        const node = next.conversations.find(n => n.id === c.id);
        node.references = node.references.filter(r => r.id !== ref.id);
      }).catch(() => {})}>Remove persistent snapshot · {sourceName(w,ref.source)}</button>)}
      {target.kind === "refine" && <Live watch={watchArtifact} title="Refinement baseline · sent with instruction"
        current={() => committed.current.value.artifacts.find(a => a.id === target.id)}/>}
    </Inspector>;
  }

  function artifactView(artifact) {
    const target = { kind: "refine", id: artifact.id };
    return (
      <>
        {interactive(artifact)}
        <Live watch={watchArtifact} current={() => committed.current.value.artifacts.find(a => a.id === artifact.id)}/>
        <small>Capture for {sourceName(w,active.id)}</small>
        <div className="artifact-actions">
          <button disabled={!active || captures[targetKey(active)]?.pending || accepting === targetKey(active)} onClick={() => capture(active, artifact)}>
            Attach to current request
          </button>
          <button onClick={() => setActive(target)}>Refine artifact</button>
        </div>
        <RevisionDetails key={reveal.item?.id === artifact.id ? reveal.sequence : 0}
          reveal={reveal.item?.id === artifact.id && w.requests.some(r => r.id === reveal.item.request && r.status === "succeeded")}
          title={"Revision " + artifact.revision + " · provenance"}>
          {[...artifact.versions, artifact].slice().reverse().map(v => {
            const g = w.generations.find(g => g.id === v.generation);
            return (
              <div key={v.revision} data-result={w.requests.find(r => r.attempts.at(-1)?.generation === v.generation)?.id}>
                <details><summary>Submitted context</summary><Envelope w={w} submitted context={g.context}/></details>
                <p>Revision {v.revision} · {g.model} · {g.id}</p>
                <p>{g.instruction || g.messages.at(-1).content}</p>
                <MessageBlocks message={{ content: g.raw }}
                  render={(block, i) => block.type === "text" ? <p key={i}>{block.text}</p> : null} />
                {v !== artifact && interactive({ ...artifact, ...v, id: artifact.id + "-saved-" + v.revision }, true)}
              </div>
            );
          })}
        </RevisionDetails>
        {(sameTarget(active, target) || w.drafts[targetKey(target)] || w.requests.some(r => sameTarget(r.target, target) && r.status !== "succeeded")) &&
          <>{contextInspector(null,target)}{composer(target, artifact.title)}</>}
      </>
    );
  }

  function content(id, inFocus = false) {
    if (!inFocus && id === focus) return null;
    if (!inFocus && id !== selected && id !== active?.id && id !== w.fork?.id) return null;
    const fork = w.fork?.id === id ? w.fork : null;
    const segment = w.segments.find(s => s.id === id);
    const c = w.conversations.find(c => c.id === (segment?.conversationId || fork?.conversationId));
    const artifact = w.artifacts.find(a => a.id === id);
    if (artifact) return artifactView(artifact);
    if (!c) return null;
    if (fork) {
      const prefix = history(w, c);
      const messages = prefix.slice(0, prefix.findIndex(m => m.id === fork.anchor) + 1);
      return (
        <>
          <button onClick={() => cancel(fork)}>Cancel fork draft</button>
          <details>
            <summary>History through selected answer</summary>
            {messages.map(m => messageView(c, m, true))}
          </details>
          {contextInspector(null,{kind:"fork",id})}
          {composer({ kind: "fork", id }, "Branch of " + c.title)}
        </>
      );
    }
    const target = { kind: "conversation", id: c.id };
    const own = segmentMessages(w, segment);
    return (
      <>
        {c.parent && (
          <details>
            <summary>Inherited history</summary>
            {history(w, c).slice(0, history(w, c).length - c.messages.length).map(m => messageView(c, m, true))}
          </details>
        )}
        <button className="source-link" onClick={() =>
          preview(active, c.id, segmentPath(w, segment), false, Boolean(segment.endAtMessageId))}>
          {segment.endAtMessageId ? "Preview historical path" : "Preview full path"}
        </button>
        <Messages messages={own}>{own.map(m => messageView(c, m, Boolean(segment.endAtMessageId),true))}</Messages>
        {segment.appendTargetId && (
          <>
            {contextInspector(c, target)}
            {composer(target, c.title)}
          </>
        )}
      </>
    );
  }

  const items = w && activity(w,seen);
  const drafts = w && Object.values({...w.drafts,...optimistic}).filter(d =>
    targetExists(w,d.target) && (d.text || d.attachments.length || d.target.kind === "fork"));
  if (w?.fork && !drafts.some(d => d.target.kind === "fork")) drafts.push(emptyDraft({kind:"fork",id:w.fork.id}));
  const activeTitle = w && active && (active.kind === "fork"
    ? w.fork && "Branch of " + w.conversations.find(c => c.id === w.fork.conversationId)?.title
    : [...w.conversations, ...w.artifacts].find(n => n.id === active.id)?.title);
  const focusTitle = w && focus && (
    w.artifacts.find(a => a.id === focus)?.title ||
    w.conversations.find(c => c.id === w.segments.find(s => s.id === focus)?.conversationId)?.title ||
    "Fork draft");
  return (
    <>
      <header>
        <strong>Thinkspace</strong>
        <select aria-label="Workspace" disabled={accepting !== null} value={w?.id || ""} onChange={e => {
          const id = e.target.value;
          changeWorkspace(() => api("read", { id }));
        }}>
          <option value="" disabled>Workspaces</option>
          {list.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
        <input aria-label="Workspace name" value={name} onChange={e => setName(e.target.value)} />
        <button disabled={accepting !== null} onClick={() => changeWorkspace(async () => {
          const next = await api("create", { name });
          setList(await api("list"));
          return next;
        })}>Create workspace</button>
        {accepting !== null && <span role="status">Workspace switching pauses while submitting.</span>}
      </header>
      {error && <div role="alert" className="workspace-error">{error}<button onClick={() => setError("")}>Dismiss</button></div>}
      {w && (
        <main className="workspace">
          {source && <Preview w={w} source={source} close={() => setSource(null)}
            disabled={captures[targetKey(source.target)]?.pending || accepting === targetKey(source.target) || !targetExists(w,source.target)}
            attach={() => {
              const ref = snapshot(source.id,source.single ? "message" : "conversation",source.values);
              updateDraft(source.target,{attachments:[...currentDraft(source.target).attachments,ref]});
              setSource(null);
            }}/>}
          <div className="workspace-tools">
            <h1>{w.name}</h1>
            <button onClick={() => edit(next => {
              const c = conversation("Conversation " + (next.conversations.length + 1));
              next.conversations.push(c);
              addTopic(next, c);
              return c.id;
            }).then(id => {
              setActive({ kind: "conversation", id });
              show(id);
            }).catch(() => {})}>New conversation</button>
            <Navigation w={w} locate={show} selected={selected} items={items} drafts={drafts} visit={visit}
              resume={target => {setActive(target); show(target.id,true);}}/>
            {activeTitle && <button className="target-label" onClick={() => show(active.id,true)}>
              {active.kind === "refine" ? "Refining" : "Writing to"} <strong>{activeTitle}</strong>
            </button>}
            {selected && <button onClick={() => {
              const item = w.artifacts.find(a => a.id === selected) ||
                w.conversations.find(c => c.id === w.segments.find(s => s.id === selected)?.conversationId);
              if (!item) return;
              const title = window.prompt("Node title", item.title)?.trim();
              if (title) edit(next => {
                [...next.artifacts, ...next.conversations].find(n => n.id === item.id).title = title;
              }).catch(() => {});
            }}>Rename node</button>}
          </div>
          {forkPrompt && (
            <div className="fork-choice" role="alert">
              A fork draft is already open.
              <button onClick={() => createFork(forkPrompt, w.fork, true)}>Replace fork draft</button>
              <button onClick={() => { setForkPrompt(null); if (w.fork) show(w.fork.id); }}>Keep existing draft</button>
            </div>
          )}
          <div className={"layout" + (focus ? " with-focus" : "")}>
            <div className="canvas" aria-label="Canvas">
              <ReactFlowProvider key={w.id}>
                <Canvas w={w} items={items} drafts={drafts} visit={visit} viewport={initial.current} selected={selected} select={select} focus={setFocus} reveal={reveal}
                  move={(id, position) => edit(next => {
                    if (next.placements[id]) next.placements[id].position = position;
                  }).catch(() => {})} render={content} />
              </ReactFlowProvider>
            </div>
            {focus && (
              <section className="focus" aria-label="Focus">
                <div className="focus-heading">
                  <h2>{focusTitle}</h2>
                  <button onClick={() => setFocus(null)}>Close Focus</button>
                </div>
                {content(focus, true)}
              </section>
            )}
          </div>
        </main>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
