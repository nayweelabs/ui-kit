// Tests Toasts, NotificationCenter and Notice's buttons in a browser-like DOM (jsdom), fed by invented notice.shown events: one stack per place, a toast's time and its hold, and the center's one list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.HTMLElement = dom.window.HTMLElement;
const { createElement: h, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Notice, NotificationCenter, Toasts } = await import("./index.js");

// shown is a notice.shown event as mankit/v5 sends it, with only what a test needs.
const shown = (id, data, time = "2026-12-18T09:14:05Z") => ({ specversion: "1.0", id, source: "/shop/default", type: "shop.notice.shown", subject: "notice", time, datacontenttype: "application/json", traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", data });

async function mount(part, props) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  const draw = (p) => act(async () => root.render(h(part, p)));
  await draw(props);
  return { box, draw, done: () => { act(() => root.unmount()); box.remove(); } };
}

test("Toasts draws one stack per place word, each in the order given, and leaves the questions to Confirm", async () => {
  const events = [
    shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "toast", place: "bottom-right", time: "10s" }),
    shown("e2", { text: "Card Login page is blocked", meaning: "warning", kind: "standard", place: "top-right" }),
    shown("e3", { text: "Saved the board", meaning: "info", kind: "toast", place: "bottom-right", time: "5s" }),
    shown("e4", { text: "Archive the 4 cards?", meaning: "question", kind: "question", place: "center", question: { id: "q1" } }),
  ];
  const t = await mount(Toasts, { events });
  const stack = (place) => t.box.querySelector(`.ui-toasts[data-place="${place}"]`);
  assert.deepEqual([...stack("bottom-right").querySelectorAll(".ui-box-title")].map((b) => b.textContent), ["Success Arranged 6 boxes", "Info Saved the board"]);
  assert.equal(t.box.textContent.includes("Archive"), false, "a question is the Confirm dialog's");
  assert.equal(stack("top-right").querySelector(".ui-notice").dataset.meaning, "warning");
  assert.equal(stack("center").children.length, 0);
  t.done();
});

test("a toast leaves after its time, a standard stays until its Close is pressed", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const left = [];
  const events = [
    shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "toast", place: "bottom-right", time: "1m1.5s" }),
    shown("e2", { text: "Card Login page is blocked", meaning: "warning", kind: "standard", place: "bottom-right" }),
  ];
  const t = await mount(Toasts, { events, onLeave: (e) => left.push(e.id) });
  await act(async () => c.mock.timers.tick(61499));
  assert.deepEqual(left, [], "not before its time");
  await act(async () => c.mock.timers.tick(1));
  assert.deepEqual(left, ["e1"], "the toast leaves at 1m1.5s");
  await act(async () => c.mock.timers.tick(3600 * 1000));
  assert.deepEqual(left, ["e1"], "the standard stays");
  await act(async () => t.box.querySelectorAll(".ui-notice-close")[1].click());
  assert.deepEqual(left, ["e1", "e2"]);
  t.done();
});

test("a toast taken away before its time does not leave again", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const left = [];
  const e1 = shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "toast", place: "top-center", time: "10s" });
  const t = await mount(Toasts, { events: [e1], onLeave: (e) => left.push(e.id) });
  await t.draw({ events: [], onLeave: (e) => left.push(e.id) });
  await act(async () => c.mock.timers.tick(10000));
  assert.deepEqual(left, []);
  assert.equal(t.box.querySelector(".ui-toast"), null);
  t.done();
});

test("NotificationCenter is one list in the order given, newest first, with no tabs, and Technical details per message", async () => {
  const events = [
    shown("e2", { text: "Could not save the board", meaning: "error", details: { detail: "column Review has no name" }, kind: "standard", place: "bottom-right" }, "2026-12-18T09:15:00Z"),
    shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "toast", place: "bottom-right", time: "10s" }),
  ];
  const t = await mount(NotificationCenter, { events });
  assert.equal(t.box.querySelectorAll(".ui-notify-list").length, 1);
  assert.equal(t.box.querySelector("[role=tablist], .ui-tab"), null, "no tabs");
  assert.deepEqual([...t.box.querySelectorAll(".ui-notify-list > li .ui-box-title")].map((b) => b.textContent), ["Error Could not save the board", "Success Arranged 6 boxes"]);
  assert.equal(t.box.querySelector(".ui-notify-list > li details summary").textContent, "Technical details");
  assert.equal(t.box.querySelector(".ui-notify-list > li details").open, false, "closed until opened");
  assert.equal(t.box.querySelector(".ui-count").dataset.tone, "bad", "an error makes the count bad");
  assert.equal(t.box.querySelector(".ui-count").textContent, "2");
  t.done();
});

test("NotificationCenter with no messages says so", async () => {
  const t = await mount(NotificationCenter, { events: [] });
  assert.equal(t.box.querySelector(".ui-empty-title").textContent, "No messages yet.");
  assert.equal(t.box.querySelector(".ui-count"), null);
  t.done();
});

test("every place's stack is in the page from the start, empty and polite, so a toast is heard as it arrives", async () => {
  const t = await mount(Toasts, { events: [] });
  const stacks = [...t.box.querySelectorAll(".ui-toasts")];
  assert.deepEqual(stacks.map((s) => s.dataset.place), ["center", "top-center", "top-right", "bottom-right", "bottom-left"]);
  assert.ok(stacks.every((s) => s.getAttribute("aria-live") === "polite" && s.children.length === 0));
  assert.equal(stacks[3].getAttribute("aria-label"), "Messages, bottom right");
  await t.draw({ events: [shown("e1", { text: "Could not save the board", meaning: "error", kind: "standard", place: "bottom-right" }), shown("e2", { text: "Saved", meaning: "success", kind: "standard", place: "bottom-right" })] });
  assert.equal(stacks[3].children.length, 2, "the toasts go into the stack already there");
  assert.deepEqual([...stacks[3].querySelectorAll(".ui-notice")].map((n) => n.getAttribute("role")), ["alert", null], "an error is an alert; the rest the polite stack tells");
  t.done();
});

test("a place word the kit does not know is drawn at bottom-right, the default place", async () => {
  const t = await mount(Toasts, { events: [shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "standard", place: "left-middle" })] });
  assert.equal(t.box.querySelector('[data-place="left-middle"]'), null);
  assert.equal(t.box.querySelector('.ui-toasts[data-place="bottom-right"] .ui-box-title').textContent, "Success Arranged 6 boxes");
  t.done();
});

test("the timer calls the onLeave of the latest render, not the first one's", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const first = [], latest = [];
  const events = [shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "toast", place: "bottom-right", time: "10s" })];
  const t = await mount(Toasts, { events, onLeave: (e) => first.push(e.id) });
  await act(async () => c.mock.timers.tick(5000));
  await t.draw({ events, onLeave: (e) => latest.push(e.id) });
  await act(async () => c.mock.timers.tick(5000));
  assert.deepEqual([first, latest], [[], ["e1"]]);
  t.done();
});

test("a toast's time holds while the pointer is on it or focus is in it, and starts again when both leave", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const left = [];
  const events = [shown("e1", { text: "Could not save the board", meaning: "error", details: { detail: "column Review has no name" }, kind: "toast", place: "bottom-right", time: "10s" })];
  const t = await mount(Toasts, { events, onLeave: (e) => left.push(e.id) });
  const toast = t.box.querySelector(".ui-toast");
  const pointer = (type) => act(async () => toast.dispatchEvent(new window.MouseEvent(type, { bubbles: true, relatedTarget: document.body })));
  await pointer("mouseover");
  await act(async () => c.mock.timers.tick(60000));
  assert.deepEqual(left, [], "held while the pointer is on it");
  await pointer("mouseout");
  const copy = [...toast.querySelectorAll("button")].find((b) => b.textContent === "Copy");
  await act(async () => copy.focus());
  await act(async () => c.mock.timers.tick(60000));
  assert.deepEqual(left, [], "held while focus is in it");
  await act(async () => copy.blur());
  await act(async () => c.mock.timers.tick(9999));
  assert.deepEqual(left, [], "the time starts again in full");
  await act(async () => c.mock.timers.tick(1));
  assert.deepEqual(left, ["e1"]);
  t.done();
});

test("a toast with an action stays at least 20 s, or its own longer time; one with no action keeps its own", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const left = [];
  const events = [
    shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "toast", place: "bottom-right", time: "5s" }),
    shown("e2", { text: "Moved 2 cards", meaning: "success", kind: "toast", place: "bottom-right", time: "30s" }),
    shown("e3", { text: "Saved", meaning: "success", kind: "toast", place: "bottom-right", time: "5s" }, "2026-12-18T09:14:06Z"),
    shown("e4", { text: "Copied", meaning: "success", kind: "toast", place: "bottom-right" }, "2026-12-18T09:14:07Z"),
  ];
  events[0].traceparent = "00-11111111111111111111111111111111-00f067aa0ba902b7-01";
  events[1].traceparent = "00-22222222222222222222222222222222-00f067aa0ba902b7-01";
  events[3].traceparent = "00-33333333333333333333333333333333-00f067aa0ba902b7-01";
  const actions = { "11111111111111111111111111111111": [{ label: "Undo" }], "22222222222222222222222222222222": [{ label: "Undo" }], "33333333333333333333333333333333": [{ label: "Undo" }] };
  const t = await mount(Toasts, { events, actions, onLeave: (e) => left.push(e.id) });
  await act(async () => c.mock.timers.tick(5000));
  assert.deepEqual(left, ["e3"], "the toast with no action leaves at its own 5 s, the others stay");
  await act(async () => c.mock.timers.tick(14999));
  assert.deepEqual(left, ["e3"], "a 5 s toast with an action is still there just before 20 s");
  await act(async () => c.mock.timers.tick(1));
  assert.deepEqual(left, ["e3", "e1"], "it leaves at 20 s");
  await act(async () => c.mock.timers.tick(9999));
  assert.deepEqual(left, ["e3", "e1"], "a 30 s toast with an action keeps its own time");
  await act(async () => c.mock.timers.tick(1));
  assert.deepEqual(left, ["e3", "e1", "e2"]);
  await act(async () => c.mock.timers.tick(600000));
  assert.deepEqual(left, ["e3", "e1", "e2"], "a toast with an action and no time never leaves on its own");
  t.done();
});

test("NotificationCenter's messages were told already, so none of them is a live region", async () => {
  const events = [
    shown("e2", { text: "Could not save the board", meaning: "error", kind: "standard", place: "bottom-right" }),
    shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "toast", place: "bottom-right", time: "10s" }),
  ];
  const t = await mount(NotificationCenter, { events });
  assert.equal(t.box.querySelectorAll("[role=alert], [role=status], [aria-live]").length, 0);
  t.done();
});

test("a notice's Close calls onClose, and Copy copies the Technical details as lines", async () => {
  const closed = [], copied = [];
  // The page's clipboard, as the Copy button calls it; Node's own navigator is the global one.
  Object.defineProperty(globalThis.navigator, "clipboard", { value: { writeText: (x) => copied.push(x) }, configurable: true });
  const t = await mount(Notice, { meaning: "error", title: "Could not save", details: { detail: "column Review has no name" }, traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", onClose: () => closed.push(1) });
  await act(async () => t.box.querySelector(".ui-notice-close").click());
  await act(async () => [...t.box.querySelectorAll("button")].find((b) => b.textContent === "Copy").click());
  assert.deepEqual(closed, [1]);
  assert.deepEqual(copied, ["Detail: column Review has no name\nTrace id: 4bf92f3577b34da6a3ce929d0e0e4736"], "the Trace id is the trace id, not the whole traceparent");
  assert.equal(t.box.querySelector("details").open, false, "Technical details stay closed until opened");
  t.done();
});

test("Toasts draws the actions given for a toast's trace id; a click runs the action, then the toast leaves", async () => {
  const left = [], ran = [];
  const events = [shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "toast", place: "bottom-right", time: "10s" })];
  const t = await mount(Toasts, { events, onLeave: (e) => left.push(e.id), actions: { "4bf92f3577b34da6a3ce929d0e0e4736": [{ label: "Undo", onClick: () => ran.push("undo") }] } });
  const acts = [...t.box.querySelectorAll(".ui-toast .ui-notice-acts button")];
  assert.deepEqual(acts.map((b) => b.textContent), ["Undo"]);
  await act(async () => acts[0].click());
  assert.deepEqual([ran, left], [["undo"], ["e1"]]);
  await t.draw({ events, actions: { "0af7651916cd43dd8448eb211c80319c": [{ label: "Undo" }] } });
  assert.equal(t.box.querySelector(".ui-notice-acts"), null, "actions of another trace are not drawn");
  t.done();
});

test("an action whose onClick throws still makes its toast leave", async () => {
  const left = [], thrown = [];
  const events = [shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "toast", place: "bottom-right", time: "10s" })];
  const t = await mount(Toasts, { events, onLeave: (e) => left.push(e.id), actions: { "4bf92f3577b34da6a3ce929d0e0e4736": [{ label: "Undo", onClick: () => { throw new Error("undo failed"); } }] } });
  const caught = (ev) => { thrown.push(ev.error && ev.error.message); ev.preventDefault(); };
  window.addEventListener("error", caught);
  try {
    await act(async () => t.box.querySelector(".ui-toast .ui-notice-acts button").click());
  } finally {
    window.removeEventListener("error", caught);
  }
  assert.deepEqual([thrown, left], [["undo failed"], ["e1"]]);
  t.done();
});

test("a toast with an action at the 20 s floor holds while the pointer is on it or focus is in it, and starts its 20 s again in full when both leave", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const left = [];
  const events = [shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "toast", place: "bottom-right", time: "5s" })];
  const t = await mount(Toasts, { events, onLeave: (e) => left.push(e.id), actions: { "4bf92f3577b34da6a3ce929d0e0e4736": [{ label: "Undo" }] } });
  const toast = t.box.querySelector(".ui-toast");
  const pointer = (type) => act(async () => toast.dispatchEvent(new window.MouseEvent(type, { bubbles: true, relatedTarget: document.body })));
  await act(async () => c.mock.timers.tick(15000));
  await pointer("mouseover");
  await act(async () => c.mock.timers.tick(60000));
  assert.deepEqual(left, [], "held while the pointer is on it");
  await pointer("mouseout");
  const undo = toast.querySelector(".ui-notice-acts button");
  await act(async () => undo.focus());
  await act(async () => c.mock.timers.tick(60000));
  assert.deepEqual(left, [], "held while focus is in it");
  await act(async () => undo.blur());
  await act(async () => c.mock.timers.tick(19999));
  assert.deepEqual(left, [], "the 20 s start again in full, not its own 5 s");
  await act(async () => c.mock.timers.tick(1));
  assert.deepEqual(left, ["e1"]);
  t.done();
});

test("actions that arrive after a toast is drawn start its time again in full, also when they leave its length as it was", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const left = [];
  const onLeave = (e) => left.push(e.id);
  const events = [shown("e1", { text: "Moved 2 cards", meaning: "success", kind: "toast", place: "bottom-right", time: "30s" })];
  const t = await mount(Toasts, { events, onLeave });
  await act(async () => c.mock.timers.tick(15000));
  await t.draw({ events, onLeave, actions: { "4bf92f3577b34da6a3ce929d0e0e4736": [{ label: "Undo" }] } });
  await act(async () => c.mock.timers.tick(29999));
  assert.deepEqual(left, [], "its 30 s start again when the action arrives");
  await act(async () => c.mock.timers.tick(1));
  assert.deepEqual(left, ["e1"]);
  t.done();
});

test("after a toast's action closes it, the focus goes back to where it was before it came into the toast, and never stays on a removed node", async () => {
  const before = document.body.appendChild(document.createElement("button"));
  try {
    for (const gone of [false, true]) {
      const events = [shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "toast", place: "bottom-right", time: "10s" })];
      const actions = { "4bf92f3577b34da6a3ce929d0e0e4736": [{ label: "Undo" }] };
      const left = [];
      const t = await mount(Toasts, { events, actions, onLeave: (e) => left.push(e.id) });
      if (!before.isConnected) document.body.appendChild(before);
      before.focus();
      const undo = t.box.querySelector(".ui-toast .ui-notice-acts button");
      await act(async () => undo.focus());
      await act(async () => undo.click());
      assert.deepEqual(left, ["e1"]);
      // A removed node's focus() is a no-op in jsdom, so a spy on it is what shows the toast does not try.
      const tried = [];
      if (gone) { before.remove(); before.focus = () => tried.push(before); }
      await t.draw({ events: [], actions, onLeave: () => {} });
      if (gone) {
        assert.deepEqual(tried, [], "the toast gives no focus to a removed node");
        assert.ok(document.activeElement.isConnected, "the focus is on no removed node");
        delete before.focus;
      } else assert.equal(document.activeElement, before, "the focus is back on the element that had it");
      t.done();
    }
  } finally {
    before.remove();
  }
});

test("a toast keeps where the focus came from when it comes back from outside the page: after an app switch its action still gives the focus back there", async () => {
  const before = document.body.appendChild(document.createElement("button"));
  try {
    const events = [shown("e1", { text: "Arranged 6 boxes", meaning: "success", kind: "toast", place: "bottom-right", time: "10s" })];
    const actions = { "4bf92f3577b34da6a3ce929d0e0e4736": [{ label: "Undo" }] };
    const t = await mount(Toasts, { events, actions, onLeave: () => {} });
    before.focus();
    const undo = t.box.querySelector(".ui-toast .ui-notice-acts button");
    await act(async () => undo.focus());
    // An app switch blurs the action and focuses it again, each with no relatedTarget.
    await act(async () => undo.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true, relatedTarget: null })));
    await act(async () => undo.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true, relatedTarget: null })));
    await act(async () => undo.click());
    await t.draw({ events: [], actions, onLeave: () => {} });
    assert.equal(document.activeElement, before, "the focus is back on the element that had it before the toast");
    t.done();
  } finally {
    before.remove();
  }
});
