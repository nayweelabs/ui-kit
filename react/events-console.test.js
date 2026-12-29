// Tests EventsConsole in a browser-like DOM (jsdom), fed by invented streams: what each tab shows, its filters and the trace filter both tabs share, Pause and Continue, a stream opened again, a locked tab, the Time column's width and the columns' edges; and the layout rules of kit.css only a browser lays out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.HTMLElement = dom.window.HTMLElement;
// jsdom lays nothing out, so it has no ResizeObserver: this one is told by sized below, as a browser tells it after a layout.
const watched = new Set();
globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; } observe() { watched.add(this.cb); } disconnect() { watched.delete(this.cb); } };
const { createElement: h, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { EventsConsole, eventRow, logRow } = await import("./index.js");

// streams stands in for the server: open(url) gives a stream the test sends to, by url, and counts how often each url was opened.
function streams() {
  const opened = {}, times = {};
  return {
    opened, times,
    open: (url) => {
      times[url] = (times[url] || 0) + 1;
      const listeners = {};
      return (opened[url] = { url, readyState: 1, onopen: null, onmessage: null, onerror: null, closed: false, listeners,
        addEventListener(name, fn) { listeners[name] = fn; }, close() { this.closed = true; } });
    },
    send: (url, obj, lastEventId = obj.id || "", name) => act(async () => {
      const m = { data: JSON.stringify(obj), lastEventId };
      if (name) opened[url].listeners[name](m);
      else opened[url].onmessage(m);
    }),
  };
}

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function mount(props) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  const draw = (p) => act(async () => root.render(h(EventsConsole, { countEvery: 0, ...p })));
  await draw(props);
  return { box, draw, done: () => { act(() => root.unmount()); box.remove(); } };
}
const click = (el) => act(async () => el.click());
const choose = (el, value) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
  el.dispatchEvent(new window.Event("change", { bubbles: true }));
});
const typeIn = (el, value) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
});
const rows = (box) => [...box.querySelectorAll(".ui-console-line")].map((s) => s.textContent);
const button = (box, words) => [...box.querySelectorAll("button")].find((b) => b.textContent.startsWith(words));
const status = async (box) => { await settle(); return box.querySelector("[role=status]").textContent; };

// Invented events and records, as event/v2 and mankit/v5 log-record give them, at a time today.
const today = (s) => { const d = new Date(); d.setHours(9, 0, s, 120); return d.toISOString(); };
const event = (n, actor, type, subject) => ({ specversion: "1.0", id: `run-${n}`, source: "/shop/garden", type, subject, time: today(n), datacontenttype: "application/json", data: {}, traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01", actor, actorsource: "env" });
const record = (n, level, number, body) => ({ timestamp: today(n), severityText: level, severityNumber: number, body, attributes: { actor: "builder-ada", actorsource: "env" }, resource: { "service.name": "shop", "service.version": "1.4.2" } });
const E = "/api/events?replay=200", L = "/api/logs";

test("the events tab lists each event with its actor and source, type, subject and result, in a log the reader reaches by keyboard", async () => {
  const s = streams();
  const m = await mount({ open: s.open, eventsUrl: "/api/events?replay=5", logsUrl: L });
  // Only the tab shown has a stream open.
  assert.deepEqual(Object.keys(s.opened), ["/api/events?replay=5"]);
  await s.send("/api/events?replay=5", event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await s.send("/api/events?replay=5", event(2, "builder-bo", "shop.stream.gapped", "stream"));
  const list = m.box.querySelector("[role=log]");
  assert.equal(list.getAttribute("aria-live"), "off");
  // One Tab stop: the first row's toggle; every other control of the list is reached by the arrow keys.
  assert.deepEqual([...list.querySelectorAll("button")].map((b) => b.tabIndex), [0, -1]);
  const [first, second] = rows(m.box);
  assert.match(first, /builder-ada · env.*shop\.bed\.planted.*fern-1.*done/);
  assert.match(second, /shop\.stream\.gapped.*missed/);
  assert.equal(m.box.querySelectorAll(".ui-console-row")[1].dataset.tone, "bad");
  assert.match(await status(m.box), /^2 events/);
  m.done();
});

test("the events filters keep one actor, one type and a text", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await s.send(E, event(2, "builder-bo", "shop.bed.watered", "moss-2"));
  await s.send(E, event(3, "builder-bo", "shop.bed.planted", "moss-3"));
  const [actor, type] = m.box.querySelectorAll("select");
  await choose(actor, "builder-bo");
  assert.equal(rows(m.box).length, 2);
  await choose(type, "shop.bed.planted");
  assert.deepEqual(rows(m.box).map((r) => r.includes("moss-3")), [true]);
  await choose(actor, "");
  await choose(type, "");
  await typeIn(m.box.querySelector("input[type=search]"), "fern");
  assert.equal(rows(m.box).length, 1);
  assert.match(await status(m.box), /^1 of 3 events/);
  m.done();
});

test("pause freezes the list while events keep coming, holds across a tab switch, and continue says how many arrived", async () => {
  const s = streams();
  const m = await mount({ open: s.open, keep: 2 });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await click(button(m.box, "Pause"));
  await s.send(E, event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  await click(m.box.querySelectorAll("[role=tab]")[1]);
  await click(m.box.querySelectorAll("[role=tab]")[0]);
  await s.send(E, event(3, "builder-ada", "shop.bed.planted", "fern-3"));
  assert.equal(rows(m.box).length, 1);
  // Two arrived though the console keeps two rows in all, so the count is of arrivals, not of the rows kept.
  assert.equal(button(m.box, "Continue").textContent, "Continue (2 new)");
  assert.match(await status(m.box), /paused, 2 new/);
  await click(button(m.box, "Continue"));
  assert.deepEqual(rows(m.box).map((r) => /fern-(\d)/.exec(r)[1]), ["2", "3"]);
  assert.equal(s.opened[E].closed, false);
  m.done();
  assert.equal(s.opened[E].closed, true);
});

test("a row keeps its element as older rows are let go, and writes its whole event only while open", async () => {
  const s = streams();
  const m = await mount({ open: s.open, keep: 2 });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await s.send(E, event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  const second = m.box.querySelectorAll(".ui-console-row")[1];
  assert.equal(m.box.querySelector(".ui-console-raw"), null);
  await s.send(E, event(3, "builder-ada", "shop.bed.planted", "fern-3"));
  assert.equal(m.box.querySelectorAll(".ui-console-row")[0], second);
  await click(second.querySelector(".ui-console-toggle"));
  assert.match(second.querySelector(".ui-console-raw").textContent, /"id": "run-2"/);
  m.done();
});

test("a parent drawing again with a new open function opens no stream again, and a replay adds no row twice", async () => {
  const s = streams();
  const m = await mount({ open: (url) => s.open(url) });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await m.draw({ open: (url) => s.open(url) });
  assert.equal(s.times[E], 1);
  // Opened again, as for a new keep, the stream replays what the list holds.
  await m.draw({ open: (url) => s.open(url), keep: 500 });
  assert.equal(s.times[E], 2);
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await s.send(E, event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  assert.equal(rows(m.box).length, 2);
  m.done();
});

test("the logs tab lists time, level, actor and message, keeps a level and above and a text, and the tabs move by arrow keys", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  const tablist = m.box.querySelector("[role=tablist]");
  await act(async () => tablist.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
  assert.equal(m.box.querySelector("[role=tab][aria-selected=true]").textContent, "Logs");
  assert.equal(document.activeElement, m.box.querySelector("[role=tab][aria-selected=true]"));
  assert.equal(m.box.querySelector("[role=tabpanel]").dataset.tab, "logs");
  await s.send(L, record(1, "INFO", 9, "serving on 127.0.0.1:7420"), "ab12cd34ef56:200");
  await s.send(L, record(2, "WARN", 13, "a feature is on but cannot run"), "ab12cd34ef56:400");
  await s.send(L, record(3, "ERROR", 17, "the store cannot be read"), "ab12cd34ef56:600");
  await s.send(L, record(3, "ERROR", 17, "the store cannot be read"), "ab12cd34ef56:600");
  assert.equal(rows(m.box).length, 3);
  assert.match(rows(m.box)[0], /INFO.*builder-ada.*serving on/);
  await choose(m.box.querySelector("select"), "warn");
  assert.equal(rows(m.box).length, 2);
  await typeIn(m.box.querySelector("input[type=search]"), "store");
  assert.equal(rows(m.box).length, 1);
  await act(async () => m.box.querySelector("input[type=search]").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  assert.equal(rows(m.box).length, 2);
  m.done();
});

test("named messages are read when named, and FATAL and Warning are coloured as error and warning", async () => {
  const s = streams();
  const m = await mount({ open: s.open, tab: "logs", names: ["log"] });
  await s.send(L, record(1, "FATAL", 21, "out of memory"), "g:1", "log");
  await s.send(L, record(2, "Warning", 13, "slow disk"), "g:2");
  assert.deepEqual([...m.box.querySelectorAll(".ui-console-row")].map((r) => r.dataset.tone), ["bad", "warn"]);
  m.done();
});

test("a time not from today shows its date, and every time its milliseconds in the tooltip", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  await s.send(E, { ...event(1, "builder-ada", "shop.bed.planted", "fern-1"), time: "2025-03-04T09:00:01.250Z" });
  const t = m.box.querySelector(".ui-console-row time");
  assert.notEqual(t.textContent, new Date("2025-03-04T09:00:01.250Z").toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }));
  assert.match(t.title, /250/);
  m.done();
});

test("a locked tab opens no stream and says so, in the kit's words or the app's", async () => {
  const s = streams();
  const m = await mount({ open: s.open, locked: { events: true, logs: "Logs in the page come with Pro and Enterprise." } });
  assert.deepEqual(Object.keys(s.opened), []);
  assert.match(m.box.querySelector(".ui-console-locked").textContent, /Events are locked\. Your license doesn't include this\./);
  await click(m.box.querySelectorAll("[role=tab]")[1]);
  assert.match(m.box.querySelector(".ui-console-locked").textContent, /Logs in the page come with Pro and Enterprise\./);
  m.done();
});

test("a stream closed on this machine says so, names its variable, and never speaks of a license", async () => {
  const s = streams();
  const m = await mount({ open: s.open, off: { events: "NW_EXAMPLE_FEATURE_STREAMING_EVENTS_OFF", logs: true } });
  assert.deepEqual(Object.keys(s.opened), []);
  const text = () => m.box.querySelector(".ui-console-locked").textContent;
  assert.equal(text(), "Events are off on this machine. Set by NW_EXAMPLE_FEATURE_STREAMING_EVENTS_OFF.");
  await click(m.box.querySelectorAll("[role=tab]")[1]);
  assert.match(text(), /^Logs are off on this machine\./);
  assert.doesNotMatch(text(), /license/i);
  m.done();
});

test("a tab given both locked and off says the locked words and opens no stream", async () => {
  const s = streams();
  const m = await mount({ open: s.open, locked: { events: true }, off: { events: "NW_EXAMPLE_FEATURE_STREAMING_EVENTS_OFF" } });
  assert.deepEqual(Object.keys(s.opened), []);
  assert.match(m.box.querySelector(".ui-console-locked").textContent, /^Events are locked\. Your license doesn't include this\.$/);
  m.done();
});

test("a message that is no JSON is left out, and a stream that gives up says so", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  await act(async () => s.opened[E].onmessage({ data: "not json" }));
  assert.equal(rows(m.box).length, 0);
  s.opened[E].readyState = 2;
  await act(async () => s.opened[E].onerror());
  assert.match(m.box.querySelector(".ui-console-state").textContent, /stream ended/);
  m.done();
});

test("a row reads the event's result when its data gives one, and a record's actor from its attributes", () => {
  assert.equal(eventRow({ type: "shop.bed.planted", data: { result: "refused" } }).tone, "warn");
  assert.equal(logRow({ timestamp: "t", severityText: "INFO", severityNumber: 9, body: "b", attributes: { actor: "ada" } }).actor, "ada");
});

// Two invented chains: each event and record carries its traceparent as mankit gives it, each step with its own parent id.
const tp = (traceId, parent) => `00-${traceId}-${parent}-01`;
const A = "4bf92f3577b34da6a3ce929d0e0e4736", B = "0af7651916cd43dd8448eb211c80319c";
test("a trace id keeps only its chain, on Events and on Logs, as one filter for both tabs", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  await s.send(E, { ...event(1, "builder-ada", "shop.card.moved", "fern-1"), traceparent: tp(A, "00f067aa0ba902b7") });
  await s.send(E, { ...event(2, "builder-bo", "shop.card.moved", "moss-2"), traceparent: tp(B, "b7ad6b7169203331") });
  await s.send(E, { ...event(3, "rule-blocked", "shop.notice.shown", "fern-1"), traceparent: tp(A, "53995c3f42cd8ad8") });
  const trace = () => m.box.querySelector("input[placeholder='Trace id']");
  // A whole traceparent, as copied from a row, keeps its chain whatever its parent id.
  await typeIn(trace(), tp(A, "1111111111111111").toUpperCase());
  assert.deepEqual(rows(m.box).map((r) => /(fern|moss)-\d/.exec(r)[0]), ["fern-1", "fern-1"]);
  assert.match(await status(m.box), /^2 of 3 events/);
  await click(m.box.querySelectorAll("[role=tab]")[1]);
  assert.equal(trace().value, tp(A, "1111111111111111").toUpperCase());
  await s.send(L, { ...record(1, "INFO", 9, "card moved"), attributes: { actor: "builder-ada", traceparent: tp(A, "00f067aa0ba902b7") } });
  await s.send(L, { ...record(2, "INFO", 9, "other request"), attributes: { actor: "builder-bo", traceparent: tp(B, "b7ad6b7169203331") } });
  await s.send(L, record(3, "INFO", 9, "no trace"));
  await s.send(L, { ...record(4, "WARN", 13, "notice shown"), attributes: { actor: "builder-ada", traceparent: tp(A, "53995c3f42cd8ad8") } });
  assert.deepEqual(rows(m.box).map((r) => /card moved|notice shown|other request|no trace/.exec(r)[0]), ["card moved", "notice shown"]);
  // A trace id's start is enough, and a line written without a trace is in no chain.
  await typeIn(trace(), B.slice(0, 8));
  assert.deepEqual(rows(m.box).map((r) => /other request|no trace/.exec(r)?.[0]), ["other request"]);
  await typeIn(trace(), "");
  assert.equal(rows(m.box).length, 4);
  m.done();
});

test("a row's trace is its traceparent's trace id, and none for a missing or broken one", () => {
  assert.equal(eventRow({ traceparent: tp(A, "00f067aa0ba902b7") }).trace, A);
  assert.equal(eventRow({ traceparent: "00-junk-01" }).trace, "");
  assert.equal(logRow({ attributes: { traceparent: tp(B, "b7ad6b7169203331") } }).trace, B);
  assert.equal(logRow({ attributes: {} }).trace, "");
});

test("an event's subject is a button when the app gives an action for it, and the click opens no row", async () => {
  const s = streams();
  const picked = [];
  const m = await mount({ open: s.open, subjectAction: (row) => (row.subject === "fern-1" ? () => picked.push(row.subject) : undefined) });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await s.send(E, event(2, "builder-ada", "shop.bed.planted", "moss-2"));
  const links = m.box.querySelectorAll(".ui-console-subject-link");
  assert.equal(links.length, 1);
  await click(links[0]);
  assert.deepEqual(picked, ["fern-1"]);
  assert.equal(m.box.querySelector(".ui-console-raw"), null);
  m.done();
});

test("the subject's button says its action and sits in no other control, and the row opens by its own button, from the keyboard too", async () => {
  const s = streams();
  const picked = [];
  const m = await mount({ open: s.open, subjectAction: (row) => ({ run: () => picked.push(row.subject), label: `Select ${row.subject} on the board` }) });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  const link = m.box.querySelector(".ui-console-subject-link");
  assert.equal(link.getAttribute("aria-label"), "Select fern-1 on the board");
  // No button or summary holds it, so a screen reader reaches it (axe nested-interactive).
  assert.equal(link.parentElement.closest("button, summary, a"), null);
  assert.equal(m.box.querySelector("summary, details"), null);
  const toggle = m.box.querySelector(".ui-console-toggle");
  assert.equal(toggle.tagName, "BUTTON");
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal(toggle.getAttribute("aria-label"), "Show the 09:00:01 event for fern-1");
  // A button is pressed by Enter or Space as a click; both controls are reached by Tab, as buttons are.
  toggle.focus();
  assert.equal(document.activeElement, toggle);
  await click(toggle);
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  assert.equal(m.box.querySelector(".ui-console-raw").id, toggle.getAttribute("aria-controls"));
  link.focus();
  assert.equal(document.activeElement, link);
  await click(link);
  assert.deepEqual(picked, ["fern-1"]);
  // The subject's click does not fold the row away.
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  m.done();
  // A function alone is "Open <subject>".
  const t = streams();
  const plain = await mount({ open: t.open, subjectAction: () => () => {} });
  await t.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  assert.equal(plain.box.querySelector(".ui-console-subject-link").getAttribute("aria-label"), "Open fern-1");
  plain.done();
});

// keyOn presses key on el as a keyboard does, the event bubbling to the list.
const keyOn = (el, key) => act(async () => el.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));

test("the list is one Tab stop: the arrow keys move between rows and to a row's subject, and Enter and Space press", async () => {
  const s = streams();
  const picked = [];
  const m = await mount({ open: s.open, subjectAction: (row) => ({ run: () => picked.push(row.subject), label: `Select ${row.subject} on the board` }) });
  for (const n of [1, 2, 3]) await s.send(E, event(n, "builder-ada", "shop.bed.planted", `fern-${n}`));
  const toggles = () => [...m.box.querySelectorAll(".ui-console-toggle")];
  assert.deepEqual(toggles().map((b) => b.tabIndex), [0, -1, -1]);
  assert.ok([...m.box.querySelectorAll(".ui-console-subject-link")].every((b) => b.tabIndex === -1));
  toggles()[0].focus();
  await keyOn(toggles()[0], "ArrowDown");
  assert.equal(document.activeElement, toggles()[1]);
  assert.deepEqual(toggles().map((b) => b.tabIndex), [-1, 0, -1]);
  await keyOn(toggles()[1], "End");
  assert.equal(document.activeElement, toggles()[2]);
  await keyOn(toggles()[2], "Home");
  assert.equal(document.activeElement, toggles()[0]);
  // Enter opens the row and Space shuts it, each once.
  await keyOn(toggles()[0], "Enter");
  assert.equal(toggles()[0].getAttribute("aria-expanded"), "true");
  await keyOn(toggles()[0], " ");
  assert.equal(toggles()[0].getAttribute("aria-expanded"), "false");
  // Right goes to the row's subject, Space presses it, Left comes back.
  await keyOn(toggles()[0], "ArrowRight");
  const link = m.box.querySelectorAll(".ui-console-subject-link")[0];
  assert.equal(document.activeElement, link);
  await keyOn(link, " ");
  await keyOn(link, "Enter");
  assert.deepEqual(picked, ["fern-1", "fern-1"]);
  await keyOn(link, "ArrowLeft");
  assert.equal(document.activeElement, toggles()[0]);
  m.done();
});

test("each cell carries its column's name for a screen reader, and a record's toggle names its time and level", async () => {
  const s = streams();
  const m = await mount({ open: s.open, tab: "logs" });
  await s.send(L, record(1, "WARN", 13, "slow disk"), "g:1");
  const names = [...m.box.querySelectorAll(".ui-console-line .ui-sr")].map((n) => n.textContent.trim());
  assert.deepEqual(names, ["Time", "Level", "Actor", "Message"]);
  assert.equal(m.box.querySelector(".ui-console-toggle").getAttribute("aria-label"), "Show the 09:00:01 WARN record");
  m.done();
});

test("the Tab stop stays on its row as rows come and go, and a focused row let go hands focus to the first row shown", async () => {
  const s = streams();
  const m = await mount({ open: s.open, keep: 3 });
  for (const n of [1, 2, 3]) await s.send(E, event(n, "builder-ada", "shop.bed.planted", `fern-${n}`));
  const toggles = () => [...m.box.querySelectorAll(".ui-console-toggle")];
  const stop = () => toggles().find((b) => b.tabIndex === 0);
  toggles()[0].focus();
  await keyOn(toggles()[0], "ArrowDown");
  assert.match(stop().getAttribute("aria-label"), /fern-2/);
  // A new row lets fern-1 go: the Tab stop and focus stay on fern-2.
  await s.send(E, event(4, "builder-ada", "shop.bed.planted", "fern-4"));
  assert.match(stop().getAttribute("aria-label"), /fern-2/);
  assert.equal(document.activeElement, stop());
  // Two more let fern-2 go too: focus moves to the first row shown, never to the page.
  await s.send(E, event(5, "builder-ada", "shop.bed.planted", "fern-5"));
  await s.send(E, event(6, "builder-ada", "shop.bed.planted", "fern-6"));
  assert.match(stop().getAttribute("aria-label"), /fern-4/);
  assert.equal(document.activeElement, stop());
  m.done();
});

test("an empty list is the one Tab stop itself and says it is empty", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  await act(async () => s.opened[E].onopen());
  const list = m.box.querySelector("[role=log]");
  assert.equal(list.tabIndex, 0);
  assert.match(list.getAttribute("aria-label"), /^Events: No events yet/);
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  assert.equal(list.getAttribute("tabindex"), null);
  m.done();
});

test("a tab's stream is open only while the tab is shown", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  assert.equal(s.opened[L], undefined);
  await click(m.box.querySelectorAll("[role=tab]")[1]);
  assert.equal(s.opened[E].closed, true);
  assert.equal(s.opened[L].closed, false);
  await click(m.box.querySelectorAll("[role=tab]")[0]);
  assert.equal(s.opened[L].closed, true);
  m.done();
});

test("a source the app gives feeds a tab in place of a stream of the console's own", async () => {
  const s = streams();
  let feed, stopped = false;
  const m = await mount({ open: s.open, sources: { events: (on) => { feed = on; on.open(); return () => (stopped = true); } } });
  assert.equal(s.opened[E], undefined);
  await act(async () => feed.message({ data: JSON.stringify(event(1, "builder-ada", "shop.bed.planted", "fern-1")), lastEventId: "run-1" }));
  await act(async () => feed.message({ data: JSON.stringify(event(1, "builder-ada", "shop.bed.planted", "fern-1")), lastEventId: "run-1" }));
  assert.equal(rows(m.box).length, 1);
  assert.equal(m.box.querySelector(".ui-console-state").textContent, "Live");
  m.done();
  assert.equal(stopped, true);
});

test("a subject's action may show its own text and tooltip, the label holding that text", async () => {
  const s = streams();
  const m = await mount({ open: s.open, subjectAction: () => ({ run: () => {}, label: "Select Payments on the board", text: "Payments", title: "garden" }) });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "garden"));
  const link = m.box.querySelector(".ui-console-subject-link");
  assert.equal(link.textContent, "Payments");
  assert.equal(link.title, "garden");
  assert.ok(link.getAttribute("aria-label").includes(link.textContent));
  assert.equal(m.box.querySelector(".ui-console-line code").title, "shop.bed.planted");
  m.done();
});

test("a stream that dropped and opens again says it is connecting until it is live", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  const state = () => m.box.querySelector(".ui-console-state").textContent;
  await act(async () => s.opened[E].onopen());
  assert.equal(state(), "Live");
  await act(async () => s.opened[E].onerror());
  assert.equal(state(), "Connecting…");
  await act(async () => s.opened[E].onopen());
  assert.equal(state(), "Live");
  // Back to the events tab after the logs tab opens its stream anew: connecting until it speaks.
  await click(m.box.querySelectorAll("[role=tab]")[1]);
  await click(m.box.querySelectorAll("[role=tab]")[0]);
  assert.equal(state(), "Connecting…");
  assert.equal(s.times[E], 2);
  m.done();
});

test("a new source the app gives is subscribed to and the old one stopped, connecting until the new one speaks", async () => {
  const stops = [], feeds = [];
  const source = (name) => (on) => { feeds.push(on); return () => stops.push(name); };
  const m = await mount({ sources: { events: source("first") } });
  const state = () => m.box.querySelector(".ui-console-state").textContent;
  await act(async () => feeds[0].open());
  assert.equal(state(), "Live");
  await m.draw({ sources: { events: source("second") } });
  assert.deepEqual(stops, ["first"]);
  assert.equal(feeds.length, 2);
  assert.equal(state(), "Connecting…");
  // The old source calling back after its swap changes nothing: no old row, no live.
  await act(async () => { feeds[0].open(); feeds[0].message({ data: JSON.stringify(event(1, "builder-ada", "shop.bed.planted", "fern-1")), lastEventId: "run-1" }); });
  assert.equal(state(), "Connecting…");
  assert.equal(rows(m.box).length, 0);
  await act(async () => feeds[1].open());
  assert.equal(state(), "Live");
  m.done();
  assert.deepEqual(stops, ["first", "second"]);
});

test("a field of the wrong kind never crashes the console: it shows the field as JSON text", async () => {
  const s = streams();
  const m = await mount({ open: s.open, eventsUrl: E, logsUrl: L });
  await s.send(E, { ...event(1, "builder-ada", "shop.bed.planted", {}), actor: 7, type: ["a"] });
  await s.send(E, { ...event(2, null, "shop.bed.planted", "fern-1"), body: { a: 1 }, actorsource: { x: 1 } });
  assert.equal(rows(m.box).length, 2);
  assert.match(rows(m.box)[0], /7.*\["a"\].*\{\}/);
  await click([...m.box.querySelectorAll("[role=tab]")][1]);
  await s.send(L, { ...record(3, 5, 9, { a: 1 }), severityNumber: 9 });
  await s.send(L, { ...record(4, "INFO", 9, "fine"), body: { a: 1 } });
  assert.equal(rows(m.box).length, 2);
  assert.match(rows(m.box)[1], /\{"a":1\}/);
  assert.equal(logRow({ severityNumber: "9", body: "x" }).number, 0);
  m.done();
});

test("an event's actor is a claim: its source reads next to it as text", async () => {
  const s = streams();
  const m = await mount({ open: s.open, eventsUrl: E, logsUrl: L });
  await s.send(E, { ...event(1, "alice", "shop.bed.planted", "fern-1"), actorsource: "header" });
  assert.equal(m.box.querySelector(".ui-console-actor").textContent.trim(), "Actor alice · header");
  m.done();
});

// The kit's stylesheet as text, and the declarations of one rule by its exact selector, for what only a browser lays out.
const css = (await import("node:fs")).readFileSync(new URL("../css/kit.css", import.meta.url), "utf8");
const rule = (selector) => {
  const at = css.split("\n").find((l) => l.startsWith(selector + "{"));
  assert.ok(at, `kit.css has a rule ${selector}`);
  return at.slice(selector.length);
};

test("the list grows into the space its panel gives it, so an opened row shows whole, and scrolls inside the panel", () => {
  assert.match(rule(".ui-console"), /flex:1 1 auto/);
  assert.match(rule(".ui-console-panel"), /flex:1 1 auto/);
  assert.match(rule(".ui-console-list"), /flex:1 1 28rem/);
  assert.match(rule(".ui-console-list"), /min-height:0/);
  assert.doesNotMatch(rule(".ui-console-list"), /max-height/);
  assert.doesNotMatch(rule(".ui-console-raw"), /height/);
  // The columns' tracks have one home, the console's columns: the CSS only reads them.
  assert.match(rule(".ui-console-head,.ui-console-line"), /grid-template-columns:var\(--ui-console-cols, 2ch 9ch 1fr\)/);
  assert.doesNotMatch(css, /\[data-tab="logs"\] \.ui-console-head/);
});

test("a row spans the list's whole sideways scroll, so its tone and rule reach the end and its last cell is not cut", () => {
  assert.match(rule(".ui-console-row"), /min-width:min-content/);
});

test("the toolbar's parts shrink and wrap inside a narrow panel", () => {
  assert.match(rule(".ui-console-tools>*"), /min-width:0/);
  assert.match(rule(".ui-console-tools>*"), /max-width:100%/);
  assert.match(rule(".ui-console-filter .ui-select"), /min-width:0/);
  assert.match(rule(".ui-console-filter .ui-select"), /max-width:100%/);
});

test("the Time column fits the longest time the list shows, with its date when not today", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  assert.equal(cols(m.box), "2ch var(--ui-console-time) minmax(14ch, 20ch) minmax(22ch, 1.4fr) minmax(10ch, 1fr) minmax(9ch, 9ch)");
  await s.send(E, { ...event(2, "builder-ada", "shop.bed.planted", "fern-2"), time: "2025-11-24T21:03:11.250Z" });
  const shown = m.box.querySelectorAll(".ui-console-row time")[1].textContent.replace(/^Time /, "");
  assert.ok(shown.length > 9, shown);
  assert.ok(cols(m.box).startsWith("2ch var(--ui-console-time) "), cols(m.box));
  assert.equal(timeVar(m.box), `${shown.length}ch`);
  m.done();
});

// sized gives the head and each of its cells a width, as a browser lays the grid out, and tells the resize observers: the toggle's 2ch first, then each column's; 1ch is 8px here. measured counts the reads.
const measured = { n: 0 };
const sized = (box, widths, head) => {
  const rect = (width) => () => { measured.n++; return { width, left: 0, right: width, top: 0, bottom: 0, height: 0, x: 0, y: 0 }; };
  box.querySelector(".ui-console-head").getBoundingClientRect = rect(head);
  [...box.querySelectorAll(".ui-console-head>*")].forEach((c, i) => { c.getBoundingClientRect = rect(widths[i]); });
  return act(async () => watched.forEach((cb) => cb([])));
};
const pointer = (el, type, clientX) => act(async () => el.dispatchEvent(new window.PointerEvent(type, { clientX, bubbles: true, cancelable: true, pointerId: 1, button: 0 })));
const key = (el, k) => act(async () => el.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true })));
const cols = (box) => box.querySelector("[role=tabpanel]").style.getPropertyValue("--ui-console-cols");
const timeVar = (box) => box.querySelector("[role=tabpanel]").style.getPropertyValue("--ui-console-time");
const aria = (g) => ["now", "min", "max", "text"].map((k) => g.getAttribute("aria-value" + k));

test("a column's right edge is dragged to change its width, from its start, down to the column's least, and the Time column never below its longest time", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  // Every column but the last has an edge, a separator in the Tab order that names its column; the head's names are for the eye, the cells say them to a screen reader.
  const grips = [...m.box.querySelectorAll(".ui-console-head [role=separator]")];
  assert.deepEqual(grips.map((g) => g.getAttribute("aria-label")), ["Resize the Time column", "Resize the Actor column", "Resize the Type column", "Resize the Subject column"]);
  assert.ok(grips.every((g) => g.tabIndex === 0 && g.getAttribute("aria-orientation") === "vertical"));
  assert.equal(m.box.querySelector(".ui-console-head").getAttribute("aria-hidden"), null);
  assert.ok([...m.box.querySelectorAll(".ui-console-col-name")].every((n) => n.getAttribute("aria-hidden") === "true"));
  await sized(m.box, [16, 72, 160, 200, 120, 56], 640);
  // A press does not start a text selection.
  const down = new window.PointerEvent("pointerdown", { clientX: 300, bubbles: true, cancelable: true, pointerId: 1, button: 0 });
  await act(async () => grips[1].dispatchEvent(down));
  assert.equal(down.defaultPrevented, true);
  await pointer(grips[1], "pointermove", 340);
  assert.equal(cols(m.box), "2ch max(72px, var(--ui-console-time)) 200px 200px minmax(80px, 1fr) minmax(9ch, 9ch)");
  // Not below the column's least, the least of its start: the Actor column keeps 14ch.
  await pointer(grips[1], "pointermove", 100);
  assert.equal(cols(m.box), "2ch max(72px, var(--ui-console-time)) 112px 200px minmax(80px, 1fr) minmax(9ch, 9ch)");
  await pointer(grips[1], "pointerup", 100);
  await pointer(grips[1], "pointermove", 400);
  assert.equal(cols(m.box), "2ch max(72px, var(--ui-console-time)) 112px 200px minmax(80px, 1fr) minmax(9ch, 9ch)");
  // The value is in characters, with its range.
  assert.deepEqual(aria(grips[1]), ["14", "14", "80", "14 characters wide"]);
  // An older row arriving after a resize widens the Time column to fit it.
  await s.send(E, { ...event(2, "builder-ada", "shop.bed.planted", "fern-2"), time: "2025-11-24T21:03:11.250Z" });
  const shown = m.box.querySelectorAll(".ui-console-row time")[1].textContent.replace(/^Time /, "");
  assert.ok(cols(m.box).startsWith("2ch max(72px, var(--ui-console-time)) 112px"), cols(m.box));
  assert.equal(timeVar(m.box), `${shown.length}ch`);
  // Subject, the flexible column, has taken the slack: its own edge moves from the width it shows, and then it is fixed, the grid's end taking the slack.
  await sized(m.box, [16, 152, 112, 200, 300, 72], 900);
  await key(grips[3], "ArrowRight");
  assert.equal(cols(m.box), "2ch max(72px, var(--ui-console-time)) 112px 200px 316px minmax(9ch, 9ch)");
  m.done();
});

test("the flexible column's edge moves what it shows, and another edge's move never fixes the flexible column's grown width", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  const grips = [...m.box.querySelectorAll(".ui-console-grip")];
  // A wide panel: Subject has the slack, 264px.
  await sized(m.box, [16, 72, 160, 200, 264, 70], 900);
  assert.equal(aria(grips[3])[0], "33");
  // Moving Actor keeps Subject at its least, 10ch, so it still takes the slack, and gives it back when the panel narrows.
  await key(grips[1], "ArrowRight");
  assert.equal(cols(m.box), "2ch max(72px, var(--ui-console-time)) 176px 200px minmax(80px, 1fr) minmax(9ch, 9ch)");
  await sized(m.box, [16, 72, 176, 200, 248, 70], 900);
  assert.equal(aria(grips[3])[0], "31");
  await sized(m.box, [16, 72, 176, 200, 80, 70], 640);
  await key(grips[1], "ArrowRight");
  assert.equal(cols(m.box), "2ch max(72px, var(--ui-console-time)) 192px 200px minmax(80px, 1fr) minmax(9ch, 9ch)");
  // Left on Subject's own edge makes it smaller from what it shows, and its value is what it shows.
  await sized(m.box, [16, 72, 192, 200, 264, 70], 900);
  await key(grips[3], "ArrowLeft");
  assert.equal(cols(m.box), "2ch max(72px, var(--ui-console-time)) 192px 200px 248px minmax(9ch, 9ch)");
  assert.equal(aria(grips[3])[0], "31");
  await key(grips[3], "ArrowLeft");
  assert.equal(cols(m.box), "2ch max(72px, var(--ui-console-time)) 192px 200px 232px minmax(9ch, 9ch)");
  assert.equal(aria(grips[3])[0], "29");
  // Result, a pill, keeps its 9ch track after Subject is fixed, and its pill keeps its own width in the cell.
  assert.ok(cols(m.box).endsWith(" minmax(9ch, 9ch)"), cols(m.box));
  assert.match(rule(".ui-console-line>.ui-pill"), /justify-self:start/);
  m.done();
});

test("on Logs, moving edges in a wide panel and then narrowing it leaves Message at its least", async () => {
  const s = streams();
  const m = await mount({ open: s.open, tab: "logs" });
  await s.send(L, record(1, "INFO", 9, "serving on 127.0.0.1:7420"), "ab12cd34ef56:200");
  const grips = [...m.box.querySelectorAll(".ui-console-grip")];
  await sized(m.box, [16, 72, 48, 128, 400], 680);
  await key(grips[1], "ArrowRight");
  await sized(m.box, [16, 72, 64, 128, 900], 1200);
  await key(grips[2], "ArrowRight");
  await sized(m.box, [16, 72, 64, 144, 160], 480);
  assert.equal(cols(m.box), "2ch max(72px, var(--ui-console-time)) 64px 144px minmax(20ch, 1fr)");
  m.done();
});

test("an edge's value never passes its most: the most grows with a column wider than the head", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await sized(m.box, [16, 72, 160, 200, 120, 56], 640);
  const actor = m.box.querySelectorAll(".ui-console-grip")[1];
  for (let i = 0; i < 40; i++) await key(actor, "ArrowRight");
  const [now, , most] = aria(actor);
  assert.equal(now, "100");
  assert.ok(Number(most) >= Number(now), aria(actor).join("|"));
  m.done();
});

test("a row arriving reads no layout unless the columns change", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await sized(m.box, [16, 72, 160, 200, 120, 56], 640);
  const before = measured.n;
  await s.send(E, event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  await s.send(E, event(3, "builder-ada", "shop.bed.planted", "fern-3"));
  assert.equal(measured.n, before);
  m.done();
});

test("after a resize, Time's track is at least its longest time, its floor and least are that width, and a wider width the person chose holds", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await sized(m.box, [16, 72, 160, 200, 120, 56], 800);
  const time = m.box.querySelectorAll(".ui-console-grip")[0];
  await pointer(time, "pointerdown", 100);
  await pointer(time, "pointermove", 200);
  await pointer(time, "pointerup", 200);
  assert.ok(cols(m.box).startsWith("2ch max(172px, var(--ui-console-time)) 160px"), cols(m.box));
  await s.send(E, { ...event(2, "builder-ada", "shop.bed.planted", "fern-2"), time: "2025-11-24T21:03:11.250Z" });
  const shown = m.box.querySelectorAll(".ui-console-row time")[1].textContent.replace(/^Time /, "");
  assert.equal(timeVar(m.box), `${shown.length}ch`);
  assert.ok(cols(m.box).startsWith("2ch max(172px, var(--ui-console-time)) 160px"), cols(m.box));
  assert.equal(aria(time)[1], String(shown.length));
  // Dragged far left, Time stops at its longest time, not at the old 9ch.
  await pointer(time, "pointerdown", 200);
  await pointer(time, "pointermove", -400);
  await pointer(time, "pointerup", -400);
  assert.ok(cols(m.box).startsWith(`2ch max(${shown.length * 8}px, var(--ui-console-time)) 160px`), cols(m.box));
  assert.deepEqual(aria(time).slice(0, 2), [String(shown.length), String(shown.length)]);
  m.done();
});

test("a column's edge says its width before any move, taking focus changes nothing, and the arrow keys change the width, on Logs too, a width holding across tab switches", async () => {
  const s = streams();
  const m = await mount({ open: s.open, tab: "logs" });
  await s.send(L, record(1, "INFO", 9, "serving on 127.0.0.1:7420"), "ab12cd34ef56:200");
  const grips = () => [...m.box.querySelectorAll(".ui-console-head [role=separator]")];
  assert.deepEqual(grips().map((g) => g.getAttribute("aria-label")), ["Resize the Time column", "Resize the Level column", "Resize the Actor column"]);
  const start = "2ch var(--ui-console-time) minmax(6ch, 6ch) minmax(12ch, 16ch) minmax(20ch, 1fr)";
  await sized(m.box, [16, 72, 48, 128, 400], 680);
  await s.send(L, record(2, "INFO", 9, "ready"), "ab12cd34ef56:300");
  assert.deepEqual(aria(grips()[0]), ["9", "9", "85", "9 characters wide"]);
  // Tabbing onto the edges moves nothing: the columns still follow the start as the host widens.
  await act(async () => grips()[0].focus());
  assert.equal(cols(m.box), start);
  assert.ok(start.endsWith("minmax(20ch, 1fr)"));
  await sized(m.box, [16, 72, 48, 160, 800], 1112);
  await act(async () => grips()[1].focus());
  assert.equal(cols(m.box), start);
  assert.equal(grips()[1].getAttribute("aria-valuemax"), "139");
  await key(grips()[0], "ArrowRight");
  assert.equal(cols(m.box), "2ch max(88px, var(--ui-console-time)) 48px 160px minmax(20ch, 1fr)");
  assert.equal(grips()[0].getAttribute("aria-valuenow"), "11");
  await key(grips()[0], "ArrowLeft");
  await key(grips()[0], "ArrowLeft");
  // Time's least is its longest time, 9ch.
  assert.equal(cols(m.box), "2ch max(72px, var(--ui-console-time)) 48px 160px minmax(20ch, 1fr)");
  // Events keeps its own widths; Logs keeps its own while the console is mounted.
  await click(m.box.querySelector("[role=tab]"));
  assert.equal(cols(m.box), "2ch var(--ui-console-time) minmax(14ch, 20ch) minmax(22ch, 1.4fr) minmax(10ch, 1fr) minmax(9ch, 9ch)");
  await click(m.box.querySelectorAll("[role=tab]")[1]);
  assert.equal(cols(m.box), "2ch max(72px, var(--ui-console-time)) 48px 160px minmax(20ch, 1fr)");
  m.done();
});

test("the count the eye reads is the list's as it is, while a screen reader hears it at most every countEvery", async () => {
  const s = streams();
  const m = await mount({ open: s.open, tab: "logs", countEvery: 60000 });
  await act(async () => s.opened[L].onopen());
  const eye = () => m.box.querySelector(".ui-toolbar-count");
  assert.equal(eye().textContent, "0 logs");
  assert.equal(eye().getAttribute("aria-hidden"), "true");
  // A replay's rows show at once, and so does their count, though the screen reader's waits.
  await s.send(L, record(1, "INFO", 9, "serving on 127.0.0.1:7420"), "ab12cd34ef56:100");
  await s.send(L, record(2, "INFO", 9, "ready"), "ab12cd34ef56:200");
  assert.equal(m.box.querySelectorAll(".ui-console-row").length, 2);
  assert.equal(eye().textContent, "2 logs");
  const heard = m.box.querySelector("[role=status]");
  assert.ok(heard.classList.contains("ui-sr"));
  assert.equal(heard.getAttribute("aria-live"), "polite");
  assert.equal(heard.textContent, "0 logs");
  m.done();
});

test("an opened row's text wraps at the list's visible width and stays at its left, however wide the row's columns are", () => {
  assert.match(rule(".ui-console-list"), /container-type:inline-size/);
  assert.match(rule(".ui-console-raw"), /position:sticky/);
  assert.match(rule(".ui-console-raw"), /left:0/);
  assert.match(rule(".ui-console-raw"), /max-width:100cqi/);
  assert.match(rule(".ui-console-raw"), /white-space:pre-wrap/);
  assert.match(rule(".ui-console-raw"), /overflow-wrap:anywhere/);
});

// pages stands in for the history endpoints: fetchPage(url) answers the next of answers, { status, body }, and keeps each url asked; query is an asked url's query.
function pages(...answers) {
  const asked = [];
  return {
    asked,
    query: (i) => Object.fromEntries(new URL(asked[i], "http://localhost").searchParams),
    fetchPage: async (url) => {
      asked.push(url);
      const a = answers.shift() || { body: { items: [] } };
      const status = a.status || 200;
      return { ok: status < 300, status, json: async () => a.body };
    },
  };
}
// fake gives a test fake timers: tick(ms) lets ms go by at once, the promises in flight settled before and after. settle and status wait on a real timer, so a test with fake timers uses tick(0) instead.
const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
const fake = (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  return (ms) => act(async () => { await flush(); t.mock.timers.tick(ms); await flush(); });
};
const subjects = (box) => rows(box).map((r) => /(fern-\d+)/.exec(r)?.[1]);

test("Load older reads the page before the oldest row shown and puts it above, merged by id, then says the history kept and its end", async () => {
  const s = streams();
  const p = pages(
    { body: { items: [event(3, "builder-ada", "shop.bed.planted", "fern-3"), event(2, "builder-ada", "shop.bed.planted", "fern-2")], next: "run-2", oldestKeptAt: "2026-11-30T08:00:00Z" } },
    { body: { items: [event(1, "builder-ada", "shop.bed.planted", "fern-1")], oldestKeptAt: "2026-11-30T08:00:00Z" } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage });
  await s.send(E, event(3, "builder-ada", "shop.bed.planted", "fern-3"));
  await s.send(E, event(4, "builder-ada", "shop.bed.planted", "fern-4"));
  await click(button(m.box, "Load older"));
  await settle();
  // The history path is the stream's with /history, before the oldest live id; run-3, held already, is not added twice.
  assert.equal(p.asked[0], "/api/events/history?before=run-3");
  assert.deepEqual(subjects(m.box), ["fern-2", "fern-3", "fern-4"]);
  assert.match(m.box.querySelector(".ui-console-kept").textContent, /^History kept since (30\.? Nov|Nov 30)/); // the date follows the locale
  // A live event still goes on at the end, the newest.
  await s.send(E, event(5, "builder-ada", "shop.bed.planted", "fern-5"));
  assert.deepEqual(subjects(m.box), ["fern-2", "fern-3", "fern-4", "fern-5"]);
  await click(button(m.box, "Load older"));
  await settle();
  assert.deepEqual(p.query(1), { before: "run-2" });
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2", "fern-3", "fern-4", "fern-5"]);
  // No next: the end of the history, said plainly, and nothing more to load.
  assert.match(m.box.querySelector(".ui-console-history").textContent, /start of the history: no older events are kept/);
  assert.equal(button(m.box, "Load older"), undefined);
  // Clear empties the history too.
  await click(button(m.box, "Clear"));
  assert.deepEqual(rows(m.box), []);
  assert.ok(button(m.box, "Load older"));
  m.done();
});

test("scrolled to the top, the list reads further back as Load older does", async () => {
  const s = streams();
  const p = pages({ body: { items: [event(1, "builder-ada", "shop.bed.planted", "fern-1")], next: "run-1" } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage });
  await s.send(E, event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  const list = m.box.querySelector("[role=log]");
  await act(async () => list.dispatchEvent(new window.Event("scroll")));
  await settle();
  assert.deepEqual(p.query(0), { before: "run-2" });
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2"]);
  m.done();
});

test("filters are sent to the history page, so a search covers the whole kept history; on Logs the level and text", async (t) => {
  const tick = fake(t);
  const s = streams();
  const p = pages(
    { body: { items: [event(1, "builder-bo", "shop.bed.planted", "fern-1")], next: "run-1" } },
    { body: { items: [] } },
    { body: { items: [record(1, "WARN", 13, "soil is dry")] } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage });
  await s.send(E, event(7, "builder-ada", "shop.bed.planted", "fern-7"));
  await s.send(E, event(8, "builder-bo", "shop.bed.planted", "fern-8"));
  await choose(m.box.querySelectorAll("select")[0], "builder-bo");
  // The page is asked by itself, a moment after the filter changes.
  await tick(350);
  assert.deepEqual(p.query(0), { actor: "builder-bo", before: "run-7" });
  // The history's matches go above the live rows the filter keeps.
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-8"]);
  await typeIn(m.box.querySelector("input[type=search]"), "fern");
  await tick(350);
  assert.deepEqual(p.query(1), { actor: "builder-bo", text: "fern", before: "run-7" });
  assert.deepEqual(subjects(m.box), ["fern-8"]);
  await click(m.box.querySelectorAll("[role=tab]")[1]);
  await s.send(L, record(9, "INFO", 9, "watered"), "0:900");
  await choose(m.box.querySelector("select"), "warn");
  await tick(350);
  assert.deepEqual(p.query(2), { level: "warn", before: "0:900" });
  assert.deepEqual(rows(m.box).map((r) => /Message (.*)$/.exec(r)[1]), ["soil is dry"]);
  m.done();
});

test("a trace typed keeps only its chain in the history rows too, on Events and on Logs, with no page asked again", async () => {
  const s = streams();
  const p = pages(
    { body: { items: [{ ...event(2, "builder-bo", "shop.card.moved", "fern-2"), traceparent: tp(B, "b7ad6b7169203331") }, { ...event(1, "builder-ada", "shop.card.moved", "fern-1"), traceparent: tp(A, "00f067aa0ba902b7") }], next: "run-1" } },
    { body: { items: [{ ...record(2, "INFO", 9, "other request"), attributes: { traceparent: tp(B, "b7ad6b7169203331") } }, { ...record(1, "INFO", 9, "card moved"), attributes: { traceparent: tp(A, "00f067aa0ba902b7") } }], next: "0:100" } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage });
  const trace = () => m.box.querySelector("input[placeholder='Trace id']");
  await s.send(E, { ...event(3, "rule-blocked", "shop.notice.shown", "fern-3"), traceparent: tp(A, "53995c3f42cd8ad8") });
  await click(button(m.box, "Load older"));
  await settle();
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2", "fern-3"]);
  await typeIn(trace(), A);
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-3"]);
  await typeIn(trace(), B.slice(0, 8));
  assert.deepEqual(subjects(m.box), ["fern-2"]);
  assert.equal(p.asked.length, 1, "the trace runs on the rows held: the history is not read again");
  await typeIn(trace(), A);
  await click(m.box.querySelectorAll("[role=tab]")[1]);
  await s.send(L, { ...record(3, "WARN", 13, "notice shown"), attributes: { traceparent: tp(A, "53995c3f42cd8ad8") } }, "0:300");
  await click(button(m.box, "Load older"));
  await settle();
  assert.deepEqual(rows(m.box).map((r) => /Message (.*)$/.exec(r)[1]), ["card moved", "notice shown"]);
  await typeIn(trace(), "");
  assert.deepEqual(rows(m.box).map((r) => /Message (.*)$/.exec(r)[1]), ["card moved", "other request", "notice shown"]);
  m.done();
});

test("a gapped event shows as an events missed here row, not as an event", async () => {
  const s = streams();
  const m = await mount({ open: s.open, fetchPage: pages().fetchPage });
  await s.send(E, { ...event(1, "builder-ada", "shop.stream.gapped", "stream"), data: { lastKnown: "run-0", oldestKept: "run-1" } });
  const row = m.box.querySelector(".ui-console-row");
  assert.equal(row.dataset.gap, "");
  assert.match(row.querySelector(".ui-console-gap").textContent, /^Events missed here/);
  assert.equal(row.querySelector(".ui-console-subject"), null);
  assert.match(row.querySelector(".ui-console-toggle").getAttribute("aria-label"), /note of events missed/);
  m.done();
});

test("a server with no history (404) hides Load older, and the filters work on the rows held, as before", async (t) => {
  const tick = fake(t);
  const s = streams();
  const p = pages({ status: 404, body: { errors: [{ reason: "" }] } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage });
  await s.send(E, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await click(button(m.box, "Load older"));
  await tick(0);
  assert.equal(button(m.box, "Load older"), undefined);
  assert.equal(m.box.querySelector(".ui-console-history"), null);
  await choose(m.box.querySelectorAll("select")[0], "builder-ada");
  await tick(350);
  assert.equal(p.asked.length, 1);
  assert.deepEqual(subjects(m.box), ["fern-1"]);
  m.done();
});

test("too_many_pages is asked once more after a short wait, then says the server is busy with a Retry; bad_history_query says so plainly", async (t) => {
  const tick = fake(t);
  const busy = { status: 503, body: { errors: [{ reason: "too_many_pages", detail: "4 pages of the events are being read" }] } };
  const s = streams();
  const p = pages(busy, { body: { items: [event(1, "builder-ada", "shop.bed.planted", "fern-1")], next: "run-1" } },
    busy, busy, { body: { items: [event(0, "builder-ada", "shop.bed.planted", "fern-0")], next: "run-0" } },
    { status: 400, body: { errors: [{ reason: "bad_history_query", detail: "?before=\"x\" is not an event id of this server" }] } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage });
  await s.send(E, event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  await click(button(m.box, "Load older"));
  await tick(900);
  assert.equal(p.asked.length, 2);
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2"]);
  await click(button(m.box, "Load older"));
  await tick(900);
  assert.equal(p.asked.length, 4);
  assert.match(m.box.querySelector(".ui-console-history").textContent, /The server is busy/);
  await click(button(m.box, "Retry"));
  await tick(0);
  assert.deepEqual(p.query(4), { before: "run-1" });
  assert.deepEqual(subjects(m.box), ["fern-0", "fern-1", "fern-2"]);
  await click(button(m.box, "Load older"));
  await tick(0);
  assert.match(m.box.querySelector(".ui-console-history").textContent, /cannot search with these filters: \?before="x" is not an event id/);
  assert.equal(button(m.box, "Load older"), undefined);
  m.done();
});

test("the list is windowed: of thousands of rows only those near the view are in the DOM, and scrolling moves the window", async () => {
  let feed;
  const source = (on) => { feed = on; return () => {}; };
  const m = await mount({ sources: { events: source }, keep: 5000, fetchPage: pages().fetchPage });
  await act(async () => { for (let i = 0; i < 3000; i++) feed.message({ data: JSON.stringify(event(i, "builder-ada", "shop.bed.planted", "fern-" + i)) }); });
  const list = m.box.querySelector("[role=log]");
  const drawn = () => m.box.querySelectorAll(".ui-console-row").length;
  assert.ok(drawn() > 0 && drawn() < 200, String(drawn()));
  assert.equal(subjects(m.box)[0], "fern-0");
  // A spacer below holds the rows not drawn, so the list scrolls the whole height.
  assert.ok(parseInt(m.box.querySelector(".ui-console-pad").style.height) > 2000 * 28);
  assert.match(await status(m.box), /^3000 events/);
  Object.defineProperty(list, "scrollTop", { configurable: true, value: 28 * 2000 });
  Object.defineProperty(list, "clientHeight", { configurable: true, value: 560 });
  await act(async () => list.dispatchEvent(new window.Event("scroll")));
  assert.ok(drawn() < 200, String(drawn()));
  assert.ok(subjects(m.box).includes("fern-2000"));
  assert.ok(!subjects(m.box).includes("fern-0"));
  m.done();
});

test("once history is read, live rows let go past keep stay between the history and the live rows, and a page read before the stream replays adds no row twice", async () => {
  const s = streams();
  const p = pages({ body: { items: [event(2, "builder-ada", "shop.bed.planted", "fern-2"), event(1, "builder-ada", "shop.bed.planted", "fern-1")], next: "run-1" } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, keep: 2 });
  await click(button(m.box, "Load older"));
  await settle();
  // Read with no live row, the newest page; the stream then replays fern-2, which shows once.
  assert.deepEqual(p.query(0), {});
  await s.send(E, event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  for (const n of [3, 4, 5]) await s.send(E, event(n, "builder-ada", "shop.bed.planted", "fern-" + n));
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2", "fern-3", "fern-4", "fern-5"]);
  m.done();
});

test("pause after Load older keeps each history row once: it holds only the live rows", async () => {
  const s = streams();
  const p = pages({ body: { items: [event(1, "builder-ada", "shop.bed.planted", "fern-1")], next: "run-1" } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage });
  await s.send(E, event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  await click(button(m.box, "Load older"));
  await settle();
  await click(button(m.box, "Pause"));
  await s.send(E, event(3, "builder-ada", "shop.bed.planted", "fern-3"));
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2"]);
  await click(button(m.box, "Continue"));
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2", "fern-3"]);
  m.done();
});

// many feeds n events through a source of the test's own, for a windowed list.
async function many(n, props = {}) {
  let feed;
  const source = (on) => { feed = on; return () => {}; };
  const m = await mount({ sources: { events: source }, keep: 5000, fetchPage: pages().fetchPage, ...props });
  await act(async () => { for (let i = 0; i < n; i++) feed.message({ data: JSON.stringify(event(i, "builder-ada", "shop.bed.planted", "fern-" + i)) }); });
  const list = m.box.querySelector("[role=log]");
  // jsdom scrolls nothing: scrollTop is a plain value here, set by the console or the test.
  Object.defineProperty(list, "scrollTop", { configurable: true, writable: true, value: 0 });
  const scrollTo = (top) => act(async () => { list.scrollTop = top; list.dispatchEvent(new window.Event("scroll")); });
  return { ...m, list, scrollTo, send: (e) => act(async () => feed.message({ data: JSON.stringify(e) })),
    sendAll: (es) => act(async () => { for (const e of es) feed.message({ data: JSON.stringify(e) }); }) };
}
const toggleOf = (box, subject) => [...box.querySelectorAll(".ui-console-toggle")].find((b) => b.getAttribute("aria-label").endsWith(" for " + subject));

test("under windowing the row holding the Tab stop is always drawn, keeps focus scrolled away, and the follow goes on once focus leaves", async () => {
  const m = await many(3000);
  toggleOf(m.box, "fern-0").focus();
  await keyOn(document.activeElement, "ArrowDown");
  assert.match(document.activeElement.getAttribute("aria-label"), /fern-1$/);
  await m.scrollTo(28 * 2000);
  // fern-1 is drawn apart from the window, still the one Tab stop and still in focus; fern-0 is not drawn.
  assert.ok(subjects(m.box).includes("fern-2000"));
  assert.ok(subjects(m.box).includes("fern-1") && !subjects(m.box).includes("fern-0"));
  assert.deepEqual([...m.box.querySelectorAll(".ui-console-toggle")].filter((b) => b.tabIndex === 0).map((b) => b.getAttribute("aria-label")), [document.activeElement.getAttribute("aria-label")]);
  assert.match(document.activeElement.getAttribute("aria-label"), /fern-1$/);
  // Focus leaving for the page lets the list follow new rows again.
  Object.defineProperty(m.list, "scrollHeight", { configurable: true, value: 99999 });
  Object.defineProperty(m.list, "clientHeight", { configurable: true, value: 600 });
  await m.scrollTo(99999 - 600);
  await act(async () => document.activeElement.blur());
  await settle();
  await m.send(event(3000, "builder-ada", "shop.bed.planted", "fern-3000"));
  assert.equal(m.list.scrollTop, 99999);
  m.done();
});

test("Home, End and the arrows move over the whole windowed list, scrolling the row they reach into the window", async () => {
  const m = await many(3000);
  toggleOf(m.box, "fern-0").focus();
  await keyOn(document.activeElement, "End");
  assert.match(document.activeElement.getAttribute("aria-label"), /fern-2999$/);
  assert.ok(subjects(m.box).includes("fern-2998"));
  assert.ok(m.list.scrollTop > 28 * 2900);
  await keyOn(document.activeElement, "ArrowUp");
  assert.match(document.activeElement.getAttribute("aria-label"), /fern-2998$/);
  await keyOn(document.activeElement, "Home");
  assert.match(document.activeElement.getAttribute("aria-label"), /fern-0$/);
  assert.equal(m.list.scrollTop, 0);
  assert.ok(subjects(m.box).includes("fern-1") && !subjects(m.box).includes("fern-2998"));
  await keyOn(document.activeElement, "ArrowUp");
  assert.match(document.activeElement.getAttribute("aria-label"), /fern-0$/);
  m.done();
});

// later stands in for a history endpoint that answers when the test says: each ask waits for answer(i, body), and keeps its url and signal.
function later() {
  const asked = [];
  return {
    asked,
    query: (i) => Object.fromEntries(new URL(asked[i].url, "http://localhost").searchParams),
    fetchPage: (url, init) => new Promise((resolve) => asked.push({ url, signal: init && init.signal, resolve })),
    answer: (i, body, status = 200) => act(async () => { asked[i].resolve({ ok: status < 300, status, json: async () => body }); }),
  };
}

test("live rows let go past keep while the first page is in flight stay between it and the live rows", async () => {
  const s = streams();
  const p = later();
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, keep: 2 });
  for (const n of [3, 4]) await s.send(E, event(n, "builder-ada", "shop.bed.planted", "fern-" + n));
  await click(button(m.box, "Load older"));
  assert.deepEqual(p.query(0), { before: "run-3" });
  // fern-3 and fern-4 are let go before the page answers: newer than run-3's page, they are kept.
  for (const n of [5, 6, 7]) await s.send(E, event(n, "builder-ada", "shop.bed.planted", "fern-" + n));
  await p.answer(0, { items: [event(2, "builder-ada", "shop.bed.planted", "fern-2")], next: "run-2" });
  assert.deepEqual(subjects(m.box), ["fern-2", "fern-3", "fern-4", "fern-5", "fern-6", "fern-7"]);
  m.done();
});

test("two scrolls to the top before the console draws ask one page once", async () => {
  const s = streams();
  const p = later();
  const m = await mount({ open: s.open, fetchPage: p.fetchPage });
  await s.send(E, event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  const list = m.box.querySelector("[role=log]");
  await act(async () => { list.dispatchEvent(new window.Event("scroll")); list.dispatchEvent(new window.Event("scroll")); });
  assert.equal(p.asked.length, 1);
  await p.answer(0, { items: [event(1, "builder-ada", "shop.bed.planted", "fern-1")], next: "run-1" });
  // As the answer comes, the next scroll to the top asks the next page, before the last one's next.
  Object.defineProperty(list, "scrollTop", { configurable: true, writable: true, value: 0 });
  await act(async () => { list.dispatchEvent(new window.Event("scroll")); list.dispatchEvent(new window.Event("scroll")); });
  assert.equal(p.asked.length, 2);
  assert.deepEqual(p.query(1), { before: "run-1" });
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2"]);
  m.done();
});

test("on Logs no page is asked before the feed is live, and a record both read back and replayed shows once", async () => {
  const s = streams();
  const p = later();
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, tab: "logs" });
  const messages = () => rows(m.box).map((r) => /Message (.*)$/.exec(r)[1]);
  await click(button(m.box, "Load older"));
  assert.equal(p.asked.length, 0);
  await act(async () => s.opened[L].onopen());
  assert.equal(p.asked.length, 1);
  assert.deepEqual(p.query(0), {});
  // The page answers before the replay is in; the replay then sends one of its records again, with its place.
  await p.answer(0, { items: [record(2, "INFO", 9, "watered"), record(1, "INFO", 9, "planted")], next: "0:100" });
  await s.send(L, record(2, "INFO", 9, "watered"), "0:200");
  await s.send(L, record(3, "INFO", 9, "picked"), "0:300");
  assert.deepEqual(messages(), ["planted", "watered", "picked"]);
  // The next page is chained from the last one's place, so all it holds is older: a record with the same time and message is another record, and shows too.
  await click(button(m.box, "Load older"));
  assert.deepEqual(p.query(1), { before: "0:100" });
  await p.answer(1, { items: [record(1, "INFO", 9, "planted"), record(0, "INFO", 9, "dug")] });
  assert.deepEqual(messages(), ["dug", "planted", "planted", "watered", "picked"]);
  m.done();
});

test("on Logs the first page is before the oldest live place", async () => {
  const s = streams();
  const p = later();
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, tab: "logs" });
  await s.send(L, record(5, "INFO", 9, "watered"), "0:500");
  await s.send(L, record(6, "INFO", 9, "picked"), "0:600");
  await click(button(m.box, "Load older"));
  assert.deepEqual(p.query(0), { before: "0:500" });
  m.done();
});

test("the history page keeps the stream's filters it also takes, merged with the filters chosen", async (t) => {
  const tick = fake(t);
  const s = streams();
  const p = later();
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, tab: "logs", logsUrl: "/api/logs?level=info&text=soil&replay=50", eventsUrl: "/api/events?replay=200&type=shop.bed.planted" });
  await s.send("/api/logs?level=info&text=soil&replay=50", record(5, "INFO", 9, "soil watered"), "0:500");
  await click(button(m.box, "Load older"));
  assert.equal(p.asked[0].url.split("?")[0], "/api/logs/history");
  assert.deepEqual(p.query(0), { level: "info", text: "soil", before: "0:500" });
  await choose(m.box.querySelector("select"), "warn");
  await tick(350);
  assert.deepEqual(p.query(1), { level: "warn", text: "soil", before: "0:500" });
  await click(m.box.querySelectorAll("[role=tab]")[0]);
  await s.send("/api/events?replay=200&type=shop.bed.planted", event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  await click(button(m.box, "Load older"));
  assert.equal(p.asked[2].url, "/api/events/history?type=shop.bed.planted&before=run-2");
  m.done();
});

test("a page in flight is stopped on a filter change and on unmount, and its late answer adds nothing", async (t) => {
  const tick = fake(t);
  const s = streams();
  const p = later();
  const m = await mount({ open: s.open, fetchPage: p.fetchPage });
  await s.send(E, event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  await click(button(m.box, "Load older"));
  await choose(m.box.querySelectorAll("select")[0], "builder-ada");
  assert.equal(p.asked[0].signal.aborted, true);
  // The stale answer comes after all: none of its rows show.
  await p.answer(0, { items: [event(1, "builder-ada", "shop.bed.planted", "fern-1")], next: "run-1" });
  assert.deepEqual(subjects(m.box), ["fern-2"]);
  await tick(350);
  assert.equal(p.asked.length, 2);
  assert.equal(p.asked[1].signal.aborted, false);
  m.done();
  assert.equal(p.asked[1].signal.aborted, true);
});

test("a new history url forgets the last one's 404", async () => {
  const s = streams();
  const p = pages({ status: 404, body: {} }, { body: { items: [event(1, "builder-ada", "shop.bed.planted", "fern-1")] } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage });
  await s.send(E, event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  await click(button(m.box, "Load older"));
  await settle();
  assert.equal(button(m.box, "Load older"), undefined);
  await m.draw({ open: s.open, fetchPage: p.fetchPage, eventsHistoryUrl: "/api/v2/events/history" });
  await click(button(m.box, "Load older"));
  await settle();
  assert.equal(p.asked[1], "/api/v2/events/history?before=run-2");
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2"]);
  m.done();
});

test("a divider, Older, from disk, sits between the rows read back and the live rows", async () => {
  const s = streams();
  const p = pages({ body: { items: [event(2, "builder-ada", "shop.bed.planted", "fern-2"), event(1, "builder-ada", "shop.bed.planted", "fern-1")], next: "run-1" } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage });
  await s.send(E, event(3, "builder-ada", "shop.bed.planted", "fern-3"));
  assert.equal(m.box.querySelector(".ui-console-divider"), null);
  await click(button(m.box, "Load older"));
  await settle();
  const dividers = [...m.box.querySelectorAll(".ui-console-divider")];
  assert.equal(dividers.length, 1);
  assert.equal(dividers[0].textContent, "Older, from disk");
  assert.match(dividers[0].closest(".ui-console-row").textContent, /fern-2/);
  m.done();
});

test("rows put above keep the view where it was, by their height", async () => {
  const s = streams();
  const p = pages({ body: { items: [event(2, "builder-ada", "shop.bed.planted", "fern-2"), event(1, "builder-ada", "shop.bed.planted", "fern-1")], next: "run-1" } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage });
  await s.send(E, event(3, "builder-ada", "shop.bed.planted", "fern-3"));
  const list = m.box.querySelector("[role=log]");
  Object.defineProperty(list, "scrollTop", { configurable: true, writable: true, value: 10 });
  await click(button(m.box, "Load older"));
  await settle();
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2", "fern-3"]);
  // Two rows above, each 28px as jsdom measures none: fern-3 stays where it was in the view.
  assert.equal(list.scrollTop, 10 + 2 * 28);
  m.done();
});

// fern is event n of the history tests; ferns(from, to) are those from n down to to, newest first, as a history page gives them.
const fern = (n) => event(n, "builder-ada", "shop.bed.planted", "fern-" + n);
const ferns = (from, to) => Array.from({ length: from - to + 1 }, (_, i) => fern(from - i));
const keysOf = (box) => [...box.querySelectorAll(".ui-console-row")].map((r) => r.dataset.row);

test("paused after Load older, rows let go past keep show once, each with its own key", async () => {
  const s = streams();
  const p = pages({ body: { items: [fern(1)], next: "run-1" } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, keep: 2 });
  for (const n of [2, 3]) await s.send(E, fern(n));
  await click(button(m.box, "Load older"));
  await settle();
  await click(button(m.box, "Pause"));
  // Four more let fern-2 and fern-3 go while the pause still holds them: each shows once.
  for (const n of [4, 5, 6, 7]) await s.send(E, fern(n));
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2", "fern-3"]);
  assert.equal(new Set(keysOf(m.box)).size, keysOf(m.box).length);
  await click(button(m.box, "Continue"));
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2", "fern-3", "fern-4", "fern-5", "fern-6", "fern-7"]);
  assert.equal(new Set(keysOf(m.box)).size, keysOf(m.box).length);
  m.done();
});

test("on Logs two records with the same time and message are both kept, read back before an anchor and let go past keep", async () => {
  const s = streams();
  const p = later();
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, tab: "logs", keep: 2 });
  const messages = () => rows(m.box).map((r) => /Message (.*)$/.exec(r)[1]);
  await act(async () => s.opened[L].onopen());
  await s.send(L, record(5, "INFO", 9, "watered"), "0:500");
  await click(button(m.box, "Load older"));
  assert.deepEqual(p.query(0), { before: "0:500" });
  // Read before 0:500, the page is all older: its record like the live one, and its two alike, are other records.
  await p.answer(0, { items: [record(5, "INFO", 9, "watered"), record(4, "INFO", 9, "dug"), record(4, "INFO", 9, "dug")], next: "0:100" });
  assert.deepEqual(messages(), ["dug", "dug", "watered", "watered"]);
  // Two records alike, at their own places, both let go past keep, both stay.
  await s.send(L, record(6, "INFO", 9, "picked"), "0:600");
  await s.send(L, record(6, "INFO", 9, "picked"), "0:700");
  await s.send(L, record(7, "INFO", 9, "sold"), "0:800");
  await s.send(L, record(8, "INFO", 9, "closed"), "0:900");
  assert.deepEqual(messages(), ["dug", "dug", "watered", "watered", "picked", "picked", "sold", "closed"]);
  m.done();
});

test("on Logs a page read with no anchor leaves out one record for each alike the stream replays, also once it is let go", async () => {
  const s = streams();
  const p = later();
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, tab: "logs", keep: 2 });
  const messages = () => rows(m.box).map((r) => /Message (.*)$/.exec(r)[1]);
  await act(async () => s.opened[L].onopen());
  await click(button(m.box, "Load older"));
  assert.deepEqual(p.query(0), {});
  await p.answer(0, { items: [record(2, "INFO", 9, "watered"), record(2, "INFO", 9, "watered"), record(1, "INFO", 9, "planted")], next: "0:100" });
  // The replay sends one of the two: one copy is left out, not both.
  await s.send(L, record(2, "INFO", 9, "watered"), "0:200");
  assert.deepEqual(messages(), ["planted", "watered", "watered"]);
  await s.send(L, record(3, "INFO", 9, "picked"), "0:300");
  await s.send(L, record(4, "INFO", 9, "sold"), "0:400");
  assert.deepEqual(messages(), ["planted", "watered", "watered", "picked", "sold"]);
  m.done();
});

test("on Logs, Load older before the stream is live says it waits and, pressed again, reads the newest page; a closed stream reads it at once", async () => {
  const s = streams();
  const p = later();
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, tab: "logs" });
  await click(button(m.box, "Load older"));
  assert.equal(p.asked.length, 0);
  assert.match(m.box.querySelector(".ui-console-history").textContent, /Older logs are read once the stream is live/);
  assert.equal(button(m.box, "Load older").disabled, false);
  await click(button(m.box, "Load older"));
  assert.equal(p.asked.length, 1);
  assert.deepEqual(p.query(0), {});
  m.done();
  const s2 = streams();
  const p2 = later();
  const m2 = await mount({ open: s2.open, fetchPage: p2.fetchPage, tab: "logs" });
  await act(async () => { s2.opened[L].readyState = 2; s2.opened[L].onerror(); });
  await click(button(m2.box, "Load older"));
  assert.equal(p2.asked.length, 1);
  assert.deepEqual(p2.query(0), {});
  await p2.answer(0, { items: [record(1, "INFO", 9, "planted")] });
  assert.equal(rows(m2.box).length, 1);
  m2.done();
});

test("focus the reader moves to the page stays there as rows arrive", async (t) => {
  const tick = fake(t);
  const s = streams();
  const m = await mount({ open: s.open });
  for (const n of [1, 2]) await s.send(E, fern(n));
  const toggle = m.box.querySelector(".ui-console-toggle");
  await act(async () => toggle.focus());
  // A row arrives in the same tick as focus leaves, before the blur's check runs.
  await act(async () => { toggle.blur(); s.opened[E].onmessage({ data: JSON.stringify(fern(3)), lastEventId: "run-3" }); });
  assert.equal(document.activeElement, document.body);
  await tick(0);
  m.done();
});

test("an app-given history url drops its # part too", async () => {
  const s = streams();
  const p = pages();
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, eventsHistoryUrl: "/api/v2/events/history?type=shop.bed.planted#top" });
  await s.send(E, fern(2));
  await click(button(m.box, "Load older"));
  await settle();
  assert.equal(p.asked[0], "/api/v2/events/history?type=shop.bed.planted&before=run-2");
  m.done();
});

test("an opened row that a resize makes taller draws the window again at once", async () => {
  const m = await many(100);
  const drawn = () => m.box.querySelectorAll(".ui-console-row").length;
  await click(toggleOf(m.box, "fern-0"));
  assert.ok(drawn() > 10, String(drawn()));
  // Its text rewraps 2000px tall: the rows below it are out of the window, so only it is drawn.
  Object.defineProperty(toggleOf(m.box, "fern-0").closest(".ui-console-row"), "offsetHeight", { configurable: true, value: 2000 });
  await act(async () => watched.forEach((cb) => cb([])));
  assert.equal(drawn(), 1);
  m.done();
});

test("a tab holds at most 5000 rows: near the bottom the oldest are let go, and Load older reads them again", async () => {
  const p = pages({ body: { items: ferns(-1, -10), next: "run--10" } });
  const m = await many(1000, { keep: 1000, fetchPage: p.fetchPage });
  await click(button(m.box, "Load older"));
  await settle();
  assert.equal(p.asked[0], "/api/events/history?before=run-0");
  Object.defineProperty(m.list, "clientHeight", { configurable: true, value: 560 });
  await m.scrollTo(28 * 100000);
  await m.sendAll(Array.from({ length: 5200 }, (_, i) => fern(1000 + i)));
  // 1000 live and 4000 read back: the page and fern-0 to fern-1199 were let go.
  assert.match(await status(m.box), /^5000 events/);
  await click(button(m.box, "Load older"));
  await settle();
  assert.equal(p.asked[1], "/api/events/history?before=run-1200");
  m.done();
});

test("near the top the newest rows read back are let go, leaving a gap that Read them again reads before the live rows until it meets the rows above", async () => {
  const p = later();
  const m = await many(1000, { keep: 1000, fetchPage: p.fetchPage });
  await click(button(m.box, "Load older"));
  await p.answer(0, { items: ferns(-1, -10), next: "run--10" });
  await m.sendAll(Array.from({ length: 5200 }, (_, i) => fern(1000 + i)));
  // The view at the top: fern-3990 to fern-5199 are let go.
  assert.match(m.box.querySelector(".ui-console-history").textContent, /Newer events were let go to save memory/);
  assert.match(await status(m.box), /^5000 events/);
  await click(button(m.box, "Read them again"));
  assert.deepEqual(p.query(1), { before: "run-5200" });
  await p.answer(1, { items: ferns(5199, 4600), next: "run-4600" });
  await click(button(m.box, "Read them again"));
  assert.deepEqual(p.query(2), { before: "run-4600" });
  await p.answer(2, { items: ferns(4599, 3985), next: "run-3985" });
  // The gap is closed; what is held stays at 5000, the oldest let go now, read again by Load older.
  assert.equal(button(m.box, "Read them again"), undefined);
  assert.match(await status(m.box), /^5000 events/);
  await click(button(m.box, "Load older"));
  assert.deepEqual(p.query(3), { before: "run-1200" });
  m.done();
});

test("after a failure rows let go are not kept: they leave a gap, read again before the live rows", async () => {
  const s = streams();
  const p = pages({ body: { items: [fern(1)], next: "run-1" } }, { status: 500, body: {} }, { body: { items: ferns(3, 1), next: "run-1" } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, keep: 2 });
  for (const n of [2, 3]) await s.send(E, fern(n));
  await click(button(m.box, "Load older"));
  await settle();
  await click(button(m.box, "Load older"));
  await settle();
  assert.match(m.box.querySelector(".ui-console-history").textContent, /could not be read/);
  for (const n of [4, 5]) await s.send(E, fern(n));
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-4", "fern-5"]);
  assert.match(m.box.querySelector(".ui-console-divider[data-gap]").textContent, /Newer events were let go here/);
  await click(button(m.box, "Read them again"));
  await settle();
  assert.deepEqual(p.query(2), { before: "run-4" });
  assert.deepEqual(subjects(m.box), ["fern-1", "fern-2", "fern-3", "fern-4", "fern-5"]);
  assert.equal(button(m.box, "Read them again"), undefined);
  m.done();
});

test("on Logs, paused past keep, Load older and a filter change read before the oldest row the pause holds, and no row shows twice", async (t) => {
  const tick = fake(t);
  const s = streams();
  const p = later();
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, tab: "logs", keep: 2 });
  const messages = () => rows(m.box).map((r) => /Message (.*)$/.exec(r)[1]);
  await act(async () => s.opened[L].onopen());
  await s.send(L, record(1, "INFO", 9, "planted"), "0:100");
  await s.send(L, record(2, "WARN", 13, "watered"), "0:200");
  await click(button(m.box, "Pause"));
  for (const [n, word] of [[3, "picked"], [4, "sold"], [5, "closed"], [6, "swept"]]) await s.send(L, record(n, "WARN", 13, word), `0:${n}00`);
  await click(button(m.box, "Load older"));
  assert.deepEqual(p.query(0), { before: "0:100" });
  await p.answer(0, { items: [record(0, "WARN", 13, "dug")] });
  assert.deepEqual(messages(), ["dug", "planted", "watered"]);
  // A filter change reads its first page before the same row.
  await choose(m.box.querySelector("select"), "warn");
  await tick(350);
  assert.deepEqual(p.query(1), { level: "warn", before: "0:100" });
  await p.answer(1, { items: [record(0, "WARN", 13, "dug")] });
  assert.deepEqual(messages(), ["dug", "watered"]);
  // Continued, the rows the pause held stay once; those let go after it are a gap, read again before the live rows.
  await click(button(m.box, "Continue"));
  assert.deepEqual(messages(), ["dug", "watered", "closed", "swept"]);
  await click(button(m.box, "Read them again"));
  assert.deepEqual(p.query(2), { level: "warn", before: "0:500" });
  await p.answer(2, { items: [record(4, "WARN", 13, "sold"), record(3, "WARN", 13, "picked"), record(2, "WARN", 13, "watered"), record(0, "WARN", 13, "dug")] });
  assert.deepEqual(messages(), ["dug", "watered", "picked", "sold", "closed", "swept"]);
  assert.equal(new Set(keysOf(m.box)).size, keysOf(m.box).length);
  m.done();
});

test("a gap meets the rows above as a multiset: a record let go alike the newest above is read again", async () => {
  const s = streams();
  const p = later();
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, tab: "logs", keep: 2 });
  const messages = () => rows(m.box).map((r) => /Message (.*)$/.exec(r)[1]);
  await act(async () => s.opened[L].onopen());
  await s.send(L, record(1, "INFO", 9, "watered"), "0:100");
  await click(button(m.box, "Pause"));
  // A second record alike the first, at its own place, is let go after the pause: a gap.
  await s.send(L, record(1, "INFO", 9, "watered"), "0:200");
  await s.send(L, record(3, "INFO", 9, "picked"), "0:300");
  await s.send(L, record(4, "INFO", 9, "sold"), "0:400");
  await click(button(m.box, "Load older"));
  assert.deepEqual(p.query(0), { before: "0:100" });
  await p.answer(0, { items: [] });
  await click(button(m.box, "Continue"));
  assert.deepEqual(messages(), ["watered", "picked", "sold"]);
  await click(button(m.box, "Read them again"));
  assert.deepEqual(p.query(1), { before: "0:300" });
  await p.answer(1, { items: [record(1, "INFO", 9, "watered"), record(1, "INFO", 9, "watered")], next: "0:050" });
  assert.deepEqual(messages(), ["watered", "watered", "picked", "sold"]);
  assert.equal(button(m.box, "Read them again"), undefined);
  m.done();
});

test("a search the server cannot run offers no Read them again for rows let go: the line says why", async () => {
  const s = streams();
  const p = pages({ body: { items: [fern(1)], next: "run-1" } }, { status: 400, body: { reason: "bad_history_query", detail: "text is too long" } });
  const m = await mount({ open: s.open, fetchPage: p.fetchPage, keep: 2 });
  for (const n of [2, 3]) await s.send(E, fern(n));
  await click(button(m.box, "Load older"));
  await settle();
  await click(button(m.box, "Load older"));
  await settle();
  for (const n of [4, 5]) await s.send(E, fern(n));
  const line = m.box.querySelector(".ui-console-history").textContent;
  assert.match(line, /The server cannot search with these filters: text is too long/);
  assert.match(line, /Newer events were let go to save memory/);
  assert.equal(button(m.box, "Read them again"), undefined);
  m.done();
});
