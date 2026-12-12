import React, { useLayoutEffect, useRef } from "react";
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
      <select aria-label="Locate object" value="" onChange={(e) => locate(e.target.value)}>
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
      </select>
      <select
        aria-label="Activity"
        title="Open a result to mark it viewed"
        value=""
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
      </select>
      <select
        aria-label="Resume draft"
        value=""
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
      </select>
    </>
  );
}
export function Messages({ messages, children, readings, location }) {
  const list = useRef(null);
  const follow = useRef(!readings.has(location));
  useLayoutEffect(() => {
    if (!follow.current) list.current.scrollTop = readings.get(location);
  }, [location]);
  const latest = () => {
    list.current.scrollTop = list.current.scrollHeight;
  };
  useLayoutEffect(() => {
    if (follow.current) latest();
  }, [messages.at(-1)?.id]);
  return (
    <>
      {messages.length > 0 && (
        <button
          className="latest"
          onClick={() => {
            latest();
            const focus = list.current.closest(".focus");
            if (focus)
              focus.scrollTop +=
                list.current.lastElementChild.getBoundingClientRect().top - focus.getBoundingClientRect().top;
          }}
        >
          Latest ↓
        </button>
      )}
      <div
        ref={list}
        className="messages"
        onScroll={({ currentTarget: el }) => {
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          if (follow.current) readings.delete(location);
          else readings.set(location, el.scrollTop);
        }}
      >
        {children}
      </div>
    </>
  );
}
export function summary(messages) {
  return messages.length ? messages.length + " messages · " + excerpt(messages.at(-1)) : "No messages yet";
}
