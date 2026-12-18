// EventsConsole is an app's console, like a browser's devtools: two tabs, Events (GET /api/events, contracts event/v2) and Logs (GET /api/logs, contracts mankit/v5 log-record),
// each a live list with filters, Pause and Continue. Its own module, so an app gives it the URLs and, if it likes, how a stream is opened; it opens none itself but through `open`.
import { createElement as h, Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "./parts.js";

// openStream is the default `open`: the browser's EventSource, signed in by the page's cookie as every page route is. A stream is any object with onmessage, onerror, readyState and close().
export const openStream = (url) => new EventSource(url, { withCredentials: true });

// levels are the log levels, lowest first, with the least OpenTelemetry severity number each keeps (as mankit's ?level= reads them).
const levels = [["debug", 5], ["info", 9], ["warn", 13], ["error", 17]];
const levelTone = { WARN: "warn", ERROR: "bad", INFO: "info" };

// lockedWords is what a locked tab says unlocks it, when the app gives true rather than its own words.
const lockedWords = {
  events: "Live events open with an Enterprise license, or while the trial runs.",
  logs: "Logs in the page open with a Pro or Enterprise license, or while the trial runs.",
};

// clock is a time as the list shows it: the local hour, minute and second, or the text as given when it is no time.
const clock = (at) => {
  const d = new Date(at);
  return isNaN(d) ? String(at || "") : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
};

// eventRow is a CloudEvent as a row: who, from where, what, on what, and how it went (its data's result, else missed for a gap, else done).
export function eventRow(e) {
  const data = e.data && typeof e.data === "object" ? e.data : {};
  const gap = /\.stream\.gapped$/.test(e.type || "");
  const result = typeof data.result === "string" ? data.result : gap ? "missed" : "done";
  return { id: e.id, time: e.time, actor: e.actor || "", source: e.actorsource || "", type: e.type || "", subject: e.subject || "", result,
    tone: gap || result === "error" ? "bad" : result === "refused" ? "warn" : "good", raw: e };
}

// logRow is a log record as a row: its level, who ran the process, and what it says.
export function logRow(r) {
  const attrs = r.attributes && typeof r.attributes === "object" ? r.attributes : {};
  return { id: r.timestamp, time: r.timestamp, level: r.severityText || "", number: r.severityNumber || 0, actor: typeof attrs.actor === "string" ? attrs.actor : "", message: r.body || "", raw: r };
}

// useFeed keeps the newest `keep` rows of the stream at url, parsed by row, while it is not locked; it says how the stream stands and how many rows came in all, so a pause counts what arrived though old rows were let go.
function useFeed(open, url, row, keep, locked) {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState("connecting");
  useEffect(() => {
    if (locked || !url) return undefined;
    let stream;
    try {
      stream = open(url);
    } catch {
      setState("closed");
      return undefined;
    }
    stream.onopen = () => setState("live");
    stream.onmessage = (m) => {
      let parsed;
      try {
        parsed = row(JSON.parse(m.data));
      } catch {
        return;
      }
      setState("live");
      setTotal((n) => n + 1);
      setRows((now) => (now.length >= keep ? [...now.slice(now.length - keep + 1), parsed] : [...now, parsed]));
    };
    // EventSource tries again by itself, with the last id, so the list only says so; closed (2) means it gave up.
    stream.onerror = () => setState(stream.readyState === 2 ? "closed" : "connecting");
    return () => stream.close();
  }, [open, url, keep, locked]);
  return [rows, state, total, () => setRows([])];
}

const stateWords = { connecting: "Connecting…", live: "Live", closed: "The stream ended; reload the page to open it again." };

// Feed is one tab's panel: its filters, Pause and Continue, Clear, the count and the list.
function Feed({ id, name, rows, state, total, filters, match, columns, cells, locked, label }) {
  const [paused, setPaused] = useState(null);
  const listRef = useRef(null);
  const shown = (paused ? paused.rows : rows).filter(match);
  const arrived = paused ? total - paused.total : 0;
  // While it follows, the newest row stays in view.
  useEffect(() => {
    const el = listRef.current;
    if (el && !paused) el.scrollTop = el.scrollHeight;
  }, [rows, paused]);
  if (locked) {
    return h("div", { className: "ui-console-panel", id, role: "tabpanel", "aria-labelledby": id + "-tab" },
      h("div", { className: "ui-box ui-console-locked", "data-tone": "info" }, h("b", null, name + " are locked. "), locked === true ? lockedWords[label] : locked));
  }
  const count = shown.length === rows.length || paused ? `${shown.length} ${name.toLowerCase()}` : `${shown.length} of ${rows.length} ${name.toLowerCase()}`;
  return h("div", { className: "ui-console-panel", id, role: "tabpanel", "aria-labelledby": id + "-tab" },
    h("div", { className: "ui-toolbar ui-console-tools", role: "search", "aria-label": "Filter " + name.toLowerCase() },
      filters,
      h(Button, { size: "sm", "aria-pressed": String(!!paused), onClick: () => setPaused(paused ? null : { rows, total }),
        label: paused ? (arrived ? `Continue (${arrived} new)` : "Continue") : "Pause" }),
      h(Button, { size: "sm", variant: "quiet", label: "Clear", onClick: () => { setPaused(null); cells.clear(); } }),
      h("span", { className: "ui-grow" }),
      h("span", { className: "ui-console-state", "data-state": state }, stateWords[state]),
      h("span", { className: "ui-toolbar-count", role: "status", "aria-live": "polite" }, count + (paused ? ` · paused, ${arrived} new` : ""))),
    h("div", { className: "ui-console-head", "aria-hidden": "true" }, columns.map((c) => h("span", { key: c }, c))),
    h("ol", { className: "ui-console-list", role: "log", "aria-live": "off", "aria-label": name, ref: listRef, tabIndex: 0 },
      shown.length
        ? shown.map((r, i) => h("li", { key: (r.id || "") + "-" + i, className: "ui-console-row", "data-tone": r.tone || levelTone[r.level] || undefined },
          h("details", null, h("summary", null, cells.of(r)), h("pre", { className: "ui-console-raw" }, JSON.stringify(r.raw, null, 2)))))
        : h("li", { className: "ui-console-none" }, rows.length ? "Nothing matches the filters." : state === "live" ? "Nothing yet: each new one shows here as it happens." : stateWords[state])));
}

// select is a labelled filter; "" is every value.
const select = (id, label, value, onChange, options) => h("label", { className: "ui-console-filter", htmlFor: id }, h("span", { className: "ui-console-filter-label" }, label),
  h("select", { id, className: "ui-select", value, "data-active": value ? "" : undefined, onChange: (e) => onChange(e.target.value) }, options.map(([v, l]) => h("option", { key: v, value: v }, l))));

// search is the text filter; Escape clears it.
const search = (id, label, value, onChange) => h("label", { className: "ui-search", htmlFor: id }, h("span", { className: "ui-console-filter-label" }, label),
  h("input", { id, type: "search", value, placeholder: "Filter", onChange: (e) => onChange(e.target.value), onKeyDown: (e) => { if (e.key === "Escape") onChange(""); } }));

const has = (text, words) => !words || text.toLowerCase().includes(words.toLowerCase());
const seen = (rows, key) => [...new Set(rows.map((r) => r[key]).filter(Boolean))].sort();

export function EventsConsole({ eventsUrl = "/api/events?replay=200", logsUrl = "/api/logs", open = openStream, tab: first = "events", locked = {}, keep = 1000, label = "Console" }) {
  const id = useId().replace(/:/g, "");
  const [tab, setTab] = useState(first);
  const [events, eventsState, eventsTotal, clearEvents] = useFeed(open, eventsUrl, eventRow, keep, locked.events);
  const [logs, logsState, logsTotal, clearLogs] = useFeed(open, logsUrl, logRow, keep, locked.logs);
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
      select(id + "-actor", "Actor", actor, setActor, [["", "Every actor"], ...seen(events, "actor").map((a) => [a, a])]),
      select(id + "-type", "Type", type, setType, [["", "Every type"], ...seen(events, "type").map((t) => [t, t])]),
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
      ? h(Feed, { key: "events", id: `${id}-events`, name: "Events", label: "events", rows: events, state: eventsState, total: eventsTotal, locked: locked.events, ...eventsPanel, columns: ["Time", "Actor", "Type", "Subject", "Result"],
        cells: { clear: clearEvents, of: (r) => h(Fragment, null, h("time", { dateTime: r.time }, clock(r.time)),
          h("span", { className: "ui-console-actor" }, r.actor || "–", r.source ? h("span", { className: "ui-console-source" }, r.source) : null),
          h("code", null, r.type), h("span", { className: "ui-console-subject" }, r.subject), h("span", { className: "ui-pill", "data-tone": r.tone }, r.result)) } })
      : h(Feed, { key: "logs", id: `${id}-logs`, name: "Logs", label: "logs", rows: logs, state: logsState, total: logsTotal, locked: locked.logs, ...logsPanel, columns: ["Time", "Level", "Actor", "Message"],
        cells: { clear: clearLogs, of: (r) => h(Fragment, null, h("time", { dateTime: r.time }, clock(r.time)),
          h("span", { className: "ui-console-level", "data-level": r.level.toLowerCase() }, r.level),
          h("span", { className: "ui-console-actor" }, r.actor || "–"), h("span", { className: "ui-console-message" }, r.message)) } }));
}
