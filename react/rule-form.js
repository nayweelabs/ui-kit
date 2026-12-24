// RuleForm is one rule, made or changed in a form or as YAML, both on the same rule, over rule-kit's routes (contracts rule-kit/v1): GET /api/rules/{id} reads it, GET /api/rule-menu gives the lists,
// POST /api/rules and PUT /api/rules/{id} save it and DELETE /api/rules/{id} deletes it, each through serve's gate. What a rule may hold is the rule schema's and the menu's; rule-kit checks it and refuses what is wrong.
// Its own module, exported by index.js. Like RulesPanel it draws with the kit's parts from index.js, which imports this file back: only function declarations are taken, and only while drawing (card 20261224-cdc3 ends the loop).
import { createElement as h, Fragment, useEffect, useState } from "react";
import { parse, stringify } from "yaml";
import { Button, said, useGate } from "./parts.js";
import { YamlEditor } from "./yaml-editor.js";
import { readRules, ruleRoutes } from "./rules-panel.js";
import { ErrorBox, Notice, Skeleton, Tabs } from "./index.js";

// fresh is a new rule as it starts: the apiVersion and kind rule-kit/v1's rule.schema.json fixes (their home) and its required fields empty, for the person to fill in.
const fresh = () => ({ apiVersion: "naywee/rule-kit/rule/v1", kind: "Rule", metadata: { id: "" }, spec: { description: "", given: { source: "" }, when: { event: "" }, then: [] } });

// partsOf is a GIVEN source's product and thing, as the rule schema writes it (/<product>/<thing>), so the form shows which menu it names; a source of another form has neither.
const partsOf = (source) => {
  const m = /^\/([^/]+)\/(.+)$/.exec(source || "");
  return m ? { product: m[1], thing: m[2] } : { product: "", thing: "" };
};

// other is the value of a list's Other… choice; no menu value holds a control character, so it is never one of theirs.
const other = "\u0001other";

// Text is one text field of the form.
function Text({ id, label, value, onChange, readOnly, placeholder, hint, type = "text" }) {
  return h("div", { className: "ui-field" }, h("label", { htmlFor: id }, label),
    h("div", { className: "ui-input" }, h("input", { id, type, value: value ?? "", readOnly, placeholder, spellCheck: false, autoComplete: "off", autoCapitalize: "off",
      "aria-describedby": hint ? id + "-hint" : undefined, onChange: (e) => onChange(e.target.value) })),
    hint ? h("span", { className: "ui-hint", id: id + "-hint" }, hint) : null);
}

// Pick is a list from the menu with Other…: options are [{ value, label }], the label shown and the value written. A value not on the list, or Other… picked, is typed in a field of its own;
// with no list at all it is only that field. hint, under it, says what is written.
function Pick({ id, label, value, options, onChange, placeholder, hint }) {
  const listed = options.some((o) => o.value === value);
  const [typing, setTyping] = useState(!!value && !listed);
  const own = typing || (!!value && !listed);
  if (!options.length) return h(Text, { id, label, value, onChange, placeholder, hint });
  return h("div", { className: "ui-field" }, h("label", { htmlFor: id }, label),
    h("select", { className: "ui-select", id, value: own ? other : value, "aria-describedby": hint ? id + "-hint" : undefined,
      onChange: (e) => { const v = e.target.value; setTyping(v === other); onChange(v === other ? "" : v); } },
      !own && !value ? h("option", { value: "", disabled: true }, "Choose…") : null,
      options.map((o) => h("option", { key: o.value, value: o.value }, o.label)),
      h("option", { value: other }, "Other…")),
    own ? h("div", { className: "ui-input" }, h("input", { id: id + "-own", "aria-label": label + ", typed", value, placeholder, spellCheck: false, autoComplete: "off", autoCapitalize: "off",
      onChange: (e) => onChange(e.target.value) })) : null,
    hint ? h("span", { className: "ui-hint", id: id + "-hint" }, hint) : null);
}

// Value is the value a condition's field must equal, in the input its JSON type takes (the menu's type, else the value's own): true or false, a number, null, or a text.
function Value({ id, label, type, value, onChange }) {
  if (type === "boolean") {
    return h("div", { className: "ui-field" }, h("label", { htmlFor: id }, label),
      h("select", { className: "ui-select", id, value: String(value === true), onChange: (e) => onChange(e.target.value === "true") }, h("option", { value: "true" }, "true"), h("option", { value: "false" }, "false")));
  }
  if (type === "null") return h("div", { className: "ui-field" }, h("span", { className: "ui-rule-form-label" }, label), h("code", null, "null"));
  if (type === "number" || type === "integer") return h(Text, { id, label, type: "number", value: value === null ? "" : String(value), onChange: (v) => onChange(v === "" ? "" : Number(v)) });
  return h(Text, { id, label, value: value === null ? "" : String(value), onChange });
}

// Given is GIVEN: the product its source names, from the menu's products, then This <noun> (picked from the menu's things) or Every <noun>, and the source itself under Advanced.
function Given({ id, source, menus, set }) {
  const parts = partsOf(source);
  const products = Object.keys(menus);
  const product = parts.product || products[0] || "";
  const menu = menus[product];
  const noun = menu ? menu.noun : "thing";
  const things = menu ? menu.things : [];
  const thisOne = things.some((t) => t.name === parts.thing) && parts.product === product;
  const every = parts.thing === "*" && parts.product === product;
  const [open, setOpen] = useState(!!source && !thisOne && !every);
  const choices = [...products, ...(parts.product && !products.includes(parts.product) ? [parts.product] : [])];
  return h("fieldset", { className: "ui-rule-form-sec" }, h("legend", null, "Given · where the events come from"),
    choices.length ? h("div", { className: "ui-field" }, h("label", { htmlFor: id + "-product" }, "Product"),
      h("select", { className: "ui-select", id: id + "-product", value: product, onChange: (e) => set("/" + e.target.value + "/*") }, choices.map((p) => h("option", { key: p, value: p }, p)))) : null,
    menu ? null : h("p", { className: "ui-rule-form-note" }, product ? "The menu has no list for " + product + "; write the pattern under Advanced." : "The menu has no products; write the pattern under Advanced."),
    product && things.length ? h("div", { className: "ui-rule-form-row" },
      h("label", { className: "ui-check" }, h("input", { type: "radio", name: id + "-given", checked: thisOne, onChange: () => set("/" + product + "/" + things[0].name) }), h("span", null, "This " + noun)),
      h("select", { className: "ui-select", "aria-label": "Which " + noun, value: thisOne ? parts.thing : "", disabled: !thisOne, onChange: (e) => set("/" + product + "/" + e.target.value) },
        thisOne ? null : h("option", { value: "", disabled: true }, "Choose…"), things.map((t) => h("option", { key: t.name, value: t.name }, t.title)))) : null,
    product ? h("label", { className: "ui-check" }, h("input", { type: "radio", name: id + "-given", checked: every, onChange: () => set("/" + product + "/*") }), h("span", null, "Every " + noun)) : null,
    h("details", { className: "ui-rule-form-adv", open, onToggle: (e) => setOpen(e.currentTarget.open) }, h("summary", null, "Advanced: the pattern"),
      h(Text, { id: id + "-source", label: "From (source)", value: source, onChange: set, placeholder: "/" + (product || "product") + "/*",
        hint: "Written for you from the choice above. Change it here, or on the YAML tab, for a pattern such as /" + (product || "product") + "/shop-*." })));
}

// Conditions is WHEN's data: each field (from the menu's fields of the event, or Other…) and the value it must equal. Rows keep the data's order; a field is renamed in place.
function Conditions({ id, data, fields, set }) {
  const rows = Object.entries(data || {});
  const put = (list) => set(list.length ? Object.fromEntries(list) : undefined);
  const options = fields.map((f) => ({ value: f.name, label: f.name + " · " + f.description }));
  return h("div", { className: "ui-rule-form-conds" },
    rows.map(([k, v], i) => {
      const f = fields.find((x) => x.name === k);
      const type = f ? f.type : v === null ? "null" : typeof v;
      return h("div", { className: "ui-rule-form-row", key: i },
        h(Pick, { id: id + "-cond-" + i, label: "Field", value: k, options, onChange: (name) => put(rows.map((r, j) => (j === i ? [name, r[1]] : r))) }),
        h(Value, { id: id + "-cond-" + i + "-value", label: "is", type, value: v, onChange: (val) => put(rows.map((r, j) => (j === i ? [r[0], val] : r))) }),
        h(Button, { size: "sm", variant: "quiet", label: "Remove", "aria-label": "Remove the condition on " + (k || "a field"), onClick: () => put(rows.filter((_, j) => j !== i)) }));
    }),
    h("div", null, h(Button, { size: "sm", label: "+ only when…", disabled: rows.some(([k]) => !k), onClick: () => put([...rows, ["", ""]]) })));
}

// kinds are the three actions of then, as the rule schema names them, with the words the form says and what a new one starts as.
const kinds = [["run", "Run", () => ({ run: { program: "" } })], ["event", "Send", () => ({ event: { type: "" } })], ["notify", "Tell", () => ({ notify: { to: "", text: "" } })]];

// Action is one action of then: Run a command (the menu's commands, or Other…) with its arguments one by one, Send an event (the menu's events), or Tell a place (the menu's) a text.
// What the form has no field for, a run's env or an event's data, is kept as it is and changed on the YAML tab.
function Action({ id, n, action: a, menu, set, remove, up }) {
  const kind = kinds.find(([k]) => a[k]) || kinds[0];
  let body;
  if (a.run) {
    const command = menu.commands.find((c) => c.program === a.run.program);
    const args = a.run.args || [];
    const run = (fn) => set({ run: fn({ ...a.run }) });
    body = h(Fragment, null,
      h(Pick, { id: id + "-program", label: "Command", value: a.run.program, options: menu.commands.map((c) => ({ value: c.program, label: c.name })), onChange: (v) => run((r) => ({ ...r, program: v })),
        hint: a.run.program ? h(Fragment, null, "Runs: ", h("code", null, [a.run.program, ...args].join(" "))) : null }),
      h("div", { className: "ui-rule-form-args" },
        args.map((v, i) => h("div", { className: "ui-rule-form-row", key: i },
          h(Text, { id: id + "-arg-" + i, label: "Argument " + (i + 1), value: v, placeholder: i === 0 && command ? command.args : undefined, onChange: (t) => run((r) => ({ ...r, args: args.map((x, j) => (j === i ? t : x)) })) }),
          h(Button, { size: "sm", variant: "quiet", label: "Remove", "aria-label": "Remove argument " + (i + 1), onClick: () => run((r) => { const rest = args.filter((_, j) => j !== i); const { args: _a, ...left } = r; return rest.length ? { ...left, args: rest } : left; }) }))),
        h("div", null, h(Button, { size: "sm", label: "+ argument", onClick: () => run((r) => ({ ...r, args: [...args, ""] })) }), command && command.args && !args.length ? h("span", { className: "ui-hint" }, " Takes: ", h("code", null, command.args)) : null)),
      a.run.env ? h("p", { className: "ui-rule-form-note" }, "Its environment values are on the YAML tab.") : null);
  } else if (a.event) {
    body = h(Fragment, null,
      h(Pick, { id: id + "-type", label: "Event", value: a.event.type, options: menu.events.map((e) => ({ value: e.type, label: e.name })), onChange: (v) => set({ event: { ...a.event, type: v } }),
        hint: a.event.type ? h(Fragment, null, "In the file: ", h("code", null, a.event.type)) : null }),
      a.event.data ? h("p", { className: "ui-rule-form-note" }, "Its data is on the YAML tab.") : null);
  } else if (a.notify) {
    body = h(Fragment, null,
      h(Pick, { id: id + "-to", label: "To", value: a.notify.to, options: menu.notifyTo.map((p) => ({ value: p.to, label: p.name })), onChange: (v) => set({ notify: { ...a.notify, to: v } }) }),
      h(Text, { id: id + "-text", label: "Text", value: a.notify.text, onChange: (v) => set({ notify: { ...a.notify, text: v } }) }));
  }
  return h("li", { className: "ui-rule-form-act" },
    h("div", { className: "ui-rule-form-act-head" }, h("b", null, n + ". " + kind[1]),
      h("span", { className: "ui-rule-form-tools" }, up ? h(Button, { size: "sm", variant: "quiet", label: "Move up", "aria-label": "Move action " + n + " up", onClick: up }) : null,
        h(Button, { size: "sm", variant: "quiet", label: "Remove", "aria-label": "Remove action " + n, onClick: remove }))),
    body);
}

// empty is the menu of a product with none: no lists, so every pick is typed.
const empty = { noun: "thing", things: [], events: [], commands: [], notifyTo: [] };

// RuleForm is the Edit rule (or New rule) page's body. rule is the id of the rule to change, read from GET /api/rules/{id}; without it the form makes a new one.
// The Form tab and the YAML tab change the same rule: the YAML tab opens on the rule as the form holds it, and while it holds changes not saved the form waits for them to be saved or cancelled.
// Save writes the whole rule as JSON, POST /api/rules for a new one (asked as create) or PUT /api/rules/{id} (asked as edit); Delete is DELETE /api/rules/{id} (asked as delete). A refused save shows each problem and nothing is written.
// onSaved and onDeleted get what rule-kit answers (RuleSaved, RuleDeleted). tryIt, when the product gives it, is Try it out with the rule as the form holds it: the product decides on what it runs, a practice copy or the real thing.
// schemas is the YAML tab's schema route, as the YamlEditor takes it.
export function RuleForm({ id = "rule", rule: ruleId, schemas, onSaved, onDeleted, tryIt }) {
  const gate = useGate(id + "-ask");
  const [read, setRead] = useState(ruleId ? null : { data: { rule: fresh(), file: "", problems: [] } });
  const [menu, setMenu] = useState(null);
  const [draft, setDraft] = useState(null);
  const [stored, setStored] = useState(ruleId ? { id: ruleId, file: "" } : null);
  const [tab, setTab] = useState("form");
  const [yamlDirty, setYamlDirty] = useState(false);
  const [problems, setProblems] = useState([]);
  const [deleted, setDeleted] = useState(null);
  useEffect(() => {
    let live = true;
    readRules(ruleRoutes.menu, "Menu").then((g) => live && setMenu(g));
    if (ruleId) readRules(ruleRoutes.rules + "/" + encodeURIComponent(ruleId), "RuleShow").then((g) => live && setRead(g));
    return () => { live = false; };
  }, [ruleId]);
  useEffect(() => {
    if (read && read.data) {
      setDraft(read.data.rule);
      if (ruleId) setStored({ id: ruleId, file: read.data.file });
    }
  }, [read]);
  const title = stored ? stored.id : "New rule";
  const head = (file) => h("div", { className: "ui-rules-head" }, h("h3", null, title), file ? h("code", { className: "ui-rules-file" }, file) : null,
    tryIt && draft && !deleted ? h("span", { className: "ui-rules-opens" }, h(Button, { size: "sm", label: "Try it out", onClick: () => tryIt(draft) })) : null);
  const section = (...body) => h("section", { className: "ui-rule-form", "aria-label": stored ? "Edit rule " + stored.id : "New rule" }, ...body);
  if (deleted) return section(head(""), h(Notice, { tone: "good", title: "The rule " + deleted.id + " is deleted", text: deleted.file + " is gone; the run log keeps its runs." }));
  if (read && read.problem) return section(head(""), h(ErrorBox, { title: "Can’t read this rule.", cause: read.problem }));
  if (!read || !menu || !draft) return section(head(""), h(Skeleton, { shape: "rows", lines: 6 }));
  const menus = menu.data || {};
  const parts = partsOf(draft.spec.given.source);
  const m = menus[parts.product || Object.keys(menus)[0]] || empty;
  const event = m.events.find((e) => e.type === draft.spec.when.event);
  const edit = (fn) => setDraft((r) => { const n = structuredClone(r); fn(n); return n; });
  // send is one change through the gate, as a promise of what it came to: { data } written, { refused } with the problem, or {} for a question closed without its yes.
  const send = (req) => new Promise((resolve) => gate.send({ ...req, cancelled: () => resolve({}), refused: (got) => { resolve({ refused: got }); return true; }, done: (data) => resolve({ data }) }));
  const save = async (rule) => {
    setProblems([]);
    const got = await send(stored
      ? { key: "save", url: ruleRoutes.rules + "/" + encodeURIComponent(stored.id), method: "PUT", body: JSON.stringify(rule), label: "Save the rule", name: stored.id }
      : { key: "save", url: ruleRoutes.rules, method: "POST", body: JSON.stringify(rule), label: "Create the rule", name: rule.metadata.id });
    if (got.refused) setProblems((got.refused.errors || []).length ? got.refused.errors.map((p) => p.detail || got.refused.problem) : [got.refused.problem]);
    if (got.data) {
      setDraft(got.data.rule);
      setStored({ id: got.data.rule.metadata.id, file: got.data.file });
      if (onSaved) onSaved(got.data);
    }
    return got;
  };
  // saveYaml is the YAML tab's save: its text read as the rule and saved as the form saves; the answer is the YamlEditor's (the text saved, the problems refused, or a problem).
  const saveYaml = async (text) => {
    let rule;
    try {
      rule = parse(text);
    } catch (err) {
      return { problem: "The YAML cannot be read: " + err.message };
    }
    const got = await save(rule);
    if (got.data) return { text };
    if (got.refused) return (got.refused.errors || []).length ? { errors: got.refused.errors } : { problem: got.refused.problem };
  };
  const remove = async () => {
    const got = await send({ key: "delete", url: ruleRoutes.rules + "/" + encodeURIComponent(stored.id), method: "DELETE", label: "Delete the rule", name: stored.id });
    if (got.refused) setProblems([got.refused.problem]);
    if (got.data) {
      setDeleted(got.data);
      if (onDeleted) onDeleted(got.data);
    }
  };
  const spec = draft.spec;
  const form = h("form", { className: "ui-rule-form-body", hidden: tab !== "form", "aria-busy": gate.busy ? "true" : undefined, onSubmit: (e) => { e.preventDefault(); save(draft); } },
    menu.problem ? h(Notice, { tone: "warn", title: "Can’t read the lists", text: menu.problem + "; type each value in." }) : null,
    yamlDirty ? h(Notice, { tone: "warn", title: "The YAML tab holds changes not saved", text: "Save them there, or cancel them, to change the rule here." }) : null,
    h("fieldset", { className: "ui-rule-form-all", disabled: yamlDirty },
      h("div", { className: "ui-rule-form-row" },
        h(Text, { id: id + "-id", label: "Name", value: draft.metadata.id, readOnly: !!stored, hint: stored ? "A rule’s name never changes once written." : undefined, onChange: (v) => edit((r) => { r.metadata.id = v; }) }),
        h(Text, { id: id + "-description", label: "Description", value: spec.description, onChange: (v) => edit((r) => { r.spec.description = v; }) })),
      (read.data.problems || []).map((p, i) => h(Fragment, { key: i }, said(p.detail))),
      h(Given, { id, source: spec.given.source, menus, set: (v) => edit((r) => { r.spec.given.source = v; }) }),
      h("fieldset", { className: "ui-rule-form-sec" }, h("legend", null, "When · the event that fires it"),
        h(Pick, { id: id + "-event", label: "Event", value: spec.when.event, options: m.events.map((e) => ({ value: e.type, label: e.name })), onChange: (v) => edit((r) => { r.spec.when.event = v; }),
          hint: spec.when.event ? h(Fragment, null, "In the file: ", h("code", null, spec.when.event)) : null }),
        h(Conditions, { id, data: spec.when.data, fields: event ? event.data : [], set: (v) => edit((r) => { if (v) r.spec.when.data = v; else delete r.spec.when.data; }) })),
      h("fieldset", { className: "ui-rule-form-sec" }, h("legend", null, "Then · the actions, in order"),
        h("ol", { className: "ui-rule-form-acts" }, spec.then.map((a, i) => h(Action, { key: i, id: id + "-act-" + i, n: i + 1, action: a, menu: m,
          set: (v) => edit((r) => { r.spec.then[i] = v; }),
          remove: () => edit((r) => { r.spec.then.splice(i, 1); }),
          up: i ? () => edit((r) => { r.spec.then.splice(i - 1, 2, r.spec.then[i], r.spec.then[i - 1]); }) : null }))),
        h("div", { className: "ui-rule-form-tools" }, kinds.map(([k, , start]) => h(Button, { key: k, size: "sm", label: "+ " + (k === "notify" ? "tell" : k), onClick: () => edit((r) => { r.spec.then.push(start()); }) })))),
      problems.length ? h("div", { className: "ui-rule-form-problems" }, problems.map((p, i) => h(Fragment, { key: i }, said(p)))) : null,
      said(gate.problem),
      h("div", { className: "ui-rule-form-tools" }, h(Button, { type: "submit", variant: "primary", label: stored ? "Save" : "Create", busy: gate.busy === "save" }),
        stored ? h(Button, { variant: "danger", label: "Delete", busy: gate.busy === "delete", onClick: remove }) : null)));
  // The YAML tab is drawn while it is shown, and kept while it holds changes not saved, so they are not lost on the Form tab.
  const yaml = tab === "yaml" || yamlDirty ? h("div", { hidden: tab !== "yaml" }, h(YamlEditor, { id: id + "-yaml", title: stored && stored.file ? stored.file : "New rule", path: stored ? stored.file : undefined,
    name: stored && stored.file ? stored.file.replace(/^.*\//, "") : "the rule", what: "the rule", text: stringify(draft), schemas, form: false, onSave: saveYaml, busy: !!gate.busy, onDirty: setYamlDirty })) : null;
  const tabs = [["form", "Form"], ["yaml", "YAML"]];
  return section(head(stored ? stored.file : ""),
    h(Tabs, { label: "Rule", items: tabs.map(([v, label]) => ({ label, id: id + "-" + v + "-tab", panel: tab === v ? id + "-panel" : undefined, selected: tab === v, value: v })), onSelect: (t) => setTab(t.value) }),
    h("div", { className: "ui-rule-form-panel", id: id + "-panel", role: "tabpanel", "aria-labelledby": id + "-" + tab + "-tab" }, form, yaml),
    gate.dialog);
}
