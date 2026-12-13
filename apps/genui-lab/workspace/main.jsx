import { Execution, useModelSettings } from "./accounts";
import {commitCreation, pendingCreation, restoreCreation} from "./creation.mjs";
import {CheckCreation, Compose, Search, Mark, Welcome, SendHint, WorkspaceMenu, projection} from "./product";
import { Icon, modifier } from "./icons";
import {createDiscussion, reviewSources} from "../../workspace/compose.mjs";
import {Entry, Envelope, Inspector, Preview, Values, ValueComparison, Live, draftContext, kind, name as sourceName} from "./context";
import {Navigation, Messages, activity, restore, persist, revealTarget, summary} from "./navigation";
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ReactFlow, Background, Controls, Handle, Position, useReactFlow, useStore, ReactFlowProvider } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./workspace.css";
import "./product.css";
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

async function api(op, data = {}, preview) {
  const response = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...data }),
  });
  if (response.ok && response.headers.get("content-type") === "application/x-ndjson") {
    let buffer = "";
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk;
      const records = buffer.split("\n");
      buffer = records.pop();
      for (const line of records) {
        const update = JSON.parse(line);
        if ("generation" in update) return update.generation;
        preview?.(update.text);
      }
    }
    throw Error("Connection interrupted. Choose Save result again to retrieve this attempt.");
  }
  const result = await response.json();
  if (!response.ok) {
    const error = Error(result.error || "Workspace request failed");
    error.rejected = response.status === 400 && typeof result.error === "string";
    throw error;
  }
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
function Interactive({ artifact, current, onChange, onChangeFrame, onError, disabled }) {
  const [failed, setFailed] = useState(false);
  const [frame, setFrame] = useState(null),
    session = React.useRef(null);
  const dragging = React.useRef(false);
  const pending = React.useRef(new Map());
  const [epoch, reopen] = useState(0);
  useEffect(() => {
    let active = true;
    setFrame(null);
    setFailed(false);
    const client = new RestrictedClient();
    session.current = client;
    // A preceding frame may have committed without a parent render.
    const saved = current();
    client
      .request({
        kind: "open",
        protocol: "oui",
        source: artifact.source,
        state: saved?.revision === artifact.revision ? saved.state : artifact.state,
      })
      .then((f) => {
        if (active) setFrame(f);
      })
      .catch((e) => {
        if (active) {
          setFailed(true);
          onError(e.message);
        }
      });
    return () => {
      active = false;
      if (session.current === client) session.current = null;
      client.close();
    };
  }, [artifact.id, artifact.revision, epoch]);
  if (failed) return <p role="alert">Preview unavailable. <button onClick={() => reopen(n => n+1)}>Reload preview</button></p>;
  if (!frame) return <p className="validating" role="status">Validating artifact…</p>;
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

function ArtifactPreview({ watch, current }) {
  // The primitive snapshot stays equal across unrelated document copies.
  const text = useSyncExternalStore(watch, () => {
    const a = current();
    return a ? "Revision " + a.revision + " · " + projection(a) : "";
  });
  return text;
}

// Use facing ports for adjacent cards and route long links above their row.
// The placement map remains authoritative, even while dragging.
const ports = [Position.Left, Position.Right, Position.Top, Position.Bottom].flatMap(position =>
  ["source", "target"].map(type => ({ position, type, id: position + "-" + type })),
);

function CanvasNode({ data, selected }) {
  // Keep only the owning body mounted through Worker evaluation AND the
  // final queued save. A Focus handoff waits separately for the same task.
  const pinned = useSyncExternalStore(data.watch, data.pending);
  const content = (pinned || data.detail) && data.render();
  return (
    <div className={"topic-card " + (content ? "detail" : data.level) + (selected ? " is-selected" : "") + (data.checked ? " checked" : "")}>
      {data.empty && <Welcome />}
      {ports.map(port => <Handle key={port.id} {...port} isConnectable={false} />)}
      <div className="node-heading">
        {data.toggle && <button className="nodrag pick" aria-label={"Select for composition: "+data.title}
          title="Select for composition" aria-pressed={data.checked} onClick={e=>{e.stopPropagation();data.toggle();}}><Icon name={data.checked ? "check" : "plus"} size={17}/></button>}
        <div className="node-title">
          <strong title={data.title}>{data.title}</strong>
          <div className="node-meta">
            <small>{data.kind}</small>
            {data.status && <button className="nodrag state" data-state={data.status}
              title="Open request" onClick={e => { e.stopPropagation(); data.visit(); }}>{data.status}</button>}
            {data.draft && <span>Draft available</span>}
          </div>
        </div>
        <button className="nodrag" aria-label="Open Focus" aria-pressed={data.focused}
          title="Open Focus" onClick={data.focus}><Icon name="focus" size={18}/></button>
        {!data.focused && <button className="nodrag" aria-label={content ? "Collapse" : "Expand"} title={content ? "Collapse" : "Expand"}
          onClick={e=>{e.stopPropagation();data.expand(!content);}}><Icon name={content ? "minus" : "expand"}/></button>}
      </div>
      <div className="overview">
        {!content && data.level !== "overview-only" && <div>{data.summary}</div>}
      </div>
      {content && <div className="node-content nodrag nowheel nopan" onClick={event => event.stopPropagation()}>{content}</div>}
    </div>
  );
}
const nodeTypes = { topic: CanvasNode };

function Reveal({ id, group, positions, empty }) {
  const flow = useReactFlow();
  const width = useStore(state => state.width);
  const height = useStore(state => state.height);
  const previous = useRef(null);
  const root = useStore(state => state.domNode);
  useEffect(() => {
    if (!width || !height || !root) return;
    const size = previous.current;
    // Match the responsive detail bounds, even before React Flow remeasures a node.
    const cardWidth = Math.min(390, width - 28);
    const cardHeight = Math.min(580, height - 34);
    previous.current = { width, height, cardWidth, cardHeight, empty };
    if (size && !empty && size.empty === empty) {
      // Preserve the point being read when a pane opens or the window resizes.
      const view = flow.getViewport();
      flow.setViewport({
        ...view,
        x: view.x + (width - size.width + (size.cardWidth - cardWidth) * view.zoom) / 2,
        y: view.y + (height - size.height + (size.cardHeight - cardHeight) * view.zoom) / 2,
      });
      return;
    }
    if (!id) return;
    const p = positions[id]?.position;
    if (!p) return;
    const frame = requestAnimationFrame(() => {
      const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180;
      if (group && width >= 700) {
        flow.fitView({ nodes: group.map(id => ({ id })), maxZoom: 1, padding: 0.14, duration });
      } else {
        const card = root?.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"] .topic-card`);
        const x = p.x + (card?.offsetWidth || cardWidth) / 2;
        // Leave room for the reply without moving the viewport when it arrives.
        const y = p.y + (empty ? Math.min(card?.offsetHeight || 332, height - 30) : cardHeight) / 2;
        flow.setCenter(x, y, { zoom: 1, duration: empty ? 0 : duration });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [id, flow, width, height, empty, root]);
  return null;
}

function Canvas({ watch, pending, current, focused, multi, toggle, active, policy, expand, empty, w, selected, reveal, select, move, focus, render, items, drafts, visit, viewport }) {
  const [zoom, setZoom] = useState(viewport?.zoom ?? 1);
  const [allLinks, setAllLinks] = useState(false);
  const [editing, setEditing] = useState(null);
  const [drag, setDrag] = useState(null);
  const [measurements, setMeasurements] = useState({});
  const artifacts = w.artifacts.filter(a => a.promoted);
  const nodes = [
    ...w.segments.map(s => ({
      id: s.id,
      title: w.conversations.find(c => c.id === s.conversationId).title,
      kind: kind(w,s), summary: summary(segmentMessages(w,s)),
    })),
    ...artifacts.map(a => ({ ...a, kind: "Artifact", summary: <ArtifactPreview watch={watch} current={()=>current(a.id)}/> })),
    ...(w.fork ? [{ id: w.fork.id, title: "Branch of " + w.conversations.find(c => c.id === w.fork.conversationId).title, kind: "Fork draft", summary: "From " + sourceName(w,w.fork.conversationId) }] : []),
  ];
  function badge(id) {
    const item = items.find(i => i.id === id && i.waiting) || items.find(i => i.id === id && i.unseen);
    return {status:item?.state, visit:() => visit(item), draft:drafts.some(d => d.target.id === id)};
  }
  const positionOf = id => id === drag?.id ? drag.position : w.placements[id]?.position;
  const links = new Map();
  // Connections with overlapping horizontal spans need separate space for
  // their labels. Reuse the same height for disjoint spans on a row.
  const rows = new Map();
  function routeAbove(from, to) {
    const row = Math.round(Math.min(from.y, to.y) / 60);
    const lanes = rows.get(row) || [];
    const start = Math.min(from.x, to.x);
    const end = Math.max(from.x, to.x);
    let lane = lanes.findIndex(spans => spans.every(s => s.end < start || end < s.start));
    if (lane < 0) lane = lanes.push([]) - 1;
    lanes[lane].push({ start, end });
    rows.set(row, lanes);
    return { offset: 38 + lane * 28, borderRadius: 12 };
  }
  function link(source, target, label) {
    if (!source || source === target) return;
    if (!allLinks && (label === "context" || label === "derived") &&
        source !== selected && target !== selected) return;
    const id = JSON.stringify([source, target, label]);
    if (links.has(id)) return;
    const from = positionOf(source);
    const to = positionOf(target);
    if (!from || !to) return;
    const dx = to.x - from.x, dy = to.y - from.y;
    const vertical = Math.abs(dy) > Math.abs(dx);
    const around = !vertical && (Math.abs(dx) > 620 || (label === "context" &&
      ["derived", "branch", "continues"].some(type =>
        links.has(JSON.stringify([target, source, type])) || links.has(JSON.stringify([source, target, type])))));
    const start = around ? Position.Top : vertical ? (dy > 0 ? Position.Bottom : Position.Top) :
      (dx > 0 ? Position.Right : Position.Left);
    const end = around ? Position.Top : vertical ? (dy > 0 ? Position.Top : Position.Bottom) :
      (dx > 0 ? Position.Left : Position.Right);
    links.set(id, {
      id, source, target, label,
      sourceHandle: start + "-source", targetHandle: end + "-target",
      type: around ? "smoothstep" : "default",
      pathOptions: around ? routeAbove(from, to) : undefined,
      labelBgPadding: [2, 1],
      markerEnd: { type: "arrowclosed", color: "#7797aa" },
      style: { strokeDasharray: label === "context" || label === "draft" ? "5 3" : undefined },
    });
  }
  function references(refs, destination) {
    for (const ref of refs) {
      const source = ref.representation === "artifact" ? ref.source :
        segmentAt(w, ref.values.at(-1)?.id)?.id || ref.source;
      link(source, destination, "context");
    }
  }
  for (const s of w.segments) {
    if (s.startAfterMessageId) link(segmentAt(w,s.startAfterMessageId).id,s.id,"continues");
  }
  for (const a of artifacts)
    link(segmentAt(w,a.origin.message).id,a.id,"derived");
  for (const c of w.conversations) {
    if (c.parent) link(segmentAt(w,c.parent.message).id,
      w.segments.find(s=>s.conversationId===c.id).id, "branch");
    references(c.references,c.id);
  }
  for (const draft of drafts) references(draft.attachments,draft.target.id);
  for (const request of w.requests) {
    if (request.attachments.length) references(request.attachments,
      request.userMessage ? segmentAt(w,request.userMessage).id : request.target.id);
  }
  if (w.fork) link(segmentAt(w,w.fork.anchor).id,w.fork.id,"draft");
  function card(n) {
    const automatic = n.id === active.id || n.id === w.fork?.id || selected === n.id ||
      (zoom >= 1.15 && nodes.length <= 4);
    const detail = empty || editing === n.id || (policy[n.id] ?? automatic);
    return { ...n, ...badge(n.id), detail, empty: empty && !focused, checked: multi.includes(n.id),
      watch, pending: () => pending(n.id), render: () => render(n.id),
      level: zoom < .55 ? "overview-only" : "preview",
      toggle: !empty && n.id !== w.fork?.id ? ()=>toggle(n.id) : null,
      focused: focused === n.id,
      expand: value=>expand(n.id,value), focus: () => focus(n.id) };
  }
  return (
    <>
      <div className="flow-area">
        <ReactFlow
          onFocusCapture={e=>{if(e.target.matches("textarea,input,select")) setEditing(e.target.closest(".react-flow__node")?.dataset.id);}}
          onBlurCapture={()=>setEditing(null)}
          nodeDragThreshold={5}
          nodeTypes={nodeTypes}
          nodes={nodes.map(n => ({
            id: n.id, type: "topic", selected: n.id === selected,
            className: n.kind === "Artifact" ? "artifact-node" : "",
            data: card(n),
            dragHandle: ".node-heading",
            measured: measurements[n.id],
            position: positionOf(n.id),
          }))}
          edges={Array.from(links.values()).reverse()}
          onMoveEnd={(_,viewport) => {setZoom(viewport.zoom);persist(w.id,{viewport});}}
          defaultViewport={viewport || { x: 20, y: 20, zoom: 1 }}
          minZoom={0.12}
          onNodeClick={(e, n) => {if (e.shiftKey && n.id!==w.fork?.id && !empty) toggle(n.id); else select(n.id);}}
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
          <Reveal id={reveal.id} empty={empty} group={reveal.group} key={reveal.sequence} positions={w.placements} />
          <Background gap={22} color="#b6c5d1" size={1.35}/>
        </ReactFlow>
      </div>
      <footer className="statusbar">
        <span className="local">Local workspace</span>
        <span>{empty ? 0 : w.segments.length} {empty || w.segments.length !== 1 ? "Topics" : "Topic"} · {" "}
          {artifacts.length} {artifacts.length === 1 ? "Artifact" : "Artifacts"}
        </span>
        <Controls fitViewOptions={{maxZoom:1}} orientation="horizontal" showInteractive={false}>
          <span>{Math.round(zoom*100)}%</span>
          <button aria-pressed={allLinks} onClick={()=>setAllLinks(!allLinks)}><Icon name="link"/> All links</button>
        </Controls>
        <span>Shift-click headings to combine sources</span>
      </footer>
    </>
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
  if (!live || matchesBaseline(live, capture)) return <Values value={capture}/>;
  return <>
    <small className="changed">Source changed since capture</small>
    <ValueComparison capture={capture} live={live}/>
    <button className="update-capture" onClick={update} disabled={disabled}>Update to current</button>
  </>;
}

function RequestStatus({ w, request: r, preview, legacy, generation, older, busy, occupied, error, capturing, revise, run, watch, current }) {
  const waiting = inProgress(r);
  const [title, guidance] = waiting ? ["Waiting for reply"] :
    describeFailure(r, legacy && !generation?.raw ? { providerError: "legacy" } : generation);
  const retryable = r.status === "failed" || r.status === "interrupted";
  // Slider commits notify subscribers without rerendering App. Only a change
  // in eligibility needs to refresh this panel, not each new frame.
  const stale = useSyncExternalStore(watch, () =>
    retryable && Boolean(r.refinement) && !matchesBaseline(current(), r.refinement));
  const canRetry = retryable && !stale && !legacy;
  return (
    <details data-result={r.id} className={waiting ? "request-status" : "request-status failure"}
      open={!older || waiting}>
      <summary>{older && !waiting ? "Earlier request · " : ""}{title}{stale && " · Artifact changed"}</summary>
      <Execution request={r} generation={generation}/>
      {waiting ? <>
        <p>{r.prompt}</p>
        {preview && <p className="stream-preview" aria-label="Response preview">{preview}</p>}
        {error && <button onClick={() => run(false)}>
          {r.status === "running" ? "Save result again" : "Start accepted request"}
        </button>}
      </> : <>
        <p role="status">{r.refinement ? "This attempt left the artifact unchanged." : "No artifact was created."} {guidance}</p>
        {legacy && generation?.raw && <p>This older request has no saved account. Create a revised request to use your chosen model.</p>}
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
    <Icon name="send" />{refine ? "Regenerate artifact" : "Send message"}
  </button>;
}

function focusPane(element) {
  element?.focus({ preventScroll: true });
}

function App() {
  const models = useModelSettings(api);
  const [previews, setPreviews] = useState({});
  const [multi,setMulti] = useState([]);
  const [review,setReview] = useState(null);
  const [reviewing,setReviewing] = useState(false);
  const [policy,setPolicy] = useState({});
  const [sidebar,setSidebar] = useState(false);
  const [search,setSearch] = useState(false);
  const [intro,setIntro] = useState(()=>{
    try { return sessionStorage.getItem("thinkspace.first.1") || ""; } catch { return ""; }
  });
  const [starting,setStarting] = useState(() => Boolean(pendingCreation()));
  const [checkCreation, setCheckCreation] = useState(null);
  const workspaceId = useRef(null);
  function waitForCheck() {
    return new Promise(resolve => setCheckCreation(() => resolve));
  }
  useEffect(()=>{
    function shortcut(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==="k" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        setSearch(true);
      }
    }
    window.addEventListener("keydown",shortcut);
    return ()=>window.removeEventListener("keydown",shortcut);
  },[]);
  const [record, setRecord] = useState(null);
  const readings = useRef(new Map());
  const [source,setSource] = useState(null);
  const [seen,setSeen] = useState([]);
  const initial = useRef(null);
  const [list, setList] = useState([]);
  const [selected, select] = useState("");
  const [active, setActive] = useState(null);
  const [focus, setFocus] = useState(null);
  const focusChange = useRef(0);
  const [reveal, setReveal] = useState({ id: null, sequence: 0 });
  const [name, setName] = useState("");
  const [optimistic, setOptimistic] = useState({});
  const [saveFailures, setSaveFailures] = useState({});
  const focusButton = useRef(null);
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
    if (w) persist(w.id,{active,selected,focus,seen,policy});
  },[w?.id,active,selected,focus,seen,policy]);
  function expand(id,value) {
    // Locating reveals a collapsed card without clearing an explicit expansion.
    setPolicy(prev=>value === undefined && prev[id] !== false ? prev : {...prev,[id]:value});
  }
  function visit(item) {
    return show(item.id, { item });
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
      if (reveal.editor) el.focus({preventScroll:true});
      if (item && !matchMedia("(prefers-reduced-motion: reduce)").matches) el.animate([{backgroundColor:"#ffe5a6"},{backgroundColor:"transparent"}], { duration:1800 });
      if (!item?.message) revealTarget(el);
    });
    return () => cancelAnimationFrame(frame);
  },[reveal]);
  async function show(id, { editor = false, target, item } = {}) {
    // Mobile Focus hides the Canvas. Complete its handoff before changing the
    // writing target, acknowledging a result or scheduling editor focus.
    if (focus && matchMedia("(max-width: 720px)").matches) {
      if (focus !== id) {
        if (!await bindFocus(null)) return;
      } else {
        focusChange.current++;
      }
    }
    if (target) setActive(target);
    if (item && !item.waiting) setSeen(prev => [...new Set([...prev, item.token])]);
    expand(id,undefined);
    select(id);
    setReveal(prev => ({ id, editor, item, sequence: prev.sequence + 1 }));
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
  function edit(fn, notify = true, creation = null) {
    return enqueue(async () => {
      const base = committed.current;
      const next = structuredClone(base.value);
      const result = fn(next);
      const write = async () => {
        const { revision } = await api("save", { value: next, revision: base.revision });
        if (revision !== base.revision + 1) throw Error("Missing save receipt");
        return { value: next, revision };
      };
      const saved = creation ? await commitCreation(creation, write, api, waitForCheck) : await write();
      apply(saved, notify);
      return result;
    });
  }
  function open(next) {
    focusChange.current++;
    committed.current = next;
    conflictFrames.current.clear();
    readings.current.clear();
    setRecord(next);
    const view = restore(next.value);
    initial.current = view.viewport;
    setMulti([]);
    setPolicy(view.policy);
    setReview(null);
    setSidebar(false);
    setSeen(view.seen);
    setSource(null);
    setActive(view.active);
    select(view.selected);
    setReveal(prev => ({id:view.viewport ? null : view.active.id,sequence:prev.sequence+1}));
    setFocus(view.focus);
    edits.current = {};
    setOptimistic({});
    setSaveFailures({});
    captureOperations.current = {};
    setCaptures(captureOperations.current);
    setForkPrompt(null);
    setError("");
    try { localStorage.setItem("workspace", next.value.id); } catch { setError("Browser storage unavailable. Reopen workspaces manually."); }
  }
  async function changeWorkspace(load) {
    // Wait outside the write queue. The interaction itself needs that queue
    // to commit frames, including buffered changes during a held save.
    try {
      while (interactions.current.size) await Promise.all(tasksFor());
    } catch {
      return; // editFrame reported the failure. Stay on the original workspace.
    }
    function checkDrafts() {
      if (sending.current) throw Error("Workspace switching pauses while submitting.");
      if (interactions.current.size) throw Error("Finish the Artifact change before switching workspaces.");
      const current = committed.current?.value;
      if (current && Object.values(edits.current).some(draft => targetExists(current, draft.target)))
        throw Error("A draft has not been saved. Choose Save draft again before switching workspaces.");
    }

    return enqueue(async () => {
      checkDrafts();
      const next = await load();
      checkDrafts();
      open(next);
      return next;
    }).catch(() => {});
  }
  useEffect(() => {
    enqueue(async () => {
      const marker = pendingCreation();
      if (marker) {
        const saved = await restoreCreation(marker, api, waitForCheck);
        setStarting(false);
        if (saved) {
          open(saved);
          if (marker.destination) {
            show(marker.destination, { editor: true, target: { kind: "conversation", id: marker.destination } });
          } else {
            try {sessionStorage.removeItem("thinkspace.first.1");} catch {}
          }
          setError("Recovered the saved destination. Review the draft before sending.");
          setList(await models.list());
          return;
        }
        if (!marker.destination) workspaceId.current = marker.workspace;
      }
      const rows = await models.list();
      setList(rows);
      let last;
      try { last = localStorage.getItem("workspace"); } catch { /* No saved selection. */ }
      if (rows.some(row => row.id === last)) open(await api("read", { id: last }));
      if (marker?.destination)
        setError("The saved discussion could not be found in the current database. Check the workspace before trying again.");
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
      const failed = saveFailures[redirected];
      if (failed) {
        setError(message => message === failed.message ||
          (message.startsWith("A draft has not been saved.") && !Object.keys(next).length) ? "" : message);
        setSaveFailures(previous => {
          const updated = { ...previous };
          delete updated[redirected];
          return updated;
        });
      }
    }, error => {
      const id = targetKey(persistedTarget(draft.target));
      if (edits.current[id]?.revision === draft.revision) {
        setSaveFailures(previous => ({
          ...previous, [id]: { revision: draft.revision, message: error.message },
        }));
      }
      throw error;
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
      const stream = Boolean(request.input.configuration.protocol);
      const generation = await api("result", { id, requestId: request.id, attemptId, stream },
        text => setPreviews(previous => ({ ...previous, [key]: text })));
      if (generation?.providerError) void models.refresh();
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
      if (request.input.configuration.protocol) setPreviews(previous => {
        const next = { ...previous };
        delete next[key];
        return next;
      });
    }
  }
  // A reopened tab can finish an attempt still retained by this server. The server
  // marks unfinished attempts interrupted on process restart before serving reads.
  useEffect(() => {
    for (const r of w?.requests.filter(inProgress) || []) void perform(w.id, r);
  }, [w?.id]);

  function send(target, draft, artifact, workspace = w) {
    const key = targetKey(target);
    if (sending.current || busy || captureOperations.current[key]) return;
    if (!models.controlled && !models.ready) return models.showSettings();
    // Fix the displayed input before waiting for any earlier writes or Worker
    // operations. The server still recompiles and compares at acceptance.
    const id = workspace.id;
    let input;
    try {
      input = { id, submissionKey: draft.revision, draft, selection: models.selection,
        context: draftContext(workspace, target, draft.attachments) };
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
    const pending = tasksFor(target.id);
    const accepted = pending.length ? Promise.all(pending).then(queueAcceptance, error => {
      enqueued.resolve();
      throw error;
    }) : queueAcceptance();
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
      show(existing.id, { target: { kind: "fork", id: existing.id } });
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
      show(id, { target: { kind: "fork", id } });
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
  function tasksFor(...owners) {
    return [...interactions.current.values()]
      .filter(entry => !owners.length || owners.includes(entry.owner))
      .map(entry => entry.task);
  }
  function editFrame(artifact, fn) {
    const key = artifact.id;
    if (interactions.current.has(key)) return;
    const owner = artifact.promoted ? key : artifact.origin.conversation;
    const task = fn().finally(() => {
      interactions.current.delete(key);
      for (const callback of subscribers.current) callback();
    });
    // Observe errors without converting the task to success for capture,
    // promotion, navigation or Send.
    task.catch(error => setError("Artifact change was not saved. " + error.message));
    interactions.current.set(key, { owner, task });
    for (const callback of subscribers.current) callback();
  }
  function interactive(artifact, frozen = false) {
    return (
      <Interactive
        key={[artifact.id, artifact.revision, conflictFrames.current.get(artifact.id)].join(":")}
        artifact={artifact}
        current={() => !frozen && committed.current.value.artifacts.find(a=>a.id===artifact.id)}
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
      await interactions.current.get(source.id)?.task;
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
          preview={previews[w.id + ":" + r.id]}
          legacy={!models.controlled && !r.input.configuration.registration}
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
    const retrySave = optimistic[key] && saveFailures[key]?.revision === draft.revision;
    const capturing = captures[key]?.pending;
    const failedCapture = captures[key]?.error;
    const attachmentsBusy = capturing || accepting === key;
    return (
      <div className="composer">
        {requestStatus(target, draft)}
        {models.billing}
        <label>
          <span className={target.kind === "refine" ? "" : "visually-hidden"}>{composerLabel(target)}</span>
          <textarea data-editor={target.id}
            onKeyDown={e=>{
              if ((e.metaKey || e.ctrlKey) && e.key==="Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.closest(".composer").querySelector(".composer-actions > .primary")?.click();
              }
            }}
            value={draft.text}
            placeholder={empty ? "Explore a problem, test an idea, or make a decision…" : target.kind === "fork" ? "Continue from this answer…" : "Write to " + title + "…"}
            onFocus={() => setActive(prev => sameTarget(prev, target) ? prev : target)}
            onChange={e => updateDraft(target, { text: e.target.value })}
          />
        </label>
        <ul className="attachments" aria-label="Attachments for this request">
          {draft.attachments.map(ref => {
            const art = w.artifacts.find(a => a.id === ref.source);
            const value = ref.values[0];
            const owner = ref.representation === "conversation" && w.conversations.find(c=>c.id===ref.source);
            const latest = owner && history(w,owner);
            return (
              <li key={ref.id}>
                {art && <strong>{sourceName(w,art.id)}</strong>}
                {!art && <Entry w={w} entry={{...ref,scope:"attachment"}}/>}
                {latest && latest.length > ref.values.length && <>
                  <small className="changed">Fixed through message {ref.values.length} · {latest.length} now available</small>
                  <button disabled={attachmentsBusy} onClick={()=>preview(target,owner.id,latest,false,false,ref.id)}>Review full path to replace</button>
                </>}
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
          {!busy && !capturing && !retrySave && <SendHint />}
          <SendButton watch={watchArtifact} refine={target.kind === "refine"}
            current={() => target.kind === "refine" ? committed.current.value.artifacts.find(a => a.id === target.id) : null}
            disabled={Boolean(busy || captures[key] || !draft.text.trim())}
            send={artifact => { setActive(target); send(target, draft, artifact); }}/>
          {capturing && <small role="status">Capturing attachment…</small>}
          {busy && <small>One request at a time. You can keep editing.</small>}
          {retrySave && (
            <button disabled={attachmentsBusy} onClick={() => saveDraft(optimistic[key]).catch(() => {})}>Save draft again</button>
          )}
        </div>
      </div>
    );
  }

  function messageView(c, message, frozen = false, canonical = false) {
    const art = w.artifacts.find(a => a.id === message.artifact);
    return (
      <article className={message.role} key={message.id} data-result={canonical ? message.id : undefined}>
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
              <Execution request={w.requests.find(r => r.userMessage === message.replyTo)}
                generation={w.generations.find(g => g.id === message.generation)}/>
              <Envelope w={w} submitted context={w.generations.find(g => g.id === message.generation)?.context}/>
            </RevisionDetails>
            <div className="answer-actions">
              <button onClick={() => startFork(c, message.id)}><Icon name="branch" size={15}/>Branch here</button>
              {art && (
                <button onClick={() => art.promoted ? show(art.id) : Promise.resolve(interactions.current.get(art.id)?.task).then(() => edit(next => {
                  next.artifacts.find(a => a.id === art.id).promoted = true;
                })).then(() => show(art.id)).catch(() => {})}>
                  <Icon name="artifact" size={15}/>{art.promoted ? "Open current workspace artifact" : "Open as workspace artifact"}
                </button>
              )}
            </div>
          </>
        )}
      </article>
    );
  }

  function preview(target,id,values,single,historical = false,replace) {
    setSource({target,id,values,single,historical,replace});
  }
  function contextInspector(c,target) {
    const key = targetKey(target);
    return <Inspector key={key} w={w} target={target} draft={currentDraft(target)}
      disabled={captures[key]?.pending || accepting === key}
      attachArtifact={art=>capture(target,art)}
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
          <button className="attach" disabled={!active || captures[targetKey(active)]?.pending || accepting === targetKey(active)} onClick={() => capture(active, artifact)}>
            <Icon name="link" /> Attach to current request
          </button>
          <button onClick={() => show(target.id, { editor: true, target })}><Icon name="draft" />Refine artifact</button>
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
        <Messages messages={own} readings={readings.current} location={(inFocus ? "focus:" : "canvas:")+id}
          jump={reveal.id === id ? reveal.item : null}
          pathAction={<button className="source-link" onClick={() =>
            preview(active, c.id, segmentPath(w, segment), false, Boolean(segment.endAtMessageId))}>
            {segment.endAtMessageId ? "Preview historical path" : "Preview full path"}
          </button>}>
          {own.map(m => messageView(c, m, Boolean(segment.endAtMessageId),true))}
        </Messages>
        {segment.appendTargetId && (
          <>
            {contextInspector(c, target)}
            {composer(target, c.title)}
          </>
        )}
      </>
    );
  }

  const empty = w && w.conversations.length === 1 && !w.conversations[0].messages.length &&
    !w.conversations[0].references.length && !w.fork && !w.artifacts.length;
  function switchTo(id) {
    if (id !== w?.id && !starting) changeWorkspace(()=>api("read",{id}));
  }
  function newWorkspace(submit = false) {
    if (submit && !models.controlled && !models.ready) return models.showSettings();
    const first = w ? "" : intro;
    setStarting(true);
    changeWorkspace(async()=>{
      workspaceId.current ??= crypto.randomUUID();
      const id = workspaceId.current;
      const next = await commitCreation({workspace:id}, async () => {
        const created = await api("create",{id,name:name.trim() || "My workspace",first});
        if (created?.value?.id !== id || created.revision !== 1) throw Error("Missing creation receipt");
        return created;
      }, api, waitForCheck);
      workspaceId.current = null;
      setName("");
      setList(rows=>[...rows,{id:next.value.id,name:next.value.name}]);
      return next;
    }).then(next=>{
      if (!next || next.value.id !== committed.current.value.id) return;
      const value=next.value;
      if (first) try { sessionStorage.removeItem("thinkspace.first.1"); } catch { /* SQLite now owns the draft. */ }
      const draft=value && Object.values(value.drafts)[0];
      if (next.recovered) setError("Workspace recovered. Review the saved draft before sending.");
      else if (submit && draft) send(draft.target,draft,null,value);
    }).finally(()=>setStarting(false));
  }
  async function bindFocus(id, returnToButton = false) {
    const change = ++focusChange.current;
    try {
      let pending;
      while ((pending = tasksFor(focus, id)).length) await Promise.all(pending);
    } catch {
      return false; // Failed interactions stay visible on the original surface.
    }
    if (change !== focusChange.current || w.id !== committed.current.value.id) return false;
    if (id && id === focus) document.querySelector(".focus")?.focus({preventScroll:true});
    else {
      setFocus(id);
      if (returnToButton) focusButton.current?.focus({ preventScroll: true });
    }
    return true;
  }
  function toggle(id) {
    if (!reviewing) setMulti(prev=>prev.includes(id) ? prev.filter(x=>x!==id) : [...prev,id]);
  }
  async function prepareDiscussion() {
    setReviewing(true);
    try {
      await Promise.all(tasksFor(...multi));
      const current = committed.current.value;
      if (current.id!==w.id) return;
      const result=await reviewSources(current,multi,artifactValue);
      if (committed.current.value.id===w.id) setReview(result);
    } catch(e) { setError(e.message); }
    finally {setReviewing(false);}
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
  const creation = (
    <form className="creation" onSubmit={event => {
      event.preventDefault();
      if (!starting && accepting === null) newWorkspace();
    }}>
      <input aria-label="Workspace name" placeholder="Workspace name" disabled={starting}
        value={name} onChange={e => setName(e.target.value)} />
      <button disabled={starting || accepting !== null}><Icon name="plus" />Create workspace</button>
    </form>
  );
  return (
    <>
      {checkCreation && <CheckCreation check={() => {
        setCheckCreation(null);
        checkCreation();
      }}/>}
      {search && <Search w={w} list={list} close={()=>setSearch(false)} locate={show} switchTo={switchTo}/>}
      <header>
        {w && <button className="sidebar-trigger" aria-expanded={sidebar} aria-label="Workspace sidebar"
          aria-controls="workspaces" title="Workspaces" onClick={()=>setSidebar(!sidebar)}>
          <Icon name="sidebar" size={20}/>
        </button>}
        {w && sidebar && <WorkspaceMenu list={list} current={w.id} disabled={accepting !== null}
          close={()=>setSidebar(false)} switchTo={switchTo}>{creation}</WorkspaceMenu>}
        <strong className="brand"><Mark/><span>Thinkspace</span></strong>
        {(w || list.length > 0) && <div className="switcher" title={w?.name || "Workspaces"}>
          <h1>{w?.name || "Workspaces"}</h1><Icon name="down" size={15}/>
          <select aria-label="Workspace" disabled={accepting !== null} value={w?.id || ""} onChange={e => switchTo(e.target.value)}>
            <option value="" disabled>Workspaces</option>
            {list.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
        </div>}
        <div className="header-actions">
          {models.button}
          {(w || list.length > 0) && <button className="search-trigger" aria-label="Quick search" title="Quick search" onClick={()=>setSearch(true)}>
            <Icon name="search" size={17}/><span>Search</span><kbd>{modifier} K</kbd>
          </button>}
          {w && <button ref={focusButton} aria-pressed={Boolean(focus)} aria-label="Focus" title={focus ? "Return to Canvas" : "Focus on selection"} onClick={()=>bindFocus(focus ? null : selected)}>
            <Icon name="focus" size={18}/><span>Focus</span>
          </button>}
          {!w && <span className="local">Local workspace</span>}
        </div>
        {accepting !== null && <span role="status">Workspace switching pauses while submitting.</span>}
      </header>
      {models.modal}
      {!w && <main className="landing">
        <Welcome />
        <div className="first">
          {models.billing}
          <textarea onKeyDown={e=>{
            if ((e.metaKey || e.ctrlKey) && e.key==="Enter" && !e.nativeEvent.isComposing && intro.trim() && !starting) newWorkspace(true);
          }} aria-label="First question" value={intro} disabled={starting} onChange={e=>{
            setIntro(e.target.value);
            try {sessionStorage.setItem("thinkspace.first.1",e.target.value);} catch {setError("Browser draft storage unavailable.");}
          }}
            placeholder="Explore a problem, test an idea, or make a decision…"/>
          <div className="composer-actions">
            <SendHint />
            <button className="primary" aria-label="↑ Start thinking" disabled={starting || !intro.trim()} onClick={()=>newWorkspace(true)}>
              <Icon name="send"/>{starting ? "Creating…" : "Start thinking"}
            </button>
          </div>
        </div>
        <div className="alternative">
          <span>Or create a workspace first</span>
          {creation}
        </div>
      </main>}
      {error && <div role="alert" className="workspace-error">{error}<button onClick={() => setError("")}>Dismiss</button></div>}
      {w && (
        <main className={"workspace"+(empty ? " empty" : "")}>
          {review && <Compose w={w} review={review} close={()=>setReview(null)} confirm={async title=>{
            const target = await edit(next=>createDiscussion(next,review,title), true, {
              workspace:review.workspace, destination:review.destination,
            });
            setReview(null);
            setMulti([]);
            setError("");
            show(target.id, { editor: true, target });
          }}/>}
          {source && <Preview w={w} source={source} close={() => setSource(null)}
            disabled={captures[targetKey(source.target)]?.pending || accepting === targetKey(source.target) || !targetExists(w,source.target)}
            attach={() => {
              const ref = snapshot(source.id,source.single ? "message" : "conversation",source.values);
              const refs = currentDraft(source.target).attachments;
              updateDraft(source.target,{attachments:source.replace ?
                refs.map(r=>r.id===source.replace ? ref : r) : [...refs,ref]});
              setSource(null);
            }}/>}
          <div className="workspace-tools">
            <button className="add-topic" aria-label="＋ Topic" title="Add a new topic" onClick={() => edit(next => {
              const c = conversation("Topic " + (next.conversations.length + 1));
              next.conversations.push(c);
              addTopic(next, c);
              return c.id;
            }).then(id => show(id, { target: { kind: "conversation", id } }))
              .catch(() => {})}><Icon name="plus" size={17}/>Topic</button>
            <Navigation w={w} locate={show} selected={selected} items={items} drafts={drafts} visit={visit}
              resume={target => show(target.id, { editor: true, target })}/>
            {activeTitle && <button className="target-label" title={"Return to " + activeTitle} onClick={() => show(active.id, { editor: true })}>
              <Icon name="draft" />{active.kind === "refine" ? "Refining" : "Writing to"} <strong>{activeTitle}</strong>
            </button>}
            {selected && selected!==w.fork?.id && <button onClick={() => {
              const item = w.artifacts.find(a => a.id === selected) ||
                w.conversations.find(c => c.id === w.segments.find(s => s.id === selected)?.conversationId);
              if (!item) return;
              const title = window.prompt("Title", item.title)?.trim();
              if (title) edit(next => {
                [...next.artifacts, ...next.conversations].find(n => n.id === item.id).title = title;
              }).catch(() => {});
            }} className="rename" aria-label="Rename node" title="Rename selected card"><Icon name="rename"/><span>Rename</span></button>}
          </div>
          {multi.length>0 && <div className="selection">
            <span role="status">{multi.length} selected</span>
            <button className="primary" disabled={multi.length<2 || reviewing} aria-label="Create discussion with selected sources" onClick={prepareDiscussion}>
              {reviewing ? "Preparing…" : multi.length < 2 ? "Select another source" : "Create discussion"}
            </button>
            <button disabled={reviewing} onClick={()=>setMulti([])}>Clear</button>
          </div>}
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
                <Canvas watch={watchArtifact} pending={id=>tasksFor(id).length>0}
                  current={id=>committed.current.value.artifacts.find(a=>a.id===id)}
                  focused={focus} w={w} multi={multi} toggle={toggle} active={active} policy={policy} expand={expand} empty={empty} items={items} drafts={drafts} visit={visit} viewport={initial.current} selected={selected} select={id=>{select(id);expand(id,undefined);}} focus={bindFocus} reveal={reveal}
                  move={(id, position) => edit(next => {
                    if (next.placements[id]) next.placements[id].position = position;
                  }).catch(() => {})} render={content} />
              </ReactFlowProvider>
            </div>
            {focus && (
              <section className="focus" aria-label="Focus" tabIndex={-1} ref={focusPane}
                onKeyDown={e => {
                  if (e.key === "Escape" && !e.nativeEvent.isComposing && !e.target.matches("select")) {
                    e.preventDefault();
                    bindFocus(null, true);
                  }
                }}>
                <div className="focus-heading">
                  <h2>{focusTitle}</h2>
                  <button onClick={() => bindFocus(null, true)}><Icon name="close" />Close Focus</button>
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
