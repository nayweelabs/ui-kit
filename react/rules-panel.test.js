// Tests RulesPanel in a browser-like DOM (jsdom): what it asks rule-kit's routes, what it sends to rule test through serve's gate, and what it shows for each answer.
// The answers are testdata/rules-answers.json's, made up, which contracttest holds to the rule-kit schemas (v2 for a rule list, show or saved, v1 for the rest) and the Question to question/v2's.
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
const { RulesPanel } = await import("./index.js");

// testdataOnly refuses a run answer a test makes itself: every run answer comes from testdata, which contracttest holds to rule-kit/v1 rule-run-list.schema.json.
const testdataOnly = (all) => new Proxy(all, { set(t, k, v) { if (String(v?.schema).startsWith("rule-kit/v1/rule-run")) throw new Error(`run answer ${String(k)} is made in a test: put it in testdata/rules-answers.json`); t[k] = v; return true; } });
const answers = testdataOnly(JSON.parse(readFileSync(new URL("../testdata/rules-answers.json", import.meta.url), "utf8")).answers);
const answer = (name) => { const a = answers[name]; return [a.status, a.body, a.statusText]; };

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
const choose = async (select, value) => {
  await act(async () => { select.value = value; select.dispatchEvent(new window.Event("change", { bubbles: true })); });
  await settle();
};
const submit = async (form) => { await act(async () => form.requestSubmit()); await settle(); };
const tab = (box, name) => [...box.querySelectorAll(".ui-tab")].find((b) => b.textContent === name);
const button = (box, name) => [...box.querySelectorAll("button")].find((b) => b.textContent === name);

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
const lists = { "GET /api/rules": "rules", "GET /api/rule-check": "no rules" };

test("it reads GET /api/rules and GET /api/rule-check, with no Accept-Contract, and lists each rule and each refused file as answered", async () => {
  const sent = routes({ ...lists, "GET /api/rule-check": "check refused" });
  const m = await mount(h(RulesPanel, { on: true, formFor: (id) => ({ label: "Edit", href: "/rules/" + id + "/edit" }), yamlFor: (id) => ({ label: "YAML", href: "/rules/" + id + "/yaml" }) }));
  assert.deepEqual(sent.map((s) => s.method + " " + s.url), ["GET /api/rules", "GET /api/rule-check"]);
  for (const s of sent) assert.deepEqual(s.headers, { Accept: "application/json" });
  const rows = [...m.box.querySelectorAll("tbody tr")];
  assert.deepEqual(rows.slice(0, 2).map((r) => r.querySelector(".ui-rules-id").textContent), ["close-gate", "water-ferns"]);
  assert.match(rows[1].textContent, /garden\.bed\.dried.*Water the ferns when a bed dries out.*2/);
  assert.equal(m.box.querySelector(".ui-rules-summary").textContent, "2 rules · 1 run today · 1 needs a fix");
  assert.deepEqual([...rows[1].querySelectorAll("a.ui-btn")].map((a) => a.getAttribute("href")), ["/rules/water-ferns/edit", "/rules/water-ferns/yaml"]);
  assert.equal(rows[2].querySelector("[data-error]").textContent, "bad-rule.yaml: spec.then is missing");
  m.done();
});

function withSummary(base, summary) {
  const a = structuredClone(answers[base]);
  a.body.data.summary = summary;
  return a;
}

test("the summary line agrees with each count (1 rule, 2 runs today, 2 need a fix) and is a polite status, there while loading", async () => {
  answers.one = withSummary("rules", { rules: 1, runsToday: 2, needFix: 2, matched: 1 });
  routes({ ...lists, "GET /api/rules": "one" });
  const m = await mount(h(RulesPanel, {}));
  const line = m.box.querySelector(".ui-rules-summary");
  assert.equal(line.textContent, "1 rule · 2 runs today · 2 need a fix");
  assert.equal(line.getAttribute("role"), "status");
  assert.equal(line.getAttribute("aria-live"), "polite");
  m.done();
});

test("while a search is typed, the summary always says match, and its noun agrees with how many rules there are", async () => {
  for (const [rules, matched, want] of [[1, 0, "0 of 1 rule match"], [1, 1, "1 of 1 rule match"], [2, 1, "1 of 2 rules match"], [2, 2, "2 of 2 rules match"], [3, 0, "0 of 3 rules match"]]) {
    answers.found = withSummary("rules found", { rules, runsToday: 1, needFix: 1, matched });
    routes({ ...lists, "GET /api/rules?q=fern": "found" });
    const m = await mount(h(RulesPanel, {}));
    await type(m.box.querySelector("input[name=q]"), "fern");
    await submit(m.box.querySelector("form.ui-toolbar"));
    assert.equal(m.box.querySelector(".ui-rules-summary").textContent, want + " · 1 run today · 1 needs a fix");
    m.done();
  }
});

test("each row shows when it last fired as rule-kit answers it, and a rule that never fired says never", async () => {
  routes(lists);
  const m = await mount(h(RulesPanel, {}));
  const cells = [...m.box.querySelectorAll("tbody tr")].map((r) => r.querySelectorAll("td")[4]);
  assert.equal(cells[0].textContent, "never");
  assert.equal(cells[0].querySelector("time"), null);
  const at = cells[1].querySelector("time");
  assert.equal(at.getAttribute("dateTime"), "2026-12-23T07:30:00Z");
  assert.match(at.textContent, /\d\d:\d\d:\d\d$/);
  m.done();
});

test("search sends what was typed as ?q= and shows rule-kit's answer; Clear reads the whole list again", async () => {
  const sent = routes({ ...lists, "GET /api/rules?q=Fern+bed": "rules found", "GET /api/rules?q=moss": "no rules" });
  const m = await mount(h(RulesPanel, {}));
  await type(m.box.querySelector("input[name=q]"), "  Fern bed ");
  await submit(m.box.querySelector("form.ui-toolbar"));
  assert.equal(sent.at(-1).url, "/api/rules?q=Fern+bed");
  assert.deepEqual([...m.box.querySelectorAll("tbody .ui-rules-id")].map((b) => b.textContent), ["water-ferns"]);
  assert.equal(m.box.querySelector(".ui-rules-summary").textContent, "1 of 2 rules match · 1 run today · 1 needs a fix");
  await type(m.box.querySelector("input[name=q]"), "moss");
  await submit(m.box.querySelector("form.ui-toolbar"));
  assert.equal(m.box.querySelector(".ui-empty-title").textContent, "No rule holds “moss”");
  await click(button(m.box, "Clear"));
  assert.equal(sent.at(-1).url, "/api/rules");
  assert.equal(m.box.querySelector("input[name=q]").value, "");
  assert.equal(m.box.querySelectorAll("tbody .ui-rules-id").length, 2);
  m.done();
});

test("a rule check that fails with no file refused is a Notice, not a refused file's row", async () => {
  routes({ "GET /api/rules": "rules" });
  const m = await mount(h(RulesPanel, {}));
  assert.equal(m.box.querySelector("tbody [data-error]"), null);
  assert.equal(m.box.querySelectorAll("tbody .ui-rules-id").length, 2);
  const notice = m.box.querySelector(".ui-box[data-tone=warn]");
  assert.equal(notice.querySelector(".ui-box-title").textContent, "Can’t check the rule files");
  m.done();
});

test("while a search is typed, the refused files are a Notice above the table, so a search that matches no rule still says so", async () => {
  routes({ ...lists, "GET /api/rule-check": "check refused", "GET /api/rules?q=moss": "no rules" });
  const m = await mount(h(RulesPanel, {}));
  await type(m.box.querySelector("input[name=q]"), "moss");
  await submit(m.box.querySelector("form.ui-toolbar"));
  assert.equal(m.box.querySelector(".ui-empty-title").textContent, "No rule holds “moss”");
  assert.equal(m.box.querySelector("tbody [data-error]"), null);
  const notice = m.box.querySelector(".ui-box[data-tone=warn]");
  assert.equal(notice.querySelector(".ui-box-title").textContent, "Rule files the check refuses");
  assert.equal(notice.querySelector("p").textContent, "bad-rule.yaml: spec.then is missing");
  m.done();
});

test("the tabs move with the arrow keys, Home and End, each selected and focused, and the panel is labelled by the selected tab", async () => {
  routes({ ...lists, "GET /api/rule-log?order=newest&limit=50": "no runs" });
  const m = await mount(h(RulesPanel, {}));
  const tablist = m.box.querySelector("[role=tablist]");
  const key = async (k) => { await act(async () => tablist.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true }))); await settle(); };
  const selected = () => m.box.querySelector("[role=tab][aria-selected=true]");
  const panel = () => m.box.querySelector("[role=tabpanel]");
  assert.equal(panel().getAttribute("aria-labelledby"), selected().id);
  await key("ArrowRight");
  assert.equal(selected().textContent, "Test");
  assert.equal(document.activeElement, selected());
  assert.equal(panel().getAttribute("aria-labelledby"), "rules-test-tab");
  await key("End");
  assert.equal(selected().textContent, "Run log");
  await key("ArrowRight");
  assert.equal(selected().textContent, "Rules");
  await key("ArrowLeft");
  assert.equal(selected().textContent, "Run log");
  await key("Home");
  assert.equal(selected().textContent, "Rules");
  assert.equal(document.activeElement, selected());
  assert.deepEqual([...m.box.querySelectorAll("[role=tab][aria-controls]")].map((t) => t.textContent), ["Rules"]);
  m.done();
});

test("with no rules it shows the empty state, and the head New rule, the product's create", async () => {
  routes({ "GET /api/rules": "no rules", "GET /api/rule-check": "no rules" });
  const m = await mount(h(RulesPanel, { on: true, create: { href: "/rules/new" } }));
  assert.equal(m.box.querySelector(".ui-empty-title").textContent, "No rules yet");
  assert.deepEqual([...m.box.querySelectorAll("a.ui-btn")].map((a) => [a.textContent, a.getAttribute("href")]), [["New rule", "/rules/new"]]);
  m.done();
});

test("a refused read shows its problem's detail, as the feature off answers it", async () => {
  routes({ ...lists, "GET /api/rules": "rules off" });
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

test("an id opens the rule's page: GIVEN, WHEN with its data, THEN in order, its last run from ?rule=&order=newest&limit=1, and All rules goes back", async () => {
  const sent = routes({ ...lists, "GET /api/rules/water-ferns": "rule", "GET /api/rule-log?rule=water-ferns&order=newest&limit=1": "rule log" });
  const m = await mount(h(RulesPanel, { formFor: (id) => ({ label: "Edit", href: "/rules/" + id + "/edit" }) }));
  await click([...m.box.querySelectorAll(".ui-rules-id")].find((b) => b.textContent === "water-ferns"));
  assert.deepEqual(sent.slice(-2).map((s) => s.url), ["/api/rules/water-ferns", "/api/rule-log?rule=water-ferns&order=newest&limit=1"]);
  assert.equal(m.box.querySelector(".ui-rules-head h3").textContent, "water-ferns");
  assert.equal(m.box.querySelector(".ui-rules-file").textContent, "rules/water-ferns.yaml");
  const dd = [...m.box.querySelectorAll(".ui-rules-does dd")].map((d) => d.textContent);
  assert.deepEqual(dd, ["source /garden/beds", "event garden.bed.dried" + "plant is \"fern\"", "Run garden water bed-3Tell owner: Bed 3 was watered"]);
  assert.deepEqual([...m.box.querySelectorAll(".ui-rules-last .ui-rules-acts li")].map((li) => li.textContent), ["dry Run garden water bed-3", "failed Tell owner: Bed 3 was watered notify_off"]);
  assert.equal(m.box.querySelector(".ui-rules-opens a").getAttribute("href"), "/rules/water-ferns/edit");
  const at = m.box.querySelector(".ui-rules-last .ui-rules-run-time time");
  assert.match(at.textContent, /\d\d:\d\d:\d\d$/);
  assert.notEqual(at.textContent, at.getAttribute("dateTime"));
  await click(button(m.box, "All rules"));
  assert.ok(m.box.querySelector("tbody .ui-rules-id"));
  m.done();
});

test("a rule that has not run says so, and All runs of this rule opens the run log filtered by it", async () => {
  const sent = routes({ ...lists, "GET /api/rules/water-ferns": "rule", "GET /api/rule-log?rule=water-ferns&order=newest&limit=1": "no runs",
    "GET /api/rule-log?rule=water-ferns&order=newest&limit=50": "no runs" });
  const m = await mount(h(RulesPanel, {}));
  await click([...m.box.querySelectorAll(".ui-rules-id")].find((b) => b.textContent === "water-ferns"));
  assert.equal(m.box.querySelector(".ui-rules-last .ui-empty").textContent, "It has not run yet.");
  await click(button(m.box, "All runs of this rule"));
  assert.equal(tab(m.box, "Run log").getAttribute("aria-selected"), "true");
  assert.equal(m.box.querySelector("select[name=rule]").value, "water-ferns");
  assert.ok(sent.some((s) => s.url === "/api/rule-log?rule=water-ferns&order=newest&limit=50"));
  assert.equal(m.box.querySelector(".ui-empty-title").textContent, "No runs yet");
  m.done();
});

test("the rule's Try it out, beside Edit, opens Test", async () => {
  routes({ ...lists, "GET /api/rules/water-ferns": "rule", "GET /api/rule-log?rule=water-ferns&order=newest&limit=1": "no runs" });
  const m = await mount(h(RulesPanel, { formFor: (id) => ({ label: "Edit rule", href: "/rules/" + id + "/edit" }) }));
  await click([...m.box.querySelectorAll(".ui-rules-id")].find((b) => b.textContent === "water-ferns"));
  assert.deepEqual([...m.box.querySelectorAll(".ui-rules-opens .ui-btn")].map((b) => b.textContent), ["Edit rule", "Try it out"]);
  await click(button(m.box, "Try it out"));
  assert.equal(tab(m.box, "Test").getAttribute("aria-selected"), "true");
  assert.ok(m.box.querySelector("textarea.ui-rules-event"));
  m.done();
});

test("Test posts the pasted event as it is; rule-kit's Question asks first, and the yes posts again with confirm and shows each action's result", async () => {
  const event = '{"specversion":"1.0","id":"ev-1","type":"garden.bed.dried","source":"/garden/beds","data":{"plant":"fern"}}';
  const sent = routes({ ...lists, "POST /api/rule-test": (url) => (url.includes("confirm=rule-test-q-0007") ? "tested" : "question") });
  const m = await mount(h(RulesPanel, {}));
  await click(tab(m.box, "Test"));
  await type(m.box.querySelector("textarea.ui-rules-event"), event);
  await submit(m.box.querySelector("form.ui-rules-form"));
  assert.deepEqual(sent.filter((s) => s.method === "POST").map((s) => [s.url, s.body]), [["/api/rule-test", event]]);
  const dialog = m.box.querySelector("dialog");
  assert.match(dialog.textContent, /Test the event against every rule\?/);
  assert.equal(m.box.querySelector(".ui-rules-fires"), null);
  await click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Test the event"));
  assert.deepEqual(sent.filter((s) => s.method === "POST").map((s) => [s.url, s.body]), [["/api/rule-test", event], ["/api/rule-test?confirm=rule-test-q-0007", event]]);
  assert.equal(m.box.querySelector(".ui-rules-fires").textContent, "Fires 1 rule");
  assert.deepEqual([...m.box.querySelectorAll(".ui-rules-run .ui-rules-acts li")].map((li) => li.textContent), ["dry Run garden water bed-3", "failed Tell owner: Bed 3 was watered notify_off"]);
  m.done();
});

test("Test with an event no rule takes says so, and an empty event is not sent", async () => {
  const sent = routes({ ...lists, "POST /api/rule-test": "no runs" });
  const m = await mount(h(RulesPanel, {}));
  await click(tab(m.box, "Test"));
  await submit(m.box.querySelector("form.ui-rules-form"));
  assert.equal(sent.filter((s) => s.method === "POST").length, 0);
  assert.equal(m.box.querySelector(".ui-box[data-tone=bad]").textContent, "Paste an event first.");
  await type(m.box.querySelector("textarea.ui-rules-event"), '{"type":"garden.gate.opened"}');
  await submit(m.box.querySelector("form.ui-rules-form"));
  assert.equal(m.box.querySelector(".ui-empty-title").textContent, "No rule fires for this event.");
  m.done();
});

test("Run log always asks ?order=newest with the limit, never a limit alone, and lists the runs as answered; the rule filter, from GET /api/rules's ids, sends ?rule= and All rules takes it off", async () => {
  const sent = routes({ ...lists, "GET /api/rule-log?order=newest&limit=50": "log", "GET /api/rule-log?rule=close-gate&order=newest&limit=50": "no runs" });
  const m = await mount(h(RulesPanel, {}));
  await click(tab(m.box, "Run log"));
  assert.ok(sent.some((s) => s.url === "/api/rule-log?order=newest&limit=50"));
  assert.equal(m.box.querySelector(".ui-rules-note").textContent, "Shows the newest 50 runs.");
  assert.ok(sent.filter((s) => s.url.startsWith("/api/rule-log")).every((s) => new URL(s.url, "http://localhost").searchParams.get("order") === "newest"));
  assert.deepEqual([...m.box.querySelectorAll(".ui-rules-run-head b")].map((b) => b.textContent), ["close-gate", "water-ferns"]);
  assert.equal(m.box.querySelector(".ui-rules-run .ui-rules-acts li").textContent, "ok Send garden.gate.closed");
  const select = m.box.querySelector("select[name=rule]");
  assert.deepEqual([...select.options].map((o) => [o.value, o.textContent]), [["", "All rules"], ["close-gate", "close-gate"], ["water-ferns", "water-ferns"]]);
  await choose(select, "close-gate");
  assert.equal(sent.at(-1).url, "/api/rule-log?rule=close-gate&order=newest&limit=50");
  assert.equal(m.box.querySelector(".ui-empty-title").textContent, "No runs yet");
  await choose(m.box.querySelector("select[name=rule]"), "");
  assert.equal(sent.at(-1).url, "/api/rule-log?order=newest&limit=50");
  assert.equal(m.box.querySelectorAll(".ui-rules-run").length, 2);
  m.done();
});

test("a rule/v2's tell that says what it means shows it on the rule's page, and its last run, whose tell holds no as, says only who and what: Tell owner as warning", async () => {
  const a = structuredClone(answers.rule);
  a.body.data.rule.spec.then[1].notify.as = "warning";
  // the made-up answers' tells say no as, so this rule is made here; its run is testdata's, as a run's tell holds only to and text (rule-kit/v1 rule-run)
  answers["rule with as"] = a;
  routes({ ...lists, "GET /api/rules/water-ferns": "rule with as", "GET /api/rule-log?rule=water-ferns&order=newest&limit=1": "rule log" });
  const m = await mount(h(RulesPanel, {}));
  await click([...m.box.querySelectorAll(".ui-rules-id")].find((b) => b.textContent === "water-ferns"));
  const then = [...m.box.querySelectorAll(".ui-rules-does dd")].at(-1);
  assert.equal(then.textContent, "Run garden water bed-3Tell owner as warning: Bed 3 was watered");
  assert.equal([...then.querySelectorAll("code")].at(-1).textContent, "warning");
  assert.deepEqual([...m.box.querySelectorAll(".ui-rules-last .ui-rules-acts li")].map((li) => li.textContent), ["dry Run garden water bed-3", "failed Tell owner: Bed 3 was watered notify_off"]);
  m.done();
});

test("a test cannot make a run answer itself, so every run it routes is one contracttest holds to rule-run-list.schema.json", () => {
  const log = structuredClone(answers["rule log"]);
  log.body.data[0].spec.actions[1].notify.as = "warning";
  assert.throws(() => { answers["rule log made here"] = log; }, /run answer rule log made here is made in a test/);
  assert.equal(answers["rule log made here"], undefined);
});
