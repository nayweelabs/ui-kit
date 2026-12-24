// RulesPanel is a machine's rules, as rule-kit's routes answer them in contracts rule-kit/v1: the rule list with each refused rule file, one rule's page, Test with an event and the run log.
// Its own module, exported by index.js. It draws with the kit's parts from index.js, which imports this file back: only function declarations are taken, and only while drawing, so the cycle is safe.
import { createElement as h, Fragment, useEffect, useState } from "react";
import { Button, problemOf, said, useGate } from "./parts.js";
import { Empty, ErrorBox, Notice, Pill, Table, Tabs } from "./index.js";

// The routes, as rule-kit's package routes names them.
export const ruleRoutes = { rules: "/api/rules", check: "/api/rule-check", test: "/api/rule-test", log: "/api/rule-log" };

// readRules reads url, a rule-kit route that only reads, and gives { data } when it answers kind, else { problem }, the detail of what failed, and { errors }, the answer's problems.
// It sends no Accept-Contract: the product answers the rule routes in rule-kit's own form, whatever contract it answers in.
export async function readRules(url, kind) {
  let res;
  try {
    res = await fetch(url, { credentials: "same-origin", headers: { Accept: "application/json" } });
  } catch (err) {
    return { problem: "The page could not reach the server (" + err.message + ")", errors: [] };
  }
  const answer = await res.json().catch(() => null);
  if (res.ok && answer && answer.kind === kind) return { data: answer.data };
  return { problem: problemOf(res, answer), errors: (answer && Array.isArray(answer.errors) && answer.errors) || [] };
}

// useRead is what url answers as kind, read when the view is drawn: null while it is read.
function useRead(url, kind) {
  const [got, setGot] = useState(null);
  useEffect(() => {
    let live = true;
    setGot(null);
    readRules(url, kind).then((g) => live && setGot(g));
    return () => { live = false; };
  }, [url, kind]);
  return got;
}

// resultTone is the colour of an action's result: ok good, failed bad, dry (rule test: it would run) info, skipped none.
const resultTone = { ok: "good", failed: "bad", dry: "info" };

// What is one action of a rule's then, or of a run, as written: run its program with its arguments, send an event of its type, or tell someone its text.
function What({ action: a }) {
  if (a.run) return h(Fragment, null, "Run ", h("code", null, [a.run.program, ...(a.run.args || [])].join(" ")));
  if (a.event) return h(Fragment, null, "Send ", h("code", null, a.event.type));
  if (a.notify) return h(Fragment, null, "Tell ", h("b", null, a.notify.to), ": ", a.notify.text);
  return null;
}

// Runs is rule runs as given (rule test's or rule log's RuleRunList): per run its rule, event and times, then each action with its result and, when it failed, its error code.
function Runs({ runs }) {
  return h("ol", { className: "ui-rules-runs" }, runs.map((r, i) => h("li", { key: r.metadata.rule + ":" + r.metadata.event + ":" + i, className: "ui-rules-run" },
    h("div", { className: "ui-rules-run-head" }, h("b", null, r.metadata.rule), h("code", null, r.spec.type), r.spec.source ? h("code", null, r.spec.source) : null,
      h("span", { className: "ui-rules-run-time" }, h("time", { dateTime: r.spec.startedAt }, r.spec.startedAt))),
    h("ol", { className: "ui-rules-acts" }, (r.spec.actions || []).map((a, j) => h("li", { key: j },
      h(Pill, { tone: resultTone[a.result], label: a.result }), " ", h(What, { action: a }), a.error ? h(Fragment, null, " ", h("code", { className: "ui-rules-err" }, a.error.code)) : null))))));
}

// RuleList is GET /api/rules's rows, then each rule file GET /api/rule-check refuses, as a row of its own with its problem's detail.
function RuleList({ open, formFor, yamlFor }) {
  const list = useRead(ruleRoutes.rules, "RuleList");
  const check = useRead(ruleRoutes.check, "RuleList");
  if (list && list.problem) return h(ErrorBox, { title: "Can’t read the rules.", cause: list.problem });
  const refused = check && check.problem ? (check.errors.length ? check.errors.map((p) => ({ error: p.detail || p.title || check.problem })) : [{ error: check.problem }]) : [];
  const rows = ((list && list.data) || []).map((row) => {
    const id = row.rule.metadata.id, spec = row.rule.spec;
    const opens = [formFor && formFor(id), yamlFor && yamlFor(id)].filter(Boolean);
    return { cells: [
      { text: h("button", { className: "ui-rules-id", type: "button", onClick: () => open(id) }, id), sub: row.file },
      { text: h("code", null, spec.when.event) },
      { text: spec.description },
      { text: String(row.runs), num: true },
      { text: opens.length ? h("span", { className: "ui-rules-opens" }, opens.map((b, i) => h(Button, { key: i, size: "sm", ...b }))) : null },
    ] };
  });
  return h(Table, { label: "Rules", loading: !list, columns: [{ label: "Rule" }, { label: "Event" }, { label: "Description" }, { label: "Runs", num: true }, { label: "Open", hidden: true }],
    rows: [...rows, ...refused], empty: { title: "No rules yet", text: "A rule is a file in the config folder’s rules/." } });
}

// RuleView is one rule from GET /api/rules/{id} (RuleShow): GIVEN its source, WHEN its event and the data it must hold, THEN its actions in order, and its problems.
function RuleView({ id, back, formFor, yamlFor }) {
  const got = useRead(ruleRoutes.rules + "/" + encodeURIComponent(id), "RuleShow");
  const head = h("div", { className: "ui-rules-head" }, h(Button, { size: "sm", variant: "quiet", label: "All rules", onClick: back }), h("h3", null, id),
    got && got.data ? h("code", { className: "ui-rules-file" }, got.data.file) : null,
    h("span", { className: "ui-rules-opens" }, [formFor && formFor(id), yamlFor && yamlFor(id)].filter(Boolean).map((b, i) => h(Button, { key: i, size: "sm", ...b }))));
  if (!got) return h("div", { className: "ui-rules-rule", "aria-busy": "true" }, head);
  if (got.problem) return h("div", { className: "ui-rules-rule" }, head, h(ErrorBox, { title: "Can’t read this rule.", cause: got.problem }));
  const { spec } = got.data.rule;
  const data = Object.entries((spec.when && spec.when.data) || {});
  return h("div", { className: "ui-rules-rule" }, head,
    spec.description ? h("p", { className: "ui-rules-desc" }, spec.description) : null,
    (got.data.problems || []).map((p, i) => h(Fragment, { key: i }, said(p.detail || p.title))),
    h("dl", { className: "ui-rules-does" },
      h("dt", null, "Given"), h("dd", null, "source ", h("code", null, spec.given.source)),
      h("dt", null, "When"), h("dd", null, "event ", h("code", null, spec.when.event),
        data.length ? h("ul", null, data.map(([k, v]) => h("li", { key: k }, h("code", null, k), " is ", h("code", null, JSON.stringify(v))))) : null),
      h("dt", null, "Then"), h("dd", null, h("ol", { className: "ui-rules-acts" }, spec.then.map((a, i) => h("li", { key: i }, h(What, { action: a })))))));
}

// TestView sends a pasted CloudEvent as it is to POST /api/rule-test, through serve's gate as any post: a Question asks in the kit's Dialog. The answer is the runs it would make; nothing runs and nothing is sent.
function TestView({ id }) {
  const gate = useGate(id + "-ask");
  const [text, setText] = useState("");
  const [runs, setRuns] = useState(null);
  const submit = (e) => {
    e.preventDefault();
    if (!text.trim()) return gate.setProblem("Paste an event first.");
    setRuns(null);
    gate.send({ key: "test", url: ruleRoutes.test, body: text, label: "Test the event", name: "rules", done: (data) => setRuns(data || []) });
  };
  return h("div", { className: "ui-rules-test" },
    h("form", { className: "ui-rules-form", "aria-busy": gate.busy ? "true" : undefined, onSubmit: submit },
      h("div", { className: "ui-field" }, h("label", { htmlFor: id + "-event" }, "Event (a CloudEvent as JSON)"),
        h("textarea", { className: "ui-rules-event", id: id + "-event", rows: 8, spellCheck: false, autoComplete: "off", value: text, onChange: (e) => setText(e.target.value) })),
      h("p", { className: "ui-rules-note" }, "Nothing runs and nothing is sent."),
      h("div", null, h(Button, { type: "submit", variant: "primary", label: "Test", busy: !!gate.busy }))),
    said(gate.problem),
    runs ? (runs.length ? h(Fragment, null, h("h3", { className: "ui-rules-fires" }, "Fires ", runs.length === 1 ? "1 rule" : runs.length + " rules"), h(Runs, { runs }))
      : h(Empty, { title: "No rule fires for this event." })) : null,
    gate.dialog);
}

// LogView is GET /api/rule-log's runs, in the order the log gives them.
function LogView() {
  const got = useRead(ruleRoutes.log, "RuleRunList");
  if (!got) return h(Table, { loading: true });
  if (got.problem) return h(ErrorBox, { title: "Can’t read the run log.", cause: got.problem });
  return got.data.length ? h(Runs, { runs: got.data }) : h(Empty, { title: "No runs yet", text: "A rule runs when an event it watches for comes in." });
}

const tabs = [["rules", "Rules"], ["test", "Test"], ["log", "Run log"]];

// RulesPanel is the Rules page's body. on is whether the rules feature is on, as the product's license show row says: off, the panel says so and offers rulesSwitch, and reads nothing, so no stale list shows.
// rulesSwitch is the product's switch for the feature (it asks as settings); create is New rule's Button props, and formFor(id) and yamlFor(id) the Button props that open a rule in the form or in the YamlEditor.
// Each view reads its route when it is shown, so a view shown again is read again.
export function RulesPanel({ id = "rules", on, rulesSwitch, create, formFor, yamlFor }) {
  const [tab, setTab] = useState("rules");
  const [rule, setRule] = useState(null);
  const head = h("div", { className: "ui-rules-head" }, h("h2", { className: "ui-section-title" }, "Rules"),
    h("span", { className: "ui-rules-tools" }, rulesSwitch || null, on !== false && create ? h(Button, { size: "sm", variant: "primary", label: "New rule", ...create }) : null));
  if (on === false) {
    return h("section", { className: "ui-rules", "aria-label": "Rules" }, head,
      h(Notice, { tone: "warn", title: "Rules are off", text: "Switch them on to see, test and log this machine’s rules." }));
  }
  let body;
  if (tab === "test") body = h(TestView, { id });
  else if (tab === "log") body = h(LogView);
  else if (rule) body = h(RuleView, { id: rule, back: () => setRule(null), formFor, yamlFor });
  else body = h(RuleList, { open: setRule, formFor, yamlFor });
  return h("section", { className: "ui-rules", "aria-label": "Rules" }, head,
    h(Tabs, { label: "Rules", items: tabs.map(([v, label]) => ({ label, panel: id + "-panel", selected: tab === v, value: v })), onSelect: (t) => { setTab(t.value); setRule(null); } }),
    h("div", { className: "ui-rules-body", id: id + "-panel", role: "tabpanel", "aria-label": tabs.find(([v]) => v === tab)[1] }, body));
}
