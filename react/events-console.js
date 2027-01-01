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

// clock is a time as the list shows it: the local hour, minute and second, with the date when it is not today; the text as given when it is no time. RulesPanel shows its times with it too.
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
export const exact = (at) => {
  const d = new Date(at);
  return isNaN(d) ? undefined : d.toLocaleString([], { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, hour12: false });
};

// traceOf is a W3C traceparent's trace id (version-traceid-parentid-flags), the part every step of one chain shares; "" for anything else, so none is made up.
export const traceOf = (tp) => /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/.exec(text(tp).trim().toLowerCase())?.[1] ?? "";
// keptDay is the day history is kept since, as the history line says it: "30 Nov", with the year when not this one.
const keptDay = (at) => {
  const d = new Date(at);
  if (isNaN(d)) return String(at);
  return d.toLocaleDateString([], { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
};

// eventRow is a CloudEvent as a row: who, from where, what, on what, and how it went (its data's result, else missed for a gap, else done).
export function eventRow(e) {
  const data = e.data && typeof e.data === "object" ? e.data : {};
  const gap = /\.stream\.gapped$/.test(text(e.type));
  const result = typeof data.result === "string" ? data.result : gap ? "missed" : "done";
  return { id: e.id, time: e.time, actor: text(e.actor), source: text(e.actorsource), type: text(e.type), subject: text(e.subject), result, trace: traceOf(e.traceparent),
    tone: gap || result === "error" ? "bad" : result === "refused" ? "warn" : "good", gap, raw: e };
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
// dropped, when given, is told the rows let go past keep, oldest first, so a history read further back keeps them (useHistory's fold).
function useFeed(open, url, row, keep, locked, names, shown, given, dropped) {
  const [feed, setFeed] = useState({ rows: [], total: 0 });
  const [state, setState] = useState("connecting");
  const openRef = useRef(open);
  openRef.current = open;
  const seen = useRef(new Set());
  const seq = useRef(0);
  const droppedRef = useRef(dropped);
  droppedRef.current = dropped;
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
        const gone = rows.splice(0, Math.max(0, rows.length - keep));
        for (const g of gone) if (g.id) seen.current.delete(g.id);
        if (gone.length && droppedRef.current) droppedRef.current(gone);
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

// fetchJSON is the default `fetchPage`: a GET signed in by the page's cookie, as openStream's stream is; init.signal, when given, stops it.
export const fetchJSON = (url, init) => fetch(url, { credentials: "include", headers: { Accept: "application/json" }, signal: init && init.signal });

// eventsTakes and logsTakes are the filters each history page takes, as the stream does (GET /api/events/history, GET /api/logs/history).
const eventsTakes = ["type", "subject", "actor", "source", "text", "since", "until"];
const logsTakes = ["level", "text", "since", "until"];

// historyUrl is a stream's history page by default: its path and /history, with those of the stream's filters the page takes too (takes), so a stream given ?level=info reads its history so filtered.
const historyUrl = (url, takes) => {
  if (!url) return "";
  const [path, qs = ""] = url.split("#")[0].split("?");
  const kept = new URLSearchParams([...new URLSearchParams(qs)].filter(([k]) => takes.includes(k)));
  return path.replace(/\/$/, "") + "/history" + (kept.toString() ? "?" + kept : "");
};

// retryAfter is how long, in ms, a page refused as too_many_pages waits before it is asked once more.
const retryAfter = 800;

// reasonOf is the reason of a refusal, from a problem (contracts problem/v2) or the envelope's first error, as mankit sends one.
const reasonOf = (body) => (body && (body.reason || (Array.isArray(body.errors) && body.errors[0] && body.errors[0].reason))) || "";

// holdMost is the most rows a tab holds, live and read back together, so memory stays flat: past it the rows farthest from the view are let go, to be read again.
// holdLeast is the least the history keeps of it, for an app whose keep is near holdMost or above.
const holdMost = 5000;
const holdLeast = 1000;

// Two rows are the same record when both have an id and the ids are equal. A history record carries no place, so a record of a page read with no anchor ("loose": it may hold rows the stream replays)
// is the same as a live one by its time and message; each live row is so matched once, so two real records alike are both kept. A record of a page read before an anchor is older than it, so never so matched.
const textOf = (r) => r.time + "\n" + r.message;
// counts is how many rows have each time and message; take uses one up, true when there was one.
const counts = (rows) => { const n = new Map(); for (const r of rows) n.set(textOf(r), (n.get(textOf(r)) || 0) + 1); return n; };
const take = (n, k) => { const c = n.get(k); if (!c) return false; n.set(k, c - 1); return true; };
// cursorOf is where a read of the rows before a row starts: its id, else, for the oldest row kept of a page, that page's next.
const cursorOf = (r) => r.id || r.olderAt;
// stalled is a history that stopped reading: a failure, a busy server, or a search it cannot run. Rows let go then are not kept.
const stalled = (status) => status === "failed" || status === "busy" || status === "bad";

// useHistory reads a tab's history a page at a time (contracts mankit/v5 event-history, log-history): load asks the page before the oldest row shown, with the filters the server runs (query, over those url holds),
// and puts its rows above, oldest first, leaving out any row the list holds. A new query starts again, and asks its first page at once when it filters, after a short wait as a text is typed.
// A first page with no live row to start before waits while the feed connects (wait), so it is asked after the replay is in; asked again, or the feed closed, it is asked at once, newest first.
// Its rows are numbered below zero, so their keys never meet the live rows'. A 404 means the server has no history: missing, and the tab works as it did.
// rows are read back and kept above the live rows; past holdMost the farthest from the view (Feed sets view: true when it is near the top) are let go. The oldest let go are read again by load, before the new oldest;
// the newest let go leave a gap (gap, its next cursor once read into), whose rows below holds as they are read again (loadGap), newest first before the live rows, until it meets the rows above.
// paused is the tab's pause: on Logs a first page is read before the oldest row it holds, as its records come back with no place to match them by.
function useHistory(fetchPage, url, row, query, live, closed, byText, wait, paused) {
  const empty = { rows: [], below: [], gap: null, started: false, asked: false, end: false, kept: "", status: "idle", detail: "" };
  const [h, setH] = useState(empty);
  const [missing, setMissing] = useState(false);
  const missingRef = useRef(false);
  missingRef.current = missing;
  const hRef = useRef(h);
  hRef.current = h;
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;
  const liveRef = useRef(live);
  liveRef.current = live;
  const waitRef = useRef(wait);
  waitRef.current = wait;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const view = useRef(false);
  const seq = useRef(0);
  // run counts the queries: an answer to an earlier one is not heard. page is where the reading stands, set as an answer comes, so a load before the next render reads it;
  // busy is set as a page is asked, so a second scroll before React draws asks no page twice; flight is which edge it reads; waiting is the run whose first page waits for the feed; ctrl and timer stop what is in flight.
  const run = useRef(0);
  const page = useRef({ started: false, next: "", end: false });
  const busy = useRef(false);
  const flight = useRef(null);
  // lastGap is whether the last read was of the gap, so Retry reads the same edge again.
  const lastGap = useRef(false);
  // grew is the edge a page was just read in at: the rows let go are then those at the other edge, as the reader reads there.
  const grew = useRef(null);
  const waiting = useRef(-1);
  const ctrl = useRef(null);
  const timer = useRef(null);
  const halt = () => {
    run.current++;
    if (ctrl.current) ctrl.current.abort();
    ctrl.current = null;
    clearTimeout(timer.current);
    busy.current = false;
    flight.current = null;
    waiting.current = -1;
  };
  const stop = () => { halt(); page.current = { started: false, next: "", end: false }; };
  const key = new URLSearchParams(Object.entries(query).filter(([, v]) => v)).toString();
  const load = (again = false, gapRead = false) => {
    const at = page.current, cut = hRef.current.gap;
    if (!url || closed || missingRef.current || (busy.current && !again) || (gapRead ? !cut : at.end)) return;
    const mine = run.current;
    // On Logs, paused, lost is the rows the pause holds that the live list let go: the first page is read before them, and they are kept as folded rows, so none shows twice.
    // Rows that arrived after the pause and were let go too leave a gap between them and the live rows, read again before the live rows.
    const lane = liveRef.current, hold = pausedRef.current;
    const lost = !gapRead && !at.started && byText && hold && lane.length ? hold.rows.filter((r) => r.seq < lane[0].seq) : [];
    // The first page is before the oldest row, paused or live, that has an id; then each page is before the last one's next. A gap is read before the oldest row held below it.
    const anchor = gapRead ? cut.next || cursorOf([...hRef.current.below, ...lane].find(cursorOf) || {})
      : at.started ? at.next : ([...lost, ...lane].find((r) => r.id) || {}).id;
    if (!gapRead && !anchor && !at.started && waitRef.current && waiting.current !== mine) {
      waiting.current = mine;
      setH((was) => ({ ...was, status: "waiting", asked: true, detail: "" }));
      return;
    }
    waiting.current = -1;
    busy.current = true;
    lastGap.current = gapRead;
    flight.current = gapRead ? "gap" : "older";
    // From the request on, live rows let go past keep are kept (fold), as the page asked is before them.
    setH((was) => {
      const go = { ...was, status: "loading", asked: true, detail: "" };
      const have = new Set([...was.rows, ...was.below].map((r) => r.seq));
      const add = lost.filter((r) => !have.has(r.seq)).map((r) => ({ ...r, folded: true }));
      if (!add.length) return go;
      const after = was.rows.length ? was.rows[0].seq : lane[0].seq;
      return add[add.length - 1].seq + 1 < after && !was.gap ? { ...go, rows: add, below: [...was.rows, ...was.below], gap: { next: "" } } : { ...go, rows: [...add, ...was.rows] };
    });
    const loose = !anchor;
    const [path, qs = ""] = url.split("#")[0].split("?");
    const q = new URLSearchParams(qs);
    for (const [k, v] of Object.entries(query)) if (v) q.set(k, v);
    if (anchor) q.set("before", anchor);
    const ask = path + (q.toString() ? "?" + q : "");
    const settle = (change) => { if (run.current === mine) { busy.current = false; flight.current = null; setH((was) => ({ ...was, ...change })); } };
    const tryOnce = async (left) => {
      const ac = typeof AbortController === "function" ? new AbortController() : null;
      ctrl.current = ac;
      let res, body;
      try {
        res = await fetchRef.current(ask, ac ? { signal: ac.signal } : undefined);
        body = await res.json().catch(() => null);
      } catch {
        return settle({ status: "failed" });
      }
      if (run.current !== mine) return;
      ctrl.current = null;
      if (res.status === 404) { missingRef.current = true; setMissing(true); return settle({ status: "idle" }); }
      if (res.status === 503 && reasonOf(body) === "too_many_pages") {
        if (left) { await new Promise((r) => { timer.current = setTimeout(r, retryAfter); }); return run.current === mine ? tryOnce(left - 1) : undefined; }
        return settle({ status: "busy" });
      }
      if (res.status === 400 && reasonOf(body) === "bad_history_query") return settle({ status: "bad", detail: (body.detail || (body.errors && body.errors[0] && body.errors[0].detail) || "") });
      if (!res.ok || !body || !Array.isArray(body.items)) return settle({ status: "failed" });
      const parsed = [];
      for (const item of body.items) {
        try {
          const r = row(item);
          parsed.push({ ...r, id: r.id || "", seq: --seq.current, ...(loose && !r.id ? { loose: true } : {}) });
        } catch {
          // An item the row cannot read is left out, as a message that is no JSON is.
        }
      }
      const next = body.next || "";
      busy.current = false;
      flight.current = null;
      if (gapRead) {
        setH((was) => {
          if (run.current !== mine || !was.gap) return was;
          // Newest first, the page's rows go into the gap until one the rows above hold: by id, else, with no id, by a time before the newest above, or its time and message.
          // At the newest time above the meeting is a multiset: of the page's records alike there, the oldest as many as above holds are above's, the newer ones were let go and are read.
          const above = was.rows, edge = above[above.length - 1];
          const aboveIds = new Set(above.map((r) => r.id).filter(Boolean));
          const held = new Set([...was.below, ...liveRef.current].map((r) => r.id).filter(Boolean));
          const tail = edge ? counts(above.filter((r) => r.time === edge.time)) : new Map();
          const onPage = edge ? counts(parsed.filter((r) => !r.id && r.time === edge.time)) : new Map();
          const seen = new Map();
          const atEdge = (r) => {
            const k = textOf(r), n = (seen.get(k) || 0) + 1;
            seen.set(k, n);
            return (tail.get(k) || 0) > 0 && n > (onPage.get(k) || 0) - tail.get(k);
          };
          const fresh = [];
          let met = false;
          for (const r of parsed) {
            if (r.id ? aboveIds.has(r.id) : edge && (Date.parse(r.time) < Date.parse(edge.time) || (r.time === edge.time && atEdge(r)))) { met = true; break; }
            if (!r.id || !held.has(r.id)) fresh.push(r);
          }
          fresh.reverse();
          if (fresh.length && next && !met) fresh[0] = { ...fresh[0], olderAt: next };
          grew.current = "gap";
          // A gap closed grows the rows held by those read into it, so past holdMost the oldest are let go next (the trim reads grew): when the view is at the top, it can move there.
          const change = met || !next ? { rows: [...above, ...fresh, ...was.below], below: [], gap: null } : { below: [...fresh, ...was.below], gap: { next } };
          return { ...was, ...change, status: "idle", detail: "" };
        });
        return;
      }
      page.current = { started: true, next, end: !next };
      setH((was) => {
        if (run.current !== mine) return was;
        // A row held by id is left out; a loose record is left out once for each row let go with its time and message (the live rows are matched as they are drawn).
        const ids = new Set([...was.rows, ...was.below, ...liveRef.current].map((r) => r.id).filter(Boolean));
        const folded = loose && byText ? counts(was.rows.filter((r) => r.folded)) : null;
        const older = parsed.filter((r) => !(r.id ? ids.has(r.id) : folded && take(folded, textOf(r)))).reverse();
        if (older.length && next) older[0] = { ...older[0], olderAt: next };
        grew.current = "older";
        return { ...was, rows: [...older, ...was.rows], started: true, end: !next, kept: body.oldestKeptAt || was.kept, status: "idle", detail: "" };
      });
    };
    tryOnce(1);
  };
  const loadRef = useRef(load);
  loadRef.current = load;
  // A new history page knows nothing of the last one's 404.
  useEffect(() => setMissing(false), [url]);
  // A new query starts the history again; one that filters asks its first page itself. Unmounted, or a new query, stops what is in flight.
  useEffect(() => {
    setH(empty);
    if (!key || closed) return stop;
    const t = setTimeout(() => loadRef.current(), 300);
    return () => { clearTimeout(t); stop(); };
  }, [key, url, closed]);
  // The feed live or closed, a first page that waited for it is asked.
  useEffect(() => {
    if (!wait && waiting.current >= 0 && waiting.current === run.current) loadRef.current();
  }, [wait]);
  // index is what the rows held are known by, kept from one fold to the next while the rows are the same arrays, so a fold looks each row up rather than building a set of them all.
  const index = useRef(null);
  const indexOf = (was) => {
    const ix = index.current;
    if (ix && ix.rows === was.rows && ix.below === was.below) return ix;
    const seqs = new Set(), ids = new Set(), loose = new Map();
    [...was.rows, ...was.below].forEach((r, i) => {
      seqs.add(r.seq);
      if (r.id) ids.add(r.id);
      else if (r.loose && i < was.rows.length) loose.set(textOf(r), [...(loose.get(textOf(r)) || []), i]);
    });
    return { rows: was.rows, below: was.below, seqs, ids, loose };
  };
  // fold keeps the live rows let go past keep once history is asked, so nothing is missing between the history and the live rows; into the gap's rows below, when the newest read back were let go.
  // A row is folded once, though React calls an updater twice in its strict mode, and not at all when the history holds it: by id, or a loose record with its time and message, which takes its id.
  // Stalled, it keeps none: before the first page the rows folded are let go too, as that page is asked before the live rows; after, a gap is left, to be read again before them.
  const fold = (gone) => setH((was) => {
    if (!was.asked || missingRef.current) return was;
    if (stalled(was.status)) {
      if (!was.started) return was.rows.length ? { ...was, rows: [] } : was;
      return !was.rows.length || (was.gap && !was.gap.next && !was.below.length) ? was : { ...was, gap: { next: "" }, below: [] };
    }
    const ix = indexOf(was);
    let rows = was.rows;
    const add = [];
    for (const g of gone) {
      if (ix.seqs.has(g.seq) || (g.id && ix.ids.has(g.id))) continue;
      const alike = byText && g.id && ix.loose.get(textOf(g));
      if (alike && alike.length) {
        const i = alike.shift();
        if (rows === was.rows) rows = [...rows];
        rows[i] = { ...rows[i], id: g.id, loose: false };
        ix.ids.add(g.id);
        continue;
      }
      ix.seqs.add(g.seq);
      if (g.id) ix.ids.add(g.id);
      add.push({ ...g, folded: true });
    }
    if (!add.length && rows === was.rows) return was;
    const next = was.gap ? { ...was, rows, below: [...was.below, ...add] } : { ...was, rows: [...rows, ...add] };
    index.current = { ...ix, rows: next.rows, below: next.below };
    return next;
  });
  // Past holdMost the rows farthest from the view, or from the page just read, are let go: near the bottom the oldest, down to a row a read can start before, which load reads before again;
  // near the top the newest read back, so a gap is left, read again before the live rows (loadGap). What is in flight at that edge is stopped.
  // A gap closed, grew is "gap", so the oldest rows are let go, even those the reader views at the top: the view can jump there. This is by design, as memory stays flat.
  useEffect(() => {
    const fromTop = grew.current ? grew.current === "older" : view.current;
    grew.current = null;
    const most = Math.max(holdMost - live.length, holdLeast);
    let { rows, below, gap } = h;
    let over = rows.length + below.length - most;
    if (over <= 0) return;
    let change;
    if (fromTop) {
      change = { rows: rows.slice(0, rows.length - Math.max(0, over - below.length)), below: [], gap: { next: "" } };
    } else {
      if (gap && over >= rows.length) { over -= rows.length; rows = below; below = []; gap = null; }
      let k = Math.max(0, over);
      while (k < rows.length && !cursorOf(rows[k])) k++;
      rows = rows.slice(k);
      change = { rows, below, gap, started: rows.length > 0, end: false };
    }
    // Only once the update is taken (the rows are still those trimmed, not a new query's) is what is in flight at that edge stopped and, at the bottom, the reading moved.
    setH((was) => {
      if (was.rows !== h.rows || was.below !== h.below) return was;
      if (flight.current === (fromTop ? "gap" : "older")) halt();
      if (!fromTop) page.current = rows.length ? { started: true, next: cursorOf(rows[0]), end: false } : { started: false, next: "", end: false };
      return { ...was, ...change, status: busy.current || was.status !== "loading" ? was.status : "idle" };
    });
  }, [h.rows, h.below, live]);
  const clear = () => { stop(); setH(empty); };
  return { ...h, missing: missing || !url, load, retry: () => load(true, lastGap.current), loadGap: () => load(false, true), fold, clear, byText, view };
}

const stateWords = { connecting: "Connecting…", live: "Live", closed: "The stream ended; reload the page to open it again." };

// useEvery is value as it was at most every ms, and at once when now is true, so a live region changes calmly. The first value is shown as it mounts, so the next waits ms from then.
function useEvery(value, ms, now) {
  const [shown, setShown] = useState(value);
  const last = useRef(null);
  if (last.current === null) last.current = Date.now();
  useEffect(() => {
    const wait = now ? 0 : Math.max(0, last.current + ms - Date.now());
    const t = setTimeout(() => { last.current = Date.now(); setShown(value); }, wait);
    return () => clearTimeout(t);
  }, [value, ms, now]);
  return shown;
}

// Row is one row; its whole event or record is written out only while it is open. Its open state is the Feed's, so a row windowed out and back keeps it;
// size is told the row's height as it mounts and as it opens or closes; an opened row, or the one with the divider, is watched too, so a resize or a rewrap is told; a row closed reads no layout as other rows arrive.
// divider, on the last row read back from disk, draws "Older, from disk" below it, over the rows that follow; gap, on the last row before rows let go, says so below it.
// Its own button opens it, so a control in a cell, such as the subject's, is never inside another (no button in a summary); a click elsewhere on the line opens it too, for a mouse.
// The list is one Tab stop: only the active row's toggle takes Tab, the rest are reached by the arrow keys (Feed's listKeys).
function Row({ row, cells, about, active, open, setOpen, size, divider, gap }) {
  const raw = useId();
  const el = useRef(null);
  const toggle = () => setOpen(!open);
  const tall = open || divider || !!gap;
  useLayoutEffect(() => { if (el.current) size(row.seq, el.current.offsetHeight, tall); }, [tall]);
  useEffect(() => {
    if (!tall || !el.current || typeof ResizeObserver === "undefined") return undefined;
    const watch = new ResizeObserver(() => { if (el.current) size(row.seq, el.current.offsetHeight, true, true); });
    watch.observe(el.current);
    return () => watch.disconnect();
  }, [tall]);
  return h("li", { className: "ui-console-row", ref: el, "data-tone": row.tone || undefined, "data-row": row.seq, "data-gap": row.gap ? "" : undefined },
    h("div", { className: "ui-console-line", onClick: (e) => { if (!e.target.closest("button")) toggle(); } },
      h("button", { type: "button", className: "ui-console-toggle", tabIndex: active ? 0 : -1, "aria-expanded": String(open), "aria-controls": raw, "aria-label": (open ? "Hide " : "Show ") + about, onClick: toggle }, open ? "▾" : "▸"),
      cells(row)),
    open ? h("pre", { className: "ui-console-raw", id: raw }, JSON.stringify(row.raw, null, 2)) : null,
    divider ? h("div", { className: "ui-console-divider" }, "Older, from disk") : null,
    gap ? h("div", { className: "ui-console-divider", "data-gap": "" }, gap) : null);
}

// time is a row's time cell: the clock, the date too when not today, and the millisecond in its tooltip.
const time = (at) => h("time", { dateTime: at, title: exact(at) }, sr("Time"), clock(at));

// sr is a column's name for a screen reader, read before each cell, as the head row is drawn for the eye alone.
const sr = (name) => h("span", { className: "ui-sr" }, name + " ");

// listKeys moves inside the list, one Tab stop: Up and Down, Home and End move between rows' toggles over the whole list (seqs, the rows shown, drawn or not; go(i) moves to the i-th), Right to the row's subject and Left back; Enter and Space press the control in focus.
function listKeys(e, seqs, go) {
  const at = e.target.closest("[data-row]");
  if (!at || !e.target.matches("button")) return;
  const i = seqs.indexOf(Number(at.dataset.row));
  switch (e.key) {
    case "ArrowDown": go(i + 1); break;
    case "ArrowUp": go(i - 1); break;
    case "Home": go(0); break;
    case "End": go(seqs.length - 1); break;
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
// history is the tab's useHistory: its rows go above the live ones (those folded from the live list filtered as they are, the others by local, the filters the server does not run), and its line says how far back the server keeps, with Load older.
// The list is windowed: only the rows near the view are in the DOM, and the row holding the Tab stop, between spacers, each row as high as the first one measured, an opened row as high as it measured.
function Feed({ id, tab, name, rows: live, state, total, paused, setPaused, clear, filters, match, local, columns, cells, about, locked, off, countEvery, widths, setWidths, history }) {
  const listRef = useRef(null);
  const headRef = useRef(null);
  const drag = useRef(null);
  const atBottom = useRef(true);
  // A history row is left out when the list drawn below it holds it (side: the paused rows while paused), as when a page was read before the stream replayed it, or a row let go is still held by the pause:
  // by its number or id, or, a loose record, by its time and message, each row of side once. A row let go after the pause (numbered past paused.seq) is one of the new ones the pause holds back.
  const side = paused ? paused.rows : live;
  const after = paused ? paused.seq : Infinity;
  const parts = useMemo(() => {
    if (!history || !(history.rows.length || history.below.length)) return { above: [], below: [] };
    const seqs = new Set(), ids = new Set();
    for (const r of side) { seqs.add(r.seq); if (r.id) ids.add(r.id); }
    const heldIds = new Set([...history.rows, ...history.below].map((r) => r.id).filter(Boolean));
    const heldSeqs = new Set([...history.rows, ...history.below].map((r) => r.seq));
    const texts = history.byText ? counts(side.filter((r) => !(r.id && heldIds.has(r.id)) && !heldSeqs.has(r.seq))) : null;
    const keep = (r) => (r.folded ? match(r) && r.seq <= after : local(r)) && !seqs.has(r.seq) && !(r.id && ids.has(r.id)) && !(r.loose && !r.id && texts && take(texts, textOf(r)));
    return { above: history.rows.filter(keep), below: history.below.filter(keep) };
  }, [history && history.rows, history && history.below, side, after, match, local]);
  const older = parts.below.length ? [...parts.above, ...parts.below] : parts.above;
  const rows = older.length ? [...older, ...live] : live;
  const shown = older.length ? [...older, ...side.filter(match)] : side.filter(match);
  // The row whose toggle takes Tab, by its sequence number, so a row arriving or one let go past keep never moves it; a row no longer shown gives it to the first one drawn (below, with the window).
  const [active, setActive] = useState(null);
  // Focus inside the list holds the follow, as a pause does, and a focused row let go hands focus to the row now holding the Tab stop rather than to the page, as the list changes, before the blur's check.
  // Only a row gone from the page hands focus on (focused, the element that last took focus in the list): focus the reader moved to the page stays there.
  const focusIn = useRef(false);
  const focused = useRef(null);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || !focusIn.current || el.contains(document.activeElement)) return;
    if (focused.current && focused.current.isConnected) { focusIn.current = false; return; }
    const to = el.querySelector('.ui-console-toggle[tabindex="0"]') || el;
    to.focus();
  });
  const arrived = paused ? total - paused.total : 0;
  const none = rows.length || history?.started ? "Nothing matches the filters." : state === "live" ? `No ${name.toLowerCase()} yet: each new one shows here as it happens.` : stateWords[state];
  const all = shown.length === rows.length || paused || older.length ? `${shown.length} ${name.toLowerCase()}` : `${shown.length} of ${rows.length} ${name.toLowerCase()}`;
  const counted = all + (paused ? ` · paused, ${arrived} new` : "");
  const count = useEvery(counted, countEvery, !!paused || state !== "live");
  // It follows the newest row only while the reader is at the bottom, so scrolling up to read holds still.
  useEffect(() => {
    const el = listRef.current;
    if (el && !paused && !focusIn.current && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [live, paused]);
  // The window: the view's top and height as last scrolled or resized (a height not laid out yet reads as 640px), and the rows from a view above it to a view below it.
  const [view, setView] = useState({ top: 0, height: 0 });
  const rowPx = useRef(0);
  const heights = useRef(new Map());
  const [opened, setOpened] = useState(() => new Set());
  // A height a resize observer tells (watched) draws the list again, so the spacers follow it.
  const [, redraw] = useState(0);
  const size = (seq, px, tall, watched) => {
    if (!px) return;
    if (tall) { if (watched && heights.current.get(seq) !== px) redraw((n) => n + 1); heights.current.set(seq, px); }
    else { heights.current.delete(seq); if (!rowPx.current) rowPx.current = px; }
  };
  // The opened rows and the heights are only of rows the tab still holds: history, live and paused.
  const held = history ? history.rows : null;
  const heldBelow = history ? history.below : null;
  useEffect(() => {
    const have = new Set([...(held || []), ...(heldBelow || []), ...live, ...(paused ? paused.rows : [])].map((r) => r.seq));
    for (const seq of heights.current.keys()) if (!have.has(seq)) heights.current.delete(seq);
    setOpened((was) => { const next = new Set([...was].filter((seq) => have.has(seq))); return next.size === was.size ? was : next; });
  }, [held, heldBelow, live, paused]);
  // The divider goes below the last row read back from disk, when rows follow it.
  let lastDisk = -1;
  for (let i = older.length - 1; i >= 0; i--) if (!older[i].folded) { lastDisk = i; break; }
  const dividerSeq = lastDisk >= 0 && lastDisk < shown.length - 1 ? shown[lastDisk].seq : null;
  const gapSeq = history && history.gap && parts.above.length ? parts.above[parts.above.length - 1].seq : null;
  const one = rowPx.current || 28;
  const tall = view.height || 640;
  // tops[i] is where row i starts, tops[shown.length] the list's height.
  const tops = new Array(shown.length + 1);
  let y = 0, start = -1, end = shown.length;
  for (let i = 0; i < shown.length; i++) {
    tops[i] = y;
    const px = heights.current.get(shown[i].seq) || one;
    if (start < 0 && y + px > view.top - tall) start = i;
    if (end === shown.length && y >= view.top + 2 * tall) end = i;
    y += px;
  }
  tops[shown.length] = y;
  if (start < 0) start = shown.length;
  // The history lets go of the rows farthest from the view: it is told whether the view is nearer the top.
  if (history) history.view.current = view.top + tall / 2 < y / 2;
  const current = shown.some((r) => r.seq === active) ? active : (shown[start] || shown[0])?.seq;
  // The rows drawn: the window, and the row holding the Tab stop wherever it is, so the list always has its one Tab stop and a focused row scrolled away keeps focus.
  const drawn = [];
  for (let i = start; i < end; i++) drawn.push(i);
  const stop = shown.findIndex((r) => r.seq === current);
  if (stop >= 0 && stop < start) drawn.unshift(stop);
  else if (stop >= end) drawn.push(stop);
  // reveal scrolls the list so row i is in the view, and moves the window there at once.
  const reveal = (i) => {
    const el = listRef.current;
    if (!el) return;
    const height = el.clientHeight || tall;
    let to = el.scrollTop;
    if (tops[i] < to) to = tops[i];
    else if (tops[i + 1] > to + height) to = tops[i + 1] - height;
    if (to !== el.scrollTop) el.scrollTop = to;
    setView({ top: to, height: el.clientHeight });
  };
  // want is the row a key moved to while it was not drawn: it takes focus once drawn.
  const want = useRef(null);
  const go = (j) => {
    if (!shown.length) return;
    const k = Math.max(0, Math.min(shown.length - 1, j)), seq = shown[k].seq;
    setActive(seq);
    reveal(k);
    const to = listRef.current && listRef.current.querySelector(`[data-row="${seq}"] .ui-console-toggle`);
    if (to) to.focus();
    else want.current = seq;
  };
  useLayoutEffect(() => {
    if (want.current == null) return;
    const to = listRef.current && listRef.current.querySelector(`[data-row="${want.current}"] .ui-console-toggle`);
    want.current = null;
    if (to) to.focus();
  });
  // Rows put above the first one shown keep the view where it was, so a page read further back does not move what is read.
  const firstSeq = useRef(null);
  useLayoutEffect(() => {
    const el = listRef.current, was = firstSeq.current;
    firstSeq.current = shown[0]?.seq ?? null;
    if (!el || was == null || shown[0]?.seq === was) return;
    const k = shown.findIndex((r) => r.seq === was);
    if (k <= 0) return;
    let px = 0;
    for (let i = 0; i < k; i++) px += heights.current.get(shown[i].seq) || one;
    el.scrollTop += px;
  });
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
  // The history line: how far back the server keeps, the end of it when reached, a refusal in plain words, and Load older while there is more to read;
  // a first page waiting for the stream says so, Load older asking it at once; rows let go to save memory are read again by Read them again.
  const canLoad = !!history && !history.missing && !history.end && history.status !== "loading" && history.status !== "bad";
  const lower = name.toLowerCase();
  const historyWords = !history || history.missing ? "" : history.status === "loading" ? `Reading older ${lower}…`
    : history.status === "busy" ? "The server is busy reading other pages."
    : history.status === "failed" ? `Older ${lower} could not be read.`
    : history.status === "bad" ? `The server cannot search with these filters${history.detail ? ": " + history.detail : "."}`
    : history.status === "waiting" ? `Older ${lower} are read once the stream is live; Load older reads them now.`
    : history.end ? `This is the start of the history: no older ${lower} are kept.` : "";
  const historyLine = !history || history.missing ? null : h("div", { className: "ui-console-history", "aria-live": "polite" },
    history.kept ? h("span", { className: "ui-console-kept" }, "History kept since " + keptDay(history.kept)) : null,
    historyWords ? h("span", { className: "ui-console-history-note", "data-status": history.status }, historyWords) : null,
    history.gap ? h("span", { className: "ui-console-history-note", "data-status": "gap" }, `Newer ${lower} were let go to save memory.`) : null,
    // A search the server cannot run offers no Read them again, which would ask the same search: the line says why instead.
    history.gap && history.status !== "bad" ? h(Button, { size: "sm", variant: "quiet", label: "Read them again", disabled: history.status === "loading", onClick: () => history.loadGap() }) : null,
    history.status === "busy" || history.status === "failed" ? h(Button, { size: "sm", variant: "quiet", label: "Retry", onClick: () => history.retry() }) : null,
    !history.end && history.status !== "bad" ? h(Button, { size: "sm", label: "Load older", disabled: history.status === "loading", onClick: () => history.load() }) : null);
  // drawnRows is the rows drawn, in order, with a spacer for each run of rows not drawn: above the first, between a Tab stop drawn apart and the window, and below the last.
  const drawnRows = () => {
    const out = [];
    let at = 0;
    const pad = (key, px) => h("li", { key, className: "ui-console-pad", "aria-hidden": "true", style: { height: px + "px" } });
    drawn.forEach((i, k) => {
      if (tops[i] > at) out.push(pad(k ? "between" : "above", tops[i] - at));
      const r = shown[i];
      out.push(h(Row, { key: r.seq, row: r, cells, about: about(r), active: r.seq === current, size, divider: r.seq === dividerSeq, gap: r.seq === gapSeq ? `Newer ${lower} were let go here to save memory.` : null,
        open: opened.has(r.seq), setOpen: (o) => setOpened((was) => { const next = new Set(was); if (o) next.add(r.seq); else next.delete(r.seq); return next; }) }));
      at = tops[i + 1];
    });
    if (y > at) out.push(pad("below", y - at));
    return out;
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
      h(Button, { size: "sm", "aria-pressed": String(!!paused), onClick: () => setPaused(paused ? null : { rows: live, total, seq: live.length ? live[live.length - 1].seq : 0 }),
        label: paused ? (arrived ? `Continue (${arrived} new)` : "Continue") : "Pause" }),
      h(Button, { size: "sm", variant: "quiet", label: "Clear", onClick: () => { setPaused(null); clear(); if (history) history.clear(); } }),
      h("span", { className: "ui-grow" }),
      h("span", { className: "ui-console-state", "data-state": state }, stateWords[state]),
      // The count the eye reads is the list's as it is; a screen reader hears it at most every countEvery, so a busy stream is told calmly.
      h("span", { className: "ui-toolbar-count", "aria-hidden": "true" }, counted),
      h("span", { className: "ui-sr", role: "status", "aria-live": "polite" }, count)),
    historyLine,
    // The head's names are for the eye, as each cell says its column's name to a screen reader; its edges are for everyone.
    h("div", { className: "ui-console-head", ref: headRef }, h("span", { "aria-hidden": "true" }),
      columns.map(([c], i) => h("span", { key: c, className: "ui-console-col" }, h("span", { className: "ui-console-col-name", "aria-hidden": "true" }, c), i < columns.length - 1 ? grip(c, i) : null))),
    // An empty list is the one Tab stop itself, and says why it is empty.
    h("ol", { className: "ui-console-list", role: "log", "aria-live": "off", "aria-label": shown.length ? name : `${name}: ${none}`, ref: listRef, tabIndex: shown.length ? undefined : 0,
      onKeyDown: (e) => listKeys(e, shown.map((r) => r.seq), go),
      onFocus: (e) => { focusIn.current = true; focused.current = e.target; const at = e.target.closest("[data-row]"); if (at) setActive(Number(at.dataset.row)); },
      // Focus leaving for good lets the follow go on; a focused row let go, which a browser may blur as it goes, keeps it, so the row now holding the Tab stop takes focus.
      onBlur: (e) => {
        const list = e.currentTarget;
        if (list.contains(e.relatedTarget)) return;
        if (e.relatedTarget) { focusIn.current = false; return; }
        // By then a row let go has handed focus on; focus on the page itself lets the follow go on.
        setTimeout(() => { if (!list.contains(document.activeElement)) focusIn.current = false; }, 0);
      },
      // The head scrolls sideways with the list, so each name stays over its column.
      // Scrolled to the top, it reads further back, as Load older does.
      onScroll: (e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        if (headRef.current) headRef.current.scrollLeft = el.scrollLeft;
        setView((v) => (v.top === el.scrollTop && v.height === el.clientHeight ? v : { top: el.scrollTop, height: el.clientHeight }));
        if (el.scrollTop < one && canLoad) history.load();
      } },
      shown.length ? drawnRows() : h("li", { className: "ui-console-none" }, none)));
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
// A gapped event is no event: its row says events were missed here, across the actor, type and subject columns, with its type and the missed pill.
const eventCells = (subjectAction) => (r) => r.gap ? h(Fragment, null, time(r.time),
  h("span", { className: "ui-console-gap" }, h("b", null, "Events missed here"), " ", h("code", { title: r.type }, sr("Type"), r.type)),
  h("span", { className: "ui-pill", "data-tone": r.tone }, sr("Result"), r.result)) : h(Fragment, null, time(r.time),
  h("span", { className: "ui-console-actor" }, sr("Actor"), r.actor || "–", r.source ? h("span", { className: "ui-console-source" }, " · " + r.source) : null),
  h("code", { title: r.type }, sr("Type"), r.type), subjectCell(r, subjectAction), h("span", { className: "ui-pill", "data-tone": r.tone }, sr("Result"), r.result));
const logCells = (r) => h(Fragment, null, time(r.time),
  h("span", { className: "ui-console-level", "data-level": levelOf(r.level) }, sr("Level"), r.level),
  h("span", { className: "ui-console-actor" }, sr("Actor"), r.actor || "–"), h("span", { className: "ui-console-message" }, sr("Message"), r.message));
// The words a row's toggle says: the event's time and subject, the record's time and level.
const eventAbout = (r) => (r.gap ? `the ${clock(r.time)} note of events missed` : `the ${clock(r.time)} event${r.subject ? " for " + r.subject : ""}`);
const logAbout = (r) => `the ${clock(r.time)} ${r.level || "log"} record`;

// eventsHistoryUrl and logsHistoryUrl are the history pages, by default each stream's path and /history with the stream's filters the page takes; "" reads no history. fetchPage(url, { signal }) asks one, by default fetchJSON with the page's cookie, as the stream is signed in; the signal stops a page no longer wanted.
export function EventsConsole({ eventsUrl = "/api/events?replay=200", logsUrl = "/api/logs", eventsHistoryUrl = historyUrl(eventsUrl, eventsTakes), logsHistoryUrl = historyUrl(logsUrl, logsTakes), fetchPage = fetchJSON, open = openStream, names = [], tab: first = "events", locked = {}, off = {}, keep = 1000, countEvery = 3000, label = "Console", subjectAction, sources = {} }) {
  const id = useId().replace(/:/g, "");
  const [tab, setTab] = useState(first);
  const foldEvents = useRef(null);
  const foldLogs = useRef(null);
  // A tab's stream is open only while the tab is shown, so a page holds no stream it does not draw; a source the app gives may be shared with its own reader.
  const [events, eventsState, eventsTotal, clearEvents] = useFeed(open, eventsUrl, eventRow, keep, locked.events || off.events, names, tab === "events", sources.events, (gone) => foldEvents.current(gone));
  const [logs, logsState, logsTotal, clearLogs] = useFeed(open, logsUrl, logRow, keep, locked.logs || off.logs, names, tab === "logs", sources.logs, (gone) => foldLogs.current(gone));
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
  // The filters the server runs on a history page: so a search covers the whole kept history, not only the rows held.
  const eventsHistory = useHistory(fetchPage, eventsHistoryUrl, eventRow, { actor, type, text: eventText }, events, !!(locked.events || off.events), false, false);
  const logsHistory = useHistory(fetchPage, logsHistoryUrl, logRow, { level, text: logText }, logs, !!(locked.logs || off.logs), true, logsState === "connecting", logsPaused);
  foldEvents.current = eventsHistory.fold;
  foldLogs.current = logsHistory.fold;
  // A filter's choices are the values the rows hold, the chosen one too, so a choice the history answers without stays.
  const choices = (key, chosen) => { const all = seenValues([...eventsHistory.rows, ...events], key); return chosen && !all.includes(chosen) ? [...all, chosen].sort() : all; };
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
      select(id + "-actor", "Actor", actor, setActor, [["", "Every actor"], ...choices("actor", actor).map((a) => [a, a])]),
      select(id + "-type", "Type", type, setType, [["", "Every type"], ...choices("type", type).map((t) => [t, t])]),
      search(id + "-event-text", "Text", eventText, setEventText),
      search(id + "-event-trace", "Trace", trace, setTrace, "Trace id")),
    match: (r) => (!actor || r.actor === actor) && (!type || r.type === type) && has([r.actor, r.type, r.subject, r.result].join(" "), eventText) && inTrace(r, trace),
    local: (r) => inTrace(r, trace),
  }), [id, events, eventsHistory.rows, actor, type, eventText, trace]);
  const logsPanel = useMemo(() => ({
    filters: h(Fragment, null,
      select(id + "-level", "Level", level, setLevel, [["", "Every level"], ...levels.map(([l]) => [l, l[0].toUpperCase() + l.slice(1) + (l === "error" ? "" : " and above")])]),
      search(id + "-log-text", "Text", logText, setLogText),
      search(id + "-log-trace", "Trace", trace, setTrace, "Trace id")),
    match: (r) => r.number >= least && has([r.actor, r.message].join(" "), logText) && inTrace(r, trace),
    local: (r) => inTrace(r, trace),
  }), [id, level, least, logText, trace]);
  return h("section", { className: "ui-console", "aria-label": label },
    h("div", { className: "ui-tabs", role: "tablist", "aria-label": label, onKeyDown: onKey },
      tabs.map(([t, name]) => h("button", { key: t, id: `${id}-${t}-tab`, className: "ui-tab", role: "tab", type: "button", "aria-controls": `${id}-${t}`, "aria-selected": String(tab === t), tabIndex: tab === t ? undefined : -1, onClick: () => setTab(t) }, name))),
    tab === "events"
      // Result is 9ch, the widest result, refused, in its pill's padding.
      ? h(Feed, { key: "events", id: `${id}-events`, tab: "events", name: "Events", rows: events, state: eventsState, total: eventsTotal, paused: eventsPaused, setPaused: setEventsPaused, clear: clearEvents,
        locked: locked.events, off: off.events, countEvery, ...eventsPanel, history: eventsHistory, columns: [["Time"], ["Actor", 14, "20ch"], ["Type", 22, "1.4fr"], ["Subject", 10, "1fr"], ["Result", 9, "9ch"]], cells: eventCells(subjectAction), about: eventAbout, ...widthsOf("events") })
      : h(Feed, { key: "logs", id: `${id}-logs`, tab: "logs", name: "Logs", rows: logs, state: logsState, total: logsTotal, paused: logsPaused, setPaused: setLogsPaused, clear: clearLogs,
        locked: locked.logs, off: off.logs, countEvery, ...logsPanel, history: logsHistory, columns: [["Time"], ["Level", 6, "6ch"], ["Actor", 12, "16ch"], ["Message", 20, "1fr"]], cells: logCells, about: logAbout, ...widthsOf("logs") }));
}
