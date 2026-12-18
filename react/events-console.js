// EventsConsole is an app's console, like a browser's devtools: two tabs, Events (GET /api/events, contracts event/v2) and Logs (GET /api/logs, contracts mankit/v5 log-record),
// each a live list with filters, Pause and Continue. Its own module, so an app gives it the URLs and, if it likes, how a stream is opened; it opens none itself but through `open`.
import { createElement as h, Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "./parts.js";

// openStream is the default `open`: the browser's EventSource, signed in by the page's cookie as every page route is. A stream is any object with onmessage, onerror, readyState and close().
// On a dropped connection EventSource opens the same URL again with Last-Event-ID, which the server puts before ?replay, so nothing is added to the URL here.
export const openStream = (url) => new EventSource(url, { withCredentials: true });

// levels are the log levels, lowest first, with the least OpenTelemetry severity number each keeps (as mankit's ?level= reads them).
const levels = [["debug", 5], ["info", 9], ["warn", 13], ["error", 17]];
// levelOf is a level's word as the list colours it: FATAL is an error and WARNING a warning, as other loggers name them.
const levelOf = (text) => ({ fatal: "error", warning: "warn" })[text.toLowerCase()] || text.toLowerCase();
const levelTone = { warn: "warn", error: "bad" };

// locked is what a tab the license keeps closed says, when the app gives true rather than its own words, such as the tier that opens it.
const lockedWords = "Your license doesn't include this.";


const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// clock is a time as the list shows it: the local hour, minute and second, with the date when it is not today; the text as given when it is no time.
const clock = (at, now = new Date()) => {
  const d = new Date(at);
  if (isNaN(d)) return String(at || "");
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  return sameDay(d, now) ? time : d.toLocaleDateString([], { month: "short", day: "numeric" }) + " " + time;
};
// exact is the time to the millisecond, for the tooltip.
const exact = (at) => {
  const d = new Date(at);
  return isNaN(d) ? undefined : d.toLocaleString([], { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, hour12: false });
};

// eventRow is a CloudEvent as a row: who, from where, what, on what, and how it went (its data's result, else missed for a gap, else done).
export function eventRow(e) {
  const data = e.data && typeof e.data === "object" ? e.data : {};
  const gap = /\.stream\.gapped$/.test(e.type || "");
  const result = typeof data.result === "string" ? data.result : gap ? "missed" : "done";
  return { id: e.id, time: e.time, actor: e.actor || "", source: e.actorsource || "", type: e.type || "", subject: e.subject || "", result,
    tone: gap || result === "error" ? "bad" : result === "refused" ? "warn" : "good", raw: e };
}

// logRow is a log record as a row: its level, who ran the process, and what it says; its id is the stream's, the record's place in the log.
export function logRow(r) {
  const attrs = r.attributes && typeof r.attributes === "object" ? r.attributes : {};
  const level = r.severityText || "";
  return { id: "", time: r.timestamp, level, tone: levelTone[levelOf(level)], number: r.severityNumber || 0, actor: typeof attrs.actor === "string" ? attrs.actor : "", message: r.body || "", raw: r };
}

// useFeed keeps the newest `keep` rows of the stream at url, parsed by row, while it is not locked; it says how the stream stands and how many rows came in all, so a pause counts what arrived though old rows were let go.
// Each row gets a sequence number for its key. A row whose id the feed already holds is dropped, so a stream opened again, which replays, adds nothing twice.
// The stream is any message, named or not: names lists the `event:` names besides the unnamed ones (mankit's streams name none).
function useFeed(open, url, row, keep, locked, names) {
  const [feed, setFeed] = useState({ rows: [], total: 0 });
  const [state, setState] = useState("connecting");
  const openRef = useRef(open);
  openRef.current = open;
  const seen = useRef(new Set());
  const seq = useRef(0);
  const nameList = (names || []).join(" ");
  useEffect(() => {
    if (locked || !url) return undefined;
    let stream;
    try {
      stream = openRef.current(url);
    } catch {
      setState("closed");
      return undefined;
    }
    const take = (m) => {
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
    stream.onopen = () => setState("live");
    stream.onmessage = take;
    const named = nameList ? nameList.split(" ") : [];
    if (stream.addEventListener) for (const n of named) stream.addEventListener(n, take);
    // EventSource tries again by itself, with the last id, so the list only says so; closed (2) means it gave up.
    stream.onerror = () => setState(stream.readyState === 2 ? "closed" : "connecting");
    return () => stream.close();
  }, [url, keep, locked, row, nameList]);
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
  const last = useRef(0);
  useEffect(() => {
    const wait = now ? 0 : Math.max(0, last.current + ms - Date.now());
    const t = setTimeout(() => { last.current = Date.now(); setShown(value); }, wait);
    return () => clearTimeout(t);
  }, [value, ms, now]);
  return shown;
}

// Row is one row; its whole event or record is written out only while it is open.
// Its own button opens it, so a control in a cell, such as the subject's, is never inside another (no button in a summary); a click elsewhere on the line opens it too, for a mouse.
function Row({ row, cells, noun }) {
  const [open, setOpen] = useState(false);
  const raw = useId();
  const toggle = () => setOpen(!open);
  return h("li", { className: "ui-console-row", "data-tone": row.tone || undefined },
    h("div", { className: "ui-console-line", onClick: (e) => { if (!e.target.closest("button")) toggle(); } },
      h("button", { type: "button", className: "ui-console-toggle", "aria-expanded": String(open), "aria-controls": raw, "aria-label": (open ? "Hide the whole " : "Show the whole ") + noun, onClick: toggle }, open ? "▾" : "▸"),
      cells(row)),
    open ? h("pre", { className: "ui-console-raw", id: raw }, JSON.stringify(row.raw, null, 2)) : null);
}

// time is a row's time cell: the clock, the date too when not today, and the millisecond in its tooltip.
const time = (at) => h("time", { dateTime: at, title: exact(at) }, clock(at));

// Feed is one tab's panel: its filters, Pause and Continue, Clear, the count and the list. The pause is the console's, kept per tab across tab switches.
function Feed({ id, tab, name, rows, state, total, paused, setPaused, clear, filters, match, columns, cells, locked, countEvery }) {
  const listRef = useRef(null);
  const atBottom = useRef(true);
  const shown = (paused ? paused.rows : rows).filter(match);
  const arrived = paused ? total - paused.total : 0;
  const all = shown.length === rows.length || paused ? `${shown.length} ${name.toLowerCase()}` : `${shown.length} of ${rows.length} ${name.toLowerCase()}`;
  const count = useEvery(all + (paused ? ` · paused, ${arrived} new` : ""), countEvery, !!paused || state !== "live");
  // It follows the newest row only while the reader is at the bottom, so scrolling up to read holds still.
  useEffect(() => {
    const el = listRef.current;
    if (el && !paused && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [rows, paused]);
  const panel = { className: "ui-console-panel", id, "data-tab": tab, role: "tabpanel", "aria-labelledby": id + "-tab" };
  if (locked) {
    return h("div", panel, h("div", { className: "ui-box ui-console-locked", "data-tone": "info" }, h("b", null, name + " are locked. "), locked === true ? lockedWords : locked));
  }
  return h("div", panel,
    h("div", { className: "ui-toolbar ui-console-tools", role: "search", "aria-label": "Filter " + name.toLowerCase() },
      filters,
      h(Button, { size: "sm", "aria-pressed": String(!!paused), onClick: () => setPaused(paused ? null : { rows, total }),
        label: paused ? (arrived ? `Continue (${arrived} new)` : "Continue") : "Pause" }),
      h(Button, { size: "sm", variant: "quiet", label: "Clear", onClick: () => { setPaused(null); clear(); } }),
      h("span", { className: "ui-grow" }),
      h("span", { className: "ui-console-state", "data-state": state }, stateWords[state]),
      h("span", { className: "ui-toolbar-count", role: "status", "aria-live": "polite" }, count)),
    h("div", { className: "ui-console-head", "aria-hidden": "true" }, h("span", null), columns.map((c) => h("span", { key: c }, c))),
    h("ol", { className: "ui-console-list", role: "log", "aria-live": "off", "aria-label": name, ref: listRef, tabIndex: 0,
      onScroll: (e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; } },
      shown.length
        ? shown.map((r) => h(Row, { key: r.seq, row: r, cells, noun: tab === "events" ? "event" : "record" }))
        : h("li", { className: "ui-console-none" }, rows.length ? "Nothing matches the filters." : state === "live" ? "Nothing yet: each new one shows here as it happens." : stateWords[state])));
}

// select is a labelled filter; "" is every value.
const select = (id, label, value, onChange, options) => h("label", { className: "ui-console-filter", htmlFor: id }, h("span", { className: "ui-console-filter-label" }, label),
  h("select", { id, className: "ui-select", value, "data-active": value ? "" : undefined, onChange: (e) => onChange(e.target.value) }, options.map(([v, l]) => h("option", { key: v, value: v }, l))));

// search is the text filter; Escape clears it.
const search = (id, label, value, onChange) => h("label", { className: "ui-search", htmlFor: id }, h("span", { className: "ui-console-filter-label" }, label),
  h("input", { id, type: "search", value, placeholder: "Filter", onChange: (e) => onChange(e.target.value), onKeyDown: (e) => { if (e.key === "Escape") onChange(""); } }));

const has = (text, words) => !words || text.toLowerCase().includes(words.toLowerCase());
const seenValues = (rows, key) => [...new Set(rows.map((r) => r[key]).filter(Boolean))].sort();

// subjectCell is an event's subject: a button when the app gives an action for it, such as selecting the thing on its board, else its text. The action is a function, or { run, label } with the words a reader hears, such as "Select fern-1 on the board"; a function is "Open <subject>". The click opens no row.
const subjectCell = (r, subjectAction) => {
  const given = subjectAction && r.subject ? subjectAction(r) : undefined;
  const run = typeof given === "function" ? given : given && given.run;
  if (!run) return h("span", { className: "ui-console-subject" }, r.subject);
  const label = (typeof given === "object" && given.label) || "Open " + r.subject;
  return h("span", { className: "ui-console-subject" }, h("button", { type: "button", className: "ui-console-subject-link", "aria-label": label, title: label, onClick: () => run() }, r.subject));
};
const eventCells = (subjectAction) => (r) => h(Fragment, null, time(r.time),
  h("span", { className: "ui-console-actor" }, r.actor || "–", r.source ? h("span", { className: "ui-console-source" }, r.source) : null),
  h("code", null, r.type), subjectCell(r, subjectAction), h("span", { className: "ui-pill", "data-tone": r.tone }, r.result));
const logCells = (r) => h(Fragment, null, time(r.time),
  h("span", { className: "ui-console-level", "data-level": levelOf(r.level) }, r.level),
  h("span", { className: "ui-console-actor" }, r.actor || "–"), h("span", { className: "ui-console-message" }, r.message));

export function EventsConsole({ eventsUrl = "/api/events?replay=200", logsUrl = "/api/logs", open = openStream, names = [], tab: first = "events", locked = {}, keep = 1000, countEvery = 3000, label = "Console", subjectAction }) {
  const id = useId().replace(/:/g, "");
  const [tab, setTab] = useState(first);
  const [events, eventsState, eventsTotal, clearEvents] = useFeed(open, eventsUrl, eventRow, keep, locked.events, names);
  const [logs, logsState, logsTotal, clearLogs] = useFeed(open, logsUrl, logRow, keep, locked.logs, names);
  const [eventsPaused, setEventsPaused] = useState(null);
  const [logsPaused, setLogsPaused] = useState(null);
  const [actor, setActor] = useState("");
  const [type, setType] = useState("");
  const [eventText, setEventText] = useState("");
  const [level, setLevel] = useState("");
  const [logText, setLogText] = useState("");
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
      search(id + "-event-text", "Text", eventText, setEventText)),
    match: (r) => (!actor || r.actor === actor) && (!type || r.type === type) && has([r.actor, r.type, r.subject, r.result].join(" "), eventText),
  }), [id, events, actor, type, eventText]);
  const logsPanel = useMemo(() => ({
    filters: h(Fragment, null,
      select(id + "-level", "Level", level, setLevel, [["", "Every level"], ...levels.map(([l]) => [l, l[0].toUpperCase() + l.slice(1) + (l === "error" ? "" : " and above")])]),
      search(id + "-log-text", "Text", logText, setLogText)),
    match: (r) => r.number >= least && has([r.actor, r.message].join(" "), logText),
  }), [id, level, least, logText]);
  return h("section", { className: "ui-console", "aria-label": label },
    h("div", { className: "ui-tabs", role: "tablist", "aria-label": label, onKeyDown: onKey },
      tabs.map(([t, name]) => h("button", { key: t, id: `${id}-${t}-tab`, className: "ui-tab", role: "tab", type: "button", "aria-controls": `${id}-${t}`, "aria-selected": String(tab === t), tabIndex: tab === t ? undefined : -1, onClick: () => setTab(t) }, name))),
    tab === "events"
      ? h(Feed, { key: "events", id: `${id}-events`, tab: "events", name: "Events", rows: events, state: eventsState, total: eventsTotal, paused: eventsPaused, setPaused: setEventsPaused, clear: clearEvents,
        locked: locked.events, countEvery, ...eventsPanel, columns: ["Time", "Actor", "Type", "Subject", "Result"], cells: eventCells(subjectAction) })
      : h(Feed, { key: "logs", id: `${id}-logs`, tab: "logs", name: "Logs", rows: logs, state: logsState, total: logsTotal, paused: logsPaused, setPaused: setLogsPaused, clear: clearLogs,
        locked: locked.logs, countEvery, ...logsPanel, columns: ["Time", "Level", "Actor", "Message"], cells: logCells }));
}
