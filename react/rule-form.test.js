// Tests RuleForm in a browser-like DOM (jsdom): what it reads from rule-kit's routes, the lists the menu gives, and what it sends through serve's gate to save and delete a rule, for each answer.
// The answers are testdata/rules-answers.json's, made up, which contracttest holds to the rule-kit schemas (v2 for a rule list, show or saved and for the save request, v1 for the rest) and the Questions to question/v2's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { commands } from "./commands-server.js";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, FormData: dom.window.FormData, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.HTMLElement = dom.window.HTMLElement;
const { createElement: h, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { parse, stringify } = await import("yaml");
const { RuleForm } = await import("./index.js");

// testdataOnly refuses a run answer a test makes itself: every run answer comes from testdata, which contracttest holds to rule-kit/v1 rule-run-list.schema.json.
const testdataOnly = (all) => new Proxy(all, { set(t, k, v) { if (String(v?.schema).startsWith("rule-kit/v1/rule-run")) throw new Error(`run answer ${String(k)} is made in a test: put it in testdata/rules-answers.json`); t[k] = v; return true; } });
const read = JSON.parse(readFileSync(new URL("../testdata/rules-answers.json", import.meta.url), "utf8"));
const answers = testdataOnly(read.answers);
const { requests } = read;
const answer = (name) => { const a = answers[name]; return [a.status, a.body, a.statusText]; };
const shown = answers.rule.body.data.rule;
const shownText = answers.rule.body.data.text;

async function mount(el) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(el));
  await settle();
  return { box, again: async (next) => { await act(async () => root.render(next)); await settle(); }, done: () => { act(() => root.unmount()); box.remove(); } };
}
const settle = () => act(async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); });
const click = async (el) => { await act(async () => el.click()); await settle(); };
const type = async (el, value) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await settle();
};
const choose = async (select, value) => {
  await act(async () => { select.value = value; select.dispatchEvent(new window.Event("change", { bubbles: true })); });
  await settle();
};
const submit = async (form) => { await act(async () => form.requestSubmit()); await settle(); };
const button = (box, name) => [...box.querySelectorAll("button")].find((b) => b.textContent === name);
const tab = (box, name) => [...box.querySelectorAll(".ui-tab")].find((b) => b.textContent === name);
const options = (select) => [...select.options].map((o) => [o.value, o.textContent]);
const form = (box) => box.querySelector("form.ui-rule-form-body");
const yes = (box, label) => click([...box.querySelector("dialog").querySelectorAll("button")].find((b) => b.textContent === label));

// routes answers each request by its method and whole URL, query included, as rule-kit's routes would: an answer's name, or a function of the URL; sent keeps each request.
function routes(table) {
  const sent = [];
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method || "GET";
    sent.push({ method, url, body: opts.body, headers: opts.headers });
    let got = table[method + " " + url] ?? table[method + " " + url.replace(/\?.*$/, "")];
    if (typeof got === "function") got = got(url);
    const [status, body, statusText = ""] = got ? answer(got) : [404, undefined, "Not Found"];
    return { ok: status < 300, status, statusText, json: async () => { if (body === undefined) throw new Error("no JSON"); return body; } };
  };
  return sent;
}
const reads = { "GET /api/rule-menu": "menu", "GET /api/rules/water-ferns": "rule" };
const changes = (sent) => sent.filter((s) => s.method !== "GET" && !s.url.startsWith("/api/schemas")).map((s) => [s.method, s.url, s.body && JSON.parse(s.body)]);
// sentRule is the rule the last change sent, its { text } read as YAML.
const sentRule = (sent) => parse(changes(sent).at(-1)[2].text);

test("it reads GET /api/rules/{id} and GET /api/rule-menu and shows the rule in the form, its name fixed", async () => {
  const sent = routes(reads);
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  assert.deepEqual(sent.map((s) => s.method + " " + s.url).sort(), ["GET /api/rule-menu", "GET /api/rules/water-ferns"]);
  assert.equal(m.box.querySelector("h3").textContent, "water-ferns");
  assert.equal(m.box.querySelector(".ui-rules-file").textContent, "rules/water-ferns.yaml");
  const name = m.box.querySelector("#rule-id");
  assert.equal(name.value, "water-ferns");
  assert.equal(name.readOnly, true);
  assert.equal(m.box.querySelector("#rule-description").value, "Water the ferns when a bed dries out");
  m.done();
});

test("GIVEN offers This <noun> from the menu's things and Every <noun>, and Advanced holds the pattern they write", async () => {
  routes(reads);
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  const [thisOne, every] = m.box.querySelectorAll("input[name=rule-given]");
  assert.equal(thisOne.nextSibling.textContent, "This bed");
  assert.equal(every.nextSibling.textContent, "Every bed");
  assert.equal(thisOne.checked, true);
  const which = m.box.querySelector("select[aria-label='Which bed']");
  assert.deepEqual(options(which), [["beds", "The fern beds"], ["bed-3", "Bed 3"]]);
  assert.equal(which.value, "beds");
  assert.equal(m.box.querySelector(".ui-rule-form-adv").open, false, "a pattern the choices write keeps Advanced shut");
  await choose(which, "bed-3");
  assert.equal(m.box.querySelector("#rule-source").value, "/garden/bed-3");
  await click(every);
  assert.equal(m.box.querySelector("#rule-source").value, "/garden/*");
  assert.equal(which.disabled, true);
  await type(m.box.querySelector("#rule-source"), "/garden/shop-*");
  assert.equal(thisOne.checked || every.checked, false, "a pattern of its own is neither");
  m.done();
});

test("WHEN, Run and Tell pick from the menu's lists by their plain names, with Other… to type a value of one's own", async () => {
  routes(reads);
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  const event = m.box.querySelector("#rule-event");
  assert.deepEqual(options(event), [["garden.bed.dried", "a bed dried out"], ["garden.dusk.fell", "dusk fell"], ["\u0001other", "Other…"]]);
  assert.equal(event.value, "garden.bed.dried");
  assert.equal(m.box.querySelector("#rule-event-hint code").textContent, "garden.bed.dried");
  assert.deepEqual(options(m.box.querySelector("#rule-act-0-program")), [["garden", "water a bed"], ["\u0001other", "Other program… (Advanced)"]], "Run's Other is named as the design names it");
  assert.deepEqual([...m.box.querySelectorAll("[id^=rule-act-0-arg-]")].filter((e) => e.tagName === "INPUT").map((i) => i.value), ["water", "bed-3"]);
  assert.equal(m.box.querySelector("#rule-act-0-program-hint code").textContent, "garden water bed-3");
  assert.deepEqual(options(m.box.querySelector("#rule-act-1-to")), [["owner", "the owner's phone"], ["\u0001other", "Other…"]]);
  assert.equal(m.box.querySelector("#rule-act-1-text").value, "Bed 3 was watered");
  await choose(event, "\u0001other");
  const own = m.box.querySelector("#rule-event-own");
  assert.equal(own.value, "");
  await type(own, "garden.gate.opened");
  assert.equal(m.box.querySelector("#rule-event").value, "\u0001other");
  assert.equal(m.box.querySelector("#rule-event-own").value, "garden.gate.opened");
  m.done();
});

test("conditions are the event's fields from the menu with an input by their type; one is added, set and removed", async () => {
  const sent = routes({ ...reads, "PUT /api/rules/water-ferns": (url) => (url.includes("confirm=") ? "edited" : "edit question") });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  const field = m.box.querySelector("#rule-cond-0");
  assert.equal(field.value, "plant");
  assert.deepEqual(options(field).map(([v]) => v), ["plant", "soil.wet", "shaded", "\u0001other"], "a list or an object is not offered");
  assert.equal(m.box.querySelector(".ui-rule-form-conds .ui-rule-form-note").textContent, "A condition on spot or tags, a list or an object, is written on the YAML tab.");
  assert.equal(m.box.querySelector("#rule-cond-0-value").value, "fern");
  assert.equal(m.box.querySelector("label[for=rule-cond-0]").textContent, "Field of condition 1");
  await click(button(m.box, "+ only when…"));
  assert.equal(button(m.box, "+ only when…").disabled, true, "a row with no field yet holds the next");
  assert.deepEqual(options(m.box.querySelector("#rule-cond-1")).map(([v]) => v), ["", "soil.wet", "shaded", "\u0001other"], "a field another row uses is not offered");
  await choose(m.box.querySelector("#rule-cond-1"), "shaded");
  assert.deepEqual(options(m.box.querySelector("#rule-cond-0")).map(([v]) => v), ["plant", "soil.wet", "\u0001other"]);
  const shaded = m.box.querySelector("#rule-cond-1-value");
  assert.equal(shaded.tagName, "SELECT");
  await choose(shaded, "true");
  await click(m.box.querySelector("[aria-label='Remove the condition on plant']"));
  assert.equal(document.activeElement, button(m.box, "+ only when…"), "the focus goes to + only when…");
  await submit(form(m.box));
  await yes(m.box, "Save the rule");
  assert.deepEqual(sentRule(sent).spec.when.data, { shaded: true });
  m.done();
});

test("Save sends the form's rule as YAML text, { text }, with PUT /api/rules/{id}; the Question's yes sends it again with confirm, and onSaved gets RuleSaved", async () => {
  const sent = routes({ ...reads, "PUT /api/rules/water-ferns": (url) => (url.includes("confirm=rule-edit-q-0002") ? "edited" : "edit question") });
  const saved = [];
  const m = await mount(h(RuleForm, { rule: "water-ferns", onSaved: (s) => saved.push(s) }));
  await type(m.box.querySelector("#rule-act-1-text"), "Bed 3 was watered: check it now");
  await submit(form(m.box));
  assert.match(m.box.querySelector("dialog").textContent, /Change the rule water-ferns\?/);
  await yes(m.box, "Save the rule");
  const want = structuredClone(shown);
  want.spec.then[1].notify.text = "Bed 3 was watered: check it now";
  const body = { text: stringify(want) };
  assert.deepEqual(changes(sent), [["PUT", "/api/rules/water-ferns", body], ["PUT", "/api/rules/water-ferns?confirm=rule-edit-q-0002", body]]);
  assert.deepEqual(parse(body.text), want);
  assert.equal(sent.at(-1).headers["Content-Type"], "application/json");
  assert.deepEqual(saved, [answers.edited.body.data]);
  m.done();
});

test("a new rule starts empty; Create sends POST /api/rules, and after it the form edits the rule written, with Delete", async () => {
  const sent = routes({ "GET /api/rule-menu": "menu", "POST /api/rules": (url) => (url.includes("confirm=rule-make-q-0001") ? "created" : "create question") });
  const saved = [];
  const m = await mount(h(RuleForm, { onSaved: (s) => saved.push(s) }));
  assert.deepEqual(sent.map((s) => s.method + " " + s.url), ["GET /api/rule-menu"]);
  assert.equal(m.box.querySelector("h3").textContent, "New rule");
  assert.equal(button(m.box, "Delete"), undefined);
  assert.equal(m.box.querySelector("#rule-source").value, "", "nothing is written until a choice is made");
  await type(m.box.querySelector("#rule-id"), "tell-at-dusk");
  await type(m.box.querySelector("#rule-description"), "Tell the owner at dusk");
  await click(m.box.querySelectorAll("input[name=rule-given]")[1]);
  await choose(m.box.querySelector("#rule-event"), "garden.dusk.fell");
  await click(button(m.box, "+ tell"));
  await choose(m.box.querySelector("#rule-act-0-to"), "owner");
  await type(m.box.querySelector("#rule-act-0-text"), "Dusk fell on {source}");
  await submit(form(m.box));
  await yes(m.box, "Create the rule");
  const rule = answers.created.body.data.rule;
  assert.deepEqual(changes(sent).map(([method, url]) => method + " " + url), ["POST /api/rules", "POST /api/rules?confirm=rule-make-q-0001"]);
  assert.deepEqual(changes(sent).map(([, , body]) => Object.keys(body)), [["text"], ["text"]], "the body is { text } alone");
  assert.deepEqual(sentRule(sent), { ...rule, apiVersion: "naywee/rule-kit/rule/v2" }, "a new rule is written as rule/v2, so its tell may say what it means");
  assert.deepEqual(saved, [answers.created.body.data]);
  assert.equal(m.box.querySelector("h3").textContent, "tell-at-dusk");
  assert.equal(m.box.querySelector(".ui-rules-file").textContent, "rules/tell-at-dusk.json");
  assert.equal(m.box.querySelector("#rule-id").readOnly, true);
  assert.ok(button(m.box, "Delete"));
  m.done();
});

test("drawn again with no rule after rule x, the form is a new rule: no id kept, and Create sends POST /api/rules", async () => {
  const sent = routes({ ...reads, "POST /api/rules": "create question" });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  assert.equal(m.box.querySelector("h3").textContent, "water-ferns");
  await m.again(h(RuleForm, {}));
  assert.equal(m.box.querySelector("h3").textContent, "New rule");
  assert.equal(m.box.querySelector(".ui-rules-file"), null);
  assert.equal(m.box.querySelector("#rule-id").value, "");
  assert.equal(m.box.querySelector("#rule-id").readOnly, false);
  assert.equal(button(m.box, "Delete"), undefined);
  assert.ok(button(m.box, "Create"));
  await submit(form(m.box));
  assert.deepEqual(changes(sent).map(([method, url]) => method + " " + url), ["POST /api/rules"]);
  m.done();
});

test("a refused save shows each of its problems and keeps the form as it was", async () => {
  routes({ ...reads, "PUT /api/rules/water-ferns": "save refused" });
  const saved = [];
  const m = await mount(h(RuleForm, { rule: "water-ferns", onSaved: (s) => saved.push(s) }));
  await click(m.box.querySelector("[aria-label='Remove action 2']"));
  await click(m.box.querySelector("[aria-label='Remove action 1']"));
  await submit(form(m.box));
  assert.deepEqual([...m.box.querySelectorAll(".ui-rule-form-problems [role=alert]")].map((p) => p.textContent), ["the request body: spec.then is missing; nothing is written"]);
  assert.equal(m.box.querySelectorAll(".ui-rule-form-act").length, 0);
  assert.deepEqual(saved, []);
  m.done();
});

test("Delete sends DELETE /api/rules/{id}; its Question asks to type the name, and onDeleted gets RuleDeleted", async () => {
  const sent = routes({ ...reads, "DELETE /api/rules/water-ferns": (url) => (url.includes("confirm=rule-drop-q-0003") ? "deleted" : "delete question") });
  const gone = [];
  const m = await mount(h(RuleForm, { rule: "water-ferns", onDeleted: (d) => gone.push(d) }));
  await click(button(m.box, "Delete"));
  const yesButton = () => [...m.box.querySelector("dialog").querySelectorAll("button")].find((b) => b.textContent === "Delete the rule");
  assert.equal(yesButton().disabled, true);
  await type(m.box.querySelector("#rule-ask-name"), "water-ferns");
  await yes(m.box, "Delete the rule");
  assert.deepEqual(changes(sent), [["DELETE", "/api/rules/water-ferns", undefined], ["DELETE", "/api/rules/water-ferns?confirm=rule-drop-q-0003", undefined]]);
  assert.deepEqual(gone, [answers.deleted.body.data]);
  assert.equal(m.box.querySelector(".ui-box[data-tone=good] .ui-box-title").textContent, "The rule water-ferns is deleted");
  assert.equal(m.box.querySelector("form"), null);
  assert.equal(document.activeElement, m.box.querySelector("h3"), "the focus goes to the heading");
  m.done();
});

test("Then adds a run, an event and a tell, moves one up and removes one", async () => {
  routes(reads);
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await click(button(m.box, "+ event"));
  const heads = () => [...m.box.querySelectorAll(".ui-rule-form-act-head b")].map((b) => b.textContent);
  assert.deepEqual(heads(), ["1. Run", "2. Tell", "3. Send"]);
  await click(m.box.querySelector("[aria-label='Move action 3 up']"));
  assert.deepEqual(heads(), ["1. Run", "2. Send", "3. Tell"]);
  await click(m.box.querySelector("[aria-label='Remove action 1']"));
  assert.deepEqual(heads(), ["1. Send", "2. Tell"]);
  assert.equal(document.activeElement, button(m.box, "+ run"), "the focus goes to + run");
  await click(button(m.box, "+ run"));
  await click(button(m.box, "+ argument"));
  assert.equal(m.box.querySelector("#rule-act-2-arg-0").placeholder, "");
  await choose(m.box.querySelector("#rule-act-2-program"), "garden");
  assert.equal(m.box.querySelector("#rule-act-2-arg-0").placeholder, "water <bed>");
  m.done();
});

test("the YAML tab holds the same rule; its save sends its text as written, and the form shows what was saved", async () => {
  const sent = routes({ ...reads, "PUT /api/rules/water-ferns": (url) => (url.includes("confirm=") ? "edited" : "edit question") });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await type(m.box.querySelector("#rule-description"), "Water the ferns");
  await click(tab(m.box, "YAML"));
  const box = m.box.querySelector("textarea");
  const want = structuredClone(shown);
  want.spec.description = "Water the ferns";
  assert.deepEqual(parse(box.value), want);
  want.spec.then[1].notify.text = "Bed 3 was watered: check it now";
  const typed = box.value.replace("text: Bed 3 was watered", "text: \"Bed 3 was watered: check it now\"");
  await type(box, typed);
  await click(tab(m.box, "Form"));
  assert.equal(m.box.querySelector(".ui-rule-form-all").disabled, true, "the form waits for the YAML's changes");
  assert.equal(m.box.querySelector(".ui-box[data-tone=warn] .ui-box-title").textContent, "The YAML tab holds changes not saved");
  await click(tab(m.box, "YAML"));
  await submit(m.box.querySelector("form.ui-config-form"));
  await yes(m.box, "Save the rule");
  assert.deepEqual(changes(sent).at(-1), ["PUT", "/api/rules/water-ferns?confirm=rule-edit-q-0002", { text: typed }]);
  assert.deepEqual(parse(typed), want);
  await click(tab(m.box, "Form"));
  assert.equal(m.box.querySelector(".ui-rule-form-all").disabled, false);
  assert.equal(m.box.querySelector("#rule-act-1-text").value, "Bed 3 was watered: check it now");
  m.done();
});

test("YAML the page cannot read is sent all the same, and rule-kit's refusal is shown", async () => {
  const sent = routes({ ...reads, "PUT /api/rules/water-ferns": "unreadable" });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await click(tab(m.box, "YAML"));
  await type(m.box.querySelector("textarea"), "spec: [unclosed\n");
  await submit(m.box.querySelector("form.ui-config-form"));
  assert.deepEqual(changes(sent), [["PUT", "/api/rules/water-ferns", { text: "spec: [unclosed\n" }]]);
  assert.match(m.box.querySelector("[role=tabpanel]").textContent, /unreadable: yaml: line 1/);
  m.done();
});

test("a text of two documents is sent for rule-kit to read, its Question naming the rule unnamed", async () => {
  const sent = routes({ "GET /api/rule-menu": "menu", "POST /api/rules": (url) => (url.includes("confirm=") ? "created" : "create question") });
  const m = await mount(h(RuleForm, {}));
  await click(tab(m.box, "YAML"));
  const text = stringify(answers.created.body.data.rule) + "---\nsecond: document\n";
  assert.throws(() => parse(text), "the page's own parse cannot read it");
  await type(m.box.querySelector("textarea"), text);
  await submit(m.box.querySelector("form.ui-config-form"));
  await yes(m.box, "Create the rule");
  assert.deepEqual(changes(sent).map(([method, url, body]) => [method, url, body.text]), [["POST", "/api/rules", text], ["POST", "/api/rules?confirm=rule-make-q-0001", text]]);
  m.done();
});

test("an edit under another id is refused by rule-kit, and its problem is shown on the YAML tab", async () => {
  const sent = routes({ ...reads, "PUT /api/rules/water-ferns": "id changed" });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await click(tab(m.box, "YAML"));
  const box = m.box.querySelector("textarea");
  await type(box, box.value.replace("id: water-ferns", "id: water-roses"));
  await submit(m.box.querySelector("form.ui-config-form"));
  assert.match(changes(sent).at(-1)[2].text, /id: water-roses/);
  assert.match(m.box.querySelector("[role=tabpanel]").textContent, /has id water-roses, not water-ferns; an id never changes once written/);
  m.done();
});

test("a condition whose value does not fit its field is refused by rule-kit, and the form shows why", async () => {
  routes({ ...reads, "PUT /api/rules/water-ferns": "bad value" });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await click(button(m.box, "+ only when…"));
  await choose(m.box.querySelector("#rule-cond-1"), "shaded");
  await submit(form(m.box));
  assert.deepEqual([...m.box.querySelectorAll(".ui-rule-form-problems [role=alert]")].map((p) => p.textContent), [answers["bad value"].body.errors[0].detail]);
  m.done();
});

test("Try it out hands the product the rule as the form holds it", async () => {
  routes(reads);
  const tried = [];
  const m = await mount(h(RuleForm, { rule: "water-ferns", tryIt: (r) => tried.push(r) }));
  await type(m.box.querySelector("#rule-description"), "Water the ferns");
  await click(button(m.box, "Try it out"));
  assert.equal(tried.length, 1);
  assert.equal(tried[0].spec.description, "Water the ferns");
  m.done();
});

test("without tryIt there is no Try it out", async () => {
  routes(reads);
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  assert.equal(button(m.box, "Try it out"), undefined);
  m.done();
});

test("the tabs move with the arrow keys, and the panel is labelled by the selected tab", async () => {
  routes(reads);
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  const tablist = m.box.querySelector("[role=tablist]");
  const key = async (k) => { await act(async () => tablist.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true }))); await settle(); };
  const selected = () => m.box.querySelector("[role=tab][aria-selected=true]");
  assert.equal(m.box.querySelector("[role=tabpanel]").getAttribute("aria-labelledby"), "rule-form-tab");
  await key("ArrowRight");
  assert.equal(selected().textContent, "YAML");
  assert.equal(document.activeElement, selected());
  assert.equal(m.box.querySelector("[role=tabpanel]").getAttribute("aria-labelledby"), "rule-yaml-tab");
  assert.deepEqual([...m.box.querySelectorAll("[role=tab][aria-controls]")].map((t) => t.textContent), ["YAML"]);
  await key("Home");
  assert.equal(selected().textContent, "Form");
  m.done();
});

test("with no menu the lists are typed fields, and a menu not read says so", async () => {
  routes({ ...reads, "GET /api/rule-menu": "no menu" });
  let m = await mount(h(RuleForm, { rule: "water-ferns" }));
  assert.equal(m.box.querySelector("#rule-event").tagName, "INPUT");
  assert.equal(m.box.querySelector("#rule-event").value, "garden.bed.dried");
  assert.deepEqual(options(m.box.querySelector("#rule-product")), [["garden", "garden"]], "the rule's own product is offered");
  assert.equal(m.box.querySelector(".ui-rule-form-adv").open, true, "a pattern no choice writes opens Advanced");
  m.done();
  routes({ "GET /api/rules/water-ferns": "rule" });
  m = await mount(h(RuleForm, { rule: "water-ferns" }));
  assert.match(m.box.querySelector(".ui-box[data-tone=warn]").textContent, /Can’t read the lists/);
  assert.equal(m.box.querySelector("#rule-act-1-to").tagName, "INPUT");
  m.done();
});

test("a rule not read shows its problem's detail", async () => {
  routes({ "GET /api/rule-menu": "menu", "GET /api/rules/water-ferns": "rules off" });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  assert.match(m.box.querySelector(".ui-box[data-tone=bad]").textContent, /Can’t read this rule\.the feature rules is off/);
  m.done();
});

test("a true-or-false field not set yet shows Choose…, and the rule saved holds what the form showed", async () => {
  const sent = routes({ ...reads, "PUT /api/rules/water-ferns": (url) => (url.includes("confirm=") ? "edited" : "edit question") });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await click(button(m.box, "+ only when…"));
  await choose(m.box.querySelector("#rule-cond-1"), "shaded");
  const shaded = m.box.querySelector("#rule-cond-1-value");
  assert.equal(shaded.value, "");
  assert.equal(shaded.selectedOptions[0].textContent, "Choose…");
  await submit(form(m.box));
  await yes(m.box, "Save the rule");
  assert.deepEqual(sentRule(sent).spec.when.data, { plant: "fern", shaded: "" }, "rule-kit is sent what is shown; what a condition may hold is its to check");
  m.done();
});

test("a field picked starts its value afresh when the value is not of its type", async () => {
  routes(reads);
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await choose(m.box.querySelector("#rule-cond-0"), "soil.wet");
  const wet = m.box.querySelector("#rule-cond-0-value");
  assert.equal(wet.type, "number");
  assert.equal(wet.value, "");
  m.done();
});

test("a row removed or moved does not hand its typed Other… to the next", async () => {
  routes(reads);
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await click(button(m.box, "+ only when…"));
  await choose(m.box.querySelector("#rule-cond-1"), "shaded");
  await choose(m.box.querySelector("#rule-cond-0"), "\u0001other");
  assert.ok(m.box.querySelector("#rule-cond-0-own"));
  await click(m.box.querySelector("[aria-label='Remove the condition on a field']"));
  assert.equal(m.box.querySelector("#rule-cond-0").value, "shaded");
  assert.equal(m.box.querySelector("#rule-cond-0-own"), null);
  m.done();
});

test("Try it out waits while the YAML tab holds changes not saved", async () => {
  routes(reads);
  const tried = [];
  const m = await mount(h(RuleForm, { rule: "water-ferns", tryIt: (r) => tried.push(r) }));
  await click(tab(m.box, "YAML"));
  const box = m.box.querySelector("textarea");
  await type(box, box.value.replace("text: Bed 3 was watered", "text: Bed 3 is wet"));
  assert.equal(button(m.box, "Try it out").disabled, true);
  m.done();
});

test("YAML that is no rule at all is sent, for rule-kit to refuse, on a new rule as on an edit", async () => {
  const sent = routes({ "GET /api/rule-menu": "menu", "POST /api/rules": "save refused" });
  const m = await mount(h(RuleForm, {}));
  await click(tab(m.box, "YAML"));
  await type(m.box.querySelector("textarea"), "just words\n");
  await submit(m.box.querySelector("form.ui-config-form"));
  assert.deepEqual(changes(sent), [["POST", "/api/rules", { text: "just words\n" }]]);
  assert.doesNotMatch(m.box.querySelector("[role=tabpanel]").textContent, /Cannot read properties/);
  m.done();
});

test("Save and Delete whose commands this machine made CLI only are disabled, each with its line", async () => {
  commands.answer = [200, { kind: "CommandList", data: { command: "nw-garden", commands: [{ name: "rule edit", cliOnly: true, variable: "GARDEN_CLI_ONLY" }, { name: "rule delete", cliOnly: true }, { name: "rule create", cliOnly: false }] } }];
  const sent = routes(reads);
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  const save = button(m.box, "Save");
  const del = button(m.box, "Delete");
  assert.equal(save.disabled, true);
  assert.equal(del.disabled, true);
  assert.equal(m.box.querySelector("#" + save.getAttribute("aria-describedby")).textContent, "CLI only on this machine, as GARDEN_CLI_ONLY says: run nw-garden rule edit in a terminal");
  assert.equal(m.box.querySelector("#" + del.getAttribute("aria-describedby")).textContent, "CLI only on this machine: run nw-garden rule delete in a terminal");
  await submit(form(m.box));
  assert.deepEqual(changes(sent), []);
  commands.answer = [404, undefined, "Not Found"];
  m.done();
});

test("a YAML rule saved from the YAML tab keeps its comments: the tab opens on the file's text, and Save sends it as written", async () => {
  const sent = routes({ ...reads, "PUT /api/rules/water-ferns": (url) => (url.includes("confirm=") ? "edited" : "edit question") });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await click(tab(m.box, "YAML"));
  const box = m.box.querySelector("textarea");
  assert.equal(box.value, shownText, "the file's text as rule show read it, comment and all");
  const typed = shownText.replace("text: Bed 3 was watered", "text: \"Bed 3 was watered: check it now\"");
  await type(box, typed);
  await submit(m.box.querySelector("form.ui-config-form"));
  await yes(m.box, "Save the rule");
  assert.deepEqual(changes(sent).at(-1)[2], { text: typed });
  assert.match(changes(sent).at(-1)[2].text, /# Water the bed first, then tell the owner\./);
  assert.equal(m.box.querySelector("textarea").value, typed, "the tab keeps the text saved");
  m.done();
});

test("the form's Save of a rule it has not changed sends the file's text as read, comments kept", async () => {
  const sent = routes({ ...reads, "PUT /api/rules/water-ferns": (url) => (url.includes("confirm=") ? "edited" : "edit question") });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await type(m.box.querySelector("#rule-description"), "Water the ferns");
  await type(m.box.querySelector("#rule-description"), shown.spec.description);
  await submit(form(m.box));
  await yes(m.box, "Save the rule");
  assert.deepEqual(changes(sent).at(-1)[2], requests.save.body, "the body contracttest holds to rule-save");
  assert.equal(requests.save.body.text, shownText);
  m.done();
});

test("a rule holding the same in another key order is no change: no Changed line, and Save sends the file's text", async () => {
  const two = structuredClone(answers.rule);
  two.body.data.rule.spec.when.data = { plant: "fern", "soil.wet": 3 };
  answers["rule two conditions"] = two;
  const sent = routes({ ...reads, "GET /api/rules/water-ferns": "rule two conditions", "PUT /api/rules/water-ferns": (url) => (url.includes("confirm=") ? "edited" : "edit question") });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await click(m.box.querySelector("[aria-label='Remove the condition on plant']"));
  assert.equal(m.box.querySelector(".ui-rule-form-changed").textContent, "Changed: the conditions.");
  await click(button(m.box, "+ only when…"));
  await choose(m.box.querySelector("#rule-cond-1"), "plant");
  await type(m.box.querySelector("#rule-cond-1-value"), "fern");
  assert.equal(m.box.querySelector(".ui-rule-form-changed"), null, "soil.wet before plant holds what the rule holds");
  await submit(form(m.box));
  await yes(m.box, "Save the rule");
  assert.deepEqual(changes(sent).at(-1)[2], { text: shownText });
  delete answers["rule two conditions"];
  m.done();
});

test("a Changed line says what the form's rule differs in from the rule as read, and goes once it is saved", async () => {
  routes({ ...reads, "PUT /api/rules/water-ferns": (url) => (url.includes("confirm=") ? "edited" : "edit question") });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  const line = () => m.box.querySelector(".ui-rule-form-changed");
  assert.equal(line(), null, "nothing changed yet");
  const status = m.box.querySelector(".ui-rule-form-all [role=status]");
  assert.equal(status.getAttribute("aria-live"), "polite", "the line's box is there before it, so its coming is told");
  await type(m.box.querySelector("#rule-act-1-text"), "Bed 3 was watered: check it now");
  assert.equal(line().textContent, "Changed: the text of action 2 (was “Bed 3 was watered”).");
  assert.equal(line().parentElement, status);
  await type(m.box.querySelector("#rule-description"), "Water the ferns");
  await click(button(m.box, "+ event"));
  assert.equal(line().textContent, "Changed: the description (was “Water the ferns when a bed dries out”), the actions, 3 (were 2).");
  await click(m.box.querySelector("[aria-label='Remove action 3']"));
  await type(m.box.querySelector("#rule-description"), shown.spec.description);
  await submit(form(m.box));
  await yes(m.box, "Save the rule");
  assert.equal(line(), null, "the rule saved is the one it compares with");
  m.done();
});

test("a new rule has no Changed line", async () => {
  routes({ "GET /api/rule-menu": "menu" });
  const m = await mount(h(RuleForm, {}));
  await type(m.box.querySelector("#rule-description"), "Tell the owner at dusk");
  assert.equal(m.box.querySelector(".ui-rule-form-changed"), null);
  m.done();
});

test("a typed Other… field name another row has is not written over it: the form says the name is used", async () => {
  const sent = routes({ ...reads, "PUT /api/rules/water-ferns": (url) => (url.includes("confirm=") ? "edited" : "edit question") });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await click(button(m.box, "+ only when…"));
  await choose(m.box.querySelector("#rule-cond-1"), "\u0001other");
  await type(m.box.querySelector("#rule-cond-1-own"), "plant");
  assert.equal(m.box.querySelectorAll(".ui-rule-form-conds > .ui-rule-form-row").length, 2, "the two rows stay");
  assert.equal(m.box.querySelector("#rule-cond-1-own").value, "plant", "the row keeps what was typed");
  assert.equal(m.box.querySelector("#rule-cond-1-used").textContent, "The name plant is already used by condition 1; give this one another.");
  assert.equal(m.box.querySelector("#rule-cond-0-value").value, "fern", "the other row keeps its value");
  await type(m.box.querySelector("#rule-cond-1-own"), "plants");
  assert.equal(m.box.querySelector("#rule-cond-1-used"), null);
  await submit(form(m.box));
  await yes(m.box, "Save the rule");
  assert.deepEqual(sentRule(sent).spec.when.data, { plant: "fern", plants: "" });
  m.done();
});

test("a name typed letter by letter that another row has is held: none of it reaches the rule, Save waits with why, and the hold stays over other edits", async () => {
  const sent = routes({ ...reads, "PUT /api/rules/water-ferns": (url) => (url.includes("confirm=") ? "edited" : "edit question") });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await click(button(m.box, "+ only when…"));
  await choose(m.box.querySelector("#rule-cond-1"), "\u0001other");
  for (const typed of ["p", "pl", "pla", "plan", "plant"]) await type(m.box.querySelector("#rule-cond-1-own"), typed);
  const save = button(m.box, "Save");
  assert.equal(save.disabled, true, "Save waits while a name is held");
  assert.equal(m.box.querySelector("#" + save.getAttribute("aria-describedby")).textContent, "Save waits: condition 2 needs a name no other condition has.");
  await submit(form(m.box));
  assert.deepEqual(changes(sent), [], "Enter sends nothing either");
  await type(m.box.querySelector("#rule-cond-1-value"), "fern");
  await type(m.box.querySelector("#rule-description"), "Water the ferns");
  assert.equal(m.box.querySelector("#rule-cond-1-own").value, "plant", "the row keeps what was typed over other edits");
  assert.match(m.box.querySelector("#rule-cond-1-used").textContent, /The name plant is already used by condition 1/);
  assert.equal(button(m.box, "Save").disabled, true);
  await click(tab(m.box, "YAML"));
  assert.equal(m.box.querySelector("form.ui-config-form button[type=submit]").disabled, true, "the YAML tab's Save waits too");
  await click(tab(m.box, "Form"));
  await type(m.box.querySelector("#rule-cond-1-own"), "plants");
  assert.equal(m.box.querySelector("#rule-cond-1-used"), null);
  assert.equal(button(m.box, "Save").disabled, false);
  await submit(form(m.box));
  await yes(m.box, "Save the rule");
  assert.deepEqual(sentRule(sent).spec.when.data, { plant: "fern", plants: "fern" });
  m.done();
});

test("a held name is written once the row that had it takes another", async () => {
  routes(reads);
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await click(button(m.box, "+ only when…"));
  await choose(m.box.querySelector("#rule-cond-1"), "\u0001other");
  await type(m.box.querySelector("#rule-cond-1-own"), "plant");
  await choose(m.box.querySelector("#rule-cond-0"), "shaded");
  assert.equal(m.box.querySelector("#rule-cond-1-used"), null);
  assert.equal(button(m.box, "Save").disabled, false);
  await click(tab(m.box, "YAML"));
  assert.deepEqual(parse(m.box.querySelector("textarea").value).spec.when.data, { shaded: "", plant: "" });
  m.done();
});

test("the Changed line says what an empty or a non-text value was: empty, or as YAML", async () => {
  routes(reads);
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  const line = () => m.box.querySelector(".ui-rule-form-changed").textContent;
  await type(m.box.querySelector("#rule-act-0-arg-1"), "bed-4");
  assert.equal(line(), "Changed: the arguments of action 1 (was “[ water, bed-3 ]”).");
  await type(m.box.querySelector("#rule-act-0-arg-1"), "bed-3");
  await type(m.box.querySelector("#rule-description"), "");
  await type(m.box.querySelector("#rule-description"), "Water the ferns");
  assert.equal(line(), "Changed: the description (was “Water the ferns when a bed dries out”).");
  m.done();
  const blank = structuredClone(answers.rule);
  blank.body.data.rule.spec.description = "";
  answers["rule no description"] = blank;
  routes({ ...reads, "GET /api/rules/water-ferns": "rule no description" });
  const n = await mount(h(RuleForm, { rule: "water-ferns" }));
  await type(n.box.querySelector("#rule-description"), "Water the ferns");
  assert.equal(n.box.querySelector(".ui-rule-form-changed").textContent, "Changed: the description (was empty).");
  delete answers["rule no description"];
  n.done();
});

// asRule makes water-ferns a rule whose tell says what it means, and has GET /api/rules/water-ferns answer it as "rule with as".
function asRule(as) {
  const rule = structuredClone(shown);
  rule.spec.then[1].notify.as = as;
  const a = structuredClone(answers.rule);
  a.body.data.rule = rule;
  a.body.data.text = stringify(rule);
  answers["rule with as"] = a;
  return rule;
}
const notes = (box) => [...box.querySelectorAll(".ui-rule-form-note")].map((p) => p.textContent);

test("a tell that says what it means notes it is on the YAML tab, and a tell that does not has no such note", async () => {
  asRule("warning");
  routes({ "GET /api/rule-menu": "menu", "GET /api/rules/water-ferns": "rule with as" });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  assert.ok(notes(m.box).includes("What it means is on the YAML tab."));
  m.done();
  routes(reads);
  const n = await mount(h(RuleForm, { rule: "water-ferns" }));
  assert.ok(!notes(n.box).includes("What it means is on the YAML tab."), "a tell with no as has no note");
  n.done();
});

test("the form's Save of a rule/v2 keeps its version and what its tell means", async () => {
  const rule = asRule("warning");
  const sent = routes({ "GET /api/rule-menu": "menu", "GET /api/rules/water-ferns": "rule with as", "PUT /api/rules/water-ferns": (url) => (url.includes("confirm=") ? "edited" : "edit question") });
  const m = await mount(h(RuleForm, { rule: "water-ferns" }));
  await type(m.box.querySelector("#rule-act-1-text"), "Bed 3 was watered: check it now");
  await submit(form(m.box));
  await yes(m.box, "Save the rule");
  const want = structuredClone(rule);
  want.spec.then[1].notify.text = "Bed 3 was watered: check it now";
  assert.deepEqual(sentRule(sent), want);
  assert.equal(sentRule(sent).spec.then[1].notify.as, "warning");
  m.done();
});
