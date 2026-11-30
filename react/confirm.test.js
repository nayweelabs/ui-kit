// Tests ConfirmForm and ConfirmSettings in a browser-like DOM (jsdom): what the viewer does, and what the form sends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, FormData: dom.window.FormData, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.HTMLElement = dom.window.HTMLElement;
const { createElement: h, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const kit = await import("./index.js");

// mount draws el into a fresh container and returns it with a cleanup.
async function mount(el) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(el));
  return { box, rerender: (next) => act(async () => root.render(next)), done: () => { root.unmount(); box.remove(); } };
}

// press submits form with button, as a click on it does.
const press = (form, button) => act(async () => form.requestSubmit(button));

// confirmForm is a ConfirmForm whose onSubmit records each send as its entries.
function confirmForm(props) {
  const sent = [];
  const el = h(kit.ConfirmForm, { id: "ask", question: "Delete card 7?", onSubmit: (data) => sent.push([...data.entries()]), ...props },
    h("button", { type: "submit", name: "do", value: "delete" }, "Delete card"));
  return { sent, el };
}

test("ConfirmForm waits for the answer: Cancel sends nothing, the verb sends once with confirm=yes", async () => {
  const { sent, el } = confirmForm();
  const m = await mount(el);
  const form = m.box.querySelector("form");
  await press(form, form.querySelector("button[name=do]"));
  assert.deepEqual(sent, [], "nothing is sent before the answer");
  const dlg = document.getElementById("ask");
  assert.equal(dlg.querySelector("button[value='confirm']").textContent, "Delete card");
  await press(dlg.querySelector("form"), dlg.querySelector("button[value='cancel']"));
  assert.deepEqual(sent, [], "Cancel sends nothing");
  await press(form, form.querySelector("button[name=do]"));
  await press(dlg.querySelector("form"), dlg.querySelector("button[value='confirm']"));
  assert.deepEqual(sent, [[["do", "delete"], ["confirm", "yes"]]]);
  assert.equal(form.querySelector("input[name=confirm]"), null, "the next send does not carry it");
  m.done();
});

test("ConfirmForm with Remember my answer ticked sends confirm=remember", async () => {
  const { sent, el } = confirmForm({ remember: true });
  const m = await mount(el);
  const form = m.box.querySelector("form");
  await press(form, form.querySelector("button[name=do]"));
  const dlg = document.getElementById("ask");
  await act(async () => dlg.querySelector(".ui-check input").click());
  await press(dlg.querySelector("form"), dlg.querySelector("button[value='confirm']"));
  assert.deepEqual(sent, [[["do", "delete"], ["confirm", "remember"]]]);
  m.done();
});

test("ConfirmForm with a name: Enter in the field confirms once the name is typed, spaces around it allowed", async () => {
  const { sent, el } = confirmForm({ confirmName: "20261102-e472" });
  const m = await mount(el);
  const form = m.box.querySelector("form");
  await press(form, form.querySelector("button[name=do]"));
  const dlg = document.getElementById("ask");
  const typed = dlg.querySelector("#ask-name");
  const type = (v) => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(typed, v);
    typed.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  const enter = () => act(async () => typed.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await type("20261102-e47");
  await enter();
  assert.deepEqual(sent, [], "almost the name sends nothing");
  await type(" 20261102-e472 ");
  await enter();
  assert.deepEqual(sent, [[["do", "delete"], ["confirm", "yes"]]]);
  m.done();
});

test("ConfirmForm's confirm button repeats the pressed button's words without its shortcut", async () => {
  const m = await mount(h(kit.ConfirmForm, { id: "ask", question: "Delete card 7?" }, h(kit.Button, { type: "submit", label: "Delete card", kbd: "d" })));
  const form = m.box.querySelector("form");
  await press(form, form.querySelector("button"));
  assert.equal(document.getElementById("ask").querySelector("button[value='confirm']").textContent, "Delete card");
  m.done();
});

test("ConfirmSettings radios follow a changed app value", async () => {
  const m = await mount(h(kit.ConfirmSettings, { types: ["move"], app: {} }));
  const checked = () => m.box.querySelector("input[name='confirm.move']:checked").value;
  assert.equal(checked(), "default");
  await m.rerender(h(kit.ConfirmSettings, { types: ["move"], app: { move: "never" } }));
  assert.equal(checked(), "never");
  m.done();
});

test("a light's link is a button: Space opens its popover as a click does, and its href stays", async () => {
  for (const el of [h(kit.LicenseLight, { href: "/settings#license", show: { state: "free" } }), h(kit.Light, { id: "gh", label: "GitHub", href: "/settings/github" })]) {
    const m = await mount(el);
    const btn = m.box.querySelector(".ui-light-btn");
    assert.equal(btn.getAttribute("role"), "button");
    assert.ok(btn.getAttribute("href").startsWith("/settings"));
    const down = new window.KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    await act(async () => btn.dispatchEvent(down));
    assert.ok(down.defaultPrevented, "Space does not scroll the page");
    assert.equal(btn.getAttribute("aria-expanded"), "true");
    assert.equal(m.box.querySelector(".ui-pop").hidden, false);
    m.done();
  }
});

// serve answers each mocked POST in turn: a status and a JSON body, as mankit's feature routes answer through serve's gate.
function serveAnswers(...answers) {
  const posts = [];
  globalThis.fetch = async (url, opts) => {
    posts.push([opts.method, url]);
    const [status, body] = answers.shift();
    return { ok: status < 300, status, statusText: "", json: async () => body };
  };
  return posts;
}
const question = (id, style = "yes_no") => ({ apiVersion: "elderlygate/contracts/question/v1", kind: "Question", data: { id, action: "change", system: false, style, detail: "Switch on the feature tracing?" }, errors: [] });
const list = { kind: "FeatureList", data: [{ id: "tracing", on: true }], errors: [] };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const tracing = [{ id: "tracing", tier: "free", on: false, by: "switch", from: "none" }];

test("a feature switch posts to mankit's route, asks serve's Question in the kit's dialog, then posts again with confirm=<its id> and hands the answer on", async () => {
  const posts = serveAnswers([428, question("q-1")], [200, list]);
  const switched = [];
  const m = await mount(h(kit.LicenseFeatures, { features: tracing, switches: { onSwitched: (l) => switched.push(l) } }));
  await act(async () => m.box.querySelector(".ui-license-switch").click());
  await settle();
  assert.deepEqual(posts, [["POST", "/api/features/tracing/enable"]], "the first post goes without a yes");
  const dlg = m.box.querySelector("dialog");
  assert.equal(dlg.querySelector(".ui-dialog-title").textContent, "Switch on the feature tracing?", "the dialog asks the Question's own words");
  assert.equal(dlg.querySelector("button[value='confirm']").textContent, "Switch on");
  await press(dlg.querySelector("form"), dlg.querySelector("button[value='confirm']"));
  await settle();
  assert.deepEqual(posts[1], ["POST", "/api/features/tracing/enable?confirm=q-1"]);
  assert.deepEqual(switched, [list.data]);
  assert.equal(m.box.querySelector("[role=alert]"), null);
  m.done();
});

test("a feature switch's Cancel posts nothing more, and a type_name Question waits for the feature's id", async () => {
  const posts = serveAnswers([428, question("q-2", "type_name")]);
  const m = await mount(h(kit.LicenseFeatures, { features: tracing, switches: true }));
  await act(async () => m.box.querySelector(".ui-license-switch").click());
  await settle();
  const dlg = m.box.querySelector("dialog");
  assert.equal(dlg.querySelector("code").textContent, "tracing");
  assert.ok(dlg.querySelector("button[value='confirm']").disabled, "no yes before the id is typed");
  await press(dlg.querySelector("form"), dlg.querySelector("button[value='cancel']"));
  await settle();
  assert.equal(posts.length, 1);
  m.done();
});

test("a feature a license keeps closed is refused before any question, and the problem's detail shows in the table", async () => {
  const detail = "the feature events needs a license or trial";
  const posts = serveAnswers([400, { kind: "Error", data: null, errors: [{ type: "refused", reason: "feature_locked", detail }] }]);
  const switched = [];
  const m = await mount(h(kit.LicenseFeatures, { features: [{ id: "events", tier: "enterprise", on: false, by: "default", from: "none" }], switches: { onSwitched: (l) => switched.push(l) } }));
  await act(async () => m.box.querySelector(".ui-license-switch").click());
  await settle();
  assert.deepEqual(posts, [["POST", "/api/features/events/enable"]]);
  assert.equal(m.box.querySelector("dialog"), null, "nothing is asked");
  assert.equal(m.box.querySelector(".ui-box[role=alert]").textContent, detail);
  assert.deepEqual(switched, []);
  m.done();
});
