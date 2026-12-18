// Tests EventsConsole in a browser-like DOM (jsdom), fed by invented streams: what each tab shows, its filters, Pause and Continue, and a locked tab.
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.HTMLElement = dom.window.HTMLElement;
const { createElement: h, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { EventsConsole, eventRow, logRow } = await import("./index.js");

// streams stands in for the server: open(url) gives a stream the test sends to, by url.
function streams() {
  const open = {};
  return {
    opened: open,
    open: (url) => (open[url] = { url, readyState: 1, onopen: null, onmessage: null, onerror: null, closed: false, close() { this.closed = true; } }),
    send: (url, obj) => act(async () => open[url].onmessage({ data: JSON.stringify(obj) })),
  };
}

async function mount(props) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(h(EventsConsole, props)));
  return { box, done: () => { act(() => root.unmount()); box.remove(); } };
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
const rows = (box) => [...box.querySelectorAll(".ui-console-row summary")].map((s) => s.textContent);
const button = (box, words) => [...box.querySelectorAll("button")].find((b) => b.textContent.startsWith(words));

// Invented events and records, as event/v2 and mankit/v5 log-record give them.
const event = (n, actor, type, subject) => ({ specversion: "1.0", id: `run-${n}`, source: "/shop/garden", type, subject, time: `2026-12-18T09:00:0${n}Z`, datacontenttype: "application/json", data: {}, traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01", actor, actorsource: "env" });
const record = (n, level, number, body) => ({ timestamp: `2026-12-18T09:00:0${n}Z`, severityText: level, severityNumber: number, body, attributes: { actor: "builder-ada" }, resource: { "service.name": "shop", "service.version": "1.4.2" } });

test("the events tab lists each event with its actor and source, type, subject and result, in a log the reader reaches by keyboard", async () => {
  const s = streams();
  const m = await mount({ open: s.open, eventsUrl: "/api/events?replay=5", logsUrl: "/api/logs" });
  assert.deepEqual(Object.keys(s.opened).sort(), ["/api/events?replay=5", "/api/logs"]);
  await s.send("/api/events?replay=5", event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await s.send("/api/events?replay=5", event(2, "builder-bo", "shop.stream.gapped", "stream"));
  const list = m.box.querySelector("[role=log]");
  assert.equal(list.getAttribute("aria-live"), "off");
  assert.equal(list.tabIndex, 0);
  const [first, second] = rows(m.box);
  assert.match(first, /builder-adaenv.*shop\.bed\.planted.*fern-1.*done/);
  assert.match(second, /shop\.stream\.gapped.*missed/);
  assert.equal(m.box.querySelectorAll(".ui-console-row")[1].dataset.tone, "bad");
  assert.match(m.box.querySelector("[role=status]").textContent, /^2 events/);
  m.done();
});

test("the events filters keep one actor, one type and a text", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  await s.send("/api/events?replay=200", event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await s.send("/api/events?replay=200", event(2, "builder-bo", "shop.bed.watered", "moss-2"));
  await s.send("/api/events?replay=200", event(3, "builder-bo", "shop.bed.planted", "moss-3"));
  const [actor, type] = m.box.querySelectorAll("select");
  await choose(actor, "builder-bo");
  assert.equal(rows(m.box).length, 2);
  await choose(type, "shop.bed.planted");
  assert.deepEqual(rows(m.box).map((r) => r.includes("moss-3")), [true]);
  await choose(actor, "");
  await choose(type, "");
  await typeIn(m.box.querySelector("input[type=search]"), "fern");
  assert.equal(rows(m.box).length, 1);
  assert.match(m.box.querySelector("[role=status]").textContent, /^1 of 3 events/);
  m.done();
});

test("pause freezes the list while events keep coming, and continue says how many arrived and shows them", async () => {
  const s = streams();
  const m = await mount({ open: s.open, keep: 2 });
  const url = "/api/events?replay=200";
  await s.send(url, event(1, "builder-ada", "shop.bed.planted", "fern-1"));
  await click(button(m.box, "Pause"));
  await s.send(url, event(2, "builder-ada", "shop.bed.planted", "fern-2"));
  await s.send(url, event(3, "builder-ada", "shop.bed.planted", "fern-3"));
  assert.equal(rows(m.box).length, 1);
  // Two arrived though the console keeps two rows in all, so the count is of arrivals, not of the rows kept.
  assert.equal(button(m.box, "Continue").textContent, "Continue (2 new)");
  assert.match(m.box.querySelector("[role=status]").textContent, /paused, 2 new/);
  await click(button(m.box, "Continue"));
  assert.deepEqual(rows(m.box).map((r) => /fern-(\d)/.exec(r)[1]), ["2", "3"]);
  assert.equal(s.opened[url].closed, false);
  m.done();
  assert.equal(s.opened[url].closed, true);
});

test("the logs tab lists time, level, actor and message, keeps a level and above and a text, and the tabs move by arrow keys", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  const tablist = m.box.querySelector("[role=tablist]");
  await act(async () => tablist.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
  assert.equal(m.box.querySelector("[role=tab][aria-selected=true]").textContent, "Logs");
  assert.equal(document.activeElement, m.box.querySelector("[role=tab][aria-selected=true]"));
  await s.send("/api/logs", record(1, "INFO", 9, "serving on 127.0.0.1:7420"));
  await s.send("/api/logs", record(2, "WARN", 13, "a feature is on but cannot run"));
  await s.send("/api/logs", record(3, "ERROR", 17, "the store cannot be read"));
  assert.match(rows(m.box)[0], /INFO.*builder-ada.*serving on/);
  await choose(m.box.querySelector("select"), "warn");
  assert.equal(rows(m.box).length, 2);
  await typeIn(m.box.querySelector("input[type=search]"), "store");
  assert.equal(rows(m.box).length, 1);
  await act(async () => m.box.querySelector("input[type=search]").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  assert.equal(rows(m.box).length, 2);
  m.done();
});

test("a locked tab opens no stream and says what unlocks it", async () => {
  const s = streams();
  const m = await mount({ open: s.open, locked: { events: true, logs: "Ask your admin for a Pro license." } });
  assert.deepEqual(Object.keys(s.opened), []);
  assert.match(m.box.querySelector(".ui-console-locked").textContent, /Events are locked\. Live events open with an Enterprise license/);
  await click(m.box.querySelectorAll("[role=tab]")[1]);
  assert.match(m.box.querySelector(".ui-console-locked").textContent, /Ask your admin for a Pro license\./);
  m.done();
});

test("a message that is no JSON is left out, and a stream that gives up says so", async () => {
  const s = streams();
  const m = await mount({ open: s.open });
  const url = "/api/events?replay=200";
  await act(async () => s.opened[url].onmessage({ data: "not json" }));
  assert.equal(rows(m.box).length, 0);
  s.opened[url].readyState = 2;
  await act(async () => s.opened[url].onerror());
  assert.match(m.box.querySelector(".ui-console-state").textContent, /stream ended/);
  m.done();
});

test("a row reads the event's result when its data gives one, and a record's actor from its attributes", () => {
  assert.equal(eventRow({ type: "shop.bed.planted", data: { result: "refused" } }).tone, "warn");
  assert.equal(logRow({ timestamp: "t", severityText: "INFO", severityNumber: 9, body: "b", attributes: { actor: "ada" } }).actor, "ada");
});
