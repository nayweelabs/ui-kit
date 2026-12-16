// Tests YamlEditor in a browser-like DOM (jsdom): it asks the app's schema and check routes by the text's header, and the app gives the text and writes it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

// pieceSchema is an invented schema whose fields hang on if/then/else: a Fence has spec.from and spec.to, a Plot spec.rows, and a round spec a radius, else a width.
const pieceId = "https://schemas.example/garden/v1/piece.schema.json";
const pieceSchema = (kind) => ({ kind: "DocumentSchema", errors: [], data: { apiVersion: garden, kind, schema: pieceId,
  schemas: { [pieceId]: JSON.parse(readFileSync(new URL("../testdata/branch-schema.json", import.meta.url), "utf8")) } } });
const pieces = { [`${garden}:Fence`]: pieceSchema("Fence"), [`${garden}:Plot`]: pieceSchema("Plot") };
const showForm = (m) => act(async () => m.box.querySelector(".ui-seg button:first-child").click());
const labels = (m) => [...m.box.querySelectorAll(".ui-field label")].map((l) => l.textContent);

test("the Form takes only the if/then/else branch that holds for the value, nested ones too, and follows the value as it changes", async () => {
  schemaApp(pieces);
  const text = `apiVersion: ${garden}\nkind: Plot\nspec:\n  shape: square\n`;
  const m = await mount(h(YamlEditor, { title: "Piece", name: "piece.yaml", text }));
  await showForm(m);
  assert.deepEqual(labels(m), ["apiVersion", "Kind", "Shape", "Width", "Rows"]);
  await act(async () => m.box.querySelector("[role=radio][data-value=round]").click());
  assert.ok(labels(m).includes("Radius") && !labels(m).includes("Width"), "a round spec has a radius and no width");
  await act(async () => m.box.querySelector("[role=radio][data-value=Fence]").click());
  // A new kind is a new header, so its schema is read when the change rests.
  await rest();
  await settle();
  assert.deepEqual(labels(m), ["apiVersion", "Kind", "Shape", "Radius", "From", "To"]);
  m.done();
});

test("the YAML view suggests only the keys of the branch that holds", async () => {
  schemaApp(pieces);
  const text = `apiVersion: ${garden}\nkind: Plot\nspec:\n  shape: round\n`;
  const m = await mount(h(YamlEditor, { title: "Piece", name: "piece.yaml", text }));
  await type(m.box.querySelector("textarea"), text + "  ");
  assert.deepEqual([...m.box.querySelectorAll(".ui-config-hint code")].map((c) => c.textContent), ["radius", "rows"]);
  m.done();
});

// planSchema is an invented board document with a field of each look the plan draws: a section, a short and a long choice, a switch, a map, a list of sections and a free text.
const planSchema = documentSchema("Plan", {
  apiVersion: { type: "string" }, kind: { type: "string" },
  look: { type: "object", title: "Look", properties: {
    shade: { title: "Shade", enum: ["light", "mid", "dark"] },
    size: { title: "Size", enum: ["xs", "s", "m", "l", "xl", "2xl", "3xl"] },
    bold: { title: "Bold", type: "boolean" },
    colour: { title: "Colour", type: "string" },
  } },
  styles: { type: "object", title: "Styles", additionalProperties: { type: "object", properties: { fill: { title: "Fill", type: "string" } } } },
  steps: { type: "array", title: "Steps", items: { type: "object", title: "Step", properties: { name: { title: "Name", type: "string" } } } },
});
const planText = `apiVersion: ${garden}\nkind: Plan\nlook:\n  shade: mid\n  colour: sky\n`;
const plans = { [`${garden}:Plan`]: planSchema };
const fieldOf = (m, label) => [...m.box.querySelectorAll("#document-form label")].find((l) => l.textContent === label).parentElement;
const textOf = (m) => m.box.querySelector("textarea").value;
const buttonNamed = (m, label) => m.box.querySelector(`button[aria-label="${label}"]`);
// appValues gives the app's colours with their swatches, and values for a choice the schema already lists, which must not be used.
const appValues = (path) => ({ "look.colour": [{ value: "sky", swatch: "#8ab4d8", doc: "a pale blue" }, { value: "moss", label: "Moss", swatch: "#6b8f5e" }], "look.shade": [{ value: "pink" }] })[path.join(".")];

test("the Form draws each section as a card headed by its title with the YAML key at the right, and each field with its key under the label", async () => {
  schemaApp(plans);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText }));
  await showForm(m);
  const look = m.box.querySelector("#document-at-look");
  assert.equal(look.tagName, "FIELDSET");
  assert.ok(look.classList.contains("ui-card"));
  assert.equal(look.querySelector("legend").textContent, "Look");
  assert.equal(look.querySelector(":scope > .ui-form-key").textContent, "look");
  assert.equal(fieldOf(m, "Shade").querySelector(".ui-form-key").textContent, "shade");
  assert.equal(m.box.querySelector("#document-at- .ui-form-head").textContent, "plan.yaml", "the top's own fields are a card under the document's name");
  m.done();
});

test("a choice of up to five values is a segmented choice, a longer one a select, and a boolean a switch", async () => {
  schemaApp(plans);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText }));
  await showForm(m);
  const shade = fieldOf(m, "Shade").querySelector("[role=radiogroup]");
  assert.deepEqual([...shade.querySelectorAll("[role=radio]")].map((b) => [b.textContent, b.getAttribute("aria-checked")]), [["light", "false"], ["mid", "true"], ["dark", "false"]]);
  assert.equal(shade.getAttribute("aria-labelledby"), fieldOf(m, "Shade").querySelector("label").id);
  assert.equal(fieldOf(m, "Size").querySelectorAll("select option").length, 8, "Not set and the seven sizes");
  assert.equal(fieldOf(m, "Bold").querySelector("[role=switch]").getAttribute("aria-checked"), "false");
  await act(async () => shade.querySelector("[data-value=dark]").click());
  assert.equal(fieldOf(m, "Shade").querySelector("[aria-checked=true]").textContent, "dark");
  await act(async () => fieldOf(m, "Shade").querySelector("[data-value=dark]").click());
  await act(async () => m.box.querySelector(".ui-seg button:last-child").click());
  assert.equal(textOf(m), `apiVersion: ${garden}\nkind: Plan\nlook:\n  colour: sky\n`, "the chosen value chosen again is unset");
  m.done();
});

test("a map asks the key to add and writes it, and a list of sections adds a numbered item", async () => {
  schemaApp(plans);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText }));
  await showForm(m);
  await act(async () => buttonNamed(m, "Add a key to Styles").click());
  const add = () => [...m.box.querySelectorAll(".ui-form-adding button")].find((b) => b.textContent === "Add");
  assert.equal(add().disabled, true, "no key, nothing to add");
  await type(m.box.querySelector('input[aria-label="Key to add to Styles"]'), "accent");
  await act(async () => add().click());
  await type(fieldOf(m, "Fill").querySelector("input"), "moss");
  assert.equal(m.box.querySelector("#document-at-styles-accent legend").textContent, "accent");
  await act(async () => buttonNamed(m, "Add to Steps").click());
  assert.equal(m.box.querySelector("#document-at-steps-0 legend").textContent, "Step 1");
  await act(async () => m.box.querySelector(".ui-seg button:last-child").click());
  assert.equal(textOf(m), planText + "styles:\n  accent:\n    fill: moss\nsteps:\n  - {}\n");
  m.done();
});

test("the app's values are suggested in YAML with their swatch and doc, only where the schema lists none, and picking one writes it", async () => {
  schemaApp(plans);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText, values: appValues }));
  const area = m.box.querySelector("textarea");
  await type(area, planText.replace("colour: sky\n", "colour:"));
  const hints = () => [...m.box.querySelectorAll(".ui-config-hint")];
  assert.deepEqual(hints().map((b) => [b.querySelector("code").textContent, b.title]), [["sky", "a pale blue"], ["Moss", ""]]);
  assert.equal(hints()[0].querySelector(".ui-form-swatch").style.background, "rgb(138, 180, 216)");
  await act(async () => hints()[1].click());
  assert.equal(area.value, planText.replace("colour: sky\n", "colour: moss"));
  await type(area, `apiVersion: ${garden}\nkind: Plan\nlook:\n  shade:`);
  assert.deepEqual(hints().map((b) => b.querySelector("code").textContent), ["light", "mid", "dark"], "the schema's values win");
  m.done();
});

test("the Form offers the app's values in the field, and shows the swatch of the one written", async () => {
  schemaApp(plans);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText, values: appValues }));
  await showForm(m);
  const input = fieldOf(m, "Colour").querySelector("input");
  assert.deepEqual([...m.box.querySelectorAll(`#${input.getAttribute("list")} option`)].map((o) => o.value), ["sky", "moss"]);
  assert.equal(fieldOf(m, "Colour").querySelector(".ui-input .ui-form-swatch").style.background, "rgb(138, 180, 216)");
  await type(input, "rose");
  assert.equal(fieldOf(m, "Colour").querySelector(".ui-form-swatch"), null, "a value the app does not give has no swatch");
  m.done();
});

const folding = "look:\n  shade: dark\n  bold: true\ntitle: Plan\n";
const key = (area, init) => act(async () => area.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));

test("a block folds from its gutter button, and an edit of the folded text keeps the lines folded away", async () => {
  app(notFound);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: folding }));
  assert.deepEqual([...m.box.querySelectorAll(".ui-config-folds button")].map((b) => [b.getAttribute("aria-label"), b.tabIndex]), [["Fold the block at line 1", -1]]);
  await act(async () => buttonNamed(m, "Fold the block at line 1").click());
  assert.equal(textOf(m), "look:\ntitle: Plan\n");
  assert.deepEqual([...m.box.querySelectorAll(".ui-config-lines li")].map((li) => li.textContent), ["1", "4", "5"]);
  assert.equal(m.box.querySelector(".ui-yh-fold").textContent, " ⋯ 2 lines");
  await type(m.box.querySelector("textarea"), "look:\ntitle: Plot\n");
  await act(async () => buttonNamed(m, "Show the 2 lines under line 1").click());
  assert.equal(textOf(m), folding.replace("Plan", "Plot"));
  m.done();
});

test("Ctrl+Alt+[ folds the block the caret is in and Ctrl+Alt+] opens it; Ctrl+/ comments the caret's lines out and back in", async () => {
  app(notFound);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: folding }));
  const area = m.box.querySelector("textarea");
  area.setSelectionRange(10, 10);
  await key(area, { key: "[", code: "BracketLeft", ctrlKey: true, altKey: true });
  assert.equal(area.value, "look:\ntitle: Plan\n");
  assert.equal(area.selectionStart, 0, "the caret goes to the folded line");
  await key(area, { key: "]", code: "BracketRight", metaKey: true, altKey: true });
  assert.equal(area.value, folding);
  area.setSelectionRange(10, 25);
  await key(area, { key: "/", ctrlKey: true });
  assert.equal(area.value, "look:\n  # shade: dark\n  # bold: true\ntitle: Plan\n");
  await key(area, { key: "/", metaKey: true });
  assert.equal(area.value, folding);
  m.done();
});

test("the YAML view colours keys, values and comments", async () => {
  app(notFound);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: "# a plan\nsize: 3\nname: \"Plan\"\nbold: true\n" }));
  const kinds = (kind) => [...m.box.querySelectorAll(".ui-config-hl .ui-yh-" + kind)].map((s) => s.textContent);
  assert.deepEqual(kinds("key"), ["size", "name", "bold"]);
  assert.deepEqual(kinds("number"), ["3"]);
  assert.deepEqual(kinds("string"), ["\"Plan\""]);
  assert.deepEqual(kinds("literal"), ["true"]);
  assert.deepEqual(kinds("comment"), ["# a plan"]);
  assert.equal(m.box.querySelector(".ui-config-hl").textContent, m.box.querySelector("textarea").value, "the colours lie under the text, letter for letter");
  m.done();
});

test("a problem's line opens the folds first, so the line can be selected", async () => {
  app(notFound);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: folding, onSave: async () => ({ errors: [{ detail: "bold is off here", at: [{ line: 3 }] }] }) }));
  await act(async () => buttonNamed(m, "Fold the block at line 1").click());
  await press(m.box.querySelector("form"), saveButton(m));
  await settle();
  await act(async () => m.box.querySelector(".ui-config-at").click());
  const area = m.box.querySelector("textarea");
  assert.equal(area.value, folding);
  assert.equal(area.value.slice(area.selectionStart, area.selectionEnd), "  bold: true");
  m.done();
});

test("onDirty tells the app whether the text differs from the one given or saved", async () => {
  app(notFound);
  const heard = [];
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: folding, onDirty: (d) => heard.push(d), onSave: async (text) => ({ text }) }));
  assert.deepEqual(heard, [false]);
  const area = m.box.querySelector("textarea");
  await type(area, folding + "# mine\n");
  await type(area, folding + "# mine, more\n");
  assert.deepEqual(heard, [false, true], "said once per change of state, not per key");
  await type(area, folding);
  assert.deepEqual(heard, [false, true, false]);
  await type(area, folding + "# kept\n");
  await press(m.box.querySelector("form"), saveButton(m));
  await settle();
  assert.deepEqual(heard, [false, true, false, true, false], "a saved text is no longer an edit");
  m.done();
});
