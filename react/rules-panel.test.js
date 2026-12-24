// Tests RulesPanel in a browser-like DOM (jsdom): what it reads from rule-kit's routes, what it sends to rule test through serve's gate, and what it shows for each answer. Its data is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import "./commands-server.js";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, FormData: dom.window.FormData, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.HTMLElement = dom.window.HTMLElement;
const { createElement: h, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { RulesPanel } = await import("./index.js");

async function mount(el) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(el));
  await settle();
  return { box, done: () => { act(() => root.unmount()); box.remove(); } };
}
const settle = () => act(async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); });
const click = async (el) => { await act(async () => el.click()); await settle(); };
const type = (el, value) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
});
const tab = (box, name) => [...box.querySelectorAll(".ui-tab")].find((b) => b.textContent === name);

// routes answers each request by its method and path, as rule-kit's routes do: [status, body, statusText]; sent keeps each request.
function routes(table) {
  const sent = [];
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method || "GET";
    sent.push({ method, url, body: opts.body, headers: opts.headers });
    const path = url.replace(/\?.*$/, "");
    const got = table[method + " " + path];
    const [status, body, statusText = ""] = typeof got === "function" ? got(url) : got || [404, undefined, "Not Found"];
    return { ok: status < 300, status, statusText, json: async () => { if (body === undefined) throw new Error("no JSON"); return body; } };
  };
  return sent;
}
const env = (kind, data) => ({ apiVersion: "naywee/rule-kit/app/v1", kind, source: "/example/rules", data, errors: [] });
const water = { apiVersion: "naywee/rule-kit/rule/v1", kind: "Rule", metadata: { id: "water-ferns" },
  spec: { description: "Water the ferns when a bed dries out", given: { source: "/garden/beds" }, when: { event: "garden.bed.dried", data: { plant: "fern" } },
    then: [{ run: { program: "garden", args: ["water", "bed-3"] } }, { notify: { to: "owner", text: "Bed 3 was watered" } }] } };
const list = env("RuleList", [{ rule: water, file: "/home/ada/.config/garden/rules/water-ferns.yaml", runs: 2 }]);
const checked = [400, { kind: "Error", data: null, errors: [{ type: "refused", reason: "invalid", detail: "bad-rule.yaml: spec.then is missing", at: [{ file: "bad-rule.yaml" }] }] }, "Bad Request"];
const run = { metadata: { rule: "water-ferns", event: "ev-1" }, spec: { type: "garden.bed.dried", source: "/garden/beds", startedAt: "2026-12-01T10:00:00Z",
  actions: [{ run: { program: "garden", args: ["water", "bed-3"] }, result: "dry" }, { notify: { to: "owner", text: "Bed 3 was watered" }, result: "failed", error: { code: "notify_off" } }] } };

test("it reads GET /api/rules and GET /api/rule-check, with no Accept-Contract, and lists each rule and each refused file", async () => {
  const sent = routes({ "GET /api/rules": [200, list], "GET /api/rule-check": checked });
  const m = await mount(h(RulesPanel, { on: true, formFor: (id) => ({ label: "Edit", href: "/rules/" + id + "/edit" }), yamlFor: (id) => ({ label: "YAML", href: "/rules/" + id + "/yaml" }) }));
  assert.deepEqual(sent.map((s) => s.method + " " + s.url), ["GET /api/rules", "GET /api/rule-check"]);
  for (const s of sent) assert.deepEqual(s.headers, { Accept: "application/json" });
  const rows = [...m.box.querySelectorAll("tbody tr")];
  assert.equal(rows.length, 2);
  assert.equal(rows[0].querySelector(".ui-rules-id").textContent, "water-ferns");
  assert.match(rows[0].textContent, /garden\.bed\.dried.*Water the ferns when a bed dries out.*2/);
  assert.deepEqual([...rows[0].querySelectorAll("a.ui-btn")].map((a) => a.getAttribute("href")), ["/rules/water-ferns/edit", "/rules/water-ferns/yaml"]);
  assert.equal(rows[1].querySelector("[data-error]").textContent, "bad-rule.yaml: spec.then is missing");
  m.done();
});

test("with no rules it shows the empty state, and the head New rule, the product's create", async () => {
  routes({ "GET /api/rules": [200, env("RuleList", [])], "GET /api/rule-check": [200, env("RuleList", [])] });
  const m = await mount(h(RulesPanel, { on: true, create: { href: "/rules/new" } }));
  assert.equal(m.box.querySelector(".ui-empty-title").textContent, "No rules yet");
  assert.deepEqual([...m.box.querySelectorAll("a.ui-btn")].map((a) => [a.textContent, a.getAttribute("href")]), [["New rule", "/rules/new"]]);
  m.done();
});

test("a refused read shows its problem's detail, as the feature off answers it", async () => {
  routes({ "GET /api/rules": [403, { kind: "Error", data: null, errors: [{ type: "refused", detail: "the feature rules is off, so rule list cannot run" }] }, "Forbidden"], "GET /api/rule-check": [200, env("RuleList", [])] });
  const m = await mount(h(RulesPanel, {}));
  assert.match(m.box.querySelector(".ui-box[data-tone=bad]").textContent, /Can’t read the rules\.the feature rules is off, so rule list cannot run/);
  m.done();
});

test("off, it says rules are off, shows the product's switch and reads nothing", async () => {
  const sent = routes({});
  const m = await mount(h(RulesPanel, { on: false, rulesSwitch: h("button", { className: "switch" }, "Switch on"), create: { href: "/rules/new" } }));
  assert.deepEqual(sent, []);
  assert.equal(m.box.querySelector(".ui-box-title").textContent, "Rules are off");
  assert.ok(m.box.querySelector("button.switch"));
  assert.equal(m.box.querySelector(".ui-tabs"), null);
  assert.equal(m.box.querySelector("a.ui-btn"), null);
  m.done();
});

test("an id opens the rule's page, GET /api/rules/{id}: GIVEN, WHEN with its data, THEN in order, and All rules goes back", async () => {
  const sent = routes({ "GET /api/rules": [200, list], "GET /api/rule-check": [200, env("RuleList", [])],
    "GET /api/rules/water-ferns": [200, env("RuleShow", { rule: water, file: "/home/ada/.config/garden/rules/water-ferns.yaml", problems: [] })] });
  const m = await mount(h(RulesPanel, { formFor: (id) => ({ label: "Edit", href: "/rules/" + id + "/edit" }) }));
  await click(m.box.querySelector(".ui-rules-id"));
  assert.equal(sent.at(-1).url, "/api/rules/water-ferns");
  assert.equal(m.box.querySelector(".ui-rules-head h3").textContent, "water-ferns");
  assert.equal(m.box.querySelector(".ui-rules-file").textContent, "/home/ada/.config/garden/rules/water-ferns.yaml");
  const dd = [...m.box.querySelectorAll(".ui-rules-does dd")].map((d) => d.textContent);
  assert.deepEqual(dd, ["source /garden/beds", "event garden.bed.dried" + "plant is \"fern\"", "Run garden water bed-3Tell owner: Bed 3 was watered"]);
  assert.equal(m.box.querySelector(".ui-rules-opens a").getAttribute("href"), "/rules/water-ferns/edit");
  await click([...m.box.querySelectorAll("button.ui-btn")].find((b) => b.textContent === "All rules"));
  assert.ok(m.box.querySelector("tbody .ui-rules-id"));
  m.done();
});

test("Test posts the pasted event as it is; a Question asks first, and the yes posts again with confirm and shows each action's result", async () => {
  const event = '{"specversion":"1.0","id":"ev-1","type":"garden.bed.dried","source":"/garden/beds","data":{"plant":"fern"}}';
  const sent = routes({ "GET /api/rules": [200, list], "GET /api/rule-check": [200, env("RuleList", [])],
    "POST /api/rule-test": (url) => url.includes("confirm=q-7")
      ? [200, env("RuleRunList", [run])]
      : [428, { kind: "Question", data: { id: "q-7", style: "yes_no", action: "run", system: false, detail: "Test the event against every rule?" }, errors: [] }, "Precondition Required"] });
  const m = await mount(h(RulesPanel, {}));
  await click(tab(m.box, "Test"));
  await type(m.box.querySelector("textarea.ui-rules-event"), event);
  await act(async () => m.box.querySelector("form.ui-rules-form").requestSubmit());
  await settle();
  const posts = sent.filter((s) => s.method === "POST");
  assert.deepEqual(posts.map((s) => [s.url, s.body]), [["/api/rule-test", event]]);
  const dialog = m.box.querySelector("dialog");
  assert.match(dialog.textContent, /Test the event against every rule\?/);
  await click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Test the event"));
  assert.deepEqual(sent.filter((s) => s.method === "POST").map((s) => s.url), ["/api/rule-test", "/api/rule-test?confirm=q-7"]);
  assert.equal(m.box.querySelector(".ui-rules-fires").textContent, "Fires 1 rule");
  const acts = [...m.box.querySelectorAll(".ui-rules-run .ui-rules-acts li")].map((li) => li.textContent);
  assert.deepEqual(acts, ["dry Run garden water bed-3", "failed Tell owner: Bed 3 was watered notify_off"]);
  m.done();
});

test("Test with an event no rule takes says so, and an empty event is not sent", async () => {
  const sent = routes({ "GET /api/rules": [200, list], "GET /api/rule-check": [200, env("RuleList", [])], "POST /api/rule-test": [200, env("RuleRunList", [])] });
  const m = await mount(h(RulesPanel, {}));
  await click(tab(m.box, "Test"));
  await act(async () => m.box.querySelector("form.ui-rules-form").requestSubmit());
  await settle();
  assert.equal(sent.filter((s) => s.method === "POST").length, 0);
  assert.equal(m.box.querySelector(".ui-box[data-tone=bad]").textContent, "Paste an event first.");
  await type(m.box.querySelector("textarea.ui-rules-event"), '{"type":"garden.gate.opened"}');
  await act(async () => m.box.querySelector("form.ui-rules-form").requestSubmit());
  await settle();
  assert.equal(m.box.querySelector(".ui-empty-title").textContent, "No rule fires for this event.");
  m.done();
});

test("Run log reads GET /api/rule-log and lists its runs as given; with none it says so", async () => {
  const later = { ...run, metadata: { rule: "close-gate", event: "ev-2" }, spec: { ...run.spec, startedAt: "2026-12-01T11:00:00Z", actions: [{ event: { type: "garden.gate.closed" }, result: "ok" }] } };
  const sent = routes({ "GET /api/rules": [200, list], "GET /api/rule-check": [200, env("RuleList", [])], "GET /api/rule-log": [200, env("RuleRunList", [run, later])] });
  const m = await mount(h(RulesPanel, {}));
  await click(tab(m.box, "Run log"));
  assert.equal(sent.at(-1).url, "/api/rule-log");
  assert.deepEqual([...m.box.querySelectorAll(".ui-rules-run-head b")].map((b) => b.textContent), ["water-ferns", "close-gate"]);
  assert.equal(m.box.querySelectorAll(".ui-rules-run")[1].querySelector(".ui-rules-acts li").textContent, "ok Send garden.gate.closed");
  m.done();
  routes({ "GET /api/rules": [200, list], "GET /api/rule-check": [200, env("RuleList", [])], "GET /api/rule-log": [200, env("RuleRunList", [])] });
  const n = await mount(h(RulesPanel, {}));
  await click(tab(n.box, "Run log"));
  assert.equal(n.box.querySelector(".ui-empty-title").textContent, "No runs yet");
  n.done();
});
