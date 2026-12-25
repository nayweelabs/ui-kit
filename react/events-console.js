// EventsConsole is an app's console, like a browser's devtools: two tabs, Events (GET /api/events, contracts event/v2) and Logs (GET /api/logs, contracts mankit/v5 log-record),
// each a live list with filters, Pause and Continue. Its own module, so an app gives it the URLs and, if it likes, how a stream is opened; it opens none itself but through `open`.
import { createElement as h, Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "./parts.js";

// openStream is the default `open`: the browser's EventSource, signed in by the page's cookie as every page route is. A stream is any object with onmessage, onerror, readyState and close().
// On a dropped connection EventSource opens the same URL again with Last-Event-ID, which the server puts before ?replay, so nothing is added to the URL here.
export const openStream = (url) => new EventSource(url, { withCredentials: true });

// text is a field as the list shows it, whatever a stream sent: a string as is, nothing as "", anything else as its JSON, so a field of the wrong kind is read, never a crash.
const text = (v) => (typeof v === "string" ? v : v == null ? "" : JSON.stringify(v) ?? "");

// levels are the log levels, lowest first, with the least OpenTelemetry severity number each keeps (as mankit's ?level= reads them).
const levels = [["debug", 5], ["info", 9], ["warn", 13], ["error", 17]];
// levelOf is a level's word as the list colours it: FATAL is an error and WARNING a warning, as other loggers name them.
const levelOf = (value) => { const t = text(value).toLowerCase(); return { fatal: "error", warning: "warn" }[t] || t; };
const levelTone = { warn: "warn", error: "bad" };

// lockedWords is what a tab the console's own license keeps closed says, when the app gives true rather than its own words, such as the tier that opens it.
const lockedWords = "Your license doesn't include this.";


const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// clock is a time as the list shows it: the local hour, minute and second, with the date when it is not today; the text as given when it is no time.
export const clock = (at, now = new Date()) => {
  const d = new Date(at);
  if (isNaN(d)) return String(at || "");
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  return sameDay(d, now) ? time : d.toLocaleDateString([], { month: "short", day: "numeric" }) + " " + time;
};
// clockLength is the length of a row's time as shown, kept per row for the day it was read on, so a render formats only new rows' times.
const clockLengths = new WeakMap();
const clockLength = (r, day) => {
  const kept = clockLengths.get(r);
  if (kept && kept.day === day) return kept.n;
  const n = clock(r.time).length;
  clockLengths.set(r, { day, n });
  return n;
};
// exact is the time to the millisecond, for the tooltip.
const exact = (at) => {
  const d = new Date(at);
  return isNaN(d) ? undefined : d.toLocaleString([], { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, hour12: false });
};

// traceOf is a W3C traceparent's trace id (version-traceid-parentid-flags), the part every step of one chain shares; "" for anything else, so none is made up.
const traceOf = (tp) => /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/.exec(text(tp).trim().toLowerCase())?.[1] ?? "";

// eventRow is a CloudEvent as a row: who, from where, what, on what, and how it went (its data's result, else missed for a gap, else done).
export function eventRow(e) {
  const data = e.data && typeof e.data === "object" ? e.data : {};
  const gap = /\.stream\.gapped$/.test(text(e.type));
  const result = typeof data.result === "string" ? data.result : gap ? "missed" : "done";
  return { id: e.id, time: e.time, actor: text(e.actor), source: text(e.actorsource), type: text(e.type), subject: text(e.subject), result, trace: traceOf(e.traceparent),
    tone: gap || result === "error" ? "bad" : result === "refused" ? "warn" : "good", raw: e };
}

// logRow is a log record as a row: its level, who ran the process, what it says, and the trace it was written under (mankit logs' traceparent attribute); its id is the stream's, the record's place in the log.
export function logRow(r) {
  const attrs = r.attributes && typeof r.attributes === "object" ? r.attributes : {};
  const level = text(r.severityText);
  return { id: "", time: r.timestamp, level, tone: levelTone[levelOf(level)], number: typeof r.severityNumber === "number" ? r.severityNumber : 0, actor: typeof attrs.actor === "string" ? attrs.actor : "", message: text(r.body), trace: traceOf(attrs.traceparent), raw: r };
}

// streamSource is a feed's source from a stream the console opens itself: open(url), its unnamed messages and those of each of names.
// A source is (handlers) => stop, handlers being { message({ data, lastEventId }), open(), error(closed) }, so an app can feed the console from a stream it already holds (`sources`).
const streamSource = (open, url, names) => (on) => {
  let stream;
  try {
    stream = open(url);
  } catch {
    on.error(true);
    return () => {};
  }
  stream.onopen = () => on.open();
  stream.onmessage = (m) => on.message(m);
  if (stream.addEventListener) for (const n of names) stream.addEventListener(n, (m) => on.message(m));
  // EventSource tries again by itself, with the last id; closed (2) means it gave up.
  stream.onerror = () => on.error(stream.readyState === 2);
  return () => stream.close();
};

// useFeed keeps the newest `keep` rows of its source, parsed by row, while it is shown and not locked; it says how the source stands and how many rows came in all, so a pause counts what arrived though old rows were let go.
// Each row gets a sequence number for its key. A row whose id the feed already holds is dropped, so a stream opened again, which replays, adds nothing twice.
// The source is the app's when it gives one (`sources`; a new one is subscribed to in place of the old, so an app keeps it the same between draws), else a stream of the console's own at url, any message, named or not: names lists the `event:` names besides the unnamed ones (mankit's streams name none).
function useFeed(open, url, row, keep, locked, names, shown, given) {
  const [feed, setFeed] = useState({ rows: [], total: 0 });
  const [state, setState] = useState("connecting");
  const openRef = useRef(open);
  openRef.current = open;
  const seen = useRef(new Set());
  const seq = useRef(0);
  const nameList = (names || []).join(" ");
  useEffect(() => {
    if (locked || !shown || (!url && !given)) return undefined;
    const source = given || streamSource(openRef.current, url, nameList ? nameList.split(" ") : []);
    // A source stopped may still call back; once stopped it is heard no more.
    let current = true;
    const take = (m) => {
      if (!current) return;
      let parsed;
      try {
        parsed = row(JSON.parse(m.data));
      } catch {
        return;
      }
      const id = m.lastEventId || parsed.id;
      if (id && seen.current.has(id)) return;
      if (id) seen.current.add(id);
      parsed = { ...parsed, id: id || parsed.id, seq: ++seq.current };
      setState("live");
      setFeed((now) => {
        const rows = [...now.rows, parsed];
        // Ids of rows let go are let go too, so the set stays the size of the list.
        for (const gone of rows.splice(0, Math.max(0, rows.length - keep))) if (gone.id) seen.current.delete(gone.id);
        return { rows, total: now.total + 1 };
      });
    };
    // Each subscription starts as connecting again, as a reopened stream or a new source has not said it is live.
    setState("connecting");
    const stop = source({ message: take, open: () => { if (current) setState("live"); }, error: (closed) => { if (current) setState(closed ? "closed" : "connecting"); } });
    return () => { current = false; stop(); };
  }, [url, keep, locked, row, nameList, shown, given]);
  const clear = () => {
    seen.current.clear();
    setFeed((now) => ({ rows: [], total: now.total }));
  };
  return [feed.rows, state, feed.total, clear];
}

const stateWords = { connecting: "Connecting…", live: "Live", closed: "The stream ended; reload the page to open it again." };

// useEvery is value as it was at most every ms, and at once when now is true, so a live region changes calmly.
function useEvery(value, ms, now) {
  const [shown, setShown] = useState(value);
  // The last time it was told counts from mount, so the first change also waits; a timer cleared by a quick re-render never lets one through early.
  const last = useRef(Date.now());
  useEffect(() => {
    const wait = now ? 0 : Math.max(0, last.current + ms - Date.now());
    const t = setTimeout(() => { last.current = Date.now(); setShown(value); }, wait);
    return () => clearTimeout(t);
  }, [value, ms, now]);
  return shown;
}

// Row is one row; its whole event or record is written out only while it is open.
// Its own button opens it, so a control in a cell, such as the subject's, is never inside another (no button in a summary); a click elsewhere on the line opens it too, for a mouse.
// The list is one Tab stop: only the active row's toggle takes Tab, the rest are reached by the arrow keys (Feed's listKeys).
function Row({ row, cells, about, active }) {
  const [open, setOpen] = useState(false);
  const raw = useId();
  const toggle = () => setOpen(!open);
  return h("li", { className: "ui-console-row", "data-tone": row.tone || undefined, "data-row": row.seq },
    h("div", { className: "ui-console-line", onClick: (e) => { if (!e.target.closest("button")) toggle(); } },
      h("button", { type: "button", className: "ui-console-toggle", tabIndex: active ? 0 : -1, "aria-expanded": String(open), "aria-controls": raw, "aria-label": (open ? "Hide " : "Show ") + about, onClick: toggle }, open ? "▾" : "▸"),
      cells(row)),
    open ? h("pre", { className: "ui-console-raw", id: raw }, JSON.stringify(row.raw, null, 2)) : null);
}

// time is a row's time cell: the clock, the date too when not today, and the millisecond in its tooltip.
const time = (at) => h("time", { dateTime: at, title: exact(at) }, sr("Time"), clock(at));

// sr is a column's name for a screen reader, read before each cell, as the head row is drawn for the eye alone.
const sr = (name) => h("span", { className: "ui-sr" }, name + " ");

// listKeys moves inside the list, one Tab stop: Up and Down, Home and End move between rows' toggles, Right to the row's subject and Left back; Enter and Space press the control in focus.
function listKeys(e, setActive) {
  const list = e.currentTarget;
  const at = e.target.closest("[data-row]");
  if (!at || !e.target.matches("button")) return;
  const rows = [...list.querySelectorAll("[data-row]")];
  const i = rows.indexOf(at);
  const go = (j) => {
    const to = rows[Math.max(0, Math.min(rows.length - 1, j))];
    setActive(Number(to.dataset.row));
    to.querySelector(".ui-console-toggle").focus();
  };
  switch (e.key) {
    case "ArrowDown": go(i + 1); break;
    case "ArrowUp": go(i - 1); break;
    case "Home": go(0); break;
    case "End": go(rows.length - 1); break;
    case "ArrowRight": { const link = at.querySelector(".ui-console-subject-link"); if (!link) return; link.focus(); break; }
    case "ArrowLeft": at.querySelector(".ui-console-toggle").focus(); break;
    case "Enter":
    case " ": e.target.click(); break;
    default: return;
  }
  e.preventDefault();
}

// Feed is one tab's panel: its filters, Pause and Continue, Clear, the count and the list. The pause is the console's, kept per tab across tab switches.
// columns are [name, least, most]: a column runs from least ch to most until its edge moves, and is never dragged below least; Time gives none, its least being its longest time. Once an edge has moved, the flexible column, the last whose most is in fr, takes the slack until its own edge moves; then it is fixed and the grid's end takes it. widths are the columns' widths once an edge has moved, { ch, px, fixed } with every column's but the last in px (the flexible column's its floor until fixed), which the console keeps per tab while it is mounted.
function Feed({ id, tab, name, rows, state, total, paused, setPaused, clear, filters, match, columns, cells, about, locked, off, countEvery, widths, setWidths }) {
  const listRef = useRef(null);
  const headRef = useRef(null);
  const drag = useRef(null);
  const atBottom = useRef(true);
  const shown = (paused ? paused.rows : rows).filter(match);
  // The row whose toggle takes Tab, by its sequence number, so a row arriving or one let go past keep never moves it; a row no longer shown gives it to the first one shown.
  const [active, setActive] = useState(null);
  const current = shown.some((r) => r.seq === active) ? active : shown[0]?.seq;
  // Focus inside the list holds the follow, as a pause does, and a focused row let go hands focus to the row now holding the Tab stop rather than to the page.
  const focusIn = useRef(false);
  useEffect(() => {
    const el = listRef.current;
    if (!el || !focusIn.current || el.contains(document.activeElement)) return;
    const to = el.querySelector('.ui-console-toggle[tabindex="0"]') || el;
    to.focus();
  });
  const arrived = paused ? total - paused.total : 0;
  const none = rows.length ? "Nothing matches the filters." : state === "live" ? `No ${name.toLowerCase()} yet: each new one shows here as it happens.` : stateWords[state];
  const all = shown.length === rows.length || paused ? `${shown.length} ${name.toLowerCase()}` : `${shown.length} of ${rows.length} ${name.toLowerCase()}`;
  const counted = all + (paused ? ` · paused, ${arrived} new` : "");
  const count = useEvery(counted, countEvery, !!paused || state !== "live");
  // It follows the newest row only while the reader is at the bottom, so scrolling up to read holds still.
  useEffect(() => {
    const el = listRef.current;
    if (el && !paused && !focusIn.current && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [rows, paused]);
  // The Time column is as wide as the longest time shown, as a time not from today shows its date; that is also the least it is dragged to.
  const day = new Date().toDateString();
  const timeCh = shown.reduce((most, r) => Math.max(most, clockLength(r, day)), 9);
  const least = (i) => columns[i][1] ?? timeCh;
  // The tracks: each column from its least to its most until an edge moves, then the widths in px, Time never below its longest time and the flexible column taking the slack.
  const last = columns.length - 1;
  const flex = columns.reduce((at, [, , most], i) => (String(most).endsWith("fr") ? i : at), last);
  const template = ["2ch", ...columns.map(([, leastCh, most], i) => {
    const isTime = leastCh === undefined;
    if (!widths || (i === last && i !== flex)) return isTime ? "var(--ui-console-time)" : `minmax(${leastCh}ch, ${most})`;
    if (i === last) return `minmax(${leastCh}ch, 1fr)`;
    if (isTime) return `max(${widths.px[i]}px, var(--ui-console-time))`;
    return i === flex && !widths.fixed ? `minmax(${widths.px[i]}px, 1fr)` : widths.px[i] + "px";
  })].join(" ");
  // measure is the columns' widths as laid out now, and the head's: the toggle's track is 2ch, which gives 1ch in px.
  const measure = () => {
    const w = [...headRef.current.children].map((c) => c.getBoundingClientRect().width);
    return { ch: w[0] / 2, px: w.slice(1, -1).map(Math.round), head: Math.round(headRef.current.getBoundingClientRect().width) };
  };
  // laid is the last measure, for the edges' values only: it never sets a width, so the columns follow their start until an edge moves. It is read when the columns change, when the head is resized and on focus, never for a row that changes neither.
  const [laid, setLaid] = useState(null);
  const remeasure = () => {
    if (!headRef.current) return;
    const m = measure();
    if (m.ch) setLaid((was) => (JSON.stringify(was) === JSON.stringify(m) ? was : m));
  };
  useLayoutEffect(remeasure, [template, timeCh]);
  useEffect(() => {
    if (!headRef.current || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(remeasure);
    watch.observe(headRef.current);
    return () => watch.disconnect();
  }, [locked, off]);
  // taking is true while the flexible column takes the slack: its width is then what it shows, its stored px only its floor.
  const taking = (i) => i === flex && !widths?.fixed;
  // from is where a move on column i starts: the widths held, or before any move the widths as laid out, with the flexible column at its floor while it takes the slack, or at the width it shows when its own edge moves.
  const from = (i) => {
    const m = measure(), at = widths || { ch: m.ch, px: m.px, fixed: false };
    return { ...at, px: at.px.map((v, j) => (!taking(j) ? v : j === i ? m.px[j] : widths ? v : Math.round(least(j) * m.ch))) };
  };
  // sizeTo is the widths with column i at w px, never below its least; a move on the flexible column fixes it.
  const sizeTo = (at, i, w) => ({ ch: at.ch, fixed: at.fixed || i === flex, px: at.px.map((v, j) => (j === i ? Math.max(Math.round(least(i) * at.ch), Math.round(w)) : v)) });
  // grip is a column's right edge, a focusable separator: dragged, or moved 2ch by Left and Right, it changes the column's width. Its value is in characters.
  const grip = (c, i) => {
    const at = taking(i) || !widths ? laid : widths;
    const chars = at && Math.round(Math.max(at.px[i], least(i) * at.ch) / at.ch);
    return h("span", { className: "ui-console-grip", role: "separator", tabIndex: 0, "aria-orientation": "vertical", "aria-label": `Resize the ${c} column`,
      "aria-valuenow": at ? chars : undefined, "aria-valuemin": at ? least(i) : undefined, "aria-valuemax": laid ? Math.max(Math.round(laid.head / laid.ch), chars || 0) : undefined,
      "aria-valuetext": at ? `${chars} characters wide` : undefined,
      onFocus: remeasure,
      onPointerDown: (e) => {
        if (e.button !== 0) return;
        // A drag selects no text on its way.
        e.preventDefault();
        if (e.currentTarget.setPointerCapture) e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { i, x: e.clientX, from: from(i) };
      },
      onPointerMove: (e) => { const d = drag.current; if (d && d.i === i) setWidths(sizeTo(d.from, i, d.from.px[i] + e.clientX - d.x)); },
      onPointerUp: () => { drag.current = null; },
      onPointerCancel: () => { drag.current = null; },
      onKeyDown: (e) => {
        const by = { ArrowRight: 2, ArrowLeft: -2 }[e.key];
        if (!by) return;
        e.preventDefault();
        const at = from(i);
        setWidths(sizeTo(at, i, at.px[i] + by * at.ch));
      } });
  };
  const panel = { className: "ui-console-panel", id, "data-tab": tab, role: "tabpanel", "aria-labelledby": id + "-tab" };
  if (locked) {
    return h("div", panel, h("div", { className: "ui-box ui-console-locked", "data-tone": "info" }, h("b", null, name + " are locked. "), locked === true ? lockedWords : locked));
  }
  // A stream closed on this machine (a switch, or its NW_..._OFF variable) says so and never speaks of a license; off is true or the variable's name.
  if (off) {
    return h("div", panel, h("div", { className: "ui-box ui-console-locked", "data-tone": "info" }, h("b", null, name + " are off on this machine. "), typeof off === "string" ? "Set by " + off + "." : "Switch the feature on to read them."));
  }
  return h("div", { ...panel, style: { "--ui-console-cols": template, "--ui-console-time": timeCh + "ch" } },
    h("div", { className: "ui-toolbar ui-console-tools", role: "search", "aria-label": "Filter " + name.toLowerCase() },
      filters,
      h(Button, { size: "sm", "aria-pressed": String(!!paused), onClick: () => setPaused(paused ? null : { rows, total }),
        label: paused ? (arrived ? `Continue (${arrived} new)` : "Continue") : "Pause" }),
      h(Button, { size: "sm", variant: "quiet", label: "Clear", onClick: () => { setPaused(null); clear(); } }),
      h("span", { className: "ui-grow" }),
      h("span", { className: "ui-console-state", "data-state": state }, stateWords[state]),
      // The count the eye reads is the list's as it is; a screen reader hears it at most every countEvery, so a busy stream is told calmly.
      h("span", { className: "ui-toolbar-count", "aria-hidden": "true" }, counted),
      h("span", { className: "ui-sr", role: "status", "aria-live": "polite" }, count)),
    // The head's names are for the eye, as each cell says its column's name to a screen reader; its edges are for everyone.
    h("div", { className: "ui-console-head", ref: headRef }, h("span", { "aria-hidden": "true" }),
      columns.map(([c], i) => h("span", { key: c, className: "ui-console-col" }, h("span", { className: "ui-console-col-name", "aria-hidden": "true" }, c), i < columns.length - 1 ? grip(c, i) : null))),
    // An empty list is the one Tab stop itself, and says why it is empty.
    h("ol", { className: "ui-console-list", role: "log", "aria-live": "off", "aria-label": shown.length ? name : `${name}: ${none}`, ref: listRef, tabIndex: shown.length ? undefined : 0,
      onKeyDown: (e) => listKeys(e, setActive),
      onFocus: (e) => { focusIn.current = true; const at = e.target.closest("[data-row]"); if (at) setActive(Number(at.dataset.row)); },
      // Focus leaving for good lets the follow go on; a focused row let go, which a browser may blur as it goes, keeps it, so the row now holding the Tab stop takes focus.
      onBlur: (e) => {
        const list = e.currentTarget, left = e.target;
        if (list.contains(e.relatedTarget)) return;
        if (e.relatedTarget) { focusIn.current = false; return; }
        setTimeout(() => { if (left.isConnected && !list.contains(document.activeElement)) focusIn.current = false; }, 0);
      },
      // The head scrolls sideways with the list, so each name stays over its column.
      onScroll: (e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; if (headRef.current) headRef.current.scrollLeft = el.scrollLeft; } },
      shown.length
        ? shown.map((r) => h(Row, { key: r.seq, row: r, cells, about: about(r), active: r.seq === current }))
        : h("li", { className: "ui-console-none" }, none)));
}

// select is a labelled filter; "" is every value.
const select = (id, label, value, onChange, options) => h("label", { className: "ui-console-filter", htmlFor: id }, h("span", { className: "ui-console-filter-label" }, label),
  h("select", { id, className: "ui-select", value, "data-active": value ? "" : undefined, onChange: (e) => onChange(e.target.value) }, options.map(([v, l]) => h("option", { key: v, value: v }, l))));

// search is a text filter; Escape clears it.
const search = (id, label, value, onChange, placeholder = "Filter") => h("label", { className: "ui-search", htmlFor: id }, h("span", { className: "ui-console-filter-label" }, label),
  h("input", { id, type: "search", value, placeholder, onChange: (e) => onChange(e.target.value), onKeyDown: (e) => { if (e.key === "Escape") onChange(""); } }));

const has = (text, words) => !words || text.toLowerCase().includes(words.toLowerCase());
// inTrace keeps a row of the chain asked for: a trace id, its start, or a whole traceparent; "" is every row.
const inTrace = (r, asked) => { const want = traceOf(asked) || asked.trim().toLowerCase(); return !want || r.trace.startsWith(want); };
const seenValues = (rows, key) => [...new Set(rows.map((r) => r[key]).filter(Boolean))].sort();

// subjectCell is an event's subject: a button when the app gives an action for it, such as selecting the thing on its board, else its text. The action is a function, or { run, label, text, title }:
// text is what the button shows (the subject when not given), label the words a reader hears, which must hold text ("Select Payments on the board"), title its tooltip (label when not given); a function is "Open <subject>". The click opens no row.
const subjectCell = (r, subjectAction) => {
  const given = subjectAction && r.subject ? subjectAction(r) : undefined;
  const run = typeof given === "function" ? given : given && given.run;
  if (!run) return h("span", { className: "ui-console-subject", title: r.subject }, sr("Subject"), r.subject);
  const o = typeof given === "object" ? given : {};
  const text = o.text || r.subject;
  const label = o.label || "Open " + text;
  return h("span", { className: "ui-console-subject" }, sr("Subject"), h("button", { type: "button", className: "ui-console-subject-link", tabIndex: -1, "aria-label": label, title: o.title || label, onClick: () => run() }, text));
};
const eventCells = (subjectAction) => (r) => h(Fragment, null, time(r.time),
  h("span", { className: "ui-console-actor" }, sr("Actor"), r.actor || "–", r.source ? h("span", { className: "ui-console-source" }, " · " + r.source) : null),
  h("code", { title: r.type }, sr("Type"), r.type), subjectCell(r, subjectAction), h("span", { className: "ui-pill", "data-tone": r.tone }, sr("Result"), r.result));
const logCells = (r) => h(Fragment, null, time(r.time),
  h("span", { className: "ui-console-level", "data-level": levelOf(r.level) }, sr("Level"), r.level),
  h("span", { className: "ui-console-actor" }, sr("Actor"), r.actor || "–"), h("span", { className: "ui-console-message" }, sr("Message"), r.message));
// The words a row's toggle says: the event's time and subject, the record's time and level.
const eventAbout = (r) => `the ${clock(r.time)} event${r.subject ? " for " + r.subject : ""}`;
const logAbout = (r) => `the ${clock(r.time)} ${r.level || "log"} record`;

export function EventsConsole({ eventsUrl = "/api/events?replay=200", logsUrl = "/api/logs", open = openStream, names = [], tab: first = "events", locked = {}, off = {}, keep = 1000, countEvery = 3000, label = "Console", subjectAction, sources = {} }) {
  const id = useId().replace(/:/g, "");
  const [tab, setTab] = useState(first);
  // A tab's stream is open only while the tab is shown, so a page holds no stream it does not draw; a source the app gives may be shared with its own reader.
  const [events, eventsState, eventsTotal, clearEvents] = useFeed(open, eventsUrl, eventRow, keep, locked.events || off.events, names, tab === "events", sources.events);
  const [logs, logsState, logsTotal, clearLogs] = useFeed(open, logsUrl, logRow, keep, locked.logs || off.logs, names, tab === "logs", sources.logs);
  const [eventsPaused, setEventsPaused] = useState(null);
  const [logsPaused, setLogsPaused] = useState(null);
  // The columns' widths per tab, once an edge has moved; kept while the console is mounted.
  const [widths, setWidths] = useState({});
  const widthsOf = (t) => ({ widths: widths[t], setWidths: (w) => setWidths((all) => ({ ...all, [t]: w })) });
  const [actor, setActor] = useState("");
  const [type, setType] = useState("");
  const [eventText, setEventText] = useState("");
  const [level, setLevel] = useState("");
  const [logText, setLogText] = useState("");
  // The trace filter is one for both tabs, so a trace id shows its whole chain, its events and its log lines.
  const [trace, setTrace] = useState("");
  const least = (levels.find(([l]) => l === level) || [, 0])[1];
  const tabs = [["events", "Events"], ["logs", "Logs"]];
  // The tabs move with the arrow keys, Home and End, as a tablist does.
  const onKey = (e) => {
    const at = tabs.findIndex(([t]) => t === tab);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length][0];
    setTab(next);
    const btn = e.currentTarget.querySelector(`#${id}-${next}-tab`);
    if (btn) btn.focus();
  };
  const eventsPanel = useMemo(() => ({
    filters: h(Fragment, null,
      select(id + "-actor", "Actor", actor, setActor, [["", "Every actor"], ...seenValues(events, "actor").map((a) => [a, a])]),
      select(id + "-type", "Type", type, setType, [["", "Every type"], ...seenValues(events, "type").map((t) => [t, t])]),
      search(id + "-event-text", "Text", eventText, setEventText),
      search(id + "-event-trace", "Trace", trace, setTrace, "Trace id")),
    match: (r) => (!actor || r.actor === actor) && (!type || r.type === type) && has([r.actor, r.type, r.subject, r.result].join(" "), eventText) && inTrace(r, trace),
  }), [id, events, actor, type, eventText, trace]);
  const logsPanel = useMemo(() => ({
    filters: h(Fragment, null,
      select(id + "-level", "Level", level, setLevel, [["", "Every level"], ...levels.map(([l]) => [l, l[0].toUpperCase() + l.slice(1) + (l === "error" ? "" : " and above")])]),
      search(id + "-log-text", "Text", logText, setLogText),
      search(id + "-log-trace", "Trace", trace, setTrace, "Trace id")),
    match: (r) => r.number >= least && has([r.actor, r.message].join(" "), logText) && inTrace(r, trace),
  }), [id, level, least, logText, trace]);
  return h("section", { className: "ui-console", "aria-label": label },
    h("div", { className: "ui-tabs", role: "tablist", "aria-label": label, onKeyDown: onKey },
      tabs.map(([t, name]) => h("button", { key: t, id: `${id}-${t}-tab`, className: "ui-tab", role: "tab", type: "button", "aria-controls": `${id}-${t}`, "aria-selected": String(tab === t), tabIndex: tab === t ? undefined : -1, onClick: () => setTab(t) }, name))),
    tab === "events"
      // Result is 9ch, the widest result, refused, in its pill's padding.
      ? h(Feed, { key: "events", id: `${id}-events`, tab: "events", name: "Events", rows: events, state: eventsState, total: eventsTotal, paused: eventsPaused, setPaused: setEventsPaused, clear: clearEvents,
        locked: locked.events, off: off.events, countEvery, ...eventsPanel, columns: [["Time"], ["Actor", 14, "20ch"], ["Type", 22, "1.4fr"], ["Subject", 10, "1fr"], ["Result", 9, "9ch"]], cells: eventCells(subjectAction), about: eventAbout, ...widthsOf("events") })
      : h(Feed, { key: "logs", id: `${id}-logs`, tab: "logs", name: "Logs", rows: logs, state: logsState, total: logsTotal, paused: logsPaused, setPaused: setLogsPaused, clear: clearLogs,
        locked: locked.logs, off: off.logs, countEvery, ...logsPanel, columns: [["Time"], ["Level", 6, "6ch"], ["Actor", 12, "16ch"], ["Message", 20, "1fr"]], cells: logCells, about: logAbout, ...widthsOf("logs") }));
}
