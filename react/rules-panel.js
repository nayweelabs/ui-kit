// RulesPanel is a machine's rules, as rule-kit's routes answer them in contracts rule-kit (v2 for the answers that carry a rule, v1 for the rest), each rule a rule-kit rule/v2: the rule list with each refused rule file, one rule's page, Test with an event and the run log.
// Its own module, exported by index.js. It draws with the kit's parts from index.js, which imports this file back: only function declarations are taken, and only while drawing, so the cycle is safe.
import { createElement as h, Fragment, useEffect, useState } from "react";
import { Button, problemOf, said, useGate } from "./parts.js";
import { clock, exact } from "./events-console.js";
import { Empty, ErrorBox, Notice, Pill, Table, Tabs, Toolbar } from "./index.js";

// The routes RulesPanel and RuleForm read and post to: a copy of rule-kit's routes/routes.go, which is their home.
export const ruleRoutes = { rules: "/api/rules", check: "/api/rule-check", test: "/api/rule-test", log: "/api/rule-log", menu: "/api/rule-menu" };
// withQuery is url with each query value that is not empty; rule-kit searches, filters and orders, the page only sends what was typed or picked.
const withQuery = (url, query) => {
  const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v));
  return q.size ? url + "?" + q : url;
};
// logOf is the run log's route for the newest limit runs, with only rule's runs when rule is given: always order=newest with the limit, as a limit alone gives the oldest runs.
const logOf = (rule, limit) => withQuery(ruleRoutes.log, { rule, order: "newest", limit: String(limit) });
// logLimit is how many runs the Run log tab asks for, the newest.
const logLimit = 50;
// count is n with its noun, one or many as n is 1 or not.
const count = (n, one, many) => n + " " + (n === 1 ? one : many);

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

// What is one action of a rule's then, or of a run, as written: run its program with its arguments, send an event of its type, or tell someone its text, with what it means (as) when the rule says;
// a run's tell holds only to and text (rule-kit/v1 rule-run), so only a rule's then shows an as.
function What({ action: a }) {
  if (a.run) return h(Fragment, null, "Run ", h("code", null, [a.run.program, ...(a.run.args || [])].join(" ")));
  if (a.event) return h(Fragment, null, "Send ", h("code", null, a.event.type));
  if (a.notify) return h(Fragment, null, "Tell ", h("b", null, a.notify.to), a.notify.as ? h(Fragment, null, " as ", h("code", null, a.notify.as)) : null, ": ", a.notify.text);
  return null;
}

// Runs is rule runs as given (rule test's or rule log's RuleRunList): per run its rule, event and times, then each action with its result and, when it failed, its error code.
function Runs({ runs }) {
  return h("ol", { className: "ui-rules-runs" }, runs.map((r, i) => h("li", { key: r.metadata.rule + ":" + r.metadata.event + ":" + i, className: "ui-rules-run" },
    h("div", { className: "ui-rules-run-head" }, h("b", null, r.metadata.rule), h("code", null, r.spec.type), r.spec.source ? h("code", null, r.spec.source) : null,
      h("span", { className: "ui-rules-run-time" }, h("time", { dateTime: r.spec.startedAt, title: exact(r.spec.startedAt) }, clock(r.spec.startedAt)))),
    h("ol", { className: "ui-rules-acts" }, (r.spec.actions || []).map((a, j) => h("li", { key: j },
      h(Pill, { tone: resultTone[a.result], label: a.result }), " ", h(What, { action: a }), a.error ? h(Fragment, null, " ", h("code", { className: "ui-rules-err" }, a.error.code)) : null))))));
}

// RuleList is GET /api/rules's rows, ?q= the search when one is typed, then each rule file GET /api/rule-check refuses, as a row of its own with its problem's detail;
// while a search is typed the refused files are a Notice above the table instead, so a search that matches no rule still says so. A check that fails with no file refused, such as one that cannot reach the server, is a Notice of its own.
// Above the table is the answer's summary as rule-kit counts it: rules (matched of them while a search is typed), runs today and need a fix; each row shows when it last fired, or never.
function RuleList({ q, search, open, formFor, yamlFor }) {
  const list = useRead(withQuery(ruleRoutes.rules, { q }), "RuleList");
  const check = useRead(ruleRoutes.check, "RuleList");
  const toolbar = h(Toolbar, { key: q, search: { name: "q", value: q, label: "Search the rules", placeholder: "Search the rules" }, clear: q ? { onClick: () => search("") } : undefined,
    onSubmit: (data) => search(String(data.get("q") || "").trim()) });
  if (list && list.problem) return h(Fragment, null, toolbar, h(ErrorBox, { title: "Can’t read the rules.", cause: list.problem }));
  const refused = check && check.problem ? check.errors.map((p) => ({ error: p.detail || p.title || check.problem })) : [];
  const unchecked = check && check.problem && !check.errors.length ? h(Notice, { tone: "warn", title: "Can’t check the rule files", text: check.problem }) : null;
  const rows = ((list && list.data && list.data.rows) || []).map((row) => {
    const id = row.rule.metadata.id, spec = row.rule.spec;
    const opens = [formFor && formFor(id), yamlFor && yamlFor(id)].filter(Boolean);
    return { cells: [
      { text: h("button", { className: "ui-rules-id", type: "button", onClick: () => open(id) }, id), sub: row.file },
      { text: h("code", null, spec.when.event) },
      { text: spec.description },
      { text: String(row.runs), num: true },
      { text: row.lastFired ? h("time", { dateTime: row.lastFired, title: exact(row.lastFired) }, clock(row.lastFired)) : "never" },
      { text: opens.length ? h("span", { className: "ui-rules-opens" }, opens.map((b, i) => h(Button, { key: i, size: "sm", ...b }))) : null },
    ] };
  });
  const sum = list && list.data && list.data.summary;
  const summary = h("p", { className: "ui-rules-summary", role: "status", "aria-live": "polite" }, sum ? [q ? sum.matched + " of " + count(sum.rules, "rule", "rules") + " match" : count(sum.rules, "rule", "rules"),
    count(sum.runsToday, "run today", "runs today"), count(sum.needFix, "needs a fix", "need a fix")].join(" · ") : null);
  const apart = q && refused.length ? h(Notice, { tone: "warn", title: "Rule files the check refuses", text: refused.map((r) => r.error).join(" · ") }) : null;
  return h(Fragment, null, toolbar, summary, unchecked, apart, h(Table, { label: "Rules", loading: !list, columns: [{ label: "Rule" }, { label: "Event" }, { label: "Description" }, { label: "Runs", num: true }, { label: "Last fired" }, { label: "Open", hidden: true }],
    rows: apart ? rows : [...rows, ...refused], empty: q ? { title: "No rule holds “" + q + "”" } : { title: "No rules yet", text: "A rule is a file in the config folder’s rules/." } }));
}

// RuleView is one rule from GET /api/rules/{id} (RuleShow): GIVEN its source, WHEN its event and the data it must hold, THEN its actions in order, and its problems;
// then its effect, last time: the run GET /api/rule-log?rule=<id>&order=newest&limit=1 answers, and a link to all its runs in the run log (runs). Try it out opens Test (tryIt).
function RuleView({ id, back, runs, tryIt, formFor, yamlFor }) {
  const got = useRead(ruleRoutes.rules + "/" + encodeURIComponent(id), "RuleShow");
  const log = useRead(logOf(id, 1), "RuleRunList");
  const head = h("div", { className: "ui-rules-head" }, h(Button, { size: "sm", variant: "quiet", label: "All rules", onClick: back }), h("h3", null, id),
    got && got.data ? h("code", { className: "ui-rules-file" }, got.data.file) : null,
    h("span", { className: "ui-rules-opens" }, [formFor && formFor(id), { label: "Try it out", onClick: tryIt }, yamlFor && yamlFor(id)].filter(Boolean).map((b, i) => h(Button, { key: i, size: "sm", ...b }))));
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
      h("dt", null, "Then"), h("dd", null, h("ol", { className: "ui-rules-acts" }, spec.then.map((a, i) => h("li", { key: i }, h(What, { action: a })))))),
    h("div", { className: "ui-rules-last" }, h("h3", { className: "ui-rules-fires" }, "Its effect, last time"),
      !log ? null : log.problem ? said(log.problem) : log.data.length ? h(Runs, { runs: log.data }) : h(Empty, { small: true, title: "It has not run yet." }),
      h("div", null, h(Button, { size: "sm", variant: "quiet", label: "All runs of this rule", onClick: () => runs(id) }))));
}

// TestView sends a pasted CloudEvent as it is to POST /api/rule-test, through serve's gate: rule-kit asks first as the run type (428), and the Question asks in the kit's Dialog. The answer is the runs it would make; nothing runs and nothing is sent.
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

// LogView is GET /api/rule-log?order=newest&limit=<logLimit>'s runs, the newest, newest first as rule-kit orders them, with ?rule= the rule picked in its filter (rule; pick sets it), whose choices are GET /api/rules's ids.
function LogView({ rule, pick }) {
  const got = useRead(logOf(rule, logLimit), "RuleRunList");
  const rules = useRead(ruleRoutes.rules, "RuleList");
  const ids = ((rules && rules.data && rules.data.rows) || []).map((r) => r.rule.metadata.id);
  if (rule && !ids.includes(rule)) ids.push(rule);
  const toolbar = h(Toolbar, { key: rule + ":" + ids.length, filters: [{ name: "rule", label: "Rule", active: !!rule, onChange: (e) => pick(e.target.value),
    options: [{ value: "", label: "All rules", selected: !rule }, ...ids.map((v) => ({ value: v, label: v, selected: v === rule }))] }], clear: rule ? { onClick: () => pick("") } : undefined });
  let body;
  if (!got) body = h(Table, { label: "Run log", loading: true });
  else if (got.problem) body = h(ErrorBox, { title: "Can’t read the run log.", cause: got.problem });
  else body = got.data.length ? h(Runs, { runs: got.data }) : h(Empty, { title: "No runs yet", text: rule ? "The rule " + rule + " has not run." : "A rule runs when an event it watches for comes in." });
  return h(Fragment, null, toolbar, h("p", { className: "ui-rules-note" }, "Shows the newest " + logLimit + " runs."), body);
}

const tabs = [["rules", "Rules"], ["test", "Test"], ["log", "Run log"]];

// RulesPanel is the Rules page's body. on is whether the rules feature is on, as the product's license show row says: off, the panel says so and offers rulesSwitch, and reads nothing, so no stale list shows.
// rulesSwitch is the product's switch for the feature (it asks as settings); create is New rule's Button props, and formFor(id) and yamlFor(id) the Button props that open a rule in the form or in the YamlEditor.
// Each view reads its route when it is shown, so a view shown again is read again.
export function RulesPanel({ id = "rules", on, rulesSwitch, create, formFor, yamlFor }) {
  const [tab, setTab] = useState("rules");
  const [rule, setRule] = useState(null);
  const [q, setQ] = useState("");
  const [logRule, setLogRule] = useState("");
  const head = h("div", { className: "ui-rules-head" }, h("h2", { className: "ui-section-title" }, "Rules"),
    h("span", { className: "ui-rules-tools" }, rulesSwitch || null, on !== false && create ? h(Button, { size: "sm", variant: "primary", label: "New rule", ...create }) : null));
  if (on === false) {
    return h("section", { className: "ui-rules", "aria-label": "Rules" }, head,
      h(Notice, { tone: "warn", title: "Rules are off", text: "Switch them on to see, test and log this machine’s rules." }));
  }
  let body;
  if (tab === "test") body = h(TestView, { id });
  else if (tab === "log") body = h(LogView, { rule: logRule, pick: setLogRule });
  else if (rule) body = h(RuleView, { id: rule, back: () => setRule(null), runs: (r) => { setLogRule(r); setTab("log"); setRule(null); }, tryIt: () => { setTab("test"); setRule(null); }, formFor, yamlFor });
  else body = h(RuleList, { q, search: setQ, open: setRule, formFor, yamlFor });
  return h("section", { className: "ui-rules", "aria-label": "Rules" }, head,
    // The tabs share one panel, so only the selected tab names it (aria-controls): kit.js, on a page that loads it, then never hides it for another tab.
    h(Tabs, { label: "Rules", items: tabs.map(([v, label]) => ({ label, id: id + "-" + v + "-tab", panel: tab === v ? id + "-panel" : undefined, selected: tab === v, value: v })), onSelect: (t) => { setTab(t.value); setRule(null); } }),
    h("div", { className: "ui-rules-body", id: id + "-panel", role: "tabpanel", "aria-labelledby": id + "-" + tab + "-tab" }, body));
}
