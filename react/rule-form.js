// RuleForm is one rule, made or changed in a form or as YAML, both on the same rule, over rule-kit's routes (contracts rule-kit: v2 for the answers that carry a rule and for the save it sends, v1 for the rest), each rule a rule-kit rule/v2: GET /api/rules/{id} reads it, GET /api/rule-menu gives the lists,
// POST /api/rules and PUT /api/rules/{id} save it and DELETE /api/rules/{id} deletes it, each through serve's gate. What a rule may hold is the rule schema's and the menu's; rule-kit checks it and refuses what is wrong.
// Its own module, exported by index.js. Like RulesPanel it draws with the kit's parts from index.js, which imports this file back: only function declarations are taken, and only while drawing (card 20261224-cdc3 ends the loop).
import { createElement as h, Fragment, useEffect, useRef, useState } from "react";
import { parse, stringify } from "yaml";
import { Button, CliOnly, said, useCliOnly, useGate } from "./parts.js";
import { YamlEditor } from "./yaml-editor.js";
import { readRules, ruleRoutes } from "./rules-panel.js";
import { ErrorBox, Notice, Skeleton, Tabs } from "./index.js";

// fresh is a new rule as it starts: the apiVersion and kind rule-kit's rule/v2 schema fixes (their home), so a notify may write as, and its required fields empty, for the person to fill in.
const fresh = () => ({ apiVersion: "naywee/rule-kit/rule/v2", kind: "Rule", metadata: { id: "" }, spec: { description: "", given: { source: "" }, when: { event: "" }, then: [] } });

// partsOf is a GIVEN source's product and thing, as the rule schema writes it (/<product>/<thing>), so the form shows which menu it names; a source of another form has neither.
const partsOf = (source) => {
  const m = /^\/([^/]+)\/(.+)$/.exec(source || "");
  return m ? { product: m[1], thing: m[2] } : { product: "", thing: "" };
};

// other is the value of a list's Other… choice; no menu value holds a control character, so it is never one of theirs.
const other = "\u0001other";

// Text is one text field of the form.
// sr, when given, is read after the label by a screen reader only, such as which condition the field is of.
function Text({ id, label, sr, value, onChange, readOnly, placeholder, hint, type = "text" }) {
  return h("div", { className: "ui-field" }, h("label", { htmlFor: id }, label, sr ? h("span", { className: "ui-sr" }, sr) : null),
    h("div", { className: "ui-input" }, h("input", { id, type, value: value ?? "", readOnly, placeholder, spellCheck: false, autoComplete: "off", autoCapitalize: "off",
      "aria-describedby": hint ? id + "-hint" : undefined, onChange: (e) => onChange(e.target.value) })),
    hint ? h("span", { className: "ui-hint", id: id + "-hint" }, hint) : null);
}

// Pick is a list from the menu with Other…: options are [{ value, label }], the label shown and the value written. A value not on the list, or Other… picked, is typed in a field of its own;
// with no list at all it is only that field. hint, under it, says what is written; sr is as Text's; otherLabel, when given, is what Other… reads.
// typed is the value this Pick last wrote from Other… or its own field: while the value is still that, it stays typed, so a value from outside (a row removed or moved) is drawn as it is.
function Pick({ id, label, sr, value, options, onChange, placeholder, hint, otherLabel = "Other…" }) {
  const listed = options.some((o) => o.value === value);
  const [typed, setTyped] = useState(null);
  const own = (!!value && !listed) || typed === value;
  const write = (v, mine) => { setTyped(mine ? v : null); onChange(v); };
  if (!options.length) return h(Text, { id, label, sr, value, onChange, placeholder, hint });
  return h("div", { className: "ui-field" }, h("label", { htmlFor: id }, label, sr ? h("span", { className: "ui-sr" }, sr) : null),
    h("select", { className: "ui-select", id, value: own ? other : value, "aria-describedby": hint ? id + "-hint" : undefined,
      onChange: (e) => { const v = e.target.value; write(v === other ? "" : v, v === other); } },
      !own && !value ? h("option", { value: "", disabled: true }, "Choose…") : null,
      options.map((o) => h("option", { key: o.value, value: o.value }, o.label)),
      h("option", { value: other }, otherLabel)),
    own ? h("div", { className: "ui-input" }, h("input", { id: id + "-own", "aria-label": label + (sr || "") + ", typed", value, placeholder, spellCheck: false, autoComplete: "off", autoCapitalize: "off",
      onChange: (e) => write(e.target.value, true) })) : null,
    hint ? h("span", { className: "ui-hint", id: id + "-hint" }, hint) : null);
}

// kindOf is a value's JSON type, as the menu names a field's.
const kindOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
// fits says whether the input of a field's type (the menu's) can draw value as it is: a value of that type, or "" for one not set yet. Display only: what a condition may hold is rule-kit's to check.
const fits = (type, v) => v === "" || kindOf(v) === (type === "integer" ? "number" : type);
// listOrObject is a type no input of the form draws: a condition on such a field is written on the YAML tab.
const listOrObject = (type) => type === "object" || type === "array";

// Value is the value a condition's field must equal, in the input its JSON type takes (the menu's type when it fits the value, else the value's own): true or false, a number, null, or a text.
// It draws what the rule holds: a value not set yet is Choose… or an empty field, never one of the choices; a list or an object is on the YAML tab.
function Value({ id, label, sr, type, value, onChange }) {
  const choose = (choices, at, pick) => h("div", { className: "ui-field" }, h("label", { htmlFor: id }, label, sr ? h("span", { className: "ui-sr" }, sr) : null),
    h("select", { className: "ui-select", id, value: at, onChange: (e) => onChange(pick(e.target.value)) },
      at === "" ? h("option", { value: "", disabled: true }, "Choose…") : null, choices.map((c) => h("option", { key: c, value: c }, c))));
  if (type === "boolean") return choose(["true", "false"], value === true || value === false ? String(value) : "", (v) => v === "true");
  if (type === "null") return choose(["null"], value === null ? "null" : "", () => null);
  if (type === "number" || type === "integer") return h(Text, { id, label, sr, type: "number", value: typeof value === "number" ? String(value) : "", onChange: (v) => onChange(v === "" ? "" : Number(v)) });
  if (listOrObject(type)) return h("p", { className: "ui-rule-form-note", id }, "Its value is on the YAML tab.");
  return h(Text, { id, label, sr, value, onChange });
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
// A row's list leaves out the fields other rows use, and the fields of a list or an object, which a note sends to the YAML tab. A field picked starts its value afresh when the value it had is not of its type.
// A name typed for a row that another row already has is not written, as the data would hold one field for both: the row keeps it, says the name is used, and the form's Save waits.
// held is the form's { [row]: name }, the names so held, and hold(held) sets it; a held name is written once no other row has it. focus(id) is the form's: after Remove, + only when… takes the focus.
// keys are the rows' keys, held by the form only, and setKeys(keys) sets them; newKey() is a new one, for a row added.
function Conditions({ id, data, fields, set, focus, held, hold, keys, setKeys, newKey }) {
  const rows = Object.entries(data || {});
  const usedBy = (name, i, list = rows) => (name ? list.findIndex(([o], j) => j !== i && o === name) : -1);
  const typeOf = (name) => (fields.find((x) => x.name === name) || {}).type;
  // named is row r under name, its value kept when it is of the field's type, else started afresh.
  const named = (name, r) => [name, !typeOf(name) || fits(typeOf(name), r[1]) ? r[1] : ""];
  // put writes the rows with each name in keep (the rows held, as they are after this change) that they leave free; the others stay held.
  const put = (list, keep = held) => {
    const still = {};
    Object.entries(keep).forEach(([at, name]) => {
      const i = Number(at);
      if (i >= list.length) return;
      if (usedBy(name, i, list) >= 0) still[i] = name;
      else list = list.map((r, j) => (j === i ? named(name, r) : r));
    });
    hold(still);
    set(list.length ? Object.fromEntries(list) : undefined);
  };
  const without = (i) => Object.fromEntries(Object.entries(held).filter(([at]) => Number(at) !== i));
  const yamlOnly = fields.filter((f) => listOrObject(f.type)).map((f) => f.name);
  return h("div", { className: "ui-rule-form-conds" },
    rows.map(([k, v], i) => {
      const t = typeOf(k);
      const type = t && fits(t, v) ? t : kindOf(v);
      const options = fields.filter((f) => f.name === k || (!listOrObject(f.type) && !rows.some(([o], j) => j !== i && o === f.name))).map((f) => ({ value: f.name, label: f.name + " · " + f.description }));
      const sr = " of condition " + (i + 1);
      const mine = held[i] ?? null;
      const rename = (name) => (usedBy(name, i) >= 0 ? put(rows, { ...held, [i]: name }) : put(rows.map((r, j) => (j === i ? named(name, r) : r)), without(i)));
      // Removing a row moves the names held below it up one.
      const drop = () => { setKeys(keys.filter((_, j) => j !== i)); put(rows.filter((_, j) => j !== i), Object.fromEntries(Object.entries(without(i)).map(([at, name]) => [Number(at) > i ? Number(at) - 1 : at, name]))); };
      return h("div", { className: "ui-rule-form-row", key: keys[i] },
        h(Pick, { id: id + "-cond-" + i, label: "Field", sr, value: mine ?? k, options, onChange: rename }),
        h(Value, { id: id + "-cond-" + i + "-value", label: "is", sr, type, value: v, onChange: (val) => put(rows.map((r, j) => (j === i ? [r[0], val] : r))) }),
        h(Button, { size: "sm", variant: "quiet", label: "Remove", "aria-label": "Remove the condition on " + (k || "a field"), onClick: () => { drop(); focus(id + "-cond-add"); } }),
        mine !== null ? h("p", { className: "ui-rule-form-note", id: id + "-cond-" + i + "-used", role: "alert" }, "The name " + mine + " is already used by condition " + (usedBy(mine, i) + 1) + "; give this one another.") : null);
    }),
    yamlOnly.length ? h("p", { className: "ui-rule-form-note" }, "A condition on " + yamlOnly.join(" or ") + ", a list or an object, is written on the YAML tab.") : null,
    h("div", null, h(Button, { size: "sm", id: id + "-cond-add", label: "+ only when…", disabled: rows.some(([k]) => !k), onClick: () => { setKeys([...keys, newKey()]); put([...rows, ["", ""]]); } })));
}

// kinds are the three actions of then, as the rule schema names them, with the words the form says and what a new one starts as.
const kinds = [["run", "Run", () => ({ run: { program: "" } })], ["event", "Send", () => ({ event: { type: "" } })], ["notify", "Tell", () => ({ notify: { to: "", text: "" } })]];

// Action is one action of then: Run a command (the menu's commands, or Other…) with its arguments one by one, Send an event (the menu's events), or Tell a place (the menu's) a text.
// What the form has no field for, a run's env, an event's data or a notify's as (what the note means), is kept as it is and changed on the YAML tab.
// focus(id) is the form's: after an argument's Remove, + argument takes the focus.
function Action({ id, n, action: a, menu, set, remove, up, focus }) {
  const kind = kinds.find(([k]) => a[k]) || kinds[0];
  let body;
  if (a.run) {
    const command = menu.commands.find((c) => c.program === a.run.program);
    const args = a.run.args || [];
    const run = (fn) => set({ run: fn({ ...a.run }) });
    body = h(Fragment, null,
      h(Pick, { id: id + "-program", label: "Command", value: a.run.program, options: menu.commands.map((c) => ({ value: c.program, label: c.name })), onChange: (v) => run((r) => ({ ...r, program: v })), otherLabel: "Other program… (Advanced)",
        hint: a.run.program ? h(Fragment, null, "Runs: ", h("code", null, [a.run.program, ...args].join(" "))) : null }),
      h("div", { className: "ui-rule-form-args" },
        args.map((v, i) => h("div", { className: "ui-rule-form-row", key: i },
          h(Text, { id: id + "-arg-" + i, label: "Argument " + (i + 1), value: v, placeholder: i === 0 && command ? command.args : undefined, onChange: (t) => run((r) => ({ ...r, args: args.map((x, j) => (j === i ? t : x)) })) }),
          h(Button, { size: "sm", variant: "quiet", label: "Remove", "aria-label": "Remove argument " + (i + 1), onClick: () => { run((r) => { const rest = args.filter((_, j) => j !== i); const { args: _a, ...left } = r; return rest.length ? { ...left, args: rest } : left; }); focus(id + "-arg-add"); } }))),
        h("div", null, h(Button, { size: "sm", id: id + "-arg-add", label: "+ argument", onClick: () => run((r) => ({ ...r, args: [...args, ""] })) }), command && command.args && !args.length ? h("span", { className: "ui-hint" }, " Takes: ", h("code", null, command.args)) : null)),
      a.run.env ? h("p", { className: "ui-rule-form-note" }, "Its environment values are on the YAML tab.") : null);
  } else if (a.event) {
    body = h(Fragment, null,
      h(Pick, { id: id + "-type", label: "Event", value: a.event.type, options: menu.events.map((e) => ({ value: e.type, label: e.name })), onChange: (v) => set({ event: { ...a.event, type: v } }),
        hint: a.event.type ? h(Fragment, null, "In the file: ", h("code", null, a.event.type)) : null }),
      a.event.data ? h("p", { className: "ui-rule-form-note" }, "Its data is on the YAML tab.") : null);
  } else if (a.notify) {
    body = h(Fragment, null,
      h(Pick, { id: id + "-to", label: "To", value: a.notify.to, options: menu.notifyTo.map((p) => ({ value: p.to, label: p.name })), onChange: (v) => set({ notify: { ...a.notify, to: v } }) }),
      h(Text, { id: id + "-text", label: "Text", value: a.notify.text, onChange: (v) => set({ notify: { ...a.notify, text: v } }) }),
      a.notify.as ? h("p", { className: "ui-rule-form-note" }, "What it means is on the YAML tab.") : null);
  }
  return h("li", { className: "ui-rule-form-act" },
    h("div", { className: "ui-rule-form-act-head" }, h("b", null, n + ". " + kind[1]),
      h("span", { className: "ui-rule-form-tools" }, up ? h(Button, { size: "sm", variant: "quiet", label: "Move up", "aria-label": "Move action " + n + " up", onClick: up }) : null,
        h(Button, { size: "sm", variant: "quiet", label: "Remove", "aria-label": "Remove action " + n, onClick: remove }))),
    body);
}

// sorted is a value with its objects' keys in order, so two values that hold the same compare the same whatever order their keys were written in.
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
// same says whether two rules, or two parts of them, hold the same, the order of keys aside.
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
// was is what a value was, for the Changed line: a text quoted, "empty" for an empty one, any other value as YAML on one line, each cut short; a field the rule did not have says nothing.
const was = (v) => {
  if (v === undefined) return "";
  if (v === "") return " (was empty)";
  const t = typeof v === "string" ? v : stringify(v, { collectionStyle: "flow" }).trim();
  return " (was “" + (t.length > 40 ? t.slice(0, 39) + "…" : t) + "”)";
};
// words are the form's words for an action's fields, as the Changed line names them.
const words = { program: "command", args: "arguments", env: "environment", type: "event", data: "data", to: "place", text: "text", as: "meaning" };
// changed is the Changed line's parts: what the rule now differs in from the rule before, in the form's words, such as "the text of action 2 (was …)". Display only: it compares, it checks nothing.
function changed(before, now) {
  if (same(before, now)) return [];
  const out = [];
  [["the name", (r) => r.metadata.id], ["the description", (r) => r.spec.description], ["the source", (r) => r.spec.given.source], ["the event", (r) => r.spec.when.event]]
    .forEach(([what, get]) => { if (!same(get(before), get(now))) out.push(what + was(get(before))); });
  if (!same(before.spec.when.data, now.spec.when.data)) out.push("the conditions");
  const [a, b] = [before.spec.then || [], now.spec.then || []];
  if (a.length !== b.length) out.push("the actions, " + b.length + " (were " + a.length + ")");
  else a.forEach((x, i) => {
    const [kx, ky] = [kinds.find(([k]) => x[k]), kinds.find(([k]) => b[i][k])];
    if (!kx || !ky || kx !== ky) { if (!same(x, b[i])) out.push("action " + (i + 1) + (kx ? " (was " + kx[1] + ")" : "")); return; }
    const [p, q] = [x[kx[0]], b[i][kx[0]]];
    [...new Set([...Object.keys(p), ...Object.keys(q)])].forEach((f) => { if (!same(p[f], q[f])) out.push("the " + (words[f] || f) + " of action " + (i + 1) + was(p[f])); });
  });
  return out.length ? out : ["the rule"];
}

// empty is the menu of a product with none: no lists, so every pick is typed.
const empty = { noun: "thing", things: [], events: [], commands: [], notifyTo: [] };

// readAt and storedAt are what RuleForm starts from for the rule ruleId: nothing read and the id, or, for a new rule, a fresh one and no id.
const readAt = (ruleId) => (ruleId ? null : { data: { rule: fresh(), file: "", problems: [] } });
const storedAt = (ruleId) => (ruleId ? { id: ruleId, file: "" } : null);
// keysOf is n rows' keys: the keys held, and for a row with none its place; the form holds keys only for itself, never in the rule.
const keysOf = (held, n) => Array.from({ length: n }, (_, i) => held[i] ?? "at" + i);

// RuleForm is the Edit rule (or New rule) page's body. rule is the id of the rule to change, read from GET /api/rules/{id}; without it the form makes a new one.
// The Form tab and the YAML tab change the same rule: the YAML tab opens on the rule's file text while the form holds the rule as read (comments and order kept), else on the form's rule as YAML,
// and while it holds changes not saved the form waits for them to be saved or cancelled. Editing a rule, a Changed line says what the form's rule differs in from the rule as read or last saved.
// Save sends the rule's text, { text } (rule-kit/v2 rule-save): the YAML tab's as written, the form's as that text or as YAML, POST /api/rules for a new one (asked as create) or PUT /api/rules/{id} (asked as edit);
// Delete is DELETE /api/rules/{id} (asked as delete). A refused save shows each problem and nothing is written.
// onSaved and onDeleted get what rule-kit answers (RuleSaved, RuleDeleted). tryIt, when the product gives it, is Try it out with the rule as the form holds it: the product decides on what it runs, a practice copy or the real thing.
// schemas is the YAML tab's schema route, as the YamlEditor takes it. When GET /api/commands says rule create, rule edit or rule delete is CLI only (commands, when given, is that answer's data),
// its Save or Delete is disabled and a line says to run it in a terminal, as the kit's other writing parts do (ADR-S04). Try it out waits while the YAML tab holds changes not saved.
export function RuleForm({ id = "rule", rule: ruleId, schemas, onSaved, onDeleted, tryIt, commands }) {
  const gate = useGate(id + "-ask");
  const cli = useCliOnly(commands, true);
  const [read, setRead] = useState(readAt(ruleId));
  const [menu, setMenu] = useState(null);
  const [draft, setDraft] = useState(null);
  const [stored, setStored] = useState(storedAt(ruleId));
  // kept is the rule as read or last saved and its file's text, which the Changed line and the YAML tab start from; a new rule not yet saved has none.
  const [kept, setKept] = useState(null);
  // held is the condition names typed that another condition has, by row, which Conditions holds out of the rule; Save waits while there is one.
  const [held, setHeld] = useState({});
  const [tab, setTab] = useState("form");
  const [yamlDirty, setYamlDirty] = useState(false);
  const [problems, setProblems] = useState([]);
  const [deleted, setDeleted] = useState(null);
  const [saved, setSaved] = useState(false);
  // rowKeys are the keys of the conditions' and the actions' rows, so a row keeps its fields when one above it goes; they start again when the rule is read or saved.
  const [rowKeys, setRowKeys] = useState({ conds: [], acts: [] });
  const lastKey = useRef(0);
  const newKey = () => "k" + ++lastKey.current;
  // shownId is the rule the form holds: when the rule prop changes, the form starts again as it would for that rule.
  const [shownId, setShownId] = useState(ruleId);
  if (shownId !== ruleId) {
    setShownId(ruleId);
    setRead(readAt(ruleId));
    setDraft(null);
    setKept(null);
    setStored(storedAt(ruleId));
    setHeld({});
    setSaved(false);
    setProblems([]);
    setDeleted(null);
    setTab("form");
    setYamlDirty(false);
    setRowKeys({ conds: [], acts: [] });
  }
  // focusTo holds the id of what takes the focus once drawn, after a Remove or Delete took away what had it; each focus(id) is a new one, so the same id is focused again.
  const [focusTo, setFocusTo] = useState(null);
  useEffect(() => {
    const el = focusTo && document.getElementById(focusTo.id);
    if (el) el.focus();
  }, [focusTo]);
  const focus = (to) => setFocusTo({ id: to });
  useEffect(() => {
    let live = true;
    readRules(ruleRoutes.menu, "Menu").then((g) => live && setMenu(g));
    if (ruleId) readRules(ruleRoutes.rules + "/" + encodeURIComponent(ruleId), "RuleShow").then((g) => live && setRead(g));
    return () => { live = false; };
  }, [ruleId]);
  useEffect(() => {
    if (read && read.data) {
      setDraft(read.data.rule);
      setHeld({});
      setRowKeys({ conds: [], acts: [] });
      if (ruleId) {
        setStored({ id: ruleId, file: read.data.file });
        setKept({ rule: read.data.rule, text: read.data.text });
      }
    }
  }, [read]);
  const title = stored ? stored.id : "New rule";
  const head = (file) => h("div", { className: "ui-rules-head" }, h("h3", { id: id + "-title", tabIndex: -1 }, title), file ? h("code", { className: "ui-rules-file" }, file) : null,
    tryIt && draft && !deleted ? h("span", { className: "ui-rules-opens" }, h(Button, { size: "sm", label: "Try it out", disabled: yamlDirty, title: yamlDirty ? "Save the YAML tab’s changes, or cancel them, to try the rule" : undefined,
      onClick: () => tryIt(draft) })) : null);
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
  const send = (req, cmd) => new Promise((resolve) => gate.send({ ...req, cliOnly: () => cli.refuse(cmd), cancelled: () => resolve({}), refused: (got) => { resolve({ refused: got }); return true; }, done: (data) => resolve({ data }) }));
  // saveCmd and deleteCmd are the commands rule-kit's routes run, each named so a machine can make it CLI only.
  const saveCmd = stored ? "rule edit" : "rule create";
  const deleteCmd = "rule delete";
  const saveOff = cli.commands.includes(saveCmd);
  // waits is the first condition whose name is held, as a number from 1, which Save waits for; 0 when none is.
  const waits = Object.keys(held).length ? Math.min(...Object.keys(held).map(Number)) + 1 : 0;
  const waitLine = (lineId) => h("p", { className: "ui-rule-form-note", id: lineId }, "Save waits: condition " + waits + " needs a name no other condition has.");
  const deleteOff = cli.commands.includes(deleteCmd);
  // text is the rule's file text as the form holds it: the text as read or saved while the rule is still that one, else the form's rule as YAML.
  const text = kept && kept.text && same(draft, kept.rule) ? kept.text : stringify(draft);
  // save sends the rule's text, named name in the Question; once written, that text is the rule's.
  const save = async (text, name) => {
    setProblems([]);
    const body = JSON.stringify({ text });
    const got = await send(stored
      ? { key: "save", url: ruleRoutes.rules + "/" + encodeURIComponent(stored.id), method: "PUT", body, label: "Save the rule", name: stored.id }
      : { key: "save", url: ruleRoutes.rules, method: "POST", body, label: "Create the rule", name }, saveCmd);
    if (got.refused) setProblems((got.refused.errors || []).length ? got.refused.errors.map((p) => p.detail || got.refused.problem) : [got.refused.problem]);
    if (got.data) {
      setSaved(true);
      setDraft(got.data.rule);
      setRowKeys({ conds: [], acts: [] });
      setKept({ rule: got.data.rule, text });
      setStored({ id: got.data.rule.metadata.id, file: got.data.file });
      if (onSaved) onSaved(got.data);
    }
    return got;
  };
  // saveYaml is the YAML tab's save: its text sent as written. It is read here only for the rule's name, which the Question names; a text it cannot read is sent all the same, unnamed,
  // as reading the rule is rule-kit's, which refuses what it cannot read (G-STACK-7). The answer is the YamlEditor's (the text saved, the problems refused, or a problem).
  const saveYaml = async (text) => {
    let name = "";
    try {
      const rule = parse(text);
      if (rule && rule.metadata && typeof rule.metadata.id === "string") name = rule.metadata.id;
    } catch {
      name = "";
    }
    const got = await save(text, name);
    if (got.data) return { text };
    if (got.refused) return (got.refused.errors || []).length ? { errors: got.refused.errors } : { problem: got.refused.problem };
  };
  const remove = async () => {
    const got = await send({ key: "delete", url: ruleRoutes.rules + "/" + encodeURIComponent(stored.id), method: "DELETE", label: "Delete the rule", name: stored.id }, deleteCmd);
    if (got.refused) setProblems([got.refused.problem]);
    if (got.data) {
      setDeleted(got.data);
      focus(id + "-title");
      if (onDeleted) onDeleted(got.data);
    }
  };
  const spec = draft.spec;
  const condKeys = keysOf(rowKeys.conds, Object.keys(spec.when.data || {}).length);
  const actKeys = keysOf(rowKeys.acts, spec.then.length);
  const setActKeys = (acts) => setRowKeys((k) => ({ ...k, acts }));
  const changes = kept ? changed(kept.rule, draft) : [];
  const form = h("form", { className: "ui-rule-form-body", hidden: tab !== "form", "aria-busy": gate.busy ? "true" : undefined, onSubmit: (e) => { e.preventDefault(); if (!saveOff && !waits) save(text, draft.metadata.id); } },
    menu.problem ? h(Notice, { tone: "warn", title: "Can’t read the lists", text: menu.problem + "; type each value in." }) : null,
    yamlDirty ? h(Notice, { tone: "warn", title: "The YAML tab holds changes not saved", text: "Save them there, or cancel them, to change the rule here." }) : null,
    h("fieldset", { className: "ui-rule-form-all", disabled: yamlDirty },
      h("div", { className: "ui-rule-form-row" },
        h(Text, { id: id + "-id", label: "Name", value: draft.metadata.id, readOnly: !!stored, hint: stored ? "A rule’s name never changes once written." : undefined, onChange: (v) => edit((r) => { r.metadata.id = v; }) }),
        h(Text, { id: id + "-description", label: "Description", value: spec.description, onChange: (v) => edit((r) => { r.spec.description = v; }) })),
      // The problems rule show found are the file's as read; a save that went through wrote the rule anew, so they no longer hold.
      (saved ? [] : read.data.problems || []).map((p, i) => h(Fragment, { key: i }, said(p.detail))),
      h(Given, { id, source: spec.given.source, menus, set: (v) => edit((r) => { r.spec.given.source = v; }) }),
      h("fieldset", { className: "ui-rule-form-sec" }, h("legend", null, "When · the event that fires it"),
        h(Pick, { id: id + "-event", label: "Event", value: spec.when.event, options: m.events.map((e) => ({ value: e.type, label: e.name })), onChange: (v) => edit((r) => { r.spec.when.event = v; }),
          hint: spec.when.event ? h(Fragment, null, "In the file: ", h("code", null, spec.when.event)) : null }),
        h(Conditions, { id, data: spec.when.data, fields: event ? event.data : [], focus, held, hold: setHeld, keys: condKeys, setKeys: (conds) => setRowKeys((k) => ({ ...k, conds })), newKey, set: (v) => edit((r) => { if (v) r.spec.when.data = v; else delete r.spec.when.data; }) })),
      h("fieldset", { className: "ui-rule-form-sec" }, h("legend", null, "Then · the actions, in order"),
        h("ol", { className: "ui-rule-form-acts" }, spec.then.map((a, i) => h(Action, { key: actKeys[i], id: id + "-act-" + i, n: i + 1, action: a, menu: m, focus,
          set: (v) => edit((r) => { r.spec.then[i] = v; }),
          remove: () => { setActKeys(actKeys.filter((_, j) => j !== i)); edit((r) => { r.spec.then.splice(i, 1); }); focus(id + "-add-run"); },
          up: i ? () => { setActKeys(actKeys.map((k, j) => (j === i - 1 ? actKeys[i] : j === i ? actKeys[i - 1] : k))); edit((r) => { r.spec.then.splice(i - 1, 2, r.spec.then[i], r.spec.then[i - 1]); }); } : null }))),
        h("div", { className: "ui-rule-form-tools" }, kinds.map(([k, , start]) => h(Button, { key: k, id: id + "-add-" + k, size: "sm", label: "+ " + (k === "notify" ? "tell" : k), onClick: () => { setActKeys([...actKeys, newKey()]); edit((r) => { r.spec.then.push(start()); }); } })))),
      // The Changed line's box is there while editing, so a screen reader is told when the line comes or changes.
      stored && kept ? h("div", { role: "status", "aria-live": "polite" }, changes.length ? h("p", { className: "ui-rule-form-note ui-rule-form-changed" }, "Changed: " + changes.join(", ") + ".") : null) : null,
      problems.length ? h("div", { className: "ui-rule-form-problems" }, problems.map((p, i) => h(Fragment, { key: i }, said(p)))) : null,
      h("div", { className: "ui-rule-form-tools" }, h(Button, { type: "submit", variant: "primary", label: stored ? "Save" : "Create", busy: gate.busy === "save", disabled: saveOff || !!waits,
          "aria-describedby": [saveOff ? id + "-cli-save" : "", waits ? id + "-waits" : ""].filter(Boolean).join(" ") || undefined }),
        stored ? h(Button, { variant: "danger", label: "Delete", busy: gate.busy === "delete", disabled: deleteOff, "aria-describedby": deleteOff ? id + "-cli-delete" : undefined, onClick: remove }) : null),
      saveOff ? h(CliOnly, { id: id + "-cli-save", cli, cmd: saveCmd }) : null,
      waits ? waitLine(id + "-waits") : null,
      stored && deleteOff ? h(CliOnly, { id: id + "-cli-delete", cli, cmd: deleteCmd }) : null));
  // The YAML tab is drawn while it is shown, and kept while it holds changes not saved, so they are not lost on the Form tab.
  const yaml = tab === "yaml" || yamlDirty ? h("div", { hidden: tab !== "yaml" }, h(YamlEditor, { id: id + "-yaml", title: stored && stored.file ? stored.file : "New rule", path: stored ? stored.file : undefined,
    name: stored && stored.file ? stored.file.replace(/^.*\//, "") : "the rule", what: "the rule", text, schemas, form: false, onSave: saveYaml, busy: !!gate.busy, onDirty: setYamlDirty,
    saveOff: saveOff ? id + "-yaml-cli" : waits ? id + "-yaml-waits" : undefined,
    after: saveOff ? h(CliOnly, { id: id + "-yaml-cli", cli, cmd: saveCmd }) : waits ? waitLine(id + "-yaml-waits") : null })) : null;
  const tabs = [["form", "Form"], ["yaml", "YAML"]];
  return section(head(stored ? stored.file : ""),
    h(Tabs, { label: "Rule", items: tabs.map(([v, label]) => ({ label, id: id + "-" + v + "-tab", panel: tab === v ? id + "-panel" : undefined, selected: tab === v, value: v })), onSelect: (t) => setTab(t.value) }),
    h("div", { className: "ui-rule-form-panel", id: id + "-panel", role: "tabpanel", "aria-labelledby": id + "-" + tab + "-tab" }, form, yaml),
    gate.dialog);
}
