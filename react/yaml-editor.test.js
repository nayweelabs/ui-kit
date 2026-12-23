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
const { YamlEditor, fetchSchema } = await import("./index.js");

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
const key = (area, init) => act(async () => area.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
// ask presses Ctrl+Space, which opens the suggestions where no word is typed yet.
const ask = (area) => key(area, { key: " ", code: "Space", ctrlKey: true });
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
// offers opens each card's "+ add a field" in turn and reads what it offers: each field's schema title, else its key.
async function offers(m) {
  const out = [];
  const more = () => [...m.box.querySelectorAll(".ui-form-more > button")];
  for (let i = 0; i < more().length; i++) {
    await act(async () => more()[i].click());
    out.push(...[...m.box.querySelectorAll(".ui-form-offer button")].map((b) => (b.querySelector("span") || b.querySelector("code")).textContent));
    await act(async () => more()[i].click());
  }
  return out;
}
// addField adds a field from its card's "+ add a field", by the add's name ("Add <key> to <card>").
async function addField(m, card, key) {
  await act(async () => m.box.querySelector(`.ui-form-more > button[aria-label="Add a field to ${card}"]`).click());
  await act(async () => m.box.querySelector(`.ui-form-offer button[aria-label="Add ${key} to ${card}"]`).click());
}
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
  assert.deepEqual(await offers(m), ["Stones"], "the form is drawn from Path's schema");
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
const showYaml = (m) => act(async () => m.box.querySelector(".ui-seg button:last-child").click());
// fixedOf reads the envelope's read-only kind and apiVersion from the head.
const fixedOf = (m) => [...m.box.querySelectorAll(".ui-form-fixed code")].map((c) => c.title + "=" + c.textContent);
const labels = (m) => [...m.box.querySelectorAll(".ui-field label")].map((l) => l.textContent);
// drawn is every field the Form has for the text: its rows, then what its "+ add a field" lists offer.
const drawn = async (m) => [...labels(m), ...(await offers(m))];

test("the Form takes only the if/then/else branch that holds for the value, nested ones too, and follows the value as it changes", async () => {
  schemaApp(pieces);
  const text = `apiVersion: ${garden}\nkind: Plot\nspec:\n  shape: square\n`;
  const m = await mount(h(YamlEditor, { title: "Piece", name: "piece.yaml", text }));
  await showForm(m);
  assert.deepEqual(await drawn(m), ["Shape", "Width", "Rows"]);
  await act(async () => m.box.querySelector("[role=radio][data-value=round]").click());
  const round = await drawn(m);
  assert.ok(round.includes("Radius") && !round.includes("Width"), "a round spec has a radius and no width");
  // The envelope's kind is read-only in the Form, so a new kind is written in the YAML.
  await showYaml(m);
  const area = m.box.querySelector("textarea");
  await type(area, area.value.replace("kind: Plot", "kind: Fence"));
  // A new kind is a new header, so its schema is read when the change rests.
  await rest();
  await settle();
  await showForm(m);
  assert.deepEqual(fixedOf(m), ["kind=Fence", `apiVersion=${garden}`]);
  assert.deepEqual(await drawn(m), ["Shape", "Radius", "From", "To"]);
  m.done();
});

test("a place not written holds no if that needs a key: a new empty document shows no then-fields, and a missing spec takes the else", async () => {
  schemaApp(pieces);
  let m = await mount(h(YamlEditor, { title: "Piece", name: "piece.yaml", text: "", kind: `${garden}:Plot` }));
  await showForm(m);
  assert.deepEqual(await drawn(m), ["Shape", "Width"], "no kind written takes neither kind's then, and no shape takes the else");
  m.done();
  for (const text of [`apiVersion: ${garden}\nkind: Plot\n`, `apiVersion: ${garden}\nkind: Plot\nspec:\n`]) {
    m = await mount(h(YamlEditor, { title: "Piece", name: "piece.yaml", text }));
    await showForm(m);
    assert.deepEqual(await drawn(m), ["Shape", "Width", "Rows"], JSON.stringify(text) + ": a spec not written has no shape, so it takes the else");
    m.done();
  }
});

test("the YAML view suggests only the keys of the branch that holds", async () => {
  schemaApp(pieces);
  const text = `apiVersion: ${garden}\nkind: Plot\nspec:\n  shape: round\n`;
  const m = await mount(h(YamlEditor, { title: "Piece", name: "piece.yaml", text }));
  await type(m.box.querySelector("textarea"), text + "  r");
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
  const text = planText.replace("shade: mid\n", "shade: mid\n  size: m\n  bold: false\n");
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text }));
  await showForm(m);
  const shade = fieldOf(m, "Shade").querySelector("[role=radiogroup]");
  assert.deepEqual([...shade.querySelectorAll("[role=radio]")].map((b) => [b.textContent, b.getAttribute("aria-checked")]), [["light", "false"], ["mid", "true"], ["dark", "false"]]);
  assert.equal(shade.getAttribute("aria-labelledby"), fieldOf(m, "Shade").querySelector("label").id);
  assert.equal(fieldOf(m, "Size").querySelectorAll("select option").length, 8, "Not set and the seven sizes");
  assert.equal(fieldOf(m, "Bold").querySelector("[role=switch]").getAttribute("aria-checked"), "false");
  const radios = () => [...fieldOf(m, "Shade").querySelectorAll("[role=radio]")];
  assert.deepEqual(radios().map((b) => b.tabIndex), [-1, 0, -1], "one tab stop, on the chosen value");
  await act(async () => shade.querySelector("[data-value=dark]").click());
  assert.equal(fieldOf(m, "Shade").querySelector("[aria-checked=true]").textContent, "dark");
  await act(async () => fieldOf(m, "Shade").querySelector("[data-value=dark]").click());
  assert.equal(fieldOf(m, "Shade").querySelector("[aria-checked=true]").textContent, "dark", "the chosen value chosen again stays chosen");
  radios()[2].focus();
  await key(radios()[2], { key: "ArrowRight" });
  assert.equal(fieldOf(m, "Shade").querySelector("[aria-checked=true]").textContent, "light", "the arrows choose the next value, round the end");
  assert.equal(document.activeElement, radios()[0]);
  await key(radios()[0], { key: "ArrowUp" });
  assert.equal(fieldOf(m, "Shade").querySelector("[aria-checked=true]").textContent, "dark");
  await act(async () => buttonNamed(m, "Clear Shade").click());
  assert.equal(labels(m).includes("Shade"), false, "Clear removes the field's row");
  await showYaml(m);
  assert.equal(textOf(m), `apiVersion: ${garden}\nkind: Plan\nlook:\n  size: m\n  bold: false\n  colour: sky\n`, "and its key");
  await showForm(m);
  await addField(m, "Look", "shade");
  assert.equal(fieldOf(m, "Shade").querySelector("[aria-checked=true]").textContent, "light", "an added choice starts at its first value, so the schema takes it");
  assert.ok(buttonNamed(m, "Clear Shade"), "and can be cleared");
  assert.deepEqual(radios().map((b) => b.tabIndex), [0, -1, -1]);
  m.done();
});

test("a map asks the key to add and writes it, and a list of sections adds a numbered item", async () => {
  schemaApp(plans);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText }));
  await showForm(m);
  await addField(m, "plan.yaml", "styles");
  await addField(m, "plan.yaml", "steps");
  await act(async () => buttonNamed(m, "Add a key to Styles").click());
  await key(m.box.querySelector('input[aria-label="Key to add to Styles"]'), { key: "Escape" });
  assert.equal(m.box.querySelector(".ui-form-adding") === null, true, "Escape puts the key away");
  await act(async () => buttonNamed(m, "Add a key to Styles").click());
  const add = () => [...m.box.querySelectorAll(".ui-form-adding button")].find((b) => b.textContent === "Add");
  assert.equal(add().disabled, true, "no key, nothing to add");
  await type(m.box.querySelector('input[aria-label="Key to add to Styles"]'), "accent");
  await act(async () => add().click());
  await addField(m, "accent", "fill");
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
  await ask(area);
  const hints = () => [...m.box.querySelectorAll(".ui-config-hint")];
  assert.deepEqual(hints().map((b) => [b.querySelector("code").textContent, b.title]), [["sky", "a pale blue"], ["Moss", ""]]);
  assert.equal(hints()[0].querySelector(".ui-form-swatch").style.background, "rgb(138, 180, 216)");
  await act(async () => hints()[1].click());
  assert.equal(area.value, planText.replace("colour: sky\n", "colour: moss"));
  await type(area, `apiVersion: ${garden}\nkind: Plan\nlook:\n  shade:`);
  await ask(area);
  assert.deepEqual(hints().map((b) => b.querySelector("code").textContent), ["light", "mid", "dark"], "the schema's values win");
  m.done();
});

test("the Form offers the app's values in a combobox with their swatches and docs: typing narrows them, the arrows choose and Enter puts one in", async () => {
  schemaApp(plans);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText, values: appValues }));
  await showForm(m);
  const input = () => fieldOf(m, "Colour").querySelector("input");
  const options = () => [...m.box.querySelectorAll(`#${input().getAttribute("aria-controls")} [role=option]`)];
  assert.equal(input().getAttribute("role"), "combobox");
  assert.equal(input().getAttribute("aria-expanded"), "false");
  assert.equal(fieldOf(m, "Colour").querySelector(".ui-input .ui-form-swatch").style.background, "rgb(138, 180, 216)");
  await act(async () => fieldOf(m, "Colour").querySelector(".ui-combo-open").click());
  assert.equal(input().getAttribute("aria-expanded"), "true");
  assert.deepEqual(options().map((o) => o.querySelector("code").textContent), ["sky", "moss"]);
  assert.equal(options()[0].querySelector(".ui-combo-doc").textContent, "a pale blue");
  assert.equal(options()[1].querySelector(".ui-form-swatch").style.background, "rgb(107, 143, 94)");
  await type(input(), "m");
  assert.deepEqual(options().map((o) => o.querySelector("code").textContent), ["moss"], "typing narrows the values");
  await key(input(), { key: "Enter" });
  assert.equal(input().value, "moss");
  assert.equal(input().getAttribute("aria-expanded"), "false");
  await key(input(), { key: "ArrowDown" });
  await key(input(), { key: "ArrowDown" });
  assert.equal(input().getAttribute("aria-activedescendant"), options()[1].id);
  await key(input(), { key: "Escape" });
  assert.equal(input().getAttribute("aria-expanded"), "false");
  assert.equal(input().getAttribute("aria-controls"), null, "a closed list is named by no control");
  const enter = new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  await act(async () => input().dispatchEvent(enter));
  assert.equal(enter.defaultPrevented, true, "Enter with the list closed does not Save");
  await type(input(), "rose");
  assert.equal(fieldOf(m, "Colour").querySelector(".ui-form-swatch"), null, "a value the app does not give has no swatch");
  await act(async () => m.box.querySelector(".ui-seg button:last-child").click());
  assert.equal(textOf(m), planText.replace("sky", "rose"));
  m.done();
});

test("a map's and a list's key says how many they hold, and their add names the item from the schema's title, else from the key in the singular", async () => {
  schemaApp(plans);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText + "styles:\n  a:\n    fill: moss\n  b:\n    fill: sky\nsteps:\n  - name: dig\n" }));
  await showForm(m);
  assert.equal(m.box.querySelector("#document-at-styles > .ui-form-key").textContent, "styles · 2");
  assert.equal(m.box.querySelector("#document-at-steps > .ui-form-key").textContent, "steps · 1");
  assert.equal(buttonNamed(m, "Add a key to Styles").textContent, "+ add a style");
  assert.equal(buttonNamed(m, "Add to Steps").textContent, "+ add a step");
  assert.equal(m.box.querySelector("#document-at-look > .ui-form-key").textContent, "look", "a section of fixed keys has no count");
  m.done();
});


const folding = "look:\n  shade: dark\n  bold: true\ntitle: Plan\n";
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

test("the suggestions are a list at the caret: the arrows choose one, Enter or Tab puts it in, Escape closes only the list, and the chosen one's doc is at its foot", async () => {
  schemaApp(plans);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText, values: appValues }));
  const area = m.box.querySelector("textarea");
  const options = () => [...m.box.querySelectorAll(".ui-config-pop [role=option]")];
  const chosen = () => m.box.querySelector(".ui-config-pop [aria-selected=true] code").textContent;
  await type(area, planText.replace("colour: sky\n", "colour:"));
  assert.equal(m.box.querySelector(".ui-config-pop") === null, true, "no word typed, no list");
  await ask(area);
  assert.equal(m.box.querySelector(".ui-config-pop [role=listbox]").id, area.getAttribute("aria-controls"));
  assert.equal(area.getAttribute("aria-activedescendant"), options()[0].id);
  assert.equal(m.box.querySelector(".ui-config-doc").textContent, "a pale blue");
  assert.deepEqual(options().map((o) => o.querySelector(".ui-config-type").textContent), ["string", "string"], "each says its type at the right");
  await key(area, { key: "ArrowDown" });
  assert.equal(chosen(), "Moss");
  assert.equal(m.box.querySelector(".ui-config-doc") === null, true, "a value with no doc has no foot");
  await key(area, { key: "ArrowDown" });
  assert.equal(chosen(), "sky", "the arrows go round");
  await key(area, { key: "ArrowUp" });
  await key(area, { key: "Enter" });
  assert.equal(area.value, planText.replace("colour: sky\n", "colour: moss"));
  assert.equal(m.box.querySelector(".ui-config-pop") === null, true, "a value as written offers nothing");
  await type(area, planText.replace("  colour: sky\n", "  "));
  await ask(area);
  assert.deepEqual(options().map((o) => [o.querySelector("code").textContent, (o.querySelector(".ui-config-type") || {}).textContent]), [["size", undefined], ["bold", "boolean"], ["colour", "string"]], "a choice with no type names none");
  let heard = 0;
  const outside = () => heard++;
  document.addEventListener("keydown", outside);
  await key(area, { key: "Escape" });
  document.removeEventListener("keydown", outside);
  assert.equal(m.box.querySelector(".ui-config-pop") === null, true);
  assert.equal(heard, 0, "Escape closes the list and nothing else");
  await act(async () => area.focus());
  await act(async () => {
    area.setSelectionRange(area.value.length - 1, area.value.length - 1);
    area.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true }));
  });
  await act(async () => {
    area.setSelectionRange(area.value.length, area.value.length);
    area.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true }));
  });
  assert.equal(m.box.querySelector(".ui-config-pop") === null, true, "focus and caret moves open no list");
  await key(area, { key: "Escape" });
  const leave = new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  await act(async () => area.dispatchEvent(leave));
  assert.equal(leave.defaultPrevented, false, "with no list, Escape then Tab is the text area's own, so the focus can leave");
  await type(area, planText.replace("  colour: sky\n", "  s"));
  assert.deepEqual(options().map((o) => o.querySelector("code").textContent), ["size"]);
  await key(area, { key: "Tab" });
  assert.equal(area.value, planText.replace("  colour: sky\n", "  size: "), "a typed word opens the list, and Tab puts one in");
  m.done();
});

// a key with a description and an example, for the pointer's popup.
const signSchema = documentSchema("Bed", { apiVersion: { type: "string" }, kind: { type: "string" }, plant: { type: "string", description: "What grows in the bed.", examples: ["fern"] } });

test("the pointer on a key shows its name, type, description and example in a popup", async () => {
  schemaApp({ [`${garden}:Bed`]: signSchema });
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: bed }));
  await settle();
  const area = m.box.querySelector("textarea");
  // With no layout the editor counts 7.2px a letter and 19.2px a line, inside 8px and 10px of padding.
  const point = (row, col) => act(async () => area.dispatchEvent(new window.MouseEvent("mousemove", { bubbles: true, clientX: 10 + col * 7.2 + 1, clientY: 8 + row * 19.2 + 4 })));
  await point(2, 1);
  const tip = m.box.querySelector(".ui-config-tip[role=tooltip]");
  assert.equal(tip.querySelector("code").textContent, "plant");
  assert.equal(tip.querySelector(".ui-config-type").textContent, "string");
  assert.deepEqual([...tip.querySelectorAll("p")].map((p) => p.textContent), ["What grows in the bed.", "Example: fern"]);
  await point(1, 1);
  assert.equal(m.box.querySelector(".ui-config-tip code").textContent, "kind", "the popup follows the pointer");
  await point(2, 9);
  assert.equal(m.box.querySelector(".ui-config-tip") === null, true, "a value is no key");
  await point(2, 1);
  await point(2, 30);
  assert.equal(m.box.querySelector(".ui-config-tip") === null, true, "past the line's end is no key");
  await act(async () => {
    area.focus();
    area.setSelectionRange(bed.indexOf("plant") + 5, bed.indexOf("plant") + 5);
    area.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true }));
  });
  assert.equal(m.box.querySelector(".ui-config-tip[role=tooltip] code").textContent, "plant", "the caret at a key shows the same help, for the keyboard");
  await act(async () => area.blur());
  assert.equal(m.box.querySelector(".ui-config-tip") === null, true, "and it goes with the focus");
  m.done();
});

test("an error underlines its value and shows in a popup on its line; the foot counts errors or changes, and Cancel puts the given text back", async () => {
  schemaApp({ [`${garden}:Bed`]: bedSchema }, (text) => (text.includes("rose") ? [{ line: 3, path: "/plant", detail: "plant must be fern or moss" }] : []));
  const heard = [];
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: bed, onSave: () => {}, onDirty: (d) => heard.push(d) }));
  await settle();
  const area = m.box.querySelector("textarea");
  const cancel = () => [...m.box.querySelectorAll(".ui-config-acts button")].find((b) => b.textContent === "Cancel");
  const state = () => m.box.querySelector(".ui-config-state");
  assert.equal(cancel().disabled, true);
  assert.equal(state() === null, true, "an unchanged text says nothing");
  await type(area, bed.replace("fern", "rose"));
  await rest();
  await settle();
  assert.deepEqual([...m.box.querySelectorAll(".ui-yh-bad")].map((s) => s.textContent), ["rose"]);
  assert.equal(state().textContent, "1 errorSave waits until it is fixed");
  assert.equal(state().querySelector(".ui-pill").getAttribute("data-tone"), "bad");
  assert.equal(saveButton(m).disabled, true);
  assert.equal(m.box.querySelector(".ui-config-tip[data-tone=bad]") === null, true, "the popup waits for the pointer or the caret");
  // In a test's DOM a letter is 7.2px wide after 10px of padding: "plant" starts at 10px and "rose" at 10 + 7 * 7.2.
  await act(async () => area.dispatchEvent(new window.MouseEvent("mousemove", { bubbles: true, clientX: 30, clientY: 8 + 2 * 19.2 + 4 })));
  assert.equal(m.box.querySelector(".ui-config-tip[data-tone=bad]") === null, true, "the line's key is not its underline");
  await act(async () => area.dispatchEvent(new window.MouseEvent("mousemove", { bubbles: true, clientX: 70, clientY: 8 + 2 * 19.2 + 4 })));
  assert.equal(m.box.querySelector(".ui-config-tip[data-tone=bad]").textContent, "plant must be fern or moss");
  await act(async () => area.dispatchEvent(new window.MouseEvent("mouseleave", { bubbles: false })));
  await act(async () => {
    area.setSelectionRange(bed.length - 3, bed.length - 3);
    area.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true }));
  });
  assert.equal(m.box.querySelector(".ui-config-tip[data-tone=bad]").textContent, "plant must be fern or moss", "the caret on the line shows it too");
  await type(area, bed.replace("fern", "moss") + "# mine\n");
  await rest();
  await settle();
  assert.equal(state().textContent, "no errors · 2 changes");
  assert.equal(saveButton(m).disabled, false);
  await act(async () => cancel().click());
  assert.equal(area.value, bed);
  assert.equal(state() === null, true);
  assert.equal(cancel().disabled, true);
  assert.deepEqual(heard, [false, true, false], "Cancel ends the edit");
  m.done();
});

// shelfSchema is an invented envelope: a fixed apiVersion and kind, metadata, and spec's sections (a map of styles, a list of rules, a mood, a fixed tone).
const shelfSchema = documentSchema("Shelf", {
  apiVersion: { const: garden }, kind: { const: "Shelf" },
  metadata: { type: "object", title: "Metadata", properties: { name: { title: "Name", type: "string" } } },
  spec: { type: "object", properties: {
    mood: { title: "Mood", enum: ["calm", "busy"], description: "How the shelf feels. A calm shelf draws fewer lines." },
    tone: { title: "Tone", const: "warm" },
    styles: { type: "object", title: "Styles", description: "How things look. Each style names a fill and an icon.",
      additionalProperties: { type: "object", title: "Style", properties: { fill: { title: "Fill", type: "string" }, icon: { title: "Icon", type: "string" } } } },
    rules: { type: "array", title: "Rules", items: { type: "object", title: "Rule", properties: { id: { title: "Id", type: "string" }, when: { title: "When", type: "string" }, style: { title: "Style", type: "string" }, weight: { title: "Weight", type: "integer" } } } },
  } },
});
const shelves = { [`${garden}:Shelf`]: shelfSchema };
const shelfText = `apiVersion: ${garden}\nkind: Shelf\nmetadata:\n  name: north\nspec:\n  mood: calm\n  tone: warm\n  styles:\n    oak:\n      fill: "#a0522d"\n      icon: leaf\n  rules:\n    - id: r1\n      when: rain\n      style: oak\n      weight: 2\n    - id: r2\n      when: sun\n`;
const rowsOf = (m) => [...m.box.querySelectorAll(".ui-form-item-row")];

test("an envelope's Form shows spec's sections at the top, kind and apiVersion read-only in the head, and metadata after them; a plain document keeps its fields", async () => {
  schemaApp(shelves);
  const m = await mount(h(YamlEditor, { title: "Shelf", name: "shelf.yaml", text: shelfText }));
  await showForm(m);
  assert.deepEqual(fixedOf(m), ["kind=Shelf", `apiVersion=${garden}`]);
  assert.ok(m.box.querySelector(".ui-config-head .ui-form-fixed"), "in the head row");
  assert.deepEqual([...m.box.querySelectorAll("#document-form > *")].map((e) => e.id), ["document-at-spec", "document-at-spec-styles", "document-at-spec-rules", "document-at-metadata"]);
  assert.equal(labels(m).includes("apiVersion") || labels(m).includes("Kind"), false, "kind and apiVersion are no fields");
  assert.equal(m.box.querySelector("#document-at-spec .ui-form-head").textContent, "shelf.yaml");
  m.done();
  schemaApp(plans);
  const plain = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText }));
  await showForm(plain);
  assert.deepEqual(fixedOf(plain), []);
  assert.deepEqual(labels(plain).slice(0, 2), ["apiVersion", "kind"]);
  plain.done();
});

test("a field's and a section's description is a popup on the label, never a hint under the control; a const has no Clear, an optional choice keeps it", async () => {
  schemaApp(shelves);
  const m = await mount(h(YamlEditor, { title: "Shelf", name: "shelf.yaml", text: shelfText }));
  await showForm(m);
  const mood = fieldOf(m, "Mood");
  assert.equal(mood.querySelector(".ui-hint"), null, "only errors show under the controls");
  assert.equal(mood.querySelector(".ui-form-help[role=tooltip]").textContent, "How the shelf feels. A calm shelf draws fewer lines.");
  assert.equal(mood.querySelector("[role=radiogroup]").getAttribute("aria-describedby"), "document-at-spec-mood-help");
  const styles = m.box.querySelector("#document-at-spec-styles");
  assert.equal(styles.querySelector(":scope > .ui-hint"), null);
  assert.equal(styles.querySelector(":scope > .ui-form-help").textContent, "How things look. Each style names a fill and an icon.");
  assert.equal(styles.querySelector(":scope > legend").tabIndex, 0, "a section's head with help takes the focus, so the keyboard reaches its help");
  assert.ok(buttonNamed(m, "Clear Mood"), "an optional choice keeps its Clear");
  assert.equal(buttonNamed(m, "Clear Tone"), null, "a const has nothing to clear");
  m.done();
});

test("a list of sections is one row per item, named by its id with its fields summed up; a press opens one item at a time, and add opens the new one; a map keeps its cards", async () => {
  schemaApp(shelves);
  const m = await mount(h(YamlEditor, { title: "Shelf", name: "shelf.yaml", text: shelfText }));
  await showForm(m);
  assert.deepEqual(rowsOf(m).map((r) => [r.querySelector(".ui-form-item-name").firstChild.textContent, r.querySelector("small")?.textContent, r.querySelector(".ui-form-item-sum")?.textContent, r.getAttribute("aria-expanded")]),
    [["r1", "when rain", "style oak · weight 2", "false"], ["r2", undefined, "when sun", "false"]]);
  assert.equal(rowsOf(m)[0].getAttribute("aria-label"), "r1, when rain, style oak · weight 2", "a reader hears the row's parts apart");
  assert.equal(m.box.querySelector("#document-at-spec-rules-0"), null, "items are closed at first");
  await act(async () => rowsOf(m)[0].click());
  assert.equal(rowsOf(m)[0].getAttribute("aria-expanded"), "true");
  assert.equal(rowsOf(m)[0].querySelector(".ui-form-item-arrow").textContent, "▾");
  assert.ok(m.box.querySelector("#document-at-spec-rules-0 #document-at-spec-rules-0-when"));
  await act(async () => rowsOf(m)[1].click());
  assert.deepEqual(rowsOf(m).map((r) => r.getAttribute("aria-expanded")), ["false", "true"], "one item is open at a time");
  await act(async () => buttonNamed(m, "Add to Rules").click());
  assert.equal(buttonNamed(m, "Add to Rules").textContent, "+ add a rule");
  assert.deepEqual(rowsOf(m).map((r) => r.getAttribute("aria-expanded")), ["false", "false", "true"], "the new item opens");
  assert.equal(document.activeElement, rowsOf(m)[2], "the focus moves to the new item's row");
  await showYaml(m);
  await type(m.box.querySelector("textarea"), shelfText.replace("    - id: r1\n      when: rain\n      style: oak\n      weight: 2\n", ""));
  await showForm(m);
  assert.deepEqual(rowsOf(m).map((r) => r.getAttribute("aria-expanded")), ["false"], "an edit that drops items closes the open one, so another never opens in its place");
  assert.equal(m.box.querySelector("#document-at-spec-styles-oak").tagName, "FIELDSET", "a map's entries stay cards");
  assert.equal(m.box.querySelector("#document-at-spec-styles-oak > legend").textContent, "oak", "an entry is headed by its key");
  assert.equal(m.box.querySelector("#document-at-spec-styles-oak > .ui-form-key").textContent, "a style", "then what it is");
  m.done();
});

test("the head is one row: the file's name in mono, where it is kept, then the Form/YAML switch and the app's own controls at the right", async () => {
  schemaApp(shelves);
  const m = await mount(h(YamlEditor, { title: "shelf.yaml", name: "shelf.yaml", path: "~/shelves/shelf.yaml", text: shelfText, actions: h("button", { type: "button", id: "close" }, "✕") }));
  await settle();
  const head = m.box.querySelector(".ui-config-head");
  assert.equal(head.querySelector("h3").className, "ui-config-file");
  assert.deepEqual([...head.querySelector(".ui-config-tools").children].map((e) => e.className || e.id), ["ui-form-fixed", "ui-seg", "close"], "the envelope's kind and apiVersion, the switch, the app's controls");
  assert.equal(m.box.querySelectorAll(".ui-seg").length, 1, "the switch is only in the head");
  m.done();
  const named = await mount(h(YamlEditor, { title: "Shelf", name: "shelf.yaml", text: shelfText }));
  await settle();
  assert.equal(named.box.querySelector(".ui-config-head h3").className, "", "a title that is not the file's name is no file name");
  named.done();
});

test("an error's popup shows on its underline and stands under its line from the error's column, over it when the caret's line is below, and not over open suggestions", async () => {
  schemaApp({ [`${garden}:Bed`]: bedSchema }, (text) => (text.includes("rose") ? [{ line: 3, path: "/plant", detail: "plant must be fern or moss" }] : []));
  const text = bed.replace("fern", "rose") + "# end\n";
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text }));
  await settle();
  const area = m.box.querySelector("textarea");
  await rest();
  await settle();
  const tip = () => m.box.querySelector(".ui-config-tip[data-tone=bad]");
  const caretAt = (at) => act(async () => {
    area.setSelectionRange(at, at);
    area.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true }));
  });
  const onRose = () => act(async () => area.dispatchEvent(new window.MouseEvent("mousemove", { bubbles: true, clientX: 70, clientY: 8 + 2 * 19.2 + 4 })));
  await caretAt(0);
  await onRose();
  assert.equal(tip().textContent, "plant must be fern or moss");
  assert.equal(tip().style.bottom, "", "the caret's line is above, so the popup stands under the error's line");
  assert.equal(tip().style.top, 8 + 3 * 19.2 + "px");
  assert.match(tip().style.left, /60\.4px/, "it starts at the error's column");
  await caretAt(text.length - 1);
  await onRose();
  assert.equal(tip().style.top, "", "the caret's line is below, so the popup stands over the error's line");
  await act(async () => area.dispatchEvent(new window.MouseEvent("mousemove", { bubbles: true, clientX: 30, clientY: 8 + 2 * 19.2 + 4 })));
  assert.equal(tip(), null, "off the underline, with the caret elsewhere, there is no popup");
  const after = text.indexOf("rose");
  await caretAt(after);
  assert.equal(tip().textContent, "plant must be fern or moss", "the caret on the line shows it");
  await ask(area);
  assert.ok(m.box.querySelector(".ui-config-hints"), "the suggestions are open");
  assert.equal(tip(), null, "open suggestions hide the caret's error");
  await onRose();
  assert.equal(tip(), null, "and the pointer's, so no popup covers their list");
  m.done();
});

test("the app's keys (source.keys) join the schema's after them, each once: in the YAML's suggestions and as an add in the Form", async () => {
  schemaApp({ [`${garden}:Bed`]: bedSchema });
  const keys = (path) => (path.length ? undefined : [{ value: "plant" }, { value: "shade", doc: "How much sun" }, { value: "shade" }, { value: "edge" }]);
  const text = `apiVersion: ${garden}\nkind: Bed\n`;
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: text + "edge: 1\n", source: { keys } }));
  await settle();
  const area = m.box.querySelector("textarea");
  await type(area, text + "edge: 1\n");
  await act(async () => {
    area.setSelectionRange(area.value.length, area.value.length);
    area.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true }));
  });
  await ask(area);
  assert.deepEqual([...m.box.querySelectorAll(".ui-config-hint code")].map((c) => c.textContent), ["plant", "shade"], "the schema's first, the app's once, no key written twice");
  await key(area, { key: "Escape" });
  await showForm(m);
  assert.deepEqual(await offers(m), ["Plant", "shade"], "the schema's unwritten field, then the app's key named as written, never guessed into a noun");
  await act(async () => buttonNamed(m, "Add a field to bed.yaml").click());
  assert.equal(buttonNamed(m, "Add shade to bed.yaml").title, "How much sun", "a key given twice is kept as first given, as in the YAML's suggestions");
  assert.ok(labels(m).includes("edge"), "a written key the app knows is a field");
  await act(async () => buttonNamed(m, "Add shade to bed.yaml").click());
  assert.ok(labels(m).includes("shade"), "the added key is a field");
  await showYaml(m);
  assert.match(textOf(m), /^shade:/m);
  m.done();
});

test("a section's header shows the app's glyph (source.icons) in a tile, and no tile when it gives none", async () => {
  schemaApp(shelves);
  const icons = (path) => (path.join(".") === "spec.styles" ? "🎨" : undefined);
  const m = await mount(h(YamlEditor, { title: "Shelf", name: "shelf.yaml", text: shelfText, source: { icons } }));
  await showForm(m);
  assert.equal(m.box.querySelector("#document-at-spec-styles > legend .ui-form-tile").textContent, "🎨");
  assert.equal(m.box.querySelector("#document-at-spec-rules > legend .ui-form-tile"), null);
  m.done();
});

test("a field with the app's values is a combobox with ▾, the chosen value's swatch and glyph, and each value's in the list", async () => {
  schemaApp(shelves);
  const values = (path) => ({ fill: [{ value: "#a0522d", label: "Oak", swatch: "#a0522d" }, { value: "#6b8f5e", label: "Moss", swatch: "#6b8f5e" }], icon: [{ value: "leaf", icon: "🍃" }, { value: "star", icon: "★" }] })[path[path.length - 1]];
  const m = await mount(h(YamlEditor, { title: "Shelf", name: "shelf.yaml", text: shelfText, values }));
  await showForm(m);
  const fill = fieldOf(m, "Fill");
  assert.equal(fill.querySelector(".ui-combo-open").textContent, "▾");
  assert.ok(fill.querySelector(".ui-combo > .ui-form-swatch"), "the chosen fill's swatch");
  const icon = fieldOf(m, "Icon");
  assert.equal(icon.querySelector(".ui-combo > .ui-form-glyph").textContent, "🍃");
  await act(async () => icon.querySelector(".ui-combo-open").click());
  assert.deepEqual([...icon.querySelectorAll(".ui-combo-list li .ui-form-glyph")].map((g) => g.textContent), ["🍃", "★"]);
  m.done();
});

// gardenBundle is bedSchema's data: what an app's own schema function gives.
const gardenBundle = bedSchema.data;

test("given schema and check functions the editor makes no calls: suggestions, the Form, errors and Save off all come from them", async () => {
  const sent = app(() => { throw new Error("no fetch"); });
  const kinds = [];
  const checks = [];
  const schema = async (kind) => (kinds.push(kind), kind === `${garden}:Bed` ? gardenBundle : undefined);
  const check = async (text, kind) => (checks.push([text, kind]), text.includes("rose") ? [{ line: 3, detail: "plant must be fern or moss" }] : []);
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: `apiVersion: ${garden}\nkind: Bed\n`, schema, check, onSave: () => {} }));
  assert.deepEqual(kinds, [`${garden}:Bed`]);
  const area = m.box.querySelector("textarea");
  await act(async () => {
    area.setSelectionRange(area.value.length, area.value.length);
    area.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true }));
  });
  await ask(area);
  assert.deepEqual([...m.box.querySelectorAll(".ui-config-hint code")].map((c) => c.textContent), ["plant"], "the schema's keys are suggested");
  await key(area, { key: "Escape" });
  await type(area, `apiVersion: ${garden}\nkind: Bed\nplant: rose\n`);
  await rest();
  await settle();
  assert.deepEqual(checks.at(-1), [`apiVersion: ${garden}\nkind: Bed\nplant: rose\n`, undefined], "the check gets the text, and the kind only when the app gives one");
  assert.deepEqual([...m.box.querySelectorAll(".ui-config-lines li[data-tone=bad]")].map((li) => li.getAttribute("title")), ["plant must be fern or moss"]);
  assert.equal(saveButton(m).disabled, true, "the check's problems turn Save off");
  await showForm(m);
  assert.ok(labels(m).includes("Plant"), "the Form is drawn from the schema the function gave");
  assert.deepEqual(sent, [], "nothing was fetched");
  m.done();
});

test("a check function that rejects shows its words as a note and never turns Save off", async () => {
  app(() => { throw new Error("no fetch"); });
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: bed, schema: async () => gardenBundle, check: async () => { throw new Error("the text names Path, but Bed was asked"); }, onSave: () => {} }));
  await type(m.box.querySelector("textarea"), bed + "# mine\n");
  await rest();
  await settle();
  assert.equal(m.box.querySelector(".ui-box[data-tone=warn][role=status]").textContent, "the text names Path, but Bed was asked");
  assert.equal(saveButton(m).disabled, false);
  m.done();
});

test("it fetches only what the app gives no function for, and the functions win over the schemas URL; fetchSchema is the default an app can wrap", async () => {
  const sent = schemaApp({ [`${garden}:Bed`]: bedSchema });
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: bed, schemas: "/garden/api/schemas", schema: (kind) => fetchSchema(kind, "/mine") }));
  await type(m.box.querySelector("textarea"), bed + "# mine\n");
  await rest();
  await settle();
  assert.deepEqual(asked(sent), [`GET /mine?kind=${encodeURIComponent(garden + ":Bed")}`, "POST /garden/api/schemas/check"], "the wrapped default reads the schema; with no check function the check is fetched");
  m.done();
  const none = app(() => [500, undefined]);
  const both = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text: bed, schemas: "/garden/api/schemas", schema: async () => gardenBundle, check: async () => [] }));
  await type(both.box.querySelector("textarea"), bed + "# mine\n");
  await rest();
  await settle();
  assert.deepEqual(none, [], "with both functions there is no fetch, even with a schemas URL");
  both.done();
});

test("source.values wins over the loose values prop, which keeps working as the older form", async () => {
  schemaApp(plans);
  const mine = (path) => (path.join(".") === "look.colour" ? [{ value: "dusk", swatch: "#554488" }] : undefined);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText, values: appValues, source: { values: mine } }));
  await showForm(m);
  const colour = fieldOf(m, "Colour").querySelector("input");
  await act(async () => colour.focus());
  await act(async () => fieldOf(m, "Colour").querySelector(".ui-combo-open").click());
  assert.deepEqual([...fieldOf(m, "Colour").querySelectorAll(".ui-combo-list li")].map((li) => li.textContent.trim()), ["dusk"]);
  m.done();
});

// noteSpec is an invented envelope for the short cards: a required title, an optional markdown text, a map of marks whose fields have no titles, and a list of steps.
const noteSpec = {
  title: { title: "Title", type: "string" },
  about: { title: "About", type: "string", contentMediaType: "text/markdown", description: "What the note is for." },
  gist: { title: "Gist", type: "string", format: "markdown" },
  tint: { title: "Tint", type: "string", description: "The note's colour." },
  pin: { title: "Pin", type: "boolean" },
  look: { type: "object", title: "look", properties: { edge: { title: "Edge", type: "string" } } },
  marks: { type: "object", title: "Marks", additionalProperties: { type: "object", properties: { fill: { type: "string" }, glyph: { title: "Glyph", type: "string", description: "A sign drawn before it." } } } },
  steps: { type: "array", title: "Steps", items: { type: "object", title: "Step", properties: { id: { title: "Id", type: "string" }, when: { title: "When", type: "string" } } } },
};
const noteOf = (spec) => documentSchema("Note", { apiVersion: { const: garden }, kind: { const: "Note" }, spec: { type: "object", required: ["title"], properties: spec } });
const notes = { [`${garden}:Note`]: noteOf(noteSpec) };
const noteText = `apiVersion: ${garden}\nkind: Note\nspec:\n  marks:\n    dot:\n      fill: moss\n  steps:\n    - id: s1\n      when: dawn\n`;

test("a card shows only its set and required fields, and one + add a field offers the rest with their help; an added field is a row, emptied it stays, and Remove takes it away", async () => {
  schemaApp(notes);
  const m = await mount(h(YamlEditor, { title: "Note", name: "note.yaml", text: noteText }));
  await showForm(m);
  assert.deepEqual(labels(m).slice(0, 1), ["Title"], "a required field is a row though not written");
  assert.ok(!labels(m).includes("Tint") && !labels(m).includes("glyph") && !labels(m).includes("Glyph"), "an unset optional field is no row");
  await act(async () => buttonNamed(m, "Add a field to dot").click());
  assert.equal(buttonNamed(m, "Add a field to dot").getAttribute("aria-expanded"), "true");
  const offered = [...m.box.querySelectorAll(".ui-form-offer button")];
  assert.deepEqual(offered.map((b) => [b.getAttribute("aria-label"), b.title, b.querySelector("small").textContent]), [["Add glyph to dot", "A sign drawn before it.", "A sign drawn before it."]], "each with its help");
  assert.equal(document.getElementById(offered[0].getAttribute("aria-describedby")).textContent, "A sign drawn before it.", "the help is the offer's description");
  await key(offered[0], { key: "Escape" });
  assert.equal(m.box.querySelector(".ui-form-offer"), null, "Escape closes the offer");
  await act(async () => buttonNamed(m, "Add a field to dot").click());
  await key(buttonNamed(m, "Add a field to dot"), { key: "Escape" });
  assert.equal(m.box.querySelector(".ui-form-offer"), null, "Escape on its button closes it too");
  await act(async () => buttonNamed(m, "Add a field to dot").click());
  await act(async () => m.box.querySelector("legend").dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true })));
  assert.equal(m.box.querySelector(".ui-form-offer"), null, "a press outside closes it");
  await act(async () => buttonNamed(m, "Add a field to dot").click());
  await act(async () => buttonNamed(m, "Add a field to dot").focus());
  await act(async () => buttonNamed(m, "Add a field to dot").dispatchEvent(new window.FocusEvent("focusout", { bubbles: true, relatedTarget: m.box.querySelector("input") })));
  assert.equal(m.box.querySelector(".ui-form-offer"), null, "and so does the focus leaving it");
  await addField(m, "note.yaml", "tint");
  const tint = () => fieldOf(m, "Tint").querySelector("input");
  assert.equal(document.activeElement, tint(), "the added field has the focus");
  await type(tint(), "sand");
  await showYaml(m);
  assert.match(textOf(m), /^ {2}tint: sand$/m);
  await showForm(m);
  await act(async () => tint().focus());
  await type(tint(), "");
  await act(async () => tint().blur());
  assert.ok(labels(m).includes("Tint"), "an emptied field stays a row");
  await showYaml(m);
  assert.match(textOf(m), /^ {2}tint: ""$/m, "written empty");
  await showForm(m);
  assert.equal(buttonNamed(m, "Remove Title"), null, "a required key has no Remove");
  await act(async () => buttonNamed(m, "Remove Tint").click());
  assert.equal(labels(m).includes("Tint"), false, "Remove takes the row away");
  await showYaml(m);
  assert.doesNotMatch(textOf(m), /tint/, "and its key");
  m.done();
});

test("emptying and retyping a field keeps its key's place and its comment", async () => {
  schemaApp(notes);
  const text = `apiVersion: ${garden}\nkind: Note\nspec:\n  # the tint\n  tint: sand\n  gist: soft\n  title: T\n`;
  const m = await mount(h(YamlEditor, { title: "Note", name: "note.yaml", text }));
  await showForm(m);
  const tint = () => fieldOf(m, "Tint").querySelector("input");
  await act(async () => tint().focus());
  await type(tint(), "");
  await type(tint(), "s");
  await type(tint(), "sand");
  await act(async () => tint().blur());
  await showYaml(m);
  assert.equal(textOf(m), text);
  m.done();
});

test("an added field starts with a value its schema takes: its default, its first value or the app's, a number's minimum, false or an empty text", async () => {
  schemaApp({ [`${garden}:Note`]: noteOf({ ...noteSpec, gist: { title: "Gist", type: "string", default: "brief" }, size: { title: "Size", type: "integer", minimum: 2 }, kind$: { title: "Kind", enum: ["plain", "bold"] } }) });
  const values = (path) => (path[path.length - 1] === "edge" ? [{ value: "soft" }, { value: "hard" }] : undefined);
  const m = await mount(h(YamlEditor, { title: "Note", name: "note.yaml", text: `apiVersion: ${garden}\nkind: Note\nspec:\n  title: T\n  look: {}\n`, source: { values } }));
  await showForm(m);
  for (const k of ["gist", "size", "kind$", "pin", "tint"]) await addField(m, "note.yaml", k);
  await addField(m, "look", "edge");
  await showYaml(m);
  assert.equal(textOf(m), `apiVersion: ${garden}\nkind: Note\nspec:\n  title: T\n  look:\n    edge: soft\n  gist: brief\n  size: 2\n  kind$: plain\n  pin: false\n  tint: ""\n`);
  m.done();
});

test("a field with no schema title shows its key once, and a section whose title is its key does not repeat it at the right", async () => {
  schemaApp(notes);
  const m = await mount(h(YamlEditor, { title: "Note", name: "note.yaml", text: noteText + "  look:\n    edge: soft\n" }));
  await showForm(m);
  const fill = fieldOf(m, "fill");
  assert.equal(fill.querySelector(".ui-form-key"), null, "fill, not fill / fill");
  assert.equal(fieldOf(m, "Edge").querySelector(".ui-form-key").textContent, "edge", "a title other than the key keeps the key");
  assert.equal(m.box.querySelector("#document-at-spec-look > legend").textContent, "look");
  assert.equal(m.box.querySelector("#document-at-spec-look > .ui-form-key"), null, "look, not look … look");
  assert.equal(m.box.querySelector("#document-at-spec-steps > .ui-form-key").textContent, "steps · 1", "a key other than the title stays");
  m.done();
});

test("long text is a growing textarea for markdown, multi-line plain text, format markdown or a value with a newline, and the YAML keeps a block scalar", async () => {
  schemaApp({ [`${garden}:Note`]: noteOf({ ...noteSpec, plain: { title: "Plain", type: "string", contentMediaType: "text/plain-multiline" } }) });
  const text = `apiVersion: ${garden}\nkind: Note\nspec:\n  title: Seeds\n  about: |\n    one\n    two\n  gist: short\n  plain: a line\n  tint: "sun\\nshade"\n`;
  const m = await mount(h(YamlEditor, { title: "Note", name: "note.yaml", text }));
  await showForm(m);
  const long = (label) => fieldOf(m, label).querySelector(".ui-form-long textarea");
  for (const label of ["About", "Gist", "Plain", "Tint"]) assert.ok(long(label), label + " is a textarea");
  await act(async () => long("Tint").focus());
  await type(long("Tint"), "sun shade");
  assert.equal(document.activeElement, long("Tint"), "a text area stays one while it is typed in, though its new line is gone");
  await type(long("Tint"), "sun\nshade");
  await act(async () => long("Tint").blur());
  assert.equal(fieldOf(m, "Title").querySelector("textarea"), null, "a short plain text stays one line");
  assert.equal(long("About").value, "one\ntwo\n");
  assert.ok(long("About").rows >= 3);
  await type(long("About"), "one\ntwo\nthree\n");
  await type(long("Tint"), "sun\nshade\nrain");
  await showYaml(m);
  assert.match(textOf(m), /^ {2}about: \|\n {4}one\n {4}two\n {4}three\n/m, "the block scalar is kept");
  assert.match(textOf(m), /^ {2}tint: \|-\n {4}sun\n {4}shade\n {4}rain\n/m, "a value of many lines is written as a block");
  m.done();
});

test("source.summary words a list item's row: its label as the name, its detail in grey and its value as the chip at the right; an item it gives nothing for keeps the generic row", async () => {
  schemaApp(notes);
  const text = noteText + "    - id: s2\n      when: dusk\n    - id: s3\n      when: noon\n";
  const summary = (path, value) => (path.join(".") === "spec.steps.0" ? { label: "At " + value.when, detail: "then " + value.id } : path.join(".") === "spec.steps.1" ? { label: value.id, value: "then dusk" } : path.join(".") === "spec.steps.2" ? {} : undefined);
  const m = await mount(h(YamlEditor, { title: "Note", name: "note.yaml", text, source: { summary } }));
  await showForm(m);
  const rows = rowsOf(m);
  assert.equal(rows[0].querySelector(".ui-form-item-name").textContent, "At dawnthen s1");
  assert.equal(rows[0].querySelector(".ui-form-item-name small").textContent, "then s1");
  assert.equal(rows[0].querySelector(".ui-form-item-sum"), null, "no value, no chip");
  assert.equal(rows[0].getAttribute("aria-label"), "At dawn, then s1");
  assert.equal(rows[1].querySelector(".ui-form-item-sum").textContent, "then dusk", "its value is the chip at the right");
  assert.equal(rows[1].getAttribute("aria-label"), "s2, then dusk");
  assert.equal(rows[2].getAttribute("aria-label"), "s3, when noon", "an empty answer is no words, the generic row");
  m.done();
});

test("an app's icon may be a drawing: in a section's tile, the YAML's suggestions and the Form's combobox", async () => {
  schemaApp(shelves);
  const leaf = () => h("svg", { className: "my-leaf", viewBox: "0 0 8 8" }, h("circle", { cx: 4, cy: 4, r: 3 }));
  const icons = (path) => (path.join(".") === "spec.styles" ? leaf() : undefined);
  const values = (path) => (path[path.length - 1] === "icon" ? [{ value: "leaf", icon: leaf() }, { value: "star", icon: "★" }] : undefined);
  const m = await mount(h(YamlEditor, { title: "Shelf", name: "shelf.yaml", text: shelfText, source: { icons, values } }));
  await showForm(m);
  assert.ok(m.box.querySelector("#document-at-spec-styles > legend .ui-form-tile svg.my-leaf"), "the tile draws it");
  const icon = fieldOf(m, "Icon");
  assert.ok(icon.querySelector(".ui-combo > .ui-form-glyph svg.my-leaf"), "the chosen value's");
  await act(async () => icon.querySelector(".ui-combo-open").click());
  assert.equal(icon.querySelectorAll(".ui-combo-list li .ui-form-glyph svg.my-leaf").length, 1, "and in the list, beside a glyph");
  await showYaml(m);
  const area = m.box.querySelector("textarea");
  const written = shelfText.replace("icon: leaf", "icon:");
  await type(area, written);
  await act(async () => {
    const after = written.indexOf("icon:") + 5;
    area.setSelectionRange(after, after);
    area.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true }));
  });
  await ask(area);
  assert.ok(m.box.querySelector(".ui-config-hint .ui-form-glyph svg.my-leaf"), "the YAML's suggestions draw it");
  m.done();
});

test("an error's popup stays inside the editor, so it never covers the error list under it: with no room under its line it stands over, unless the caret's line is there", async () => {
  const lines = "# one\n# two\n# three\n# four\n";
  const at = (text) => text.split("\n").findIndex((l) => l.includes("rose")) + 1;
  schemaApp({ [`${garden}:Bed`]: bedSchema }, (text) => (text.includes("rose") ? [{ line: at(text), path: "/plant", detail: "plant must be fern or moss" }] : []));
  const text = lines + bed.replace("fern", "rose");
  const m = await mount(h(YamlEditor, { title: "Bed", name: "bed.yaml", text }));
  const area = m.box.querySelector("textarea");
  let high = 400;
  Object.defineProperty(area, "clientHeight", { get: () => high });
  await rest();
  await settle();
  const tip = () => m.box.querySelector(".ui-config-tip[data-tone=bad]");
  const caretAt = (row) => act(async () => {
    const i = text.split("\n").slice(0, row).join("\n").length + (row ? 1 : 0);
    area.setSelectionRange(i, i);
    area.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true }));
  });
  const onRose = () => act(async () => area.dispatchEvent(new window.MouseEvent("mousemove", { bubbles: true, clientX: 70, clientY: 8 + 6 * 19.2 + 4 })));
  const y = 8 + 6 * 19.2;
  await caretAt(0);
  await onRose();
  assert.equal(tip().style.top, y + 19.2 + "px", "with room under its line it stands there");
  high = 160;
  await caretAt(1);
  await onRose();
  assert.equal(tip().style.top, "", "with no room under its line it stands over it");
  assert.equal(tip().style.bottom, "calc(100% - 123.2px)");
  assert.equal(tip().style.maxHeight, "76px", "never taller than the room over the line, and short of the caret's line");
  await caretAt(4);
  await onRose();
  assert.notEqual(tip().style.top, "", "the caret's line just over it stays clear, so it stands under");
  assert.equal(tip().style.maxHeight, "19px", "held inside the editor's height");
  m.done();
});

test("readOnly shows the text without letting it change: the text area and the Form take no edits, no suggestions open, and Save and Cancel are not drawn", async () => {
  schemaApp(plans);
  const saved = [];
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText, readOnly: true, note: "Shown read only.", onSave: (t) => saved.push(t), onReload: () => ({ text: planText }) }));
  const area = m.box.querySelector("textarea");
  assert.equal(area.readOnly, true, "the text area takes no typing, paste or cut");
  assert.equal(area.getAttribute("aria-keyshortcuts"), "Control+Alt+[ Control+Alt+]", "only the fold keys, which change no text");
  assert.equal(area.hasAttribute("aria-autocomplete"), false, "no suggestions to offer");
  assert.equal(m.box.querySelector(".ui-config-note").textContent, "Shown read only.");
  assert.equal(saveButton(m), null, "no Save");
  assert.deepEqual([...m.box.querySelectorAll(".ui-config-acts button")].map((b) => b.textContent), ["Reload"], "no Cancel, Reload stays");
  area.setSelectionRange(0, 0);
  await key(area, { key: "/", ctrlKey: true });
  assert.equal(textOf(m), planText, "Ctrl+/ comments nothing out");
  await ask(area);
  assert.equal(m.box.querySelector(".ui-config-hints"), null, "no suggestions open");
  await showForm(m);
  const form = m.box.querySelector("#document-form");
  assert.ok([...form.querySelectorAll("input:not([type=color]), textarea")].every((el) => el.readOnly), "every text field is read only");
  assert.ok([...form.querySelectorAll("[role=radio], [role=switch], select, input[type=color]")].every((el) => el.disabled), "every choice is off");
  assert.equal(buttonNamed(m, "Clear Shade"), null, "no Clear");
  assert.equal(form.querySelector(".ui-form-more, .ui-form-add, .ui-form-remove"), null, "no add or remove");
  await act(async () => fieldOf(m, "Shade").querySelector("[data-value=dark]").click());
  await showYaml(m);
  assert.equal(textOf(m), planText, "the Form changed nothing");
  await act(async () => m.box.querySelector("form").requestSubmit());
  assert.deepEqual(saved, [], "nothing is saved");
  m.done();
});

// at puts the caret (or a selection) in the text area, as a click would.
const at = (area, from, to = from) => act(async () => {
  area.focus();
  area.setSelectionRange(from, to);
  area.dispatchEvent(new window.KeyboardEvent("keyup", { bubbles: true }));
});
// pressed sends one key and says whether the editor took it from the text area.
const pressed = async (area, init) => {
  const e = new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  await act(async () => area.dispatchEvent(e));
  return e.defaultPrevented;
};

test("Tab indents by two spaces at the caret or on each selected line, Shift+Tab outdents, and Escape then Tab leaves the text", async () => {
  schemaApp(plans);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText }));
  const area = m.box.querySelector("textarea");
  const look = planText.indexOf("look:");
  await at(area, look);
  assert.equal(await pressed(area, { key: "Tab" }), true, "Tab stays in the text");
  assert.equal(area.value, planText.replace("look:", "  look:"));
  assert.deepEqual([area.selectionStart, area.selectionEnd], [look + 2, look + 2], "the caret moves with the spaces");
  assert.equal(await pressed(area, { key: "Tab", shiftKey: true }), true);
  assert.equal(area.value, planText, "Shift+Tab takes the two spaces off the caret's line");
  const shade = planText.indexOf("  shade");
  const end = planText.length - 1;
  await at(area, shade, end);
  await pressed(area, { key: "Tab" });
  assert.equal(area.value, planText.replace("  shade", "    shade").replace("  colour", "    colour"), "a selection over lines indents each of them");
  assert.deepEqual([area.selectionStart, area.selectionEnd], [shade + 2, end + 4], "and stays on them");
  await pressed(area, { key: "Tab", shiftKey: true });
  await pressed(area, { key: "Tab", shiftKey: true });
  assert.equal(area.value, planText.replace("  shade", "shade").replace("  colour", "colour"), "Shift+Tab outdents each, two spaces at most");
  assert.equal(await pressed(area, { key: "Tab", shiftKey: true }), true, "a line with no indent left is held, not left");
  const gap = planText.replace("  colour", "\n  colour");
  await type(area, gap);
  await at(area, gap.indexOf("  shade"), gap.length - 1);
  await pressed(area, { key: "Tab" });
  assert.equal(area.value, gap.replace("  shade", "    shade").replace("  colour", "    colour"), "an empty line among them stays empty");
  await at(area, 0);
  await pressed(area, { key: "Escape" });
  assert.equal(await pressed(area, { key: "Tab" }), false, "Escape then Tab leaves the text");
  assert.equal(await pressed(area, { key: "Tab" }), true, "and only that once");
  await pressed(area, { key: "Escape" });
  assert.equal(await pressed(area, { key: "CapsLock" }), false);
  assert.equal(await pressed(area, { key: "Shift", shiftKey: true }), false);
  assert.equal(await pressed(area, { key: "Tab", shiftKey: true }), false, "Escape then Shift+Tab leaves too, the Shift pressed on its own between");
  assert.match(area.getAttribute("aria-describedby"), /document-keys/, "the keys line is read with the text");
  assert.match(m.box.querySelector(".ui-config-keys").textContent, /^Tab \/ Shift\+Tab: indent · Esc then Tab: leave the text$/, "the keys are said under the text; Ctrl+Space only where a schema gives suggestions");
  assert.match(area.getAttribute("aria-keyshortcuts"), /Tab Shift\+Tab/);
  assert.doesNotMatch(area.getAttribute("aria-keyshortcuts"), /Control\+Space/, "with no schema there is nothing to ask for");
  m.done();
});

test("Enter keeps the line's indent, two more after a key that ends in a colon, and a list item's keys stay in the item", async () => {
  schemaApp(plans);
  const text = planText + "steps:\n  - name:\n";
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text }));
  const area = m.box.querySelector("textarea");
  const after = (s) => text.indexOf(s) + s.length;
  await at(area, after("shade: mid"));
  assert.equal(await pressed(area, { key: "Enter" }), true);
  assert.equal(area.value, text.replace("shade: mid\n", "shade: mid\n  \n"), "a value's line keeps its indent");
  assert.equal(area.selectionStart, after("shade: mid") + 3);
  await type(area, text);
  await at(area, after("look:"));
  await pressed(area, { key: "Enter" });
  assert.equal(area.value, text.replace("look:\n", "look:\n  \n"), "a key that ends in a colon starts a block two in");
  await type(area, text);
  await at(area, after("- name:"));
  await pressed(area, { key: "Enter" });
  assert.equal(area.value, text.replace("- name:\n", "- name:\n      \n"), "a list item's key counts the dash as indent");
  assert.equal(await pressed(area, { key: "Enter", shiftKey: true }), false, "Shift+Enter is the text area's own");
  const named = text.replace("- name:\n", "- name: fern\n");
  await type(area, named);
  await at(area, named.indexOf("- name: fern") + "- name: fern".length);
  await pressed(area, { key: "Enter" });
  assert.equal(area.value, named.replace("- name: fern\n", "- name: fern\n    \n"), "after an item's key and value the next key stays in the item");
  await type(area, text);
  await at(area, after("shade:"));
  await pressed(area, { key: "Enter" });
  assert.equal(area.value, text.replace("shade: mid", "shade:\n    mid"), "Enter before a value takes the space before it along");
  await type(area, text);
  await at(area, after("shade: "));
  await pressed(area, { key: "Enter" });
  assert.equal(area.value, text.replace("shade: mid", "shade:\n    mid"), "and leaves no space at the end of the line above");
  await type(area, text);
  await at(area, text.indexOf("  colour"));
  await pressed(area, { key: "Enter" });
  assert.equal(area.value, text.replace("  colour", "\n  colour"), "Enter at a line's start opens a line above and keeps the line's indent");
  await type(area, text);
  await at(area, text.indexOf("  colour") + 1);
  await pressed(area, { key: "Enter" });
  assert.equal(area.value, text.replace("  colour", " \n  colour"), "and so does Enter inside the indent");
  const scalar = text.replace("shade: mid", "note: |");
  await type(area, scalar);
  await at(area, scalar.indexOf("note: |") + "note: |".length);
  await pressed(area, { key: "Enter" });
  assert.equal(area.value, scalar.replace("note: |\n", "note: |\n    \n"), "a block scalar's '|' indents its text");
  for (const [header, indent] of [["note: |2-", "    "], ["note: !!str >", "    "], ["note: |4", "      "]]) {
    const t = text.replace("shade: mid", header);
    await type(area, t);
    await at(area, t.indexOf(header) + header.length);
    await pressed(area, { key: "Enter" });
    assert.equal(area.value, t.replace(header + "\n", header + "\n" + indent + "\n"), `and so does '${header}', by its digit if it has one`);
  }
  const dashed = text.replace("- name:\n", "- |\n");
  await type(area, dashed);
  await at(area, dashed.indexOf("- |") + 3);
  await pressed(area, { key: "Enter" });
  assert.equal(area.value, dashed.replace("- |\n", "- |\n    \n"), "a list item that is a block scalar indents its text past the dash");
  assert.equal(await pressed(area, { key: "Enter", isComposing: true }), false, "an input method's Enter is its own");
  assert.equal(await pressed(area, { key: "Tab", isComposing: true }), false, "and its Tab");
  const legacy = new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" });
  Object.defineProperty(legacy, "keyCode", { value: 229 });
  await act(async () => area.dispatchEvent(legacy));
  assert.equal(legacy.defaultPrevented, false, "as is a key the browser marks 229, an input method's");
  m.done();
});

test("a blank line or a key's ': ' shows the suggestions quietly: nothing is chosen, Enter, Tab and the arrows stay the editor's until Ctrl+Space or a word asks", async () => {
  schemaApp(plans);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText, values: appValues }));
  const area = m.box.querySelector("textarea");
  const pop = () => m.box.querySelector(".ui-config-pop");
  const labels = () => [...m.box.querySelectorAll(".ui-config-pop [role=option] code")].map((c) => c.textContent);
  await at(area, planText.indexOf("shade: mid") + "shade: mid".length);
  await pressed(area, { key: "Enter" });
  assert.deepEqual(labels(), ["size", "bold"], "a new line in a block shows the keys it may take");
  assert.equal(m.box.querySelector(".ui-config-pop [aria-selected=true]"), null, "and chooses none");
  assert.equal(area.getAttribute("aria-activedescendant"), null);
  assert.equal(await pressed(area, { key: "Tab" }), true);
  assert.equal(area.value, planText.replace("shade: mid\n", "shade: mid\n    \n"), "so Tab still indents");
  await type(area, planText.replace("shade: mid\n", "shade: mid\n  \n"));
  await at(area, planText.indexOf("shade: mid") + "shade: mid".length + 3);
  await pressed(area, { key: "Enter" });
  assert.equal(area.value, planText.replace("shade: mid\n", "shade: mid\n  \n  \n"), "and Enter still starts a line");
  assert.equal(await pressed(area, { key: "ArrowUp" }), false, "an arrow moves the caret, not the list");
  await ask(area);
  assert.equal(m.box.querySelector(".ui-config-pop [aria-selected=true] code").textContent, "size", "Ctrl+Space chooses the first");
  await key(area, { key: "Enter" });
  assert.equal(area.value, planText.replace("shade: mid\n", "shade: mid\n  \n  size: \n"), "and Enter puts the chosen one in");
  assert.deepEqual(labels(), ["xs", "s", "m", "l", "xl", "2xl", "3xl"], "a key's ': ' shows its values quietly");
  await key(area, { key: "Escape" });
  assert.equal(pop(), null, "Escape puts them away");
  assert.equal(await pressed(area, { key: "Tab" }), false, "and, as nothing was chosen, it is also the Escape that lets Tab leave");
  const blank = planText.replace("  colour: sky\n", "  ");
  await type(area, blank);
  await at(area, planText.indexOf("  colour: sky\n") + 2);
  await ask(area);
  assert.ok(m.box.querySelector(".ui-config-pop [aria-selected=true]"), "Ctrl+Space chooses one");
  await key(area, { key: "Escape" });
  assert.equal(await pressed(area, { key: "Tab" }), true, "a list one was chosen in takes a second Escape before Tab leaves");
  m.done();
});

test("a read-only text leaves Tab and Enter to the text area and says no keys", async () => {
  schemaApp(plans);
  const m = await mount(h(YamlEditor, { title: "Plan", name: "plan.yaml", text: planText, readOnly: true }));
  const area = m.box.querySelector("textarea");
  await at(area, 0);
  assert.equal(await pressed(area, { key: "Tab" }), false);
  assert.equal(await pressed(area, { key: "Enter" }), false);
  assert.equal(m.box.querySelector(".ui-config-keys"), null);
  m.done();
});
