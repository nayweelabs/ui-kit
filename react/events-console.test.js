// Tests EventsConsole in a browser-like DOM (jsdom), fed by invented streams: what each tab shows, its filters, Pause and Continue, a stream opened again, and a locked tab.
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.HTMLElement = dom.window.HTMLElement;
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
