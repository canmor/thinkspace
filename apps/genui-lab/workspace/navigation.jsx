import React, { useLayoutEffect, useRef } from "react";
import { Icon } from "./icons";
import { segmentAt, targetExists } from "../../workspace/topics.mjs";
import { excerpt, kind, name } from "./context";

const key = (id) => "thinkspace.view.1." + id;
export function persist(id, changes) {
  try {
    localStorage.setItem(key(id), JSON.stringify({ ...load(id), ...changes }));
  } catch {
    /* Storage can be unavailable in private browsing. */
  }
}
function load(id) {
  try {
    return JSON.parse(localStorage.getItem(key(id))) || {};
  } catch {
    return {};
  }
}
export function restore(w) {
  const saved = load(w.id);
  const placed = (id) =>
    typeof id === "string" &&
    Object.hasOwn(w.placements, id) &&
    (w.segments.some((s) => s.id === id) ||
      w.artifacts.some((a) => a.promoted && a.id === id) ||
      w.fork?.id === id);
  const valid = placed(saved.active?.id) && targetExists(w, saved.active);
  const active = valid
    ? { kind: saved.active.kind, id: saved.active.id }
    : { kind: "conversation", id: w.conversations[0].id };
  const selected = placed(saved.selected) ? saved.selected : active.id;
  const v = saved.viewport;
  const viewport =
    valid &&
    placed(saved.selected) &&
    Number.isFinite(v?.x) &&
    Number.isFinite(v.y) &&
    Number.isFinite(v.zoom) &&
    v.zoom >= 0.12 &&
    v.zoom <= 2
      ? v
      : null;
  return {
    active,
    policy: Object.fromEntries(Object.entries(saved.policy || {}).filter(([id,v])=>placed(id) && typeof v==="boolean")),
    selected,
    focus: placed(saved.focus) ? saved.focus : null,
    viewport,
    seen: Array.isArray(saved.seen) ? saved.seen.filter((x) => typeof x === "string") : [],
  };
}
export function activity(w, seen) {
  return w.requests
    .slice()
    .reverse()
    .map((r, index) => {
      const attempt = r.attempts.at(-1);
      const token = [r.id, attempt?.id, r.status].join("/");
      const waiting = ["accepted", "running"].includes(r.status);
      const answer =
        !r.refinement &&
        w.conversations
          .find((c) => c.id === r.conversation)
          .messages.find((m) => m.replyTo === r.userMessage);
      const segment = !r.refinement && segmentAt(w, answer?.id || r.userMessage);
      // Failed requests live in the writable composer even if their original
      // user message later moves into a closed prefix.
      const id = answer ? segment.id : r.target.id;
      const state = waiting
        ? "Waiting"
        : r.status === "succeeded"
          ? seen.includes(token)
            ? "Viewed"
            : "New reply"
          : r.status === "interrupted"
            ? "Interrupted"
            : r.status === "conflict"
              ? "Conflict"
              : "Failed";
      return {
        id,
        token,
        state,
        waiting,
        unseen: !waiting && !seen.includes(token),
        request: r.id,
        message: answer?.id,
        title: [
          state,
          name(w, r.target.id),
          segment && kind(w, segment),
          r.prompt.slice(0, 54),
          "Request " + (w.requests.length - index),
        ]
          .filter(Boolean)
          .join(" · "),
      };
    });
}
// Keep native pickers for keyboard, type-ahead and platform touch menus.
// The closed control has a compact, stable label even with long option text.
function Picker({ icon, label, count, children, ...props }) {
  return (
    <div className="picker" title={props.title || props["aria-label"]}>
      <Icon name={icon} size={17} />
      <span>{label}</span>
      {count > 0 && <b>{count}</b>}
      <Icon name="down" size={13} />
      <select value="" {...props}>{children}</select>
    </div>
  );
}

export function Navigation({ w, items, drafts, resume, visit, locate, selected }) {
  const pending = items.filter((i) => i.waiting || i.unseen);
  const locations = [
    ...w.segments.map((s) => {
      const owner = w.conversations.find((c) => c.id === s.conversationId);
      const end = owner.messages.findIndex((m) => m.id === s.endAtMessageId) + 1;
      return {
        id: s.id,
        title: name(w, s.conversationId) + " · " + kind(w, s) + (end ? " through #" + end : ""),
      };
    }),
    ...w.artifacts.filter((a) => a.promoted).map((a) => ({ id: a.id, title: name(w, a.id) })),
    ...(w.fork ? [{ id: w.fork.id, title: name(w, w.fork.id) }] : []),
  ];
  const first = pending.find((i) => i.waiting) || pending[0];
  return (
    <>
      <Picker icon="locate" label="Locate" aria-label="Locate object" onChange={(e) => locate(e.target.value)}>
        <option disabled value="">
          Locate ·{" "}
          {locations
            .find((l) => l.id === selected)
            ?.title.split(" · ")
            .slice(1)
            .join(" · ")}
        </option>
        {locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.title}
          </option>
        ))}
      </Picker>
      <Picker icon="activity" label="Activity" count={pending.length}
        aria-label="Activity"
        title={first ? first.state + " · Open a result to mark it viewed" : "Activity · All viewed"}
        onChange={(e) => visit(items[Number(e.target.value)])}
      >
        <option disabled value="">
          Activity {pending.length} · {first?.state || "All viewed"}
        </option>
        {items.map((i, n) => (
          <option value={n} key={i.token}>
            {i.title}
          </option>
        ))}
      </Picker>
      <Picker icon="draft" label="Drafts" count={drafts.length}
        aria-label="Resume draft"
        onChange={(e) => resume(drafts[Number(e.target.value)].target)}
      >
        <option disabled value="">
          Resume draft · {drafts.length}
        </option>
        {drafts.map(({ target: t, text }, i) => (
          <option key={t.id} value={i}>
            {name(w, t.id)} · {text.slice(0, 45) || "Saved materials"}
          </option>
        ))}
      </Picker>
    </>
  );
}
export function revealTarget(el) {
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    if (parent.matches("details")) parent.open = true;
    if (parent.matches(".messages,.node-content,.focus")) {
      const bounds = parent.getBoundingClientRect();
      if (!bounds.width) continue;
      parent.scrollTop += (el.getBoundingClientRect().top - bounds.top) *
        parent.offsetWidth / bounds.width - (parent.matches(".focus") ? 72 : 8);
    }
  }
}

export function Messages({ messages, children, readings, location, pathAction, jump }) {
  const list = useRef(null);
  const stream = useRef(null);
  const anchor = useRef(null);
  const automaticTop = useRef(null);
  const follow = useRef(!readings.has(location));
  useLayoutEffect(() => {
    if (!follow.current) list.current.scrollTop = readings.get(location);
  }, [location]);
  const latest = () => {
    anchor.current = null;
    follow.current = true;
    list.current.scrollTop = list.current.scrollHeight;
    automaticTop.current = list.current.scrollTop;
  };
  useLayoutEffect(() => {
    if (follow.current) latest();
  }, [messages.at(-1)?.id]);

  function align(message) {
    const pane = list.current.closest(".focus,.node-content");
    revealTarget(message);
    automaticTop.current = list.current.scrollTop;
    anchor.current = { message, pane, outerTop: pane.scrollTop, top: message.offsetTop };
  }

  // Remember which message the reader actually chose, including in Focus
  // and short windows where the surrounding pane is the scrolling element.
  useLayoutEffect(() => {
    anchor.current = null;
    if (!jump) return;
    follow.current = jump.message === messages.at(-1)?.id;
    if (!jump.message) return;
    const message = Array.from(stream.current?.children ?? []).find(el => el.dataset.result === jump.message);
    if (message) align(message);
  }, [jump]);
  // Earlier Worker results can grow without changing the last article or
  // the constrained viewport. Observe the entire unbounded content instead.
  useLayoutEffect(() => {
    const last = stream.current?.lastElementChild;
    if (!last) return;
    const observer = new ResizeObserver(() => {
      if (anchor.current) {
        const { message, pane, outerTop, top } = anchor.current;
        if (!message.isConnected || pane.scrollTop !== outerTop || list.current.scrollTop !== automaticTop.current)
          anchor.current = null;
        else if (message.offsetTop !== top) align(message);
        return;
      }
      // Promotion replaces the inline Worker while its action button is focused.
      if (follow.current && (!last.contains(document.activeElement) ||
          document.activeElement.closest(".answer-actions"))) latest();
    });
    observer.observe(stream.current);
    observer.observe(list.current);
    return () => observer.disconnect();
  }, [messages.at(-1)?.id]);
  return (
    <>
      <div className="message-tools">
        {pathAction}
        {messages.length > 0 && (
          <button
            className="latest" aria-label="Latest ↓"
            onClick={() => {
              latest();
              const pane = list.current.closest(".focus,.node-content");
              const inFocus = pane.classList.contains("focus");
              if (inFocus || getComputedStyle(list.current).overflowY === "visible") {
                const distance = stream.current.lastElementChild.getBoundingClientRect().top - pane.getBoundingClientRect().top;
                pane.scrollTop += distance * pane.offsetWidth / pane.getBoundingClientRect().width - (inFocus ? 72 : 8);
              }
            }}
          >
            Latest <Icon name="latest" size={14} />
          </button>
        )}
      </div>
      <div
        ref={list}
        className="messages" role="region" aria-label="Messages" tabIndex={messages.length ? 0 : -1}
        onScroll={({ currentTarget: el }) => {
          // A programmatic scroll can arrive after the Worker grew the answer.
          // Its previous end position is not a manual scroll back.
          if (el.scrollTop === automaticTop.current) {
            if (follow.current) readings.delete(location);
            else readings.set(location, el.scrollTop);
            return;
          }
          anchor.current = null;
          automaticTop.current = null;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          if (follow.current) readings.delete(location);
          else readings.set(location, el.scrollTop);
        }}
      >
        {messages.length > 0 && <div className="message-stream" ref={stream}>{children}</div>}
      </div>
    </>
  );
}
export function summary(messages) {
  return messages.length ? messages.length + (messages.length === 1 ? " message · " : " messages · ") + excerpt(messages.at(-1)) : "No messages yet";
}
