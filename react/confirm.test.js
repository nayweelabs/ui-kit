// Tests ConfirmForm and ConfirmSettings in a browser-like DOM (jsdom): what the viewer does, and what the form sends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import "./commands-server.js";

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

test("ConfirmForm waits for the answer: Cancel sends nothing, the verb sends the form once, as it is", async () => {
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
  assert.deepEqual(sent, [[["do", "delete"]]]);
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
  assert.deepEqual(sent, [[["do", "delete"]]]);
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
// Each answer is [status, body, statusText]; a body left out answers no JSON. posts.sent keeps each post's body and headers.
function serveAnswers(...answers) {
  const posts = [];
  Object.defineProperty(posts, "sent", { value: [] });
  globalThis.fetch = async (url, opts) => {
    posts.push([opts.method, url]);
    posts.sent.push({ url, body: opts.body, headers: opts.headers });
    const [status, body, statusText = ""] = answers.shift();
    return { ok: status < 300, status, statusText, json: async () => { if (body === undefined) throw new Error("no JSON"); return body; } };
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

test("Remember my answer ticked on serve's Question posts again with remember=yes, so the gate stops asking for its type", async () => {
  const posts = serveAnswers([428, question("q-1")], [200, list]);
  const m = await mount(h(kit.LicenseFeatures, { features: tracing, switches: true }));
  await act(async () => m.box.querySelector(".ui-license-switch").click());
  await settle();
  const dlg = m.box.querySelector("dialog");
  await act(async () => dlg.querySelector(".ui-check input").click());
  await press(dlg.querySelector("form"), dlg.querySelector("button[value='confirm']"));
  await settle();
  assert.deepEqual(posts[1], ["POST", "/api/features/tracing/enable?confirm=q-1&remember=yes"]);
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
  const detail = "the feature publishing-events needs a license or trial";
  const posts = serveAnswers([400, { kind: "Error", data: null, errors: [{ type: "refused", reason: "feature_locked", detail }] }]);
  const switched = [];
  const m = await mount(h(kit.LicenseFeatures, { features: [{ id: "publishing-events", tier: "enterprise", on: false, by: "default", from: "none" }], switches: { onSwitched: (l) => switched.push(l) } }));
  await act(async () => m.box.querySelector(".ui-license-switch").click());
  await settle();
  assert.deepEqual(posts, [["POST", "/api/features/publishing-events/enable"]]);
  assert.equal(m.box.querySelector("dialog"), null, "nothing is asked");
  assert.equal(m.box.querySelector(".ui-box[role=alert]").textContent, detail);
  assert.deepEqual(switched, []);
  m.done();
});

test("a switch ignores presses while its post is out, and says so with aria-busy", async () => {
  let answer;
  const posts = [];
  globalThis.fetch = (url) => { posts.push(url); return new Promise((r) => { answer = r; }); };
  const switched = [];
  const m = await mount(h(kit.LicenseFeatures, { features: tracing, switches: { onSwitched: (l) => switched.push(l) } }));
  const btn = m.box.querySelector(".ui-license-switch");
  await act(async () => { btn.click(); btn.click(); });
  assert.equal(btn.getAttribute("aria-busy"), "true");
  await act(async () => btn.click());
  assert.deepEqual(posts, ["/api/features/tracing/enable"], "a busy switch posts nothing more");
  await act(async () => answer({ ok: true, status: 200, statusText: "", json: async () => list }));
  await settle();
  assert.equal(btn.getAttribute("aria-busy"), null);
  assert.deepEqual(switched, [list.data]);
  m.done();
});

// serve's gate answers, and what the kit makes of each, shared with test/kit.test.js.
const gateAnswers = JSON.parse(readFileSync(new URL("../testdata/gate-answers.json", import.meta.url), "utf8")).cases;

for (const c of gateAnswers) {
  test(`a switch reads ${c.name} as kit.js does`, async () => {
    serveAnswers([c.status, c.body, c.statusText]);
    const switched = [];
    const m = await mount(h(kit.LicenseFeatures, { features: tracing, switches: { onSwitched: (l) => switched.push(l) } }));
    await act(async () => m.box.querySelector(".ui-license-switch").click());
    await settle();
    const dlg = m.box.querySelector("dialog");
    const alert = m.box.querySelector("[role=alert]");
    if (c.want.question) {
      assert.ok(dlg, "the Question is asked");
      assert.equal(dlg.querySelector(".ui-dialog-title").textContent, c.want.question.detail);
      assert.equal(!!dlg.querySelector("input:not([type])"), c.want.question.typeName);
      assert.equal(!!dlg.querySelector(".ui-check"), c.want.question.remember);
      assert.equal(alert, null);
    } else {
      assert.equal(dlg, null, "nothing is asked");
      assert.equal(alert ? alert.textContent : null, c.want.problem || null);
    }
    assert.equal(switched.length, c.want.done ? 1 : 0);
    m.done();
  });
}

const licenseFile = '{"apiVersion":"elderlygate/mankit/license/v1","kind":"License","data":{"id":"lic-20261201-ada"}}';
const taken = { kind: "LicenseShow", data: { state: "licensed" }, errors: [] };
const addQuestion = (id) => ({ kind: "Question", data: { id, action: "settings", system: false, style: "yes_no", detail: "Keep a license and make it the active license of this app?" }, errors: [] });

// addPart mounts a LicenseAdd that records what it hands on, and fills it: the pasted text, a picked file, the org choice.
async function addPart({ pasted = "", file, org = false } = {}) {
  const added = [];
  const m = await mount(h(kit.LicenseAdd, { id: "add", open: true, onAdded: (show) => added.push(show) }));
  m.box.querySelector("textarea").value = pasted;
  if (file !== undefined) Object.defineProperty(m.box.querySelector("input[type=file]"), "files", { value: [new window.File([file], "lic.license")] });
  if (org) await act(async () => m.box.querySelector("input[value=org]").click());
  const form = m.box.querySelector("form");
  return { m, added, form, submit: () => press(form, form.querySelector("button[type=submit]")) };
}

for (const c of gateAnswers) {
  test(`adding a license reads ${c.name} as kit.js does`, async () => {
    serveAnswers([c.status, c.body, c.statusText]);
    const { m, added, form, submit } = await addPart({ pasted: licenseFile });
    await submit();
    await settle();
    const dlg = m.box.querySelector("dialog");
    const alert = form.querySelector("[role=alert]");
    if (c.want.question) {
      assert.ok(dlg, "the Question is asked");
      assert.equal(dlg.querySelector(".ui-dialog-title").textContent, c.want.question.detail);
      assert.equal(!!dlg.querySelector("input:not([type])"), c.want.question.typeName);
      assert.equal(!!dlg.querySelector(".ui-check"), c.want.question.remember);
      assert.equal(alert, null);
    } else {
      assert.equal(dlg, null, "nothing is asked");
      assert.equal(alert ? alert.textContent : null, c.want.problem || null);
    }
    assert.equal(added.length, c.want.done ? 1 : 0);
    assert.equal(form.getAttribute("aria-busy"), null, "the form is free again");
    assert.equal(form.querySelector("button[type=submit]").getAttribute("aria-busy"), null, "so is its button");
    m.done();
  });
}

test("the add form's submit button is aria-busy with the form while the post is out", async () => {
  let answer;
  globalThis.fetch = () => new Promise((r) => { answer = r; });
  const { m, form, submit } = await addPart({ pasted: licenseFile });
  await submit();
  assert.equal(form.getAttribute("aria-busy"), "true");
  assert.equal(form.querySelector("button[type=submit]").getAttribute("aria-busy"), "true");
  await act(async () => answer({ ok: true, status: 200, statusText: "", json: async () => taken }));
  await settle();
  assert.equal(form.querySelector("button[type=submit]").getAttribute("aria-busy"), null);
  m.done();
});

test("a hint says the picked file is used only while a file is picked and text is pasted", async () => {
  const { m, form } = await addPart({ pasted: "" });
  const hint = form.querySelector(".ui-license-add-hint");
  const file = form.querySelector("input[type=file]"), text = form.querySelector("textarea");
  assert.equal(hint.hidden, true);
  Object.defineProperty(file, "files", { value: [new window.File([licenseFile], "lic.license")] });
  await act(async () => { file.dispatchEvent(new window.Event("change", { bubbles: true })); });
  assert.equal(hint.hidden, true, "a file alone");
  text.value = licenseFile;
  await act(async () => { text.dispatchEvent(new window.Event("input", { bubbles: true })); });
  assert.equal(hint.hidden, false);
  m.done();
});

test("adding a license posts the pasted file as the body, asks serve's Question, then posts it again with confirm=<its id> and hands on license show", async () => {
  const posts = serveAnswers([428, addQuestion("q-7")], [200, taken]);
  const { m, added, submit } = await addPart({ pasted: licenseFile });
  await submit();
  await settle();
  assert.deepEqual(posts.sent[0], { url: "/api/licenses", body: licenseFile, headers: { Accept: "application/json", "Content-Type": "application/json" } });
  const dlg = m.box.querySelector("dialog");
  assert.equal(dlg.querySelector(".ui-dialog-title").textContent, "Keep a license and make it the active license of this app?");
  assert.equal(dlg.querySelector("button[value='confirm']").textContent, "Add the license");
  await press(dlg.querySelector("form"), dlg.querySelector("button[value='confirm']"));
  await settle();
  assert.deepEqual(posts.sent.map((p) => [p.url, p.body]), [["/api/licenses", licenseFile], ["/api/licenses?confirm=q-7", licenseFile]]);
  assert.deepEqual(added, [taken.data]);
  m.done();
});

test("a picked license file is sent as it is, and for every app it names the post carries ?org=true, then &confirm=", async () => {
  const posts = serveAnswers([428, addQuestion("q-8")], [200, taken]);
  const { m, submit } = await addPart({ file: licenseFile, pasted: "ignored", org: true });
  await submit();
  await settle();
  const dlg = m.box.querySelector("dialog");
  await press(dlg.querySelector("form"), dlg.querySelector("button[value='confirm']"));
  await settle();
  assert.deepEqual(posts.sent.map((p) => [p.url, p.body]), [["/api/licenses?org=true", licenseFile], ["/api/licenses?org=true&confirm=q-8", licenseFile]]);
  m.done();
});

test("a refused license file shows its detail in the form and asks nothing", async () => {
  const detail = "the license file's signature does not match what it holds";
  serveAnswers([400, { kind: "Error", data: null, errors: [{ type: "refused", reason: "signature", detail }] }]);
  const { m, added, submit } = await addPart({ pasted: licenseFile });
  await submit();
  await settle();
  assert.equal(m.box.querySelector("dialog"), null);
  assert.equal(m.box.querySelector("form [role=alert]").textContent, detail);
  assert.deepEqual(added, []);
  m.done();
});

test("Cancel on the add Question posts nothing more, and an empty form posts nothing at all", async () => {
  const posts = serveAnswers([428, addQuestion("q-9")]);
  const { m, added, submit } = await addPart({ pasted: licenseFile });
  await submit();
  await settle();
  const dlg = m.box.querySelector("dialog");
  await press(dlg.querySelector("form"), dlg.querySelector("button[value='cancel']"));
  await settle();
  assert.equal(posts.length, 1);
  assert.deepEqual(added, []);
  m.done();

  const none = serveAnswers();
  const e = await addPart({ pasted: "  " });
  await e.submit();
  await settle();
  assert.equal(none.length, 0);
  assert.equal(e.m.box.querySelector("form [role=alert]").textContent, "Pick a license file or paste it first.");
  e.m.done();
});

test("the add form ignores a second submit while its post is out, and says so with aria-busy", async () => {
  let answer;
  const posts = [];
  globalThis.fetch = (url) => { posts.push(url); return new Promise((r) => { answer = r; }); };
  const { m, form, added, submit } = await addPart({ pasted: licenseFile });
  await submit();
  await settle();
  assert.equal(form.getAttribute("aria-busy"), "true");
  await submit();
  await settle();
  assert.deepEqual(posts, ["/api/licenses"]);
  await act(async () => answer({ ok: true, status: 200, statusText: "", json: async () => taken }));
  await settle();
  assert.equal(form.getAttribute("aria-busy"), null);
  assert.deepEqual(added, [taken.data]);
  m.done();
});
