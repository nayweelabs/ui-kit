// Tests ConfigEditor: the Go cases drawn in React, and in a browser-like DOM (jsdom) what it reads, sends and shows for each answer of mankit's config door.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { schemas } from "./commands-server.js";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, FormData: dom.window.FormData, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.HTMLElement = dom.window.HTMLElement;
const { createElement: h, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { renderToStaticMarkup: render } = await import("react-dom/server");
const { ConfigEditor } = await import("./index.js");

const read = (name) => readFileSync(new URL(`../testdata/${name}`, import.meta.url), "utf8");
// same is markup with each tag's attributes in one order and no line breaks, since React and html/template write them in their own way.
const same = (html) => html.replace(/\n/g, "").replace(/<([a-z]+)((?:\s+[^\s=>]+(?:="[^"]*")?)*)>/g, (_, tag, attrs) => `<${tag}${(attrs.match(/\s+[^\s=>]+(?:="[^"]*")?/g) || []).map((a) => a.trim()).sort().map((a) => " " + a).join("")}>`);
// react is React's drawing in html/template's spelling; goHooks takes kit.js's data-ui-* hooks out of a Go golden, as React acts from its own clicks and submit.
const react = (html) => html.replace(/\/>/g, ">").replace(/ (disabled|open|checked|hidden)=""/g, " $1").replace(/ (spellCheck|autoComplete|autoCapitalize)=/g, (_, a) => ` ${a.toLowerCase()}=`).replace(/&#x27;/g, "&#39;").replace(/&quot;/g, "&#34;");
const goHooks = (html) => html.replace(/ data-ui-[a-z-]+(="[^"]*")?/g, "");
// clis is the commands a Go golden's actions name for kit.js (data-ui-cli), which it disables when GET /api/commands says they are CLI only.
const clis = (html) => [...html.matchAll(/ data-ui-cli="([^"]*)"/g)].map((m) => m[1]);

// The cases are the Go preview's own (written by go test -run Golden -update), so React must draw each Go golden.
for (const [name, props] of Object.entries(JSON.parse(read("golden/config-cases.json")))) {
  test(`config file ${name} draws the same markup as the Go partial`, () => {
    const golden = read(`golden/config-editor--${name}.html`);
    assert.equal(same(react(render(h(ConfigEditor, props)))), same(goHooks(golden)));
    // Save names config apply, the command React disables too; with no file there is no Save.
    assert.deepEqual(clis(golden), props.file ? ["config apply"] : []);
  });
}

async function mount(el) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(el));
  return { box, done: () => { root.unmount(); box.remove(); } };
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const press = (form, button) => act(async () => form.requestSubmit(button));
// type puts value in a text area or input as the viewer does, so React sees the change.
const type = (el, value) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
});

// door answers each mocked request in turn, as mankit's config door answers through serve's gate: [status, body, statusText]; a body left out answers no JSON.
function door(...answers) {
  const sent = [];
  globalThis.fetch = async (url, opts = {}) => {
    sent.push({ method: opts.method || "GET", url, body: opts.body });
    const [status, body, statusText = ""] = answers.shift();
    return { ok: status < 300, status, statusText, json: async () => { if (body === undefined) throw new Error("no JSON"); return body; } };
  };
  return sent;
}
const file = { path: "/home/ada/.config/example/config.yaml", text: "# example's settings\nconfirm:\n  move: yes-no\ntoken: <hidden>\nport: 7790\n", version: "sha256:3f1c0a9e8b7d6c5f4e3d2c1b0a9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a19", hidden: "<hidden>" };
const loaded = { kind: "ConfigFile", data: file, errors: [] };
const doorDoc = JSON.parse(read("config-answers.json"));
const answers = doorDoc.cases;
const question = answers[0], saved = answers.find((c) => c.want.done);

test("it reads GET /api/config and shows the path, the text with its line numbers, and the note on hidden secrets", async () => {
  const sent = door([200, loaded]);
  const m = await mount(h(ConfigEditor, {}));
  await settle();
  assert.deepEqual(sent, [{ method: "GET", url: "/api/config", body: undefined }]);
  assert.equal(m.box.querySelector(".ui-config-path").textContent, file.path);
  assert.equal(m.box.querySelector("textarea").value, file.text);
  assert.equal(m.box.querySelectorAll(".ui-config-lines li").length, 6);
  assert.equal(m.box.querySelector(".ui-config-note").textContent, "Secret values show as <hidden>. Leave one as it is and its value is kept; type over it to change it.");
  m.done();
});

test("a GET that fails shows the problem's detail, which points to config apply, and Reload reads again", async () => {
  const detail = "config.yaml line 4: the key port is written twice; mend the file by hand, or write a whole new one with example config apply";
  const sent = door([500, { kind: "Error", data: null, errors: [{ type: "failed", detail }] }], [200, loaded]);
  const m = await mount(h(ConfigEditor, {}));
  await settle();
  assert.equal(m.box.querySelector(".ui-box[role=alert]").textContent, detail);
  assert.equal(m.box.querySelector("textarea"), null, "nothing to edit");
  await act(async () => m.box.querySelector(".ui-config-acts button").click());
  await settle();
  assert.equal(sent.length, 2);
  assert.equal(m.box.querySelector("textarea").value, file.text);
  m.done();
});

test("the head shows the given actions while the file loads and when reading it fails", async () => {
  const close = h("button", { type: "button", id: "close" }, "\u2715");
  globalThis.fetch = () => new Promise(() => {});
  let m = await mount(h(ConfigEditor, { actions: close }));
  assert.equal(m.box.querySelector(".ui-config-head .ui-config-tools").lastElementChild.id, "close");
  m.done();
  door([500, { kind: "Error", data: null, errors: [{ type: "failed", detail: "unreadable" }] }]);
  m = await mount(h(ConfigEditor, { actions: close }));
  await settle();
  assert.equal(m.box.querySelector(".ui-box[role=alert]").textContent, "unreadable");
  assert.equal(m.box.querySelector(".ui-config-head .ui-config-tools").lastElementChild.id, "close");
  m.done();
});

test("Save sends PUT {text, version}, asks the Question with the name to type and no Remember, then sends again with confirm=<its id> and shows the saved file", async () => {
  const sent = door([question.status, question.body], [saved.status, saved.body]);
  const got = [];
  const m = await mount(h(ConfigEditor, { file, onSaved: (f) => got.push(f) }));
  await type(m.box.querySelector("textarea"), doorDoc.put.text);
  const form = m.box.querySelector("form");
  await press(form, form.querySelector("button[type=submit]"));
  await settle();
  assert.deepEqual(sent[0], { method: "PUT", url: "/api/config", body: JSON.stringify(doorDoc.put) });
  const dlg = m.box.querySelector("dialog");
  assert.equal(dlg.querySelector(".ui-dialog-title").textContent, question.want.question.detail);
  assert.equal(dlg.querySelector("code").textContent, "config.yaml");
  assert.equal(dlg.querySelector(".ui-check"), null, "the answer is never remembered, so nothing offers it");
  const yes = dlg.querySelector("button[value='confirm']");
  assert.equal(yes.textContent, "Save the config file");
  assert.ok(yes.disabled);
  await type(dlg.querySelector("input"), "config.yaml");
  await press(dlg.querySelector("form"), yes);
  await settle();
  assert.deepEqual(sent[1], { method: "PUT", url: "/api/config?confirm=qConfig7Hk2mPz9Lw", body: sent[0].body });
  assert.deepEqual(got, [saved.body.data]);
  assert.equal(m.box.querySelector("textarea").value, saved.body.data.text, "the text is the file as it is now");
  m.done();
});

test("actions show at the right of the head, and onDirty is true after typing and false after a save", async () => {
  const sent = door([question.status, question.body], [saved.status, saved.body]);
  const heard = [];
  const m = await mount(h(ConfigEditor, { file, actions: h("button", { type: "button", id: "close" }, "\u2715"), onDirty: (d) => heard.push(d) }));
  const tools = m.box.querySelector(".ui-config-head .ui-config-tools");
  assert.equal(tools.lastElementChild.id, "close");
  assert.deepEqual(heard, [false]);
  await type(m.box.querySelector("textarea"), doorDoc.put.text);
  assert.deepEqual(heard, [false, true]);
  const form = m.box.querySelector("form");
  await press(form, form.querySelector("button[type=submit]"));
  await settle();
  const dlg = m.box.querySelector("dialog");
  await type(dlg.querySelector("input"), "config.yaml");
  await press(dlg.querySelector("form"), dlg.querySelector("button[value='confirm']"));
  await settle();
  assert.equal(sent.length, 2);
  assert.deepEqual(heard, [false, true, false]);
  m.done();
});

test("closing the Question without its yes ends the save: nothing more is sent, the form is free and the next Save asks again", async () => {
  const sent = door([question.status, question.body], [question.status, question.body]);
  const got = [];
  const m = await mount(h(ConfigEditor, { file, onSaved: (f) => got.push(f) }));
  await type(m.box.querySelector("textarea"), "port: 1\n");
  const form = m.box.querySelector("form");
  await press(form, form.querySelector("button[type=submit]"));
  await settle();
  // Escape or the browser closes the dialog without its form's yes; jsdom draws no such close, so it is sent as the browser sends it.
  await act(async () => m.box.querySelector("dialog").dispatchEvent(new window.Event("close")));
  await settle();
  assert.equal(m.box.querySelector("dialog"), null);
  assert.equal(sent.length, 1, "no confirm is sent");
  assert.deepEqual(got, []);
  assert.equal(m.box.querySelector("textarea").value, "port: 1\n", "the edits stay");
  assert.equal(form.getAttribute("aria-busy"), null);
  await press(form, form.querySelector("button[type=submit]"));
  await settle();
  assert.equal(sent.length, 2, "the next Save is sent");
  assert.ok(m.box.querySelector("dialog"), "and asks again");
  m.done();
});

for (const c of answers) {
  test(`Save reads ${c.name} as kit.js does`, async () => {
    door([c.status, c.body, c.statusText]);
    const got = [];
    const m = await mount(h(ConfigEditor, { file, onSaved: (f) => got.push(f) }));
    const form = m.box.querySelector("form");
    await press(form, form.querySelector("button[type=submit]"));
    await settle();
    assert.equal(!!m.box.querySelector("dialog"), !!c.want.question);
    const errors = [...m.box.querySelectorAll(".ui-config-errors li")].map((li) => ({ line: li.querySelector("button") ? Number(li.querySelector("button").textContent.replace("Line ", "")) : 0, detail: li.lastChild.textContent }));
    assert.deepEqual(errors, c.want.errors || []);
    const marked = [...m.box.querySelectorAll(".ui-config-lines li[data-tone=bad]")].map((li) => [li.textContent, li.getAttribute("title")]);
    assert.deepEqual(marked, (c.want.errors || []).filter((e) => e.line).sort((a, b) => a.line - b.line).map((e) => [String(e.line), e.detail]));
    const changed = m.box.querySelector(".ui-config-changed");
    assert.equal(changed ? changed.querySelector("span").textContent : null, c.want.changed || null);
    if (changed) assert.deepEqual([...changed.querySelectorAll("button")].map((b) => [b.type, b.textContent]), [["submit", "Save again"], ["button", "Reload"]]);
    const said = m.box.querySelector(".ui-box[data-tone=bad]");
    assert.equal(said ? said.textContent : null, c.want.problem || null);
    assert.equal(m.box.querySelector("textarea").getAttribute("aria-invalid"), c.want.errors ? "true" : null);
    assert.equal(got.length, c.want.done ? 1 : 0);
    assert.equal(form.getAttribute("aria-busy"), null, "the form is free again");
    m.done();
  });
}

test("a problem's Line button selects that line in the text", async () => {
  const lined = answers.find((c) => c.want.errors);
  door([lined.status, lined.body]);
  const m = await mount(h(ConfigEditor, { file }));
  const form = m.box.querySelector("form");
  await press(form, form.querySelector("button[type=submit]"));
  await settle();
  const area = m.box.querySelector("textarea");
  await act(async () => m.box.querySelector(".ui-config-at").click());
  assert.equal(document.activeElement, area);
  assert.deepEqual([area.selectionStart, area.selectionEnd], [file.text.indexOf("port"), file.text.indexOf("port") + "port: 7790".length]);
  m.done();
});

test("the line numbers follow the text as it is typed", async () => {
  door();
  const m = await mount(h(ConfigEditor, { file }));
  await type(m.box.querySelector("textarea"), file.text + "extra: 1\nmore: 2\n");
  assert.deepEqual([...m.box.querySelectorAll(".ui-config-lines li")].map((li) => li.textContent), ["1", "2", "3", "4", "5", "6", "7", "8"]);
  m.done();
});

test("Reload of an unedited file reads it at once; of an edited one it asks first, and Cancel keeps the edits", async () => {
  const fresh = { ...file, text: "port: 7792\n" };
  const sent = door([200, { kind: "ConfigFile", data: fresh, errors: [] }], [200, { kind: "ConfigFile", data: file, errors: [] }]);
  const m = await mount(h(ConfigEditor, { file }));
  const reload = () => act(async () => [...m.box.querySelectorAll(".ui-config-acts button")].find((b) => b.textContent === "Reload").click());
  await reload();
  await settle();
  assert.equal(sent.length, 1, "nothing to drop, nothing to ask");
  assert.equal(m.box.querySelector("textarea").value, fresh.text);
  await type(m.box.querySelector("textarea"), "port: 1\n");
  await reload();
  const dlg = m.box.querySelector("dialog");
  assert.equal(dlg.querySelector(".ui-dialog-title").textContent, "Drop your edits and load the config file again?");
  assert.equal(dlg.querySelector("button[value='confirm']").getAttribute("data-variant"), "danger");
  await press(dlg.querySelector("form"), dlg.querySelector("button[value='cancel']"));
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(m.box.querySelector("textarea").value, "port: 1\n");
  await reload();
  await press(m.box.querySelector("dialog form"), m.box.querySelector("dialog button[value='confirm']"));
  await settle();
  assert.equal(sent.length, 2);
  assert.equal(m.box.querySelector("textarea").value, file.text, "the edits are dropped");
  m.done();
});

test("Save again in the changed box sends the save again, and the form never lets the browser put back old values", async () => {
  const changed = answers.find((c) => c.want.changed);
  const sent = door([changed.status, changed.body], [question.status, question.body]);
  const m = await mount(h(ConfigEditor, { file }));
  const form = m.box.querySelector("form");
  assert.equal(form.getAttribute("autocomplete"), "off");
  await press(form, form.querySelector(".ui-config-acts button[type=submit]"));
  await settle();
  await press(form, m.box.querySelector(".ui-config-changed button[type=submit]"));
  await settle();
  assert.equal(document.activeElement, m.box.querySelector("textarea"), "the focus goes to the text, not with the button");
  assert.equal(sent.length, 2);
  assert.equal(sent[1].body, sent[0].body);
  assert.equal(m.box.querySelector(".ui-config-changed"), null, "the box goes with the next try");
  assert.ok(m.box.querySelector("dialog"), "the second try asks the Question");
  m.done();
});

test("a 409 changed without a detail says its message, else what the server answered, as kit.js does", async () => {
  for (const [problem, want] of [[{ type: "refused", reason: "changed", message: "the config moved on" }, "the config moved on"], [{ type: "refused", reason: "changed" }, "The server answered 409 Conflict"]]) {
    door([409, { kind: "Error", data: null, errors: [problem] }, "Conflict"]);
    const m = await mount(h(ConfigEditor, { file }));
    const form = m.box.querySelector("form");
    await press(form, form.querySelector("button[type=submit]"));
    await settle();
    assert.equal(m.box.querySelector(".ui-config-changed span").textContent, want);
    m.done();
  }
});

// bundle is an invented DocumentSchema whose cross-file $ref uses an older address, to prove lookup by every $id the bundle holds.
const base = "https://schemas.example.test/base/v1/base-config.schema.json";
const older = "https://old.example.test/shared/base-config.schema.json";
const root = "https://schemas.example.test/app/v1/app-config.schema.json";
const baseSchema = { $id: base, type: "object", required: ["port"],
  properties: { port: { type: "integer", description: "Port the server listens on.", examples: [7790] }, confirm: { $ref: "#/$defs/confirm" }, hosts: { type: "array", items: { enum: ["alpha.example", "beta.example"] } } },
  $defs: { confirm: { type: "object", description: "How each change asks.", properties: { move: { $ref: "#/$defs/style", description: "How a move asks." }, delete: { $ref: "#/$defs/style", examples: ["name", "first line\nsecond line"] } } },
    style: { type: "string", enum: ["name", "yes-no", "never"] } } };
const bundle = { apiVersion: "example/app/config/v1", kind: "Config", schema: root + "#/$defs/file", schemas: {
  [root]: { $id: root, $defs: { file: { type: "object", allOf: [{ $ref: older }], required: ["theme"], unevaluatedProperties: false,
    properties: { theme: { description: "Colour scheme of the pages.", enum: ["light", "dark"] } } } } },
  [base]: baseSchema,
  [older]: baseSchema,
} };
// schemaApp answers the schema routes as an app that has them: GET the bundle, and each check with check(text), [status, body].
const schemaApp = (check, given = bundle) => {
  schemas.reset();
  schemas.answer = (url, opts) => (opts.method === "POST" ? check(JSON.parse(opts.body).text) : [200, { kind: "DocumentSchema", data: given, errors: [] }]);
};
const fileCheck = (...problems) => [200, { kind: "DocumentCheck", data: { apiVersion: "example/app/config/v1", kind: "Config", problems }, errors: [] }];
const rest = () => act(async () => { await new Promise((r) => setTimeout(r, 350)); });
const saveButton = (m) => m.box.querySelector(".ui-config-acts button[type=submit]");
const hints = (m) => [...m.box.querySelectorAll(".ui-config-hint code")].map((c) => c.textContent);
// ask presses Ctrl+Space, which opens the suggestions where no word is typed yet.
const ask = (m) => act(async () => m.box.querySelector("textarea").dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: " ", code: "Space", ctrlKey: true })));
const edit = async (text) => {
  door();
  const m = await mount(h(ConfigEditor, { file: { ...file, text: "" } }));
  await settle();
  await type(m.box.querySelector("textarea"), text);
  return m;
};

test("an app with no schema route keeps today's editor: no check is sent and Save stays on", async () => {
  schemas.reset();
  const m = await edit("port: nope\n");
  await rest();
  assert.deepEqual(schemas.sent.map((r) => r.method + " " + r.url), ["GET /api/schemas?kind=Config"]);
  assert.equal(saveButton(m).disabled, false);
  assert.equal(m.box.querySelector(".ui-config-hints"), null);
  assert.equal(m.box.querySelector(".ui-config-here"), null);
  m.done();
});

test("the kind prop asks the schema and the check by that kind, version and all", async () => {
  schemaApp(() => fileCheck());
  door();
  const m = await mount(h(ConfigEditor, { file: { ...file, text: "" }, kind: "example/app/config/v2:Config" }));
  await settle();
  await type(m.box.querySelector("textarea"), "theme: dark\n");
  await rest();
  await settle();
  const kind = "?kind=" + encodeURIComponent("example/app/config/v2:Config");
  assert.deepEqual(schemas.sent.map((r) => r.method + " " + r.url), ["GET /api/schemas" + kind, "POST /api/schemas/check" + kind]);
  m.done();
});

test("after a pause in typing the text is checked; its problems mark their lines and turn Save off until a check finds none", async () => {
  schemaApp((text) => (text.includes("nope") ? fileCheck({ line: 2, path: "/port", detail: "port must be a whole number" }, { line: 0, path: "", detail: "theme is missing" }) : fileCheck()));
  const m = await edit("theme: dark\nport: nope\n");
  await rest();
  await settle();
  const posts = schemas.sent.filter((r) => r.method === "POST");
  assert.deepEqual(posts.at(-1), { method: "POST", url: "/api/schemas/check?kind=Config", body: JSON.stringify({ text: "theme: dark\nport: nope\n" }) });
  assert.deepEqual([...m.box.querySelectorAll(".ui-config-lines li[data-tone=bad]")].map((li) => [li.textContent, li.getAttribute("title")]), [["2", "port must be a whole number"]]);
  assert.deepEqual([...m.box.querySelectorAll("#config-file-problems li")].map((li) => li.textContent), ["Line 2 port must be a whole number", "theme is missing"]);
  assert.equal(saveButton(m).disabled, true);
  assert.equal(m.box.querySelector("textarea").getAttribute("aria-invalid"), "true");
  await type(m.box.querySelector("textarea"), "theme: dark\nport: 7790\n");
  assert.equal(saveButton(m).disabled, false, "the problems were for the text before");
  await rest();
  await settle();
  assert.equal(saveButton(m).disabled, false);
  assert.equal(m.box.querySelector("#config-file-problems"), null);
  m.done();
});

test("typing within the pause sends one check, and a late clean answer for an older text never hides the problems of the text as it is", async () => {
  const problem = { line: 1, path: "/port", detail: "port must be a whole number" };
  schemaApp((text) => (text.includes("nope") ? new Promise((r) => setTimeout(() => r(fileCheck()), 600)) : fileCheck(problem)));
  const m = await edit("port: 1\n");
  await type(m.box.querySelector("textarea"), "port: nope\n");
  await rest();
  assert.deepEqual(schemas.sent.filter((r) => r.method === "POST").map((r) => r.body), [JSON.stringify({ text: "port: nope\n" })]);
  await type(m.box.querySelector("textarea"), "port: 7790\n");
  await rest();
  await settle();
  assert.equal(saveButton(m).disabled, true, "the newer text's problem answered at once");
  await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
  await settle();
  assert.equal(schemas.sent.filter((r) => r.method === "POST").length, 2);
  assert.equal(saveButton(m).disabled, true, "the late clean answer for the older text is dropped");
  assert.deepEqual([...m.box.querySelectorAll("#config-file-problems li")].map((li) => li.textContent), ["Line 1 port must be a whole number"]);
  m.done();
});

test("a check that fails never turns Save off", async () => {
  schemaApp(() => [500, { kind: "Error", data: null, errors: [{ type: "failed", detail: "broken" }] }]);
  const m = await edit("port: nope\n");
  await rest();
  await settle();
  assert.equal(schemas.sent.filter((r) => r.method === "POST").length, 1);
  assert.equal(saveButton(m).disabled, false);
  assert.equal(m.box.querySelector("#config-file-problems"), null);
  m.done();
});

test("on a new line the suggestions are the keys not yet written there, required first, from both schemas", async () => {
  schemaApp(() => fileCheck());
  const m = await edit("port: 7790\n");
  assert.deepEqual(hints(m), ["theme", "confirm", "hosts"], "a new line shows the keys at once");
  assert.equal(m.box.querySelector(".ui-config-hint[aria-selected=true]"), null, "but chooses none, so Enter and Tab stay the text's own");
  await ask(m);
  assert.deepEqual(hints(m), ["theme", "confirm", "hosts"]);
  assert.equal(m.box.querySelector(".ui-config-hint").getAttribute("title"), "Colour scheme of the pages.");
  await type(m.box.querySelector("textarea"), "port: 7790\nconfirm:\n  ");
  await ask(m);
  assert.deepEqual(hints(m), ["move", "delete"], "under a key the suggestions are that key's own, through its $ref");
  await type(m.box.querySelector("textarea"), "port: 7790\nconfirm:\n  move: name\n  d");
  assert.deepEqual(hints(m), ["delete"], "a typed start narrows them");
  m.done();
});

test("at a value the suggestions are its allowed values and examples, and picking one writes it at the caret", async () => {
  schemaApp(() => fileCheck());
  const m = await edit("theme:");
  await ask(m);
  assert.deepEqual(hints(m), ["light", "dark"]);
  await act(async () => [...m.box.querySelectorAll(".ui-config-hint")].find((b) => b.querySelector("code").textContent === "dark").click());
  const area = m.box.querySelector("textarea");
  assert.equal(area.value, "theme: dark");
  assert.equal(document.activeElement, area);
  assert.equal(area.selectionStart, "theme: dark".length);
  await type(area, "port: ");
  await ask(m);
  assert.deepEqual(hints(m), ["7790"]);
  m.done();
});

test("a multi-line example is never a suggestion, as it cannot be written on the caret's line", async () => {
  schemaApp(() => fileCheck());
  const m = await edit("confirm:\n  delete:");
  await ask(m);
  assert.deepEqual(hints(m), ["name", "yes-no", "never"]);
  m.done();
});

test("in a list item the suggestions are the item's allowed values", async () => {
  schemaApp(() => fileCheck());
  const m = await edit("hosts:\n  - alpha.example\n  - b");
  assert.deepEqual(hints(m), ["beta.example"]);
  m.done();
});

test("the note says what the schema tells of the place at the caret: its path, type, description and allowed values", async () => {
  schemaApp(() => fileCheck());
  const m = await edit("confirm:\n  move: y");
  assert.equal(m.box.querySelector(".ui-config-here").textContent, "confirm.move · string · How a move asks. · one of name, yes-no, never");
  assert.deepEqual(hints(m), ["yes-no"]);
  const area = m.box.querySelector("textarea");
  assert.equal(area.getAttribute("aria-describedby"), "config-file-here config-file-keys", "the note and the keys line describe the text instead of being read at every key");
  assert.equal(m.box.querySelector(".ui-config-here").getAttribute("aria-live"), null);
  assert.equal(m.box.querySelector(".ui-config-hints").getAttribute("aria-label"), "1 suggestion");
  await act(async () => {
    area.setSelectionRange(3, 3);
    area.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true }));
  });
  assert.equal(m.box.querySelector(".ui-config-here").textContent, "confirm · object · How each change asks.");
  m.done();
});

// formBundle is an invented DocumentSchema with one field of every kind the form draws.
const formRoot = "https://schemas.example.test/form/v1/form-config.schema.json";
const formBundle = { apiVersion: "example/app/config/v1", kind: "Config", schema: formRoot, schemas: { [formRoot]: { $id: formRoot, type: "object", properties: {
  name: { type: "string", title: "Name", description: "Shown in the top bar." },
  port: { type: "integer", title: "Port" },
  ratio: { type: "number", title: "Ratio" },
  theme: { title: "Theme", enum: ["light", "dark"] },
  accent: { type: "string", title: "Accent", pattern: "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$" },
  ink: { type: "string", title: "Ink", format: "color" },
  open: { type: "boolean", title: "Open at start" },
  confirm: { type: "object", title: "Confirm", description: "How each change asks.", properties: { move: { title: "Move", enum: ["name", "yes-no", "never"] } } },
  hosts: { type: "array", title: "Hosts", items: { type: "string" } },
} } } };
const formText = "# invented settings\nname: Alpha # shown name\ntheme: dark\naccent: \"#3a6ea5\"\nopen: true\nconfirm:\n  move: yes-no\nhosts:\n  - alpha.example\n";
const toForm = (m) => act(async () => m.box.querySelector(".ui-seg button:first-child").click());
const toYaml = (m) => act(async () => m.box.querySelector(".ui-seg button:last-child").click());
const formEdit = async (text) => {
  schemaApp(() => fileCheck(), formBundle);
  const m = await edit(text);
  await toForm(m);
  return m;
};
const fieldOf = (m, label) => [...m.box.querySelectorAll("#config-file-form label")].find((l) => l.textContent === label).parentElement;
// addField adds a field not written from its card's "+ add a field" (the top card is under the file's name).
async function addField(m, card, key) {
  await act(async () => m.box.querySelector(`#config-file-form button[aria-label="Add a field to ${card}"]`).click());
  await act(async () => m.box.querySelector(`#config-file-form button[aria-label="Add ${key} to ${card}"]`).click());
}

test("with a schema the Form view draws a field of each kind, labelled from the schema, its description in the label's popup", async () => {
  const m = await formEdit(formText);
  assert.deepEqual([...m.box.querySelectorAll(".ui-seg button")].map((b) => [b.textContent, b.getAttribute("aria-pressed")]), [["Form", "true"], ["YAML", "false"]]);
  assert.equal(m.box.querySelector("textarea"), null);
  assert.equal(fieldOf(m, "Name").querySelector("input").value, "Alpha");
  assert.equal(fieldOf(m, "Name").querySelector(".ui-form-help").textContent, "Shown in the top bar.");
  assert.equal(fieldOf(m, "Name").querySelector(".ui-hint"), null, "only errors show under a control");
  assert.deepEqual([...fieldOf(m, "Theme").querySelectorAll("[role=radio]")].map((o) => o.textContent), ["light", "dark"], "a few values are a segmented choice");
  assert.equal(fieldOf(m, "Theme").querySelector("[aria-checked=true]").textContent, "dark");
  assert.equal(fieldOf(m, "Accent").querySelector("input[type=color]").value, "#3a6ea5", "a hex pattern makes a colour field");
  assert.equal(fieldOf(m, "Accent").querySelector("input[type=color]").hasAttribute("data-empty"), false);
  assert.equal(fieldOf(m, "Open at start").querySelector("[role=switch]").getAttribute("aria-checked"), "true");
  const sections = [...m.box.querySelectorAll("#config-file-form fieldset")];
  assert.deepEqual(sections.map((f) => f.querySelector("legend").textContent), ["Confirm", "Hosts"]);
  assert.equal(sections[0].querySelector(".ui-form-help").textContent, "How each change asks.");
  assert.equal(fieldOf(m, "Move").querySelector("[aria-checked=true]").textContent, "yes-no");
  assert.equal(fieldOf(m, "Item 1").querySelector("input").value, "alpha.example");
  assert.equal(sections[1].querySelector(".ui-form-add button").textContent, "+ add a host", "the add names the item from the key, in the singular");
  assert.equal(sections[1].querySelector(".ui-form-key").textContent, "hosts · 1", "a list's key says how many it holds");
  await act(async () => m.box.querySelector('#config-file-form button[aria-label="Add a field to config.yaml"]').click());
  assert.deepEqual([...m.box.querySelectorAll(".ui-form-offer button")].map((b) => b.getAttribute("aria-label")), ["Add port to config.yaml", "Add ratio to config.yaml", "Add ink to config.yaml"], "fields not written are offered, not drawn");
  await act(async () => m.box.querySelector('#config-file-form button[aria-label="Add port to config.yaml"]').click());
  assert.equal(fieldOf(m, "Port").querySelector("input").value, "0", "an added number starts at its minimum, else 0, so the schema takes it");
  await addField(m, "config.yaml", "ink");
  assert.equal(fieldOf(m, "Ink").querySelector("input[type=color]").hasAttribute("data-empty"), true, "format color makes one too, drawn empty while it holds no colour");
  m.done();
});

test("editing fields writes the YAML text and keeps its comments and order", async () => {
  const m = await formEdit(formText);
  await type(fieldOf(m, "Name").querySelector("input"), "Beta");
  await addField(m, "config.yaml", "port");
  await type(fieldOf(m, "Port").querySelector("input"), "7790");
  await act(async () => fieldOf(m, "Open at start").querySelector("[role=switch]").click());
  await act(async () => fieldOf(m, "Move").querySelector("[data-value=name]").click());
  await act(async () => [...m.box.querySelectorAll("#config-file-form fieldset")][1].querySelector("button").click());
  await type(fieldOf(m, "Item 2").querySelector("input"), "beta.example");
  await toYaml(m);
  assert.equal(m.box.querySelector("textarea").value,
    "# invented settings\nname: Beta # shown name\ntheme: dark\naccent: \"#3a6ea5\"\nopen: false\nconfirm:\n  move: name\nhosts:\n  - alpha.example\n  - beta.example\nport: 7790\n");
  m.done();
});

test("emptying a number field keeps its key, and Remove takes the key out of the text", async () => {
  const m = await formEdit("name: Alpha\nport: 7790\n");
  await type(fieldOf(m, "Port").querySelector("input"), "");
  await toYaml(m);
  assert.equal(m.box.querySelector("textarea").value, "name: Alpha\nport:\n", "emptied, the key stays in its place");
  await toForm(m);
  await act(async () => fieldOf(m, "Port").querySelector('button[aria-label="Remove Port"]').click());
  await toYaml(m);
  assert.equal(m.box.querySelector("textarea").value, "name: Alpha\n");
  m.done();
});

test("clearing a number in a list keeps the item, empty", async () => {
  const numbers = structuredClone(formBundle);
  numbers.schemas[formRoot].properties.hosts.items = { type: "integer" };
  schemaApp(() => fileCheck(), numbers);
  const m = await edit("hosts:\n  - 1\n  - 2\n");
  await toForm(m);
  await type(fieldOf(m, "Item 1").querySelector("input"), "");
  assert.equal(fieldOf(m, "Item 2").querySelector("input").value, "2");
  await toYaml(m);
  assert.equal(m.box.querySelector("textarea").value, "hosts:\n  - \n  - 2\n");
  m.done();
});

test("a number field writes a YAML number as typed", async () => {
  for (const [field, typedText] of [["Ratio", "1.50"], ["Ratio", "1e3"], ["Port", "0x10"]]) {
    const m = await formEdit("name: Alpha\n");
    await addField(m, "config.yaml", field.toLowerCase());
    const input = () => fieldOf(m, field).querySelector("input");
    await type(input(), typedText.slice(0, 2));
    assert.equal(input().value, typedText.slice(0, 2), "a number still being typed stays as typed");
    await type(input(), typedText);
    assert.equal(input().value, typedText);
    await toYaml(m);
    assert.equal(m.box.querySelector("textarea").value, `name: Alpha\n${field.toLowerCase()}: ${typedText}\n`);
    m.done();
  }
});

test("a new item of a list of sections is written in block style", async () => {
  const sections = structuredClone(formBundle);
  sections.schemas[formRoot].properties.hosts.items = { type: "object", properties: { address: { type: "string", title: "Address" } } };
  schemaApp(() => fileCheck(), sections);
  const m = await edit("hosts: []\n");
  await toForm(m);
  await act(async () => m.box.querySelector("#config-file-at-hosts .ui-form-add button").click());
  await addField(m, "Item 1", "address");
  await type(fieldOf(m, "Address").querySelector("input"), "alpha.example");
  await toYaml(m);
  assert.equal(m.box.querySelector("textarea").value, "hosts:\n  - address: alpha.example\n");
  m.done();
});

test("list items are numbered, under the items' own title when they have one", async () => {
  const titled = structuredClone(formBundle);
  titled.schemas[formRoot].properties.hosts.items.title = "Host";
  schemaApp(() => fileCheck(), titled);
  const m = await edit("hosts:\n  - alpha.example\n  - beta.example\n");
  await toForm(m);
  assert.deepEqual([...m.box.querySelectorAll("#config-file-at-hosts label")].map((l) => l.textContent), ["Host 1", "Host 2"]);
  assert.equal(m.box.querySelector("#config-file-at-hosts .ui-hint"), null, "the items' title is no hint under each item");
  m.done();
});

test("a field under a parent written empty makes the parent a mapping and keeps its comment", async () => {
  for (const [text, want] of [["confirm:\n", "confirm:\n  move: name\n"], ["confirm: # note\n", "confirm:\n  # note\n  move: name\n"]]) {
    const m = await formEdit(text);
    await addField(m, "Confirm", "move");
    await act(async () => fieldOf(m, "Move").querySelector("[data-value=name]").click());
    await toYaml(m);
    assert.equal(m.box.querySelector("textarea").value, want);
    m.done();
  }
});

test("a section written as a list or a scalar is shown as written, with no fields", async () => {
  for (const text of ["confirm: [a, b]\n", "confirm:\n  - stage\n", "confirm: yes # keep?\n"]) {
    const m = await formEdit(text);
    const section = m.box.querySelector("#config-file-at-confirm");
    assert.equal(section.querySelector("legend").textContent, "Confirm");
    assert.equal(section.querySelector("select, input"), null, text);
    assert.equal(section.querySelector(".ui-hint:last-child").textContent, "As written in YAML; edit it there.");
    await toYaml(m);
    assert.equal(m.box.querySelector("textarea").value, text);
    m.done();
  }
});

test("switching views keeps the unsaved text, and the server's problems show in both", async () => {
  schemaApp(() => fileCheck({ line: 2, path: "/name", detail: "name is too long" }), formBundle);
  const m = await edit(formText);
  await type(m.box.querySelector("textarea"), formText.replace("Alpha", "Gamma"));
  await toForm(m);
  assert.equal(fieldOf(m, "Name").querySelector("input").value, "Gamma");
  await rest();
  await settle();
  assert.deepEqual([...m.box.querySelectorAll("#config-file-problems li")].map((li) => li.textContent), ["Line 2 name is too long"]);
  assert.equal(saveButton(m).disabled, true);
  await act(async () => m.box.querySelector(".ui-config-at").click());
  const area = m.box.querySelector("textarea");
  assert.equal(area.value, formText.replace("Alpha", "Gamma"), "the problem's line opens YAML with the text as edited");
  assert.equal(area.value.slice(area.selectionStart, area.selectionEnd), "name: Gamma # shown name");
  m.done();
});

test("a text yaml cannot read stays in YAML, and the switch says where yaml stops reading", async () => {
  const m = await formEdit("name: [Alpha\ntheme: dark\n");
  assert.equal(m.box.querySelector("#config-file-form"), null);
  assert.equal(m.box.querySelector(".ui-seg button:last-child").getAttribute("aria-pressed"), "true");
  assert.match(m.box.querySelector(".ui-box[data-tone=warn]").textContent, /^The form cannot show this text: YAML stops reading at line 2\. Mend it here, then switch to Form\.$/);
  assert.equal(m.box.querySelector("textarea").value, "name: [Alpha\ntheme: dark\n");
  m.done();
});

test("a text yaml cannot read that comes in while Form shows falls back to YAML with the note", async () => {
  const broken = "name: [Alpha\n";
  schemaApp(() => fileCheck(), formBundle);
  const sent = door([200, loaded], [200, { kind: "ConfigFile", data: { ...file, text: broken }, errors: [] }]);
  const m = await mount(h(ConfigEditor, {}));
  await settle();
  await toForm(m);
  await act(async () => [...m.box.querySelectorAll(".ui-config-acts button")].find((b) => b.textContent === "Reload").click());
  await settle();
  assert.equal(sent.length, 2);
  assert.equal(m.box.querySelector("#config-file-form"), null);
  assert.equal(m.box.querySelector("textarea").value, broken);
  assert.match(m.box.querySelector(".ui-box[data-tone=warn]").textContent, /^The form cannot show this text: /);
  m.done();
});

test("an app with no schema route has no Form switch", async () => {
  schemas.reset();
  const m = await edit("name: Alpha\n");
  assert.equal(m.box.querySelector(".ui-seg"), null);
  m.done();
});

test("a refused save's line problems go as soon as the text differs from the text that was sent", async () => {
  const lined = answers.find((c) => c.want.errors && c.want.errors.some((e) => e.line));
  door([lined.status, lined.body]);
  const m = await mount(h(ConfigEditor, { file }));
  const form = m.box.querySelector("form");
  await press(form, form.querySelector("button[type=submit]"));
  await settle();
  assert.ok(m.box.querySelector(".ui-config-lines li[data-tone=bad]"), "the refusal is drawn");
  const area = m.box.querySelector("textarea");
  await type(area, file.text + "x");
  assert.equal(m.box.querySelectorAll(".ui-config-lines li[data-tone=bad]").length, 0, "no line stays marked");
  assert.equal(m.box.querySelectorAll(".ui-config-errors").length, 0);
  assert.equal(area.getAttribute("aria-invalid"), null);
  m.done();
});

test("a refused save draws every place of every problem with its own detail, never split", async () => {
  const at = (line, path) => ({ file: "config.yaml", line, path });
  const problem = (detail, ...places) => ({ apiVersion: "naywee/contracts/problem/v2", kind: "Problem", type: "refused", detail, at: places });
  door([400, { kind: "Error", data: null, errors: [
    problem("must be a whole number, not 'x'", at(5, "/port")),
    problem("key not allowed here", at(5, "/port"), at(2, "/confirm")),
    problem("value must be one of 'a', 'b'", at(3, "/confirm/move")),
    problem("needs a value", at(0, "/token")),
  ] }]);
  const m = await mount(h(ConfigEditor, { file }));
  const form = m.box.querySelector("form");
  await press(form, form.querySelector("button[type=submit]"));
  await settle();
  const marked = [...m.box.querySelectorAll(".ui-config-lines li[data-tone=bad]")].map((li) => [li.textContent, li.getAttribute("title")]);
  assert.deepEqual(marked, [
    ["2", "key not allowed here"],
    ["3", "value must be one of 'a', 'b'"],
    ["5", "must be a whole number, not 'x'; key not allowed here"],
  ]);
  const said = [...m.box.querySelectorAll("#config-file-errors li")].map((li) => li.textContent);
  assert.ok(said.includes("needs a value"), "a place with no line is said, not drawn in the gutter");
  assert.equal(said.length, 5);
  m.done();
});
