// Tests YamlEditor in a browser-like DOM (jsdom): it asks the app's schema and check routes by the text's header, and the app gives the text and writes it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, FormData: dom.window.FormData, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.HTMLElement = dom.window.HTMLElement;
const { createElement: h, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { YamlEditor } = await import("./index.js");

async function mount(el) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(el));
  await settle();
  return { box, done: () => { root.unmount(); box.remove(); } };
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const rest = () => act(async () => { await new Promise((r) => setTimeout(r, 350)); });
const press = (form, button) => act(async () => form.requestSubmit(button));
const type = (el, value) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
});

// bedSchema and pathSchema are invented DocumentSchema answers (contracts' mankit/v4 document-schema), one per document kind.
const garden = "example/garden/v1";
const documentSchema = (kind, properties) => {
  const id = `https://schemas.example/garden/v1/${kind.toLowerCase()}.schema.json`;
  return { kind: "DocumentSchema", errors: [], data: { apiVersion: garden, kind, schema: id, schemas: { [id]: { $id: id, type: "object", properties } } } };
};
const bedSchema = documentSchema("Bed", { apiVersion: { type: "string" }, kind: { type: "string" }, plant: { title: "Plant", enum: ["fern", "moss"] } });
const pathSchema = documentSchema("Path", { apiVersion: { type: "string" }, kind: { type: "string" }, stones: { title: "Stones", type: "integer" } });
const check = (...problems) => ({ kind: "DocumentCheck", errors: [], data: { apiVersion: garden, kind: "Bed", problems } });
const bed = `apiVersion: ${garden}\nkind: Bed\nplant: fern\n`;

// app answers the schema and check routes as an app does: answer(method, url, body) gives [status, body]; every request is kept.
function app(answer) {
  const sent = [];
  globalThis.fetch = async (url, opts = {}) => {
    const req = { method: opts.method || "GET", url, body: opts.body };
    sent.push(req);
    const [status, body] = answer(req);
    return { ok: status < 300, status, json: async () => { if (body === undefined) throw new Error("no JSON"); return body; } };
  };
  return sent;
}
const notFound = () => [404, undefined];
const schemaApp = (schemasByKind, problems = () => []) => app((r) => {
  if (r.method === "POST") return [200, check(...problems(JSON.parse(r.body).text))];
  const kind = decodeURIComponent(new URL(r.url, "http://localhost").searchParams.get("kind") || "");
  return schemasByKind[kind] ? [200, schemasByKind[kind]] : notFound();
});
const asked = (sent) => sent.map((r) => r.method + " " + r.url);
const saveButton = (m) => m.box.querySelector(".ui-config-acts button[type=submit]");
const reloadButton = (m) => [...m.box.querySelectorAll(".ui-config-acts button")].find((b) => b.textContent === "Reload");

test("it reads the schema by the text's header and checks the text through the check route, without a kind for a text that has a header", async () => {
  const sent = schemaApp({ [`${garden}:Bed`]: bedSchema }, (text) => (text.includes("rose") ? [{ line: 3, path: "/plant", detail: "plant must be fern or moss" }] : []));
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: bed, onSave: () => {} }));
  assert.deepEqual(asked(sent), [`GET /api/schemas?kind=${encodeURIComponent(garden + ":Bed")}`]);
  assert.ok(m.box.querySelector(".ui-seg"), "the schema draws the Form switch");
  await type(m.box.querySelector("textarea"), bed.replace("fern", "rose"));
  await rest();
  await settle();
  assert.deepEqual(sent.at(-1), { method: "POST", url: "/api/schemas/check", body: JSON.stringify({ text: bed.replace("fern", "rose") }) });
  assert.deepEqual([...m.box.querySelectorAll(".ui-config-lines li[data-tone=bad]")].map((li) => [li.textContent, li.getAttribute("title")]), [["3", "plant must be fern or moss"]]);
  assert.equal(saveButton(m).disabled, true);
  m.done();
});

test("when the header changes the schema is read again, and the old kind's schema is not used meanwhile", async () => {
  const sent = schemaApp({ [`${garden}:Bed`]: bedSchema, [`${garden}:Path`]: pathSchema });
  const m = await mount(h(YamlEditor, { title: "Garden", name: "garden.yaml", text: bed }));
  await type(m.box.querySelector("textarea"), `apiVersion: ${garden}\nkind: Path\n`);
  assert.equal(m.box.querySelector(".ui-seg"), null, "Bed's schema is not Path's");
  await rest();
  await settle();
  assert.deepEqual(asked(sent).filter((r) => r.startsWith("GET")), [`GET /api/schemas?kind=${encodeURIComponent(garden + ":Bed")}`, `GET /api/schemas?kind=${encodeURIComponent(garden + ":Path")}`]);
  await act(async () => m.box.querySelector(".ui-seg button:first-child").click());
  assert.ok([...m.box.querySelectorAll("label")].some((l) => l.textContent === "Stones"), "the form is drawn from Path's schema");
  m.done();
});

test("a headerless text is asked by the kind the app gives, at the app's base URL, for the schema and the check", async () => {
  const sent = schemaApp({ [`${garden}:Bed`]: bedSchema });
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: "plant: fern\n", schemas: "/garden/api/schemas", kind: `${garden}:Bed` }));
  await type(m.box.querySelector("textarea"), "plant: moss\n");
  await rest();
  await settle();
  const kind = "?kind=" + encodeURIComponent(garden + ":Bed");
  assert.deepEqual(asked(sent), ["GET /garden/api/schemas" + kind, "POST /garden/api/schemas/check" + kind]);
  m.done();
});

test("with no schema (a headerless text with no kind, or an app that answers 404) it is a plain editor that never blocks", async () => {
  let sent = app(notFound);
  let m = await mount(h(YamlEditor, { title: "Notes", name: "notes.yaml", text: "plant: fern\n" }));
  assert.deepEqual(sent, [], "nothing to ask by");
  m.done();
  sent = app(notFound);
  m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: bed, onSave: () => {} }));
  await type(m.box.querySelector("textarea"), bed.replace("fern", "rose"));
  await rest();
  assert.deepEqual(asked(sent), [`GET /api/schemas?kind=${encodeURIComponent(garden + ":Bed")}`], "no check is sent");
  assert.equal(m.box.querySelector(".ui-seg"), null);
  assert.equal(saveButton(m).disabled, false);
  m.done();
});

test("form: false keeps the Form view off even with a schema", async () => {
  schemaApp({ [`${garden}:Bed`]: bedSchema });
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: bed, form: false }));
  assert.equal(m.box.querySelector(".ui-seg"), null);
  assert.ok(m.box.querySelector("textarea"));
  m.done();
});

test("Save hands the app the text and the text it replaces, and shows the saved text; the editor writes nothing itself", async () => {
  const sent = app(notFound);
  const saves = [];
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: "plant: fern\n", onSave: async (text, replaces) => { saves.push([text, replaces]); return { text: text + "# saved\n" }; } }));
  await type(m.box.querySelector("textarea"), "plant: moss\n");
  const form = m.box.querySelector("form");
  await press(form, saveButton(m));
  await settle();
  assert.deepEqual(saves, [["plant: moss\n", "plant: fern\n"]]);
  assert.equal(m.box.querySelector("textarea").value, "plant: moss\n# saved\n");
  assert.deepEqual(sent, [], "no request of its own");
  await press(form, saveButton(m));
  await settle();
  assert.deepEqual(saves[1], ["plant: moss\n# saved\n", "plant: moss\n# saved\n"], "the saved text is what the next save replaces");
  m.done();
});

test("a 400's problems are drawn at their at[].line, and go when the text differs", async () => {
  app(notFound);
  const problem = (detail, ...lines) => ({ type: "refused", detail, at: lines.map((line) => ({ file: "bed.yaml", line, path: "/plant" })) });
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: "plant: fern\nrows: 3\n", onSave: async () => ({ errors: [problem("plant must be fern or moss", 1), problem("rows must be even", 2, 0)] }) }));
  const form = m.box.querySelector("form");
  await press(form, saveButton(m));
  await settle();
  assert.deepEqual([...m.box.querySelectorAll(".ui-config-lines li[data-tone=bad]")].map((li) => [li.textContent, li.getAttribute("title")]), [["1", "plant must be fern or moss"], ["2", "rows must be even"]]);
  assert.deepEqual([...m.box.querySelectorAll("#document-errors li")].map((li) => li.textContent), ["Line 1 plant must be fern or moss", "Line 2 rows must be even", "rows must be even"]);
  await type(m.box.querySelector("textarea"), "plant: moss\nrows: 4\n");
  assert.equal(m.box.querySelector("#document-errors"), null);
  m.done();
});

test("a 409 says changed meanwhile with Save again and Reload; Reload of an edited text asks first, then shows the app's text", async () => {
  app(notFound);
  const reloads = [];
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: "plant: fern\n", onSave: async () => ({ changed: "the bed changed since it was read" }),
    onReload: async () => { reloads.push(1); return { text: "plant: moss\n" }; } }));
  await type(m.box.querySelector("textarea"), "plant: fern # mine\n");
  const form = m.box.querySelector("form");
  await press(form, saveButton(m));
  await settle();
  const box = m.box.querySelector(".ui-config-changed");
  assert.equal(box.querySelector("span").textContent, "the bed changed since it was read");
  assert.deepEqual([...box.querySelectorAll("button")].map((b) => b.textContent), ["Save again", "Reload"]);
  await act(async () => box.querySelector("button[type=button]").click());
  const dlg = m.box.querySelector("dialog");
  assert.equal(dlg.querySelector(".ui-dialog-title").textContent, "Drop your edits and load bed.yaml again?");
  assert.deepEqual(reloads, [], "nothing is read before the yes");
  await press(dlg.querySelector("form"), dlg.querySelector("button[value='confirm']"));
  await settle();
  assert.deepEqual(reloads, [1]);
  assert.equal(m.box.querySelector("textarea").value, "plant: moss\n");
  assert.equal(m.box.querySelector(".ui-config-changed"), null);
  await act(async () => reloadButton(m).click());
  await settle();
  assert.deepEqual(reloads, [1, 1], "an unedited text is read again at once");
  m.done();
});

test("the kind the app gives is sent on the schema read and the check even when the header names another, and the server's refusal is shown without turning Save off", async () => {
  const refusal = { kind: "Problem", errors: [{ type: "refused", reason: "kind_mismatch", detail: "the text names Path, but Bed was asked" }] };
  const sent = app((r) => (r.method === "POST" ? [400, refusal] : [200, bedSchema]));
  const text = `apiVersion: ${garden}\nkind: Path\nstones: 3\n`;
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text, kind: `${garden}:Bed`, onSave: () => {} }));
  await type(m.box.querySelector("textarea"), text + "# mine\n");
  await rest();
  await settle();
  const kind = "?kind=" + encodeURIComponent(garden + ":Bed");
  assert.deepEqual(asked(sent), ["GET /api/schemas" + kind, "POST /api/schemas/check" + kind]);
  assert.equal(m.box.querySelector(".ui-box[data-tone=warn][role=status]").textContent, "the text names Path, but Bed was asked");
  assert.equal(saveButton(m).disabled, false);
  m.done();
});

test("a save that throws, and a reload that answers a problem, show their detail", async () => {
  app(notFound);
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: "plant: fern\n", onSave: async () => { throw new Error("the disk is full"); }, onReload: async () => ({ problem: "the bed cannot be read" }) }));
  await press(m.box.querySelector("form"), saveButton(m));
  await settle();
  assert.equal(m.box.querySelector("[role=alert]").textContent, "the disk is full");
  await act(async () => reloadButton(m).click());
  await settle();
  assert.equal(m.box.querySelector("[role=alert]").textContent, "the bed cannot be read");
  m.done();
});

test("Save and Reload are off when the app gives no onSave or onReload, and busy marks a save the app has out and holds presses", async () => {
  app(notFound);
  let m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: "plant: fern\n" }));
  assert.equal(saveButton(m).disabled, true);
  assert.equal(reloadButton(m).disabled, true);
  m.done();
  const saves = [];
  m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: "plant: fern\n", busy: true, onSave: (text) => { saves.push(text); } }));
  assert.equal(saveButton(m).getAttribute("aria-busy"), "true");
  await press(m.box.querySelector("form"), saveButton(m));
  await settle();
  assert.deepEqual(saves, []);
  m.done();
});
