// Tests useNotices in a browser-like DOM (jsdom) against a fake notice module: what the page sends to POST /api/notices, what it draws of the events that come back,
// and what it does while the product says its server does not answer. All data is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.HTMLElement = dom.window.HTMLElement;
const { createElement: h, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { NotificationCenter, useNotices } = await import("./index.js");

// server is a fake notice module: it keeps every request it gets and answers 202, or refuses with a problem when refuse is set.
// With answer set, it answers 200 with answer(request) as its JSON, as mankit's module answers the notice.shown it told.
// Each entry of lost is a promise the next request waits on before it is lost on the network (fetch throws, no answer): a request that never got through is not kept.
// Each entry of slow is a promise the next request, kept as it comes, waits on before it is answered.
// A request waiting on lost or slow rejects with an AbortError once its signal aborts, as a real fetch does.
function server() {
  const s = { sent: [], refuse: false, lost: [], slow: [], calls: 0 };
  globalThis.fetch = async (url, init) => {
    s.calls++;
    if (s.lost.length) { await Promise.race([s.lost.shift(), stopped(init.signal)]); throw new TypeError("Failed to fetch"); }
    s.sent.push({ url, method: init.method, traceparent: init.headers.traceparent, body: JSON.parse(init.body) });
    if (s.slow.length) await Promise.race([s.slow.shift(), stopped(init.signal)]);
    if (s.refuse) return { ok: false, status: 400, statusText: "Bad Request", json: async () => ({ errors: [{ type: "refused", detail: "choices: a value is given twice" }] }) };
    if (s.answer) { const req = s.sent[s.sent.length - 1]; return { ok: true, status: 200, json: async () => s.answer(req) }; }
    return { ok: true, status: 202, json: async () => null };
  };
  return s;
}
// stopped rejects with an AbortError once signal aborts, as a pending fetch or body does; with no signal it never settles.
const stopped = (signal) => new Promise((_, reject) => { if (signal) signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true }); });

// told is the event the module sends back for a request: notice.shown for a notice, notice.asked for a question, on the request's trace.
const told = (req, i) => ({ specversion: "1.0", id: "ev" + i, source: "/shop/default", type: req.body.meaning === "question" ? "shop.notice.asked" : "shop.notice.shown", subject: "notice", time: "2026-12-25T09:14:05Z",
  traceparent: req.traceparent, data: req.body.meaning === "question" ? { ...req.body, kind: "question", place: "center" } : { ...req.body, kind: "standard", place: "bottom-right" } });

// mount draws a page that uses useNotices: its toasts, and the bell with the waiting messages first.
async function mount(props, left = []) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  // rendered is asking as the page read it in its last render, so a change with no redraw is not seen.
  const page = { api: null, rendered: undefined };
  function Page(p) {
    const n = useNotices({ name: "board", onLeave: (e) => left.push(e.id), ...p });
    page.api = n;
    page.rendered = n.asking;
    return h("div", null, n.toasts, h(NotificationCenter, { events: n.waiting }));
  }
  const draw = (p) => act(async () => root.render(h(Page, p)));
  await draw(props);
  return { box, draw, page, done: () => { act(() => root.unmount()); box.remove(); } };
}
const titles = (el) => [...el.querySelectorAll(".ui-box-title")].map((b) => b.textContent);
const toasts = (box) => box.querySelector('.ui-toasts[data-place="bottom-right"]');
const bell = (box) => box.querySelector(".ui-notify-center");

test("notify() sends the notice to the module with a traceparent and draws the notice.shown that comes back", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => m.page.api.notify({ text: "Saved the board", meaning: "success", details: { detail: "3 cards written" } }));
  assert.equal(s.sent.length, 1);
  assert.deepEqual({ url: s.sent[0].url, method: s.sent[0].method }, { url: "/api/notices", method: "POST" });
  assert.deepEqual(s.sent[0].body, { text: "Saved the board", meaning: "success", details: { detail: "3 cards written" } });
  assert.match(s.sent[0].traceparent, /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  assert.deepEqual(titles(toasts(m.box)), [], "the page draws only what the module tells");
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual(titles(toasts(m.box)), ["Success Saved the board"]);
  m.done();
});

// buttons is the labels of the action buttons on the toasts.
const buttons = (el) => [...el.querySelectorAll(".ui-notice-acts button")].map((b) => b.textContent);

test("notify() with actions draws them on the toast of the notice.shown on its trace, never sends them, and a click runs the action and closes the toast", async () => {
  const s = server();
  const left = [];
  const m = await mount({ answers: true, events: [] }, left);
  const undone = [];
  await act(async () => m.page.api.notify({ text: "Arranged 6 boxes", meaning: "success" }, { actions: [{ label: "Undo", onClick: () => undone.push("undo") }, { label: "Keep" }] }));
  assert.deepEqual(s.sent[0].body, { text: "Arranged 6 boxes", meaning: "success" }, "the actions are page-side only");
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual(buttons(toasts(m.box)), ["Undo", "Keep"]);
  await act(async () => toasts(m.box).querySelector(".ui-notice-acts button").click());
  assert.deepEqual(undone, ["undo"]);
  assert.deepEqual(left, ["ev1"], "the toast leaves as Close makes it");
  m.done();
});

test("an action with no onClick still closes its toast", async () => {
  const s = server();
  const left = [];
  const m = await mount({ answers: true, events: [] }, left);
  await act(async () => m.page.api.notify({ text: "Arranged 6 boxes", meaning: "success" }, { actions: [{ label: "Keep" }] }));
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  await act(async () => toasts(m.box).querySelector(".ui-notice-acts button").click());
  assert.deepEqual(left, ["ev1"]);
  m.done();
});

test("a notice.shown on a trace with no actions draws as before, with no buttons", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => m.page.api.notify({ text: "Arranged 6 boxes", meaning: "success" }, { actions: [{ label: "Undo" }] }));
  await act(async () => m.page.api.notify({ text: "Saved the board", meaning: "success" }));
  const other = { ...told(s.sent[0], 3), traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01" };
  await m.draw({ answers: true, events: [told(s.sent[1], 2), other] });
  assert.deepEqual(titles(toasts(m.box)), ["Success Saved the board", "Success Arranged 6 boxes"]);
  assert.equal(toasts(m.box).querySelector(".ui-notice-acts"), null);
  m.done();
});

test("a message waiting in the bell keeps its actions until it is sent, and its toast draws them", async () => {
  const s = server();
  const m = await mount({ answers: false, events: [] });
  await act(async () => { m.page.api.notify({ text: "Arranged 6 boxes", meaning: "success" }, { actions: [{ label: "Undo" }] }); });
  assert.deepEqual(titles(bell(m.box)), ["Success Arranged 6 boxes"]);
  assert.equal(s.sent.length, 0);
  await m.draw({ answers: true, events: [] });
  await act(async () => {});
  assert.deepEqual(s.sent[0].body, { text: "Arranged 6 boxes", meaning: "success" });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual(buttons(toasts(m.box)), ["Undo"]);
  m.done();
});

test("a message the module refuses drops its actions", async () => {
  const s = server();
  s.refuse = true;
  const m = await mount({ answers: true, events: [] });
  await act(async () => { await m.page.api.notify({ text: "Arranged 6 boxes", meaning: "success" }, { actions: [{ label: "Undo" }] }).catch(() => {}); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual(buttons(toasts(m.box)), [], "an event on its trace draws no actions");
  m.done();
});

test("a toast that leaves drops its actions: drawn again on its trace, it has none", async () => {
  const s = server();
  const left = [];
  const m = await mount({ answers: true, events: [] }, left);
  await act(async () => m.page.api.notify({ text: "Arranged 6 boxes", meaning: "success" }, { actions: [{ label: "Undo" }] }));
  const events = [told(s.sent[0], 1)];
  await m.draw({ answers: true, events });
  await act(async () => toasts(m.box).querySelector(".ui-notice-close").click());
  assert.deepEqual(left, ["ev1"]);
  await m.draw({ answers: true, events });
  assert.deepEqual(buttons(toasts(m.box)), []);
  m.done();
});

test("a message whose POST is lost keeps its actions through the resend, and its toast draws them", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const s = server();
  s.lost.push(Promise.resolve());
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.notify({ text: "Arranged 6 boxes", meaning: "success" }, { actions: [{ label: "Undo" }] }); });
  assert.equal(s.sent.length, 0);
  await act(async () => c.mock.timers.tick(2000));
  assert.equal(s.sent.length, 1, "resent on the timer");
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual(buttons(toasts(m.box)), ["Undo"]);
  m.done();
});

test("the first click drops a trace's actions: a twin toast on the same trace loses them, and the action runs once", async () => {
  const s = server();
  const undone = [];
  const m = await mount({ answers: true, events: [] });
  await act(async () => m.page.api.notify({ text: "Arranged 6 boxes", meaning: "success" }, { actions: [{ label: "Undo", onClick: () => undone.push("undo") }] }));
  await m.draw({ answers: true, events: [told(s.sent[0], 1), told(s.sent[0], 2)] });
  const both = [...toasts(m.box).querySelectorAll(".ui-notice-acts button")];
  assert.equal(both.length, 2);
  await act(async () => { both[0].click(); both[1].click(); });
  assert.deepEqual(undone, ["undo"], "the twin's click on the same trace does not run it again");
  assert.deepEqual(buttons(toasts(m.box)), []);
  m.done();
});

test("with no onLeave the toast stays, but its action runs once and its buttons go", async () => {
  const s = server();
  const undone = [];
  const m = await mount({ answers: true, events: [], onLeave: undefined });
  await act(async () => m.page.api.notify({ text: "Arranged 6 boxes", meaning: "success" }, { actions: [{ label: "Undo", onClick: () => undone.push("undo") }] }));
  await m.draw({ answers: true, events: [told(s.sent[0], 1)], onLeave: undefined });
  const undo = toasts(m.box).querySelector(".ui-notice-acts button");
  await act(async () => { undo.click(); undo.click(); });
  assert.deepEqual(undone, ["undo"]);
  assert.deepEqual(titles(toasts(m.box)), ["Success Arranged 6 boxes"], "the toast stays");
  assert.deepEqual(buttons(toasts(m.box)), []);
  m.done();
});

test("actions are kept for the 50 newest messages with actions; past that the oldest are dropped", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => {
    for (let i = 0; i <= 50; i++) await m.page.api.notify({ text: "Arranged " + i, meaning: "success" }, { actions: [{ label: "Undo " + i }] });
  });
  await m.draw({ answers: true, events: [told(s.sent[0], 0), told(s.sent[1], 1), told(s.sent[50], 50)] });
  assert.deepEqual(buttons(toasts(m.box)), ["Undo 1", "Undo 50"], "the first one is dropped, the next 50 stay");
  m.done();
});

test("ask() sends a page question, draws the notice.asked that comes back as a dialog with one button per choice, settles with the chosen value and hands the notice.asked to onLeave", async () => {
  const s = server();
  const left = [];
  const m = await mount({ answers: true, events: [] }, left);
  let answer;
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "save", label: "Save" }, { value: "discard", label: "Discard" }, { value: "stay", label: "Stay" }] }).then((a) => (answer = a)); });
  assert.deepEqual(s.sent[0].body, { text: "Leave with unsaved changes?", meaning: "question", choices: [{ value: "save", label: "Save" }, { value: "discard", label: "Discard" }, { value: "stay", label: "Stay" }] });
  assert.equal(m.box.querySelector("dialog"), null, "nothing is drawn before the module asks");
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  const dlg = m.box.querySelector("dialog.ui-dialog");
  assert.equal(dlg.querySelector(".ui-dialog-title").textContent, "Leave with unsaved changes?");
  assert.deepEqual([...dlg.querySelectorAll(".ui-dialog-acts button")].map((b) => b.textContent), ["Save", "Discard", "Stay"]);
  assert.equal(titles(toasts(m.box)).length, 0, "the question is not a toast");
  await act(async () => dlg.querySelectorAll(".ui-dialog-acts button")[1].click());
  assert.deepEqual(answer, { asked: true, value: "discard" });
  assert.deepEqual(left, ["ev1"], "the answered notice.asked leaves");
  await m.draw({ answers: true, events: [] });
  assert.equal(m.box.querySelector("dialog"), null, "the dialog leaves once picked");
  m.done();
});

test("a choice gives back its value, not its label", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "keep-draft", label: "Stay here" }, { value: "drop-draft", label: "Leave anyway" }] }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  await act(async () => [...m.box.querySelectorAll("dialog .ui-dialog-acts button")].find((b) => b.textContent === "Stay here").click());
  assert.deepEqual(answer, { asked: true, value: "keep-draft" });
  m.done();
});

test("a question's details and trace id are in its closed Technical details, with Copy, as a Notice's are", async () => {
  const s = server();
  const copied = [];
  // The page's clipboard, as the Copy button calls it; Node's own navigator is the global one.
  Object.defineProperty(globalThis.navigator, "clipboard", { value: { writeText: (x) => copied.push(x) }, configurable: true });
  const m = await mount({ answers: true, events: [] });
  const details = { type: "unsaved", reason: "draft", detail: "the look Calm Blue has changes", at: [{ file: "looks/calm-blue.yaml", line: 4, path: "fill" }] };
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", details, choices: [{ value: "stay", label: "Stay" }, { value: "leave", label: "Leave" }] }); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  const dlg = m.box.querySelector("dialog.ui-dialog");
  const open = dlg.querySelector("details.ui-notice-details");
  assert.equal(open.open, false, "Technical details stay closed until opened");
  assert.equal(dlg.querySelector(".ui-dialog-text"), null, "no detail outside the Technical details");
  const trace = s.sent[0].traceparent.split("-")[1];
  const lines = ["Type: unsaved", "Reason: draft", "Detail: the look Calm Blue has changes", "Where: looks/calm-blue.yaml · line 4 · fill", "Trace id: " + trace];
  assert.deepEqual([...open.querySelectorAll(".ui-notice-facts > div")].map((d) => d.querySelector("dt").textContent + ": " + d.querySelector("dd").textContent), lines);
  await act(async () => [...open.querySelectorAll("button")].find((b) => b.textContent === "Copy").click());
  assert.deepEqual(copied, [lines.join("\n")]);
  m.done();
});

test("a notice.asked without choices draws its question with no buttons and does not throw", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?" }); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  const dlg = m.box.querySelector("dialog.ui-dialog");
  assert.equal(dlg.querySelector(".ui-dialog-title").textContent, "Leave with unsaved changes?");
  assert.equal(dlg.querySelectorAll(".ui-dialog-acts button").length, 0);
  m.done();
});

// withModal runs fn with a stand-in showModal and close, as jsdom has neither: as a browser's, showModal opens the dialog and focuses its first focusable part in page order,
// and close closes it, gives the focus back to the element that had it before and fires its close event a task later, which reaches el.onclose if set; fn gets the dialogs close was called on.
const withModal = async (fn) => {
  const proto = dom.window.HTMLDialogElement.prototype;
  const had = { showModal: Object.getOwnPropertyDescriptor(proto, "showModal"), close: Object.getOwnPropertyDescriptor(proto, "close") };
  const closed = [];
  proto.showModal = function () { this.before = document.activeElement; this.setAttribute("open", ""); const f = this.querySelector("button, summary, a[href], input, select, textarea, [tabindex]"); if (f) f.focus(); };
  proto.close = function () {
    closed.push(this);
    this.removeAttribute("open");
    if (this.before && this.before.isConnected) this.before.focus();
    queueMicrotask(() => this.dispatchEvent(new dom.window.Event("close")));
  };
  try {
    return await fn(closed);
  } finally {
    for (const [k, d] of Object.entries(had)) { if (d) Object.defineProperty(proto, k, d); else delete proto[k]; }
  }
};

test("a question's dialog opens with its focus on a choice, not on its Technical details", async () => {
  return withModal(async () => {
    const s = server();
    const m = await mount({ answers: true, events: [] });
    await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", details: { detail: "the look Calm Blue has changes" }, choices: [{ value: "stay", label: "Stay" }, { value: "leave", label: "Leave" }] }); });
    await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
    assert.equal(document.activeElement.textContent, "Stay", "the first choice has the focus, so Enter picks a choice");
    m.done();
  });
});

// firstFocus asks with the stand-in dialog and returns where the focus opened: the name box, the title, the dialog itself, or the text of a choice.
const firstFocus = async (question, page) => {
  return withModal(async () => {
    const s = server();
    const m = await mount({ answers: true, events: [] });
    await act(async () => { m.page.api.ask(question, page); });
    await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
    const at = document.activeElement;
    m.done();
    return at.tagName === "INPUT" ? "name box" : at.tagName === "DIALOG" ? "dialog" : at.classList.contains("ui-dialog-title") ? "title" : at.textContent;
  });
};
const dangerFirst = { text: "Delete design garden?", choices: [{ value: "delete", label: "Delete", variant: "danger" }, { value: "keep", label: "Keep" }, { value: "cancel", label: "Cancel" }] };

test("a danger-first question with a cancel choice opens with its focus on cancel", async () => {
  assert.equal(await firstFocus(dangerFirst, { cancel: "cancel" }), "Cancel");
});

test("a danger-first question with no cancel choice opens with its focus on the first choice that is not danger", async () => {
  assert.equal(await firstFocus(dangerFirst), "Keep");
});

const allDanger = { text: "Wipe design garden?", choices: [{ value: "wipe", label: "Wipe", variant: "danger" }, { value: "delete", label: "Delete", variant: "danger" }] };

test("a question whose every choice is danger, with no cancel, opens with its focus on its title, not on a choice or the dialog", async () => {
  assert.equal(await firstFocus(allDanger), "title");
});

test("a question with no choices opens with its focus on its title, and the dialog itself takes no tabIndex", async () => {
  assert.equal(await firstFocus({ text: "Leave with unsaved changes?" }), "title");
  await withModal(async () => {
    const s = server();
    const m = await mount({ answers: true, events: [] });
    await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?" }); });
    await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
    assert.equal(m.box.querySelector("dialog").hasAttribute("tabindex"), false);
    assert.equal(m.box.querySelector("dialog .ui-dialog-title").getAttribute("tabindex"), "-1");
    m.done();
  });
});

test("a page cancel that names a danger choice does not take the first focus: the first choice that is not danger does", async () => {
  assert.equal(await firstFocus(dangerFirst, { cancel: "delete" }), "Keep");
  assert.equal(await firstFocus(allDanger, { cancel: "wipe" }), "title");
});

test("a question with a typed name keeps its focus on the name box whatever its choices", async () => {
  assert.equal(await firstFocus(dangerFirst, { name: "garden", cancel: "cancel" }), "name box");
});

// sure is a question before a change, with Cancel first and the verb last.
const sure = { text: "Delete design garden?", choices: [{ value: "cancel", label: "Cancel" }, { value: "delete", label: "Delete" }] };
const choiceButtons = (box) => [...box.querySelectorAll("dialog .ui-dialog-acts button")];

test("ask() with a remember option draws the box under the choices and settles its state with the value, and sends nothing of it", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure, { remember: "Remember my answer" }).then((a) => (answer = a)); });
  assert.deepEqual(s.sent[0].body, { text: "Delete design garden?", meaning: "question", choices: sure.choices }, "the options stay in the page");
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  const box = m.box.querySelector("dialog .ui-dialog-acts + label.ui-check");
  assert.equal(box.textContent, "Remember my answer");
  const tick = box.querySelector("input[type=checkbox]");
  assert.equal(tick.checked, false);
  await act(async () => tick.click());
  await act(async () => choiceButtons(m.box)[1].click());
  assert.deepEqual(answer, { asked: true, value: "delete", remember: true });
  m.done();
});

test("ask() with a remember option left unticked settles remember false", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure, { remember: "Remember my answer" }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  await act(async () => choiceButtons(m.box)[0].click());
  assert.deepEqual(answer, { asked: true, value: "cancel", remember: false });
  m.done();
});

test("a question closed with Escape settles as null, and a ticked remember box is not remembered", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure, { remember: "Remember my answer" }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  await act(async () => m.box.querySelector("dialog input[type=checkbox]").click());
  // Escape closes a modal dialog, which fires its close event.
  await act(async () => m.box.querySelector("dialog").dispatchEvent(new dom.window.Event("close")));
  assert.deepEqual(answer, { asked: true, value: null, remember: false });
  m.done();
});

// key presses a key on el as a browser sends it: a keydown that bubbles, is cancelable, and is a repeat when the key is held.
const key = (el, k, repeat = false) => act(async () => el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: k, repeat, bubbles: true, cancelable: true })));

test("Enter or Space on the focused title answers nothing, and the question stays open", async () => {
  await withModal(async () => {
    const s = server();
    const m = await mount({ answers: true, events: [] });
    let answer;
    await act(async () => { m.page.api.ask(allDanger).then((a) => (answer = a)); });
    await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
    const title = document.activeElement;
    assert.equal(title.className, "ui-dialog-title");
    await key(title, "Enter");
    await key(title, " ");
    await act(async () => title.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true, cancelable: true })));
    assert.equal(answer, undefined);
    assert.ok(m.box.querySelector("dialog"), "the question stays open");
    m.done();
  });
});

test("a picked question closes its dialog before it goes, so the focus comes back to where it was, and the close answers nothing more", async () => {
  await withModal(async (closed) => {
    const before = document.body.appendChild(document.createElement("button"));
    before.focus();
    try {
      const s = server();
      const left = [];
      const m = await mount({ answers: true, events: [] }, left);
      let answer;
      await act(async () => { m.page.api.ask(sure).then((a) => (answer = a)); });
      await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
      const dlg = m.box.querySelector("dialog");
      assert.notEqual(document.activeElement, before, "the dialog took the focus");
      await act(async () => choiceButtons(m.box)[1].click());
      assert.deepEqual(answer, { asked: true, value: "delete" });
      assert.deepEqual(closed, [dlg], "closed once, before it went");
      assert.equal(m.box.querySelector("dialog"), null);
      assert.equal(document.activeElement, before, "the focus is back where it was");
      assert.equal(left.length, 1, "onLeave got the notice.asked once");
      // The close event comes after Asked is gone; its onclose was let go first, so it answers nothing more.
      await act(async () => new Promise((r) => setTimeout(r, 0)));
      assert.equal(dlg.onclose, null, "Asked let its close event go before it closed");
      assert.deepEqual(answer, { asked: true, value: "delete" });
      assert.equal(left.length, 1, "the close event gave onLeave nothing more");
      m.done();
    } finally {
      before.remove();
    }
  });
});

test("an Enter held from before the question opened picks no choice, and a fresh Enter does", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  const [cancel] = choiceButtons(m.box);
  await key(cancel, "Enter", true);
  await key(cancel, "Enter", true);
  assert.equal(answer, undefined, "the held Enter's repeats pick nothing");
  assert.ok(m.box.querySelector("dialog"), "the question stays open");
  await key(cancel, "Enter");
  assert.deepEqual(answer, { asked: true, value: "cancel" }, "a fresh Enter presses the focused choice");
  m.done();
});

test("the keypress and keyup of the Enter that opened the question pick no choice, and a fresh Enter does", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  document.body.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await act(async () => { m.page.api.ask(sure).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  const [cancel] = choiceButtons(m.box);
  // A browser presses a focused button on Enter's keypress, unless that keypress's default is prevented.
  await act(async () => {
    if (cancel.dispatchEvent(new dom.window.KeyboardEvent("keypress", { key: "Enter", bubbles: true, cancelable: true }))) cancel.click();
    cancel.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "Enter", bubbles: true, cancelable: true }));
  });
  assert.equal(answer, undefined, "the opening Enter picks nothing");
  assert.ok(m.box.querySelector("dialog"), "the question stays open");
  await key(cancel, "Enter");
  assert.deepEqual(answer, { asked: true, value: "cancel" }, "a fresh Enter presses the focused choice");
  m.done();
});

test("while a question waits, keys other than Enter still reach the page: a window keyup listener gets a Shift keyup", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask(sure); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  const seen = [];
  const listen = (e) => seen.push([e.key, e.defaultPrevented]);
  window.addEventListener("keyup", listen);
  choiceButtons(m.box)[0].dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "Shift", bubbles: true, cancelable: true }));
  window.removeEventListener("keyup", listen);
  assert.deepEqual(seen, [["Shift", false]]);
  m.done();
});

// enterReaches is the keypress and keyup of an Enter on the body as a window listener sees them: each with whether its default was prevented.
const enterReaches = () => {
  const seen = [];
  const listen = (e) => seen.push([e.type, e.defaultPrevented]);
  window.addEventListener("keypress", listen);
  window.addEventListener("keyup", listen);
  for (const type of ["keypress", "keyup"]) document.body.dispatchEvent(new dom.window.KeyboardEvent(type, { key: "Enter", bubbles: true, cancelable: true }));
  window.removeEventListener("keypress", listen);
  window.removeEventListener("keyup", listen);
  return seen;
};

test("a question closed with Escape leaves no listener behind: an Enter's keypress and keyup reach the page", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  // Escape closes a modal dialog, which fires its close event; no fresh keydown reaches the dialog first, so a listener left behind would still hold the Enter.
  await act(async () => m.box.querySelector("dialog").dispatchEvent(new dom.window.Event("close")));
  assert.deepEqual(answer, { asked: true, value: null });
  assert.equal(m.box.querySelector("dialog"), null, "closed");
  assert.deepEqual(enterReaches(), [["keypress", false], ["keyup", false]]);
  m.done();
});

test("a page that goes away while a question is open leaves no listener behind: an Enter's keypress and keyup reach the page", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask(sure); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.ok(m.box.querySelector("dialog"), "open");
  m.done();
  assert.deepEqual(enterReaches(), [["keypress", false], ["keyup", false]]);
});

// space presses and lets go of Space on el as a browser does, with repeat keydowns first when held: the browser presses the button on the keyup, unless that keyup's default is prevented.
const space = (el, held = 0, fresh = true) => act(async () => {
  for (let i = 0; i < held; i++) el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", repeat: true, bubbles: true, cancelable: true }));
  if (fresh) el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
  if (el.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true, cancelable: true }))) el.click();
});

test("a Space held from before the question opened picks no choice when let go, and a fresh Space does", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  const [cancel] = choiceButtons(m.box);
  await space(cancel, 2, false);
  assert.equal(answer, undefined, "the held Space's repeats and keyup pick nothing");
  assert.ok(m.box.querySelector("dialog"), "the question stays open");
  await space(cancel);
  assert.deepEqual(answer, { asked: true, value: "cancel" }, "a fresh Space presses the focused choice");
  m.done();
});

test("a mouse click on a choice before any key picks it", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  await act(async () => choiceButtons(m.box)[1].click());
  assert.deepEqual(answer, { asked: true, value: "delete" });
  m.done();
});

test("Escape settles the question as null and stops at the dialog: a page and window keydown listener see no Escape", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  const heard = [];
  const listen = (e) => heard.push(e.key);
  document.addEventListener("keydown", listen);
  window.addEventListener("keydown", listen);
  try {
    let answer;
    await act(async () => { m.page.api.ask(sure).then((a) => (answer = a)); });
    await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
    await key(choiceButtons(m.box)[1], "Escape");
    assert.deepEqual(answer, { asked: true, value: null });
    assert.deepEqual(heard, [], "the page never sees the Escape");
    assert.equal(m.box.querySelector("dialog"), null);
  } finally {
    document.removeEventListener("keydown", listen);
    window.removeEventListener("keydown", listen);
  }
  m.done();
});

test("ask() with a what option draws it under the question and above the choices, and sends nothing of it", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask(sure, { what: "Deletes the design garden and its 12 views." }); });
  assert.deepEqual(s.sent[0].body, { text: "Delete design garden?", meaning: "question", choices: sure.choices }, "what is never sent");
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  const dlg = m.box.querySelector("dialog");
  const what = dlg.querySelector(".ui-dialog-text");
  assert.equal(what.textContent, "Deletes the design garden and its 12 views.");
  assert.equal(what.previousElementSibling, dlg.querySelector(".ui-dialog-title"), "right under the question");
  assert.ok(what.compareDocumentPosition(dlg.querySelector(".ui-dialog-acts")) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, "above the choices");
  assert.ok(what.id, "the line has an id");
  assert.equal(dlg.getAttribute("aria-describedby"), what.id, "a screen reader reads the exact change as the dialog's description");
  m.done();
});

test("ask() without a what option draws no line under the question and gives the dialog no description", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask(sure); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  const dlg = m.box.querySelector("dialog");
  assert.equal(dlg.querySelector(".ui-dialog-text"), null);
  assert.equal(dlg.hasAttribute("aria-describedby"), false);
  m.done();
});

test("ask() with a typed name keeps every choice but the cancelling one off until the name matches", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure, { name: "garden", cancel: "cancel" }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  const dlg = m.box.querySelector("dialog");
  assert.equal(dlg.querySelector(".ui-field label").textContent, "Type garden to go ahead");
  const input = dlg.querySelector(".ui-field input");
  const set = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
  const type = (text) => act(async () => { set.call(input, text); input.dispatchEvent(new dom.window.Event("input", { bubbles: true })); });
  assert.deepEqual(choiceButtons(m.box).map((b) => b.disabled), [false, true]);
  await type("gard");
  assert.deepEqual(choiceButtons(m.box).map((b) => b.disabled), [false, true]);
  await type("garden");
  assert.deepEqual(choiceButtons(m.box).map((b) => b.disabled), [false, false]);
  await act(async () => choiceButtons(m.box)[1].click());
  assert.deepEqual(answer, { asked: true, value: "delete" }, "no remember without the option");
  m.done();
});

// typeName types text in the dialog's name box, as a person does.
const typeName = (box, text) => act(async () => {
  const input = box.querySelector("dialog .ui-field input");
  Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(input, text);
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
});
const enterName = (box) => act(async () => box.querySelector("dialog .ui-field input").dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));

test("a danger choice is drawn red in place of primary, its variant is never sent, and Enter in the name box still picks it", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask({ ...sure, choices: [sure.choices[0], { ...sure.choices[1], variant: "danger" }] }, { name: "garden", cancel: "cancel" }).then((a) => (answer = a)); });
  assert.deepEqual(s.sent[0].body, { text: "Delete design garden?", meaning: "question", choices: sure.choices }, "the variant is never sent");
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual([...m.box.querySelectorAll("dialog .ui-dialog-acts button")].map((b) => b.getAttribute("data-variant")), [null, "danger"]);
  await typeName(m.box, "garden");
  await enterName(m.box);
  assert.deepEqual(answer, { asked: true, value: "delete" }, "the danger choice is still the last one Enter picks");
  m.done();
});

test("a last choice with no variant is drawn primary", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask(sure); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual([...m.box.querySelectorAll("dialog .ui-dialog-acts button")].map((b) => b.getAttribute("data-variant")), [null, "primary"]);
  m.done();
});

test("a danger choice is drawn red wherever it sits, and a variant other than danger is ignored", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask({ text: "Delete design garden?", choices: [{ value: "delete", label: "Delete", variant: "danger" }, { value: "keep", label: "Keep", variant: "quiet" }] }); });
  assert.deepEqual(s.sent[0].body.choices, [{ value: "delete", label: "Delete" }, { value: "keep", label: "Keep" }], "no variant is sent");
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual([...m.box.querySelectorAll("dialog .ui-dialog-acts button")].map((b) => b.getAttribute("data-variant")), ["danger", "primary"]);
  m.done();
});

test("a choice whose value names an Object method, such as toString, still falls back to primary", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask({ text: "Pick one", choices: [{ value: "constructor", label: "Build" }, { value: "toString", label: "Text" }] }); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual([...m.box.querySelectorAll("dialog .ui-dialog-acts button")].map((b) => b.getAttribute("data-variant")), [null, "primary"]);
  m.done();
});

// pick is a question with its suggested choice first, as a settings card offers it.
const pick = { text: "Show the minimap?", choices: [{ value: "always", label: "Always" }, { value: "never", label: "Never" }, { value: "ask", label: "Ask me" }], suggested: "always" };
const variantsOf = (box) => choiceButtons(box).map((b) => b.getAttribute("data-variant"));

test("a suggested choice is drawn primary in place of the last one, and suggested is never sent", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask(pick); });
  assert.deepEqual(s.sent[0].body, { text: "Show the minimap?", meaning: "question", choices: pick.choices }, "suggested is never sent");
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual(variantsOf(m.box), ["primary", null, null]);
  m.done();
});

test("Enter in the name box picks the suggested choice once the name matches", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(pick, { name: "minimap", cancel: "ask" }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  await typeName(m.box, "minimap");
  await enterName(m.box);
  assert.deepEqual(answer, { asked: true, value: "always" });
  m.done();
});

test("with no name box the dialog opens with its focus on the suggested choice, before cancel", async () => {
  assert.equal(await firstFocus({ ...pick, suggested: "never" }, { cancel: "ask" }), "Never");
});

test("a danger suggested choice is drawn danger and never takes the first focus", async () => {
  const q = { text: "Delete design garden?", choices: [{ value: "cancel", label: "Cancel" }, { value: "delete", label: "Delete", variant: "danger" }, { value: "keep", label: "Keep" }], suggested: "delete" };
  assert.equal(await firstFocus(q, { cancel: "cancel" }), "Cancel");
  assert.equal(await firstFocus(q), "Cancel", "with no cancel, the first choice that is not danger");
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask(q); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual(variantsOf(m.box), [null, "danger", null], "no choice is primary in place of the danger one");
  m.done();
});

test("a suggested value that names none of the choices, or none at all, keeps the last choice primary, first focus and Enter as before", async () => {
  for (const suggested of ["sometimes", undefined]) {
    const q = { ...pick, suggested };
    assert.equal(await firstFocus(q, { cancel: "ask" }), "Ask me");
    assert.equal(await firstFocus(q), "Always");
    const s = server();
    const m = await mount({ answers: true, events: [] });
    let answer;
    await act(async () => { m.page.api.ask(q, { name: "minimap" }).then((a) => (answer = a)); });
    await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
    assert.deepEqual(variantsOf(m.box), [null, null, "primary"]);
    await typeName(m.box, "minimap");
    await enterName(m.box);
    assert.deepEqual(answer, { asked: true, value: "ask" }, "Enter picks the last choice");
    m.done();
  }
});

test("with a name box, Enter picks a danger suggested choice once the name matches, as it does a danger last choice", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  const q = { text: "Delete design garden?", choices: [{ value: "delete", label: "Delete", variant: "danger" }, { value: "cancel", label: "Cancel" }], suggested: "delete" };
  await act(async () => { m.page.api.ask(q, { name: "garden", cancel: "cancel" }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  await enterName(m.box);
  assert.equal(answer, undefined, "nothing before the name matches");
  await typeName(m.box, "garden");
  await enterName(m.box);
  assert.deepEqual(answer, { asked: true, value: "delete" });
  m.done();
});

test("with no name box, a fresh Enter picks the suggested choice the dialog opened on", async () => {
  return withModal(async () => {
    const s = server();
    const m = await mount({ answers: true, events: [] });
    let answer;
    await act(async () => { m.page.api.ask({ ...pick, suggested: "never" }, { cancel: "ask" }).then((a) => (answer = a)); });
    await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
    const at = document.activeElement;
    assert.equal(at.textContent, "Never");
    await key(at, "Enter", true);
    assert.equal(answer, undefined, "a held Enter picks nothing");
    await key(at, "Enter");
    assert.deepEqual(answer, { asked: true, value: "never" });
    m.done();
  });
});

test("a choice with no value and suggested unset behave as today: the last choice is primary and Enter in the name box picks it", async () => {
  const q = { text: "Pick one", choices: [{ label: "Blank" }, { value: "keep", label: "Keep" }, { value: "go", label: "Go" }] };
  assert.equal(await firstFocus(q), "Blank", "the first choice that is not danger, as today");
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(q, { name: "garden" }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual(variantsOf(m.box), [null, null, "primary"]);
  await typeName(m.box, "garden");
  await enterName(m.box);
  assert.deepEqual(answer, { asked: true, value: "go" });
  m.done();
});

test("Enter in the name box picks nothing while the name does not match, and the last choice once it does", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure, { name: "garden", cancel: "cancel" }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  await typeName(m.box, "gardn");
  await enterName(m.box);
  assert.equal(answer, undefined, "a wrong name picks nothing");
  await typeName(m.box, "garden");
  await enterName(m.box);
  assert.deepEqual(answer, { asked: true, value: "delete" }, "the right name picks the last choice");
  m.done();
});

test("an Enter held from before the question opened picks nothing in the name box, even once the name matches, and a fresh Enter does", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure, { name: "garden", cancel: "cancel" }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  await typeName(m.box, "garden");
  const input = m.box.querySelector("dialog .ui-field input");
  await key(input, "Enter", true);
  await key(input, "Enter", true);
  assert.equal(answer, undefined, "the held Enter's repeats pick nothing");
  await key(input, "Enter");
  assert.deepEqual(answer, { asked: true, value: "delete" }, "a fresh Enter picks the last choice");
  m.done();
});

test("Escape with the focus in the name box settles the question as null", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure, { name: "garden", cancel: "cancel" }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  await key(m.box.querySelector("dialog .ui-field input"), "Escape");
  assert.deepEqual(answer, { asked: true, value: null });
  assert.equal(m.box.querySelector("dialog"), null);
  m.done();
});

test("a cancel that is none of the choices keeps every choice off until the name matches; Escape still closes it", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure, { name: "garden", cancel: "stop" }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.deepEqual(choiceButtons(m.box).map((b) => b.disabled), [true, true]);
  await act(async () => m.box.querySelector("dialog").dispatchEvent(new dom.window.Event("close")));
  assert.deepEqual(answer, { asked: true, value: null });
  m.done();
});

test("a question with a typed name opens with its focus on the name box", async () => {
  return withModal(async () => {
    const s = server();
    const m = await mount({ answers: true, events: [] });
    await act(async () => { m.page.api.ask(sure, { name: "garden", cancel: "cancel", remember: "Remember my answer" }); });
    await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
    assert.equal(document.activeElement, m.box.querySelector("dialog .ui-field input"));
    m.done();
  });
});

test("ask() without options draws only the title, the choices and the Technical details, and settles without remember", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask(sure).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  const dlg = m.box.querySelector("dialog");
  assert.deepEqual([...dlg.firstChild.children].map((c) => c.className), ["ui-dialog-title", "ui-dialog-acts", "ui-notice-details"]);
  assert.deepEqual(choiceButtons(m.box).map((b) => b.disabled), [false, false]);
  await act(async () => choiceButtons(m.box)[1].click());
  assert.deepEqual(answer, { asked: true, value: "delete" });
  m.done();
});

test("a question's Technical details take the dialog's one column, so the title is not squeezed beside the choices", async () => {
  const css = (await import("node:fs")).readFileSync(new URL("../css/kit.css", import.meta.url), "utf8");
  const rule = css.split("\n").find((l) => l.startsWith(".ui-dialog>div>.ui-notice-details{"));
  assert.ok(rule, "kit.css has a rule .ui-dialog>div>.ui-notice-details");
  assert.match(rule, /grid-column:auto/);
});

test("a notice.asked on another trace is not drawn and does not settle the ask", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer = "waiting";
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }).then((a) => (answer = a)); });
  const other = { ...told(s.sent[0], 1), traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01" };
  await m.draw({ answers: true, events: [other] });
  assert.equal(m.box.querySelector("dialog"), null);
  assert.equal(answer, "waiting");
  await m.draw({ answers: true, events: [other, told(s.sent[0], 2)] });
  assert.equal(m.box.querySelector("dialog .ui-dialog-title").textContent, "Leave with unsaved changes?", "its own trace's notice.asked is drawn");
  m.done();
});

test("a question with no notice.asked within 10 seconds settles as not asked, and one that comes later is not drawn", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer = "waiting";
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }).then((a) => (answer = a)); });
  await act(async () => c.mock.timers.tick(9999));
  assert.equal(answer, "waiting");
  await act(async () => c.mock.timers.tick(1));
  assert.deepEqual(answer, { asked: false });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.equal(m.box.querySelector("dialog"), null);
  m.done();
});

test("a question drawn waits for the person past 10 seconds", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const s = server();
  const m = await mount({ answers: true, events: [] });
  let answer = "waiting";
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  await act(async () => c.mock.timers.tick(60000));
  assert.equal(answer, "waiting");
  assert.notEqual(m.box.querySelector("dialog"), null);
  m.done();
});

test("a notice.asked that comes on the stream before the POST's answer stays drawn past 10 seconds", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const s = server();
  let answerPost;
  s.slow.push(new Promise((r) => (answerPost = r)));
  const m = await mount({ answers: true, events: [] });
  let answer = "waiting";
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }).then((a) => (answer = a)); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  await act(async () => answerPost());
  await act(async () => c.mock.timers.tick(60000));
  assert.equal(answer, "waiting");
  assert.notEqual(m.box.querySelector("dialog"), null, "the dialog the person looks at stays");
  await act(async () => m.box.querySelector("dialog .ui-dialog-acts button").click());
  assert.deepEqual(answer, { asked: true, value: "stay" });
  m.done();
});

test("a question queued behind a message lost on the network is not held over: it settles as not asked, and the message waits", async () => {
  const s = server();
  let lose;
  s.lost.push(new Promise((r) => (lose = r)));
  const m = await mount({ answers: true, events: [] });
  let answer = "waiting";
  await act(async () => { m.page.api.notify({ text: "Saved the board", meaning: "success" }); });
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }).then((a) => (answer = a)); });
  await act(async () => lose());
  assert.deepEqual(answer, { asked: false });
  assert.deepEqual(titles(bell(m.box)), ["Success Saved the board"]);
  assert.equal(s.sent.length, 0, "the question was never sent");
  m.done();
});

test("only the kit's own outage error has no Close: a page's event saying close false keeps it", async () => {
  server();
  const e = { ...told({ traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01", body: { text: "Saved the board", meaning: "success" } }, 1), close: false };
  const m = await mount({ answers: true, events: [e] });
  assert.notEqual(toasts(m.box).querySelector(".ui-notice-close"), null);
  m.done();
});

test("a message lost while the server answers is tried again on a timer, 2 s then 4 s, and sent on its own trace", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const s = server();
  s.lost.push(Promise.resolve(), Promise.resolve());
  const m = await mount({ answers: true, events: [] });
  let sent;
  await act(async () => { m.page.api.notify({ text: "Saved the board", meaning: "success" }).then(() => (sent = "sent")); });
  const trace = m.page.api.waiting[0].traceparent;
  await act(async () => c.mock.timers.tick(1999));
  assert.equal(s.calls, 1, "no retry before 2 s");
  await act(async () => c.mock.timers.tick(1));
  assert.equal(s.calls, 2, "the first retry at 2 s, lost again");
  await act(async () => c.mock.timers.tick(3999));
  assert.equal(s.calls, 2, "the next wait is 4 s");
  await act(async () => c.mock.timers.tick(1));
  assert.equal(s.calls, 3);
  assert.deepEqual(s.sent.map((r) => r.traceparent), [trace], "sent once, on the trace it got when notify() was called");
  assert.equal(sent, "sent");
  assert.equal(bell(m.box).querySelector(".ui-notify-list"), null);
  m.done();
});

test("the retry waits 2, 4, 8 and 16 s, then stays at 30 s", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const s = server();
  for (let i = 0; i < 7; i++) s.lost.push(Promise.resolve());
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.notify({ text: "Saved the board", meaning: "success" }); });
  const calls = [];
  for (const wait of [2000, 4000, 8000, 16000, 30000, 30000]) {
    const start = s.calls;
    await act(async () => c.mock.timers.tick(wait - 1));
    const early = s.calls - start;
    await act(async () => c.mock.timers.tick(1));
    calls.push([early, s.calls - start]);
  }
  assert.deepEqual(calls, [[0, 1], [0, 1], [0, 1], [0, 1], [0, 1], [0, 1]], "one try at the end of each wait, none before");
  m.done();
});

test("no retry while the server does not answer, and none after the page goes away", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const s = server();
  s.lost.push(Promise.resolve());
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.notify({ text: "Saved the board", meaning: "success" }); });
  await m.draw({ answers: false, events: [] });
  await act(async () => c.mock.timers.tick(120000));
  assert.equal(s.calls, 1, "the outage path takes over");
  m.done();

  const t = server();
  t.lost.push(Promise.resolve());
  const n = await mount({ answers: true, events: [] });
  await act(async () => { n.page.api.notify({ text: "Saved the board", meaning: "success" }); });
  n.done();
  await act(async () => c.mock.timers.tick(120000));
  assert.equal(t.calls, 1, "nothing is tried after unmount");
});

test("a page that goes away settles the question it waits on as not asked", async () => {
  server();
  const m = await mount({ answers: true, events: [] });
  let answer = "waiting";
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }).then((a) => (answer = a)); });
  m.done();
  await Promise.resolve();
  assert.deepEqual(answer, { asked: false });
});

// hanging is a notice module that takes the connection and never answers: each POST waits until its signal aborts it, if it has one.
function hanging() {
  const s = { calls: 0, aborted: 0 };
  globalThis.fetch = (url, init) => {
    s.calls++;
    if (init.signal) init.signal.addEventListener("abort", () => s.aborted++, { once: true });
    return stopped(init.signal);
  };
  return s;
}

test("a question whose POST the server never answers settles as not asked after 10 seconds", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const s = hanging();
  const m = await mount({ answers: true, events: [] });
  let answer = "waiting";
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }).then((a) => (answer = a)); });
  await act(async () => c.mock.timers.tick(9999));
  assert.equal(answer, "waiting");
  await act(async () => c.mock.timers.tick(1));
  assert.equal(s.aborted, 1, "the POST is stopped");
  assert.deepEqual(answer, { asked: false });
  m.done();
});

test("a question whose notice.asked came on the stream stays open when its POST is then stopped after 10 seconds", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const s = hanging();
  let sent;
  const wrapped = globalThis.fetch;
  globalThis.fetch = (url, init) => { sent = { traceparent: init.headers.traceparent, body: JSON.parse(init.body) }; return wrapped(url, init); };
  const m = await mount({ answers: true, events: [] });
  let answer = "waiting";
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }).then((a) => (answer = a)); });
  await act(async () => c.mock.timers.tick(1000));
  await m.draw({ answers: true, events: [told(sent, 1)] });
  await act(async () => c.mock.timers.tick(10000));
  assert.equal(s.aborted, 1, "the POST is stopped");
  assert.equal(answer, "waiting");
  assert.ok(m.box.querySelector("dialog.ui-dialog"), "the question is still open");
  await act(async () => m.box.querySelector(".ui-dialog-acts button").click());
  assert.deepEqual(answer, { asked: true, value: "stay" });
  m.done();
});

test("a page that goes away settles the messages still queued, the one in flight too", async () => {
  hanging();
  const m = await mount({ answers: true, events: [] });
  const done = [];
  await act(async () => {
    m.page.api.notify({ text: "Saved the board", meaning: "success" }).then(() => done.push("first"));
    m.page.api.notify({ text: "Moved a card", meaning: "info" }).then(() => done.push("second"));
  });
  assert.deepEqual(done, []);
  m.done();
  await Promise.resolve();
  assert.deepEqual(done, ["first", "second"]);
});

test("a message refused by the module rejects notify()", async () => {
  const s = server();
  s.refuse = true;
  const m = await mount({ answers: true, events: [] });
  let refused;
  await act(async () => { await m.page.api.notify({ text: "Saved the board", meaning: "success" }).catch((err) => (refused = err)); });
  assert.match(refused.message, /a value is given twice/);
  assert.equal(bell(m.box).querySelector(".ui-notify-list"), null, "a refused message does not wait");
  m.done();
});

test("a refused notify() names the problem's type as its code, and the HTTP status", async () => {
  const s = server();
  s.refuse = true;
  const m = await mount({ answers: true, events: [] });
  let refused;
  await act(async () => { await m.page.api.notify({ text: "Saved the board", meaning: "success" }).catch((err) => (refused = err)); });
  assert.deepEqual({ message: refused.message, code: refused.code, status: refused.status }, { message: "choices: a value is given twice", code: "refused", status: 400 });
  m.done();
});

test("a refusal with no problem body gives the status and no code", async () => {
  globalThis.fetch = async () => ({ ok: false, status: 404, statusText: "Not Found", json: async () => { throw new SyntaxError("Unexpected token <"); } });
  const m = await mount({ answers: true, events: [] });
  let refused;
  await act(async () => { await m.page.api.notify({ text: "Saved the board", meaning: "success" }).catch((err) => (refused = err)); });
  assert.deepEqual({ message: refused.message, code: refused.code, status: refused.status }, { message: "The server answered 404 Not Found", code: undefined, status: 404 });
  m.done();
});

test("a refusal whose body stalls still rejects notify() after 10 seconds, with its status", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.fetch = async (url, init) => ({ ok: false, status: 400, statusText: "Bad Request", json: () => stopped(init.signal) });
  const m = await mount({ answers: true, events: [] });
  let refused = "pending";
  await act(async () => { m.page.api.notify({ text: "Saved the board", meaning: "success" }).catch((err) => (refused = err)); });
  await act(async () => c.mock.timers.tick(9999));
  assert.equal(refused, "pending");
  await act(async () => c.mock.timers.tick(1));
  assert.deepEqual({ message: refused.message, code: refused.code, status: refused.status }, { message: "The server answered 400 Bad Request", code: undefined, status: 400 });
  m.done();
});

test("a message lost on the network while the server answers waits in the bell and is sent once it answers again; a question asked meanwhile goes after it", async () => {
  const s = server();
  s.lost.push(Promise.resolve());
  const m = await mount({ answers: true, events: [] });
  let sent;
  await act(async () => { m.page.api.notify({ text: "Saved the board", meaning: "success" }).then(() => (sent = "sent")); });
  assert.equal(sent, undefined, "not rejected: it is not lost");
  assert.deepEqual(titles(bell(m.box)), ["Success Saved the board"]);
  const trace = m.page.api.waiting[0].traceparent;
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }); });
  assert.deepEqual(s.sent.map((r) => r.body.text), ["Saved the board", "Leave with unsaved changes?"], "the older message first");
  assert.equal(s.sent[0].traceparent, trace, "sent on the trace it got when made");
  assert.equal(sent, "sent");
  m.done();
});

test("a message whose POST is lost as the server stops answering waits, and is sent once, when it answers again", async () => {
  const s = server();
  let lose;
  s.lost.push(new Promise((r) => (lose = r)));
  const m = await mount({ answers: true, events: [] });
  let sent;
  await act(async () => { m.page.api.notify({ text: "Saved the board", meaning: "success" }).then(() => (sent = "sent")); });
  await m.draw({ answers: false, events: [] });
  await act(async () => lose());
  assert.deepEqual(titles(bell(m.box)), ["Success Saved the board"], "it waits in the bell");
  assert.equal(s.sent.length, 0);
  await m.draw({ answers: true, events: [] });
  await act(async () => {});
  assert.deepEqual(s.sent.map((r) => r.body.meaning), ["success", "info"], "sent once, then the outage's info message");
  assert.equal(sent, "sent");
  m.done();
});

test("a question the module refuses is not asked", async () => {
  const s = server();
  s.refuse = true;
  const m = await mount({ answers: true, events: [] });
  const answer = await act(async () => m.page.api.ask({ text: "Pick one", choices: [{ value: "a", label: "A" }, { value: "a", label: "A again" }] }));
  assert.deepEqual(answer, { asked: false, code: "refused", status: 400 });
  m.done();
});

test("a refused ask() with no problem body settles not asked with the status only", async () => {
  globalThis.fetch = async () => ({ ok: false, status: 404, statusText: "Not Found", json: async () => { throw new SyntaxError("Unexpected token <"); } });
  const m = await mount({ answers: true, events: [] });
  const answer = await act(async () => m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }));
  assert.deepEqual(answer, { asked: false, status: 404 });
  m.done();
});

test("a lost ask() settles not asked with no code and no status", async () => {
  const s = server();
  s.lost.push(Promise.resolve());
  const m = await mount({ answers: true, events: [] });
  const answer = await act(async () => m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }));
  assert.deepEqual(answer, { asked: false });
  m.done();
});

// traceIn is a traceparent's trace id, its 32 hex digits.
const traceIn = (traceparent) => traceparent.split("-")[1];
const leave = { text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] };

test("asking holds a question's trace from before its POST is answered until it is answered, and stays the same array while it does not change", async () => {
  const s = server();
  let answerPost;
  s.slow.push(new Promise((r) => (answerPost = r)));
  const m = await mount({ answers: true, events: [] });
  assert.deepEqual(m.page.rendered, []);
  let answer;
  await act(async () => { m.page.api.ask(leave).then((a) => (answer = a)); });
  assert.deepEqual(m.page.rendered, [traceIn(s.sent[0].traceparent)], "in it while its POST waits");
  await act(async () => answerPost());
  const before = m.page.rendered;
  assert.deepEqual(before, [traceIn(s.sent[0].traceparent)], "still in it before its notice.asked comes");
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.equal(m.page.rendered, before, "the same array while it does not change");
  await act(async () => m.box.querySelector(".ui-dialog-acts button").click());
  assert.deepEqual(answer, { asked: true, value: "stay" });
  assert.deepEqual(m.page.rendered, []);
  m.done();
});

test("a question closed with Escape leaves asking", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask(leave); });
  await m.draw({ answers: true, events: [told(s.sent[0], 1)] });
  assert.equal(m.page.rendered.length, 1);
  await act(async () => m.box.querySelector("dialog").dispatchEvent(new dom.window.Event("close")));
  assert.deepEqual(m.page.rendered, []);
  m.done();
});

test("a question the module refuses leaves asking", async () => {
  const s = server();
  s.refuse = true;
  const m = await mount({ answers: true, events: [] });
  const answer = await act(async () => m.page.api.ask(leave));
  assert.equal(answer.asked, false);
  assert.deepEqual(m.page.rendered, []);
  m.done();
});

test("a lost question leaves asking", async () => {
  const s = server();
  s.lost.push(Promise.resolve());
  const m = await mount({ answers: true, events: [] });
  await act(async () => m.page.api.ask(leave));
  assert.deepEqual(m.page.rendered, []);
  m.done();
});

test("a question not yet drawn when the server stops answering leaves asking, and one asked while it does not answer is never in it", async () => {
  server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask(leave); });
  assert.equal(m.page.rendered.length, 1);
  await m.draw({ answers: false, events: [] });
  assert.deepEqual(m.page.rendered, []);
  await act(async () => m.page.api.ask(leave));
  assert.deepEqual(m.page.rendered, []);
  assert.deepEqual(m.page.api.asking, [], "not in the live map either");
  m.done();
});

test("a question with no notice.asked within 10 seconds leaves asking", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask(leave); });
  assert.equal(m.page.rendered.length, 1);
  await act(async () => c.mock.timers.tick(9999));
  assert.equal(m.page.rendered.length, 1, "still in it before 10 seconds");
  await act(async () => c.mock.timers.tick(1));
  assert.deepEqual(m.page.rendered, []);
  m.done();
});

test("a question held behind a message lost on the network leaves asking", async () => {
  let lose;
  server().lost.push(new Promise((r) => (lose = r)));
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.notify({ text: "Saved the board", meaning: "success" }); });
  await act(async () => { m.page.api.ask(leave); });
  assert.equal(m.page.rendered.length, 1, "in it while it waits behind the message");
  await act(async () => lose());
  assert.deepEqual(m.page.rendered, []);
  m.done();
});

test("a question asked with no url is never in asking", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [], url: null });
  await act(async () => m.page.api.ask(leave));
  assert.deepEqual(m.page.rendered, []);
  assert.deepEqual(m.page.api.asking, [], "not in the live map either");
  assert.equal(s.calls, 0);
  m.done();
});

test("a page that goes away while a question waits leaves asking empty", async () => {
  server();
  const m = await mount({ answers: true, events: [] });
  await act(async () => { m.page.api.ask(leave); });
  const page = m.page.api;
  assert.equal(page.asking.length, 1);
  m.done();
  assert.deepEqual(page.asking, []);
});

test("while the server does not answer: the outage error stays, messages wait in the bell, ask() is not asked; once back, the error leaves, the messages are sent in order, then one info message of the outage", async (c) => {
  c.mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2026-12-25T09:14:05Z") });
  const s = server();
  const m = await mount({ answers: true, events: [] });
  await m.draw({ answers: false, events: [] });

  const error = toasts(m.box).querySelector(".ui-notice");
  assert.equal(error.dataset.meaning, "error");
  assert.equal(error.getAttribute("role"), "alert");
  assert.deepEqual(titles(toasts(m.box)), ["Error The board's server is not answering. Changes wait until it's back."]);
  assert.equal(error.querySelector(".ui-notice-close"), null, "it has no Close: it stays until the server answers");
  await act(async () => c.mock.timers.tick(3600 * 1000 - 5000));
  assert.equal(titles(toasts(m.box)).length, 1, "the outage error stays");

  let first, second;
  await act(async () => { m.page.api.notify({ text: "Saved the board", meaning: "success" }).then(() => (first = "sent")); });
  await act(async () => { m.page.api.notify({ text: "Card Login page is blocked", meaning: "warning" }).then(() => (second = "sent")); });
  const answer = await act(async () => m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }));
  assert.deepEqual(answer, { asked: false }, "ask() settles at once, so the draft stays on its panel");
  assert.equal(s.sent.length, 0, "nothing is sent while the server does not answer");
  assert.equal(m.box.querySelector("dialog"), null);
  assert.deepEqual(titles(bell(m.box)), ["Warning Card Login page is blocked", "Success Saved the board"], "the messages wait in the bell, newest first");
  const traces = m.page.api.waiting.map((w) => w.traceparent).reverse();
  assert.equal("kind" in m.page.api.waiting[0].data || "place" in m.page.api.waiting[0].data, false, "a waiting message has no display yet");

  await act(async () => c.mock.timers.tick(5000));
  await m.draw({ answers: true, events: [] });
  await act(async () => {});
  assert.equal(titles(toasts(m.box)).length, 0, "the outage error leaves by itself");
  assert.deepEqual(s.sent.map((r) => r.body.text), ["Saved the board", "Card Login page is blocked", "The board's server was not answering for 1h."], "sent in order, then one info message");
  assert.deepEqual([first, second], ["sent", "sent"]);
  assert.deepEqual(s.sent.slice(0, 2).map((r) => r.traceparent), traces, "each is sent on the trace it got when notify() was called");
  assert.deepEqual(s.sent[2].body, { text: "The board's server was not answering for 1h.", meaning: "info",
    details: { type: "not_answering", detail: "From 2026-12-25T09:14:05.000Z to 2026-12-25T10:14:05.000Z, 1h." } });
  assert.equal(bell(m.box).querySelector(".ui-notify-list"), null, "the bell has nothing waiting");
  m.done();
});

test("a question sent but not yet asked when the server stops answering settles as not asked", async () => {
  server();
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }).then((a) => (answer = a)); });
  await m.draw({ answers: false, events: [] });
  assert.deepEqual(answer, { asked: false });
  m.done();
});

test("a page that starts while its server does not answer shows the outage error from the start", async () => {
  server();
  const m = await mount({ answers: false, events: [] });
  assert.deepEqual(titles(toasts(m.box)), ["Error The board's server is not answering. Changes wait until it's back."]);
  m.done();
});

test("notify() resolves with the notice.shown the module answers, so the page has its trace and id at once", async () => {
  const s = server();
  s.answer = (req) => ({ apiVersion: "shop/v5", kind: "NoticeShown", data: told(req, 1) });
  const m = await mount({ answers: true, events: [] });
  const shown = await act(async () => m.page.api.notify({ text: "Arranged 6 boxes", meaning: "success" }));
  assert.deepEqual(shown, told(s.sent[0], 1));
  assert.equal(shown.traceparent, s.sent[0].traceparent);
  m.done();
});

test("notify() resolves with undefined when the answer holds no notice.shown, and when the page goes away before it is sent", async () => {
  server();
  const m = await mount({ answers: true, events: [] });
  const shown = await act(async () => m.page.api.notify({ text: "Saved the board", meaning: "success" }));
  assert.equal(shown, undefined);
  m.done();
  hanging();
  const n = await mount({ answers: true, events: [] });
  let unsent = "pending";
  await act(async () => { n.page.api.notify({ text: "Moved a card", meaning: "info" }).then((r) => (unsent = r)); });
  n.done();
  await Promise.resolve();
  assert.equal(unsent, undefined);
});

test("the kit's info after an outage goes to the url the page gives when it is back, and to none when it gives none then", async (c) => {
  c.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-25T09:14:05Z") });
  const s = server();
  const m = await mount({ answers: false, events: [], url: "/api/projects/garden/notices" });
  await m.draw({ answers: false, events: [], url: "/api/projects/orchard/notices" });
  await m.draw({ answers: true, events: [], url: "/api/projects/orchard/notices" });
  await act(async () => {});
  assert.deepEqual(s.sent.map((r) => [r.url, r.body.details.type]), [["/api/projects/orchard/notices", "not_answering"]]);
  await m.draw({ answers: false, events: [], url: "/api/projects/orchard/notices" });
  await m.draw({ answers: false, events: [], url: null });
  await m.draw({ answers: true, events: [], url: null });
  await act(async () => {});
  assert.equal(s.sent.length, 1, "the page that gave up its url gets its info shown, never POSTed");
  assert.deepEqual(titles(bell(m.box)), ["Info The board's server was not answering for 0s."]);
  m.done();
});

test("with no url nothing is POSTed: notify() resolves with undefined, ask() is not asked, and the outage info is shown as a toast and in the bell", async (c) => {
  c.mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2026-12-25T09:14:05Z") });
  const s = server();
  const left = [];
  const m = await mount({ answers: false, events: [], url: null }, left);
  await act(async () => c.mock.timers.tick(60 * 1000));
  await m.draw({ answers: true, events: [], url: null });
  await act(async () => {});
  assert.equal(s.calls, 0, "nothing is POSTed");
  assert.deepEqual(titles(toasts(m.box)), ["Info The board's server was not answering for 1m."]);
  assert.deepEqual(titles(bell(m.box)), ["Info The board's server was not answering for 1m."]);
  assert.equal(m.page.api.waiting[0].data.details.detail, "From 2026-12-25T09:14:05.000Z to 2026-12-25T09:15:05.000Z, 1m.");
  const shown = await act(async () => m.page.api.notify({ text: "Saved the board", meaning: "success" }));
  assert.equal(shown, undefined);
  const answer = await act(async () => m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }));
  assert.deepEqual(answer, { asked: false });
  assert.equal(s.calls, 0, "still nothing is POSTed");
  await act(async () => c.mock.timers.tick(10 * 1000));
  assert.deepEqual(titles(toasts(m.box)), [], "the toast leaves after its time");
  assert.deepEqual(titles(bell(m.box)), ["Info The board's server was not answering for 1m."], "the bell keeps it");
  assert.deepEqual(left, [], "the page's onLeave never gets the kit's own info");
  m.done();
});

test("a message queued while the server is down is posted to the url it was queued with, also when the page has moved to another url", async (c) => {
  c.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-25T09:14:05Z") });
  const s = server();
  const m = await mount({ answers: false, events: [], url: "/api/projects/garden/notices" });
  s.answer = (req) => ({ apiVersion: "shop/v5", kind: "NoticeShown", data: told(req, 1) });
  let first = "pending";
  await act(async () => { m.page.api.notify({ text: "Saved the garden", meaning: "success" }).then((r) => (first = r)); });
  await m.draw({ answers: false, events: [], url: "/api/projects/orchard/notices" });
  await m.draw({ answers: true, events: [], url: "/api/projects/orchard/notices" });
  await act(async () => {});
  assert.deepEqual(first, told(s.sent[0], 1), "it resolves with the notice.shown its own url answered");
  assert.deepEqual(s.sent.map((r) => [r.url, r.body.text]), [["/api/projects/garden/notices", "Saved the garden"],
    ["/api/projects/orchard/notices", "The board's server was not answering for 0s."]], "the info goes to the url of the moment it is queued, once the server answers");
  m.done();
});

test("a notice whose POST is lost resolves with the notice.shown its resend gets", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const s = server();
  s.answer = (req) => ({ apiVersion: "shop/v5", kind: "NoticeShown", data: told(req, 7) });
  s.lost.push(Promise.resolve());
  const m = await mount({ answers: true, events: [] });
  let shown = "pending";
  await act(async () => { m.page.api.notify({ text: "Arranged 6 boxes", meaning: "success" }).then((r) => (shown = r)); });
  assert.equal(shown, "pending");
  await act(async () => c.mock.timers.tick(2000));
  assert.equal(s.sent.length, 1, "resent on the timer");
  assert.deepEqual(shown, told(s.sent[0], 7));
  m.done();
});

test("a question whose answer body stalls is cut off after 10 seconds, so the messages behind it are still sent", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const sent = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push(body.text);
    if (body.meaning !== "question") return { ok: true, status: 200, json: async () => null };
    return { ok: true, status: 200, json: () => stopped(init.signal) };
  };
  const m = await mount({ answers: true, events: [] });
  let answer;
  await act(async () => { m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }).then((a) => (answer = a)); });
  await act(async () => { m.page.api.notify({ text: "Saved the board", meaning: "success" }); });
  assert.deepEqual(sent, ["Leave with unsaved changes?"], "the body is still being read");
  await act(async () => c.mock.timers.tick(10000));
  assert.deepEqual(sent, ["Leave with unsaved changes?", "Saved the board"], "the flush goes on once the body is cut off");
  await act(async () => c.mock.timers.tick(10000));
  assert.deepEqual(answer, { asked: false }, "with no notice.asked it settles as not asked");
  m.done();
});

test("with no url only the newest outage info is kept, and it is dropped once a url is given", async (c) => {
  c.mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2026-12-25T09:14:05Z") });
  const s = server();
  const m = await mount({ answers: false, events: [], url: null });
  await act(async () => c.mock.timers.tick(60 * 1000));
  await m.draw({ answers: true, events: [], url: null });
  await m.draw({ answers: false, events: [], url: null });
  await act(async () => c.mock.timers.tick(2 * 60 * 1000));
  await m.draw({ answers: true, events: [], url: null });
  await act(async () => {});
  assert.deepEqual(titles(bell(m.box)), ["Info The board's server was not answering for 2m."], "the newest only");
  assert.deepEqual(titles(toasts(m.box)), ["Info The board's server was not answering for 2m."]);
  await m.draw({ answers: true, events: [], url: "/api/projects/garden/notices" });
  assert.deepEqual(m.page.api.waiting, [], "dropped once a url is given");
  assert.deepEqual(titles(toasts(m.box)), []);
  assert.equal(s.calls, 0, "and never POSTed");
  m.done();
});

test("notify() and ask() called after the page went away settle at once and send nothing", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [] });
  const api = m.page.api;
  m.done();
  assert.equal(await api.notify({ text: "Saved the board", meaning: "success" }), undefined);
  assert.deepEqual(await api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }), { asked: false });
  assert.equal(s.calls, 0);
});

test("a notice whose answer body stalls resolves with undefined after 10 seconds, counts as sent, and the next notice is still sent", async (c) => {
  c.mock.timers.enable({ apis: ["setTimeout"] });
  const sent = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push(body.text);
    if (sent.length === 1) return { ok: true, status: 200, json: () => stopped(init.signal) };
    return { ok: true, status: 200, json: async () => null };
  };
  const m = await mount({ answers: true, events: [] });
  let first = "pending", second = "pending";
  await act(async () => {
    m.page.api.notify({ text: "Saved the board", meaning: "success" }).then((r) => (first = r));
    m.page.api.notify({ text: "Moved a card", meaning: "info" }).then((r) => (second = r));
  });
  assert.deepEqual(sent, ["Saved the board"], "the body is still being read");
  assert.equal(first, "pending");
  await act(async () => c.mock.timers.tick(10000));
  assert.equal(first, undefined, "sent, with no notice.shown");
  assert.deepEqual(sent, ["Saved the board", "Moved a card"], "not sent again, and the queue goes on");
  assert.equal(second, undefined);
  m.done();
});

test("ask() with url \"\" settles as not asked and sends nothing", async () => {
  const s = server();
  const m = await mount({ answers: true, events: [], url: "" });
  const answer = await act(async () => m.page.api.ask({ text: "Leave with unsaved changes?", choices: [{ value: "stay", label: "Stay" }] }));
  assert.deepEqual(answer, { asked: false });
  assert.equal(s.calls, 0);
  assert.equal(m.box.querySelector("dialog"), null);
  m.done();
});
