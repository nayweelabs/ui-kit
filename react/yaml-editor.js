// YamlEditor edits one YAML document: its own module, so an app can give it the schema, the check and its own data as functions; it makes no calls itself but through the default fetchers below.
import { createElement as h, Fragment, memo, useEffect, useMemo, useRef, useState } from "react";
import { isMap, isScalar, isSeq, LineCounter, parseDocument, Scalar, stringify } from "yaml";
import { Button, Dialog, editorHead, problemOf, said } from "./parts.js";
import { foldedEdit, foldRows, headerFor, highlightYaml, rowAtViewOffset, textOffset, toggleComment, viewOffsetOfLine, viewText } from "./yaml-text.js";

// lineErrors are a refused save's problems as the Config file section lists them: each place of each problem with that problem's own detail, line 0 for a place with none.
const lineErrors = (errors) => errors.flatMap((p) => {
  const detail = p.detail || p.message || "";
  const places = Array.isArray(p.at) && p.at.length ? p.at : [null];
  return places.map((a) => ({ line: (a && a.line) || 0, detail }));
});

// checkPause is how long typing rests before the text is checked, or its new header's schema read, so the server is not asked at every key.
const checkPause = 300;

// fetchSchema is the default schema function: the bundle ({ schema, schemas, ... }) for kind ("<apiVersion>:<kind>") from the app's GET <base>?kind= (contracts' DocumentSchema),
// or undefined when it fails, as on an older app with no such route, so the editor stays plain. An app can wrap it.
export async function fetchSchema(kind, base = "/api/schemas") {
  try {
    const res = await fetch(base + "?kind=" + encodeURIComponent(kind), { credentials: "same-origin", headers: { Accept: "application/json" } });
    const answer = res.ok ? await res.json() : null;
    return (answer && answer.kind === "DocumentSchema" && answer.data) || undefined;
  } catch {
    return undefined;
  }
}

// fetchCheck is the default check function: text's problems ([{ line, detail }]) from the app's POST <base>/check (contracts' DocumentCheck), with ?kind= when kind is given,
// so the server refuses a header that names another; such a refusal rejects with an Error of its detail; anything else that fails is undefined. It changes nothing, so it never asks.
export async function fetchCheck(text, kind, base = "/api/schemas") {
  let answer, res;
  try {
    res = await fetch(base + "/check" + (kind ? "?kind=" + encodeURIComponent(kind) : ""), { method: "POST", credentials: "same-origin", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    answer = await res.json().catch(() => null);
  } catch {
    return undefined;
  }
  if (!res.ok) {
    if (answer && Array.isArray(answer.errors) && answer.errors.length) throw new Error(problemOf(res, answer));
    return undefined;
  }
  const data = answer && answer.kind === "DocumentCheck" && answer.data;
  return data && Array.isArray(data.problems) ? data.problems : undefined;
}

// bundleOf is a schema bundle the Form and suggestions can read, else null, whoever gave it.
const bundleOf = (data) => (data && typeof data.schema === "string" && data.schemas && typeof data.schemas === "object" ? data : null);

// checkedOf is a check's answer as the editor keeps it: { problems } from a list, { refused: its words } from a rejection (a note that never turns Save off, as the browser validates nothing), null for none.
const checkedOf = (asked) => Promise.resolve().then(asked).then(
  (list) => (Array.isArray(list) ? { problems: list.map((p) => ({ line: (p && p.line) || 0, detail: (p && p.detail) || "" })) } : null),
  (err) => ({ refused: (err && err.message) || String(err) }));

// knownOf is the keys the app knows for a place beyond the schema's names, each once as first given, so both views offer the same ones.
const knownOf = (appKeys, path, names) => ((appKeys && appKeys(path)) || []).filter((o, i, all) => o && typeof o.value === "string" && !names.includes(o.value) && all.findIndex((x) => x && x.value === o.value) === i);

// headerOf is the document a text names in its header: "<apiVersion>:<kind>", or the kind alone (the app's default version), or "" for a headerless text.
function headerOf(text) {
  const doc = parseDocument(text);
  if (!isMap(doc.contents)) return "";
  const word = (key) => {
    const v = doc.get(key);
    return typeof v === "string" ? v.trim() : "";
  };
  const kind = word("kind");
  return kind ? (word("apiVersion") ? word("apiVersion") + ":" + kind : kind) : "";
}

const own = (o, k) => !!o && typeof o === "object" && Object.hasOwn(o, k);
const unique = (values) => [...new Map(values.map((v) => [JSON.stringify(v), v])).values()];

// typeIs says whether v is of the JSON schema type t.
const typeIs = (t, v) => ({ object: !!v && typeof v === "object" && !Array.isArray(v), array: Array.isArray(v), string: typeof v === "string", number: typeof v === "number",
  integer: Number.isInteger(v), boolean: typeof v === "boolean", null: v === null })[t] ?? true;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// schemaAt lists every schema of the bundle that speaks about path, following $ref by $id and JSON pointer and taking in allOf, anyOf and oneOf;
// of an if it takes the then or the else that holds for the value at that place (value is the whole document's), so only the fields that apply are shown.
// It only finds what to show (G-STACK-7): whether the text is valid is the server's to say.
function schemaAt(bundle, path, value) {
  const idOf = (ref, base) => {
    try {
      return new URL(ref, base).href;
    } catch {
      return ref;
    }
  };
  // A file may sit under more than one address in the bundle, so a $ref's address is looked up as written first, then as resolved against the schema it is in.
  const resolve = (ref, base) => {
    const cut = ref.indexOf("#");
    const doc = cut < 0 ? ref : ref.slice(0, cut);
    const id = !doc ? base : own(bundle.schemas, doc) ? doc : idOf(doc, base);
    let s = own(bundle.schemas, id) ? bundle.schemas[id] : undefined;
    for (const part of cut < 0 ? [] : ref.slice(cut + 1).split("/").slice(1)) {
      const key = decodeURIComponent(part).replace(/~1/g, "/").replace(/~0/g, "~");
      s = own(s, key) ? s[key] : undefined;
    }
    return s && typeof s === "object" ? { s, base: id } : null;
  };
  // holds is whether v fits s, for the keywords an if is written with; one it does not know holds, and a place not written fits no const, enum or type.
  const holds = (s, base, v) => {
    if (typeof s === "boolean") return s;
    if (!s || typeof s !== "object") return true;
    if (typeof s.$id === "string") base = idOf(s.$id.split("#")[0], base);
    const to = typeof s.$ref === "string" && resolve(s.$ref, base);
    if (to && !holds(to.s, to.base, v)) return false;
    if (own(s, "const") && !same(s.const, v)) return false;
    if (Array.isArray(s.enum) && !s.enum.some((e) => same(e, v))) return false;
    if (s.type && (v === undefined || ![].concat(s.type).some((t) => typeIs(t, v)))) return false;
    // A place not written (or an empty text) is read as an empty map here, so a required key it lacks takes the else, as it will once the section exists.
    const o = v === undefined || v === null ? {} : v;
    if (typeIs("object", o)) {
      if (Array.isArray(s.required) && !s.required.every((k) => Object.hasOwn(o, k))) return false;
      if (s.properties && Object.entries(s.properties).some(([k, sub]) => Object.hasOwn(o, k) && !holds(sub, base, o[k]))) return false;
    }
    if (typeof v === "string" && typeof s.pattern === "string") {
      try {
        if (!new RegExp(s.pattern, "u").test(v)) return false;
      } catch {
        // A pattern this browser cannot read holds, as the server's check still judges the value.
      }
    }
    if (Array.isArray(s.allOf) && !s.allOf.every((b) => holds(b, base, v))) return false;
    if (Array.isArray(s.anyOf) && !s.anyOf.some((b) => holds(b, base, v))) return false;
    if (Array.isArray(s.oneOf) && s.oneOf.filter((b) => holds(b, base, v)).length !== 1) return false;
    return !(own(s, "not") && holds(s.not, base, v));
  };
  const flat = (s, base, out, seen, v) => {
    if (!s || typeof s !== "object" || seen.has(s)) return out;
    seen.add(s);
    if (typeof s.$id === "string") base = idOf(s.$id.split("#")[0], base);
    out.push({ s, base });
    const to = typeof s.$ref === "string" && resolve(s.$ref, base);
    if (to) flat(to.s, to.base, out, seen, v);
    for (const k of ["allOf", "anyOf", "oneOf"]) if (Array.isArray(s[k])) s[k].forEach((b) => flat(b, base, out, seen, v));
    if (own(s, "if")) flat(holds(s.if, base, v) ? s.then : s.else, base, out, seen, v);
    return out;
  };
  const under = ({ s }, key) => {
    if (typeof key === "number") return [(Array.isArray(s.prefixItems) && s.prefixItems[key]) || s.items];
    const hits = own(s.properties, key) ? [s.properties[key]] : [];
    for (const [re, sub] of Object.entries(s.patternProperties || {})) {
      try {
        if (new RegExp(re, "u").test(key)) hits.push(sub);
      } catch {
        // A pattern this browser cannot read matches nothing; the server's check still judges the key.
      }
    }
    return hits.length ? hits : [s.additionalProperties, s.unevaluatedProperties];
  };
  const root = resolve(bundle.schema, undefined);
  let v = value;
  let list = root ? flat(root.s, root.base, [], new Set(), v) : [];
  for (const key of path) {
    const seen = new Set();
    v = v !== null && typeof v === "object" ? v[key] : undefined;
    list = list.flatMap((at) => under(at, key).flatMap((sub) => flat(sub, at.base, [], seen, v)));
  }
  return list;
}

// facts is what the schemas of one place say, merged: its description, types, allowed values, examples and property names, required first.
function facts(list) {
  const text = (k) => list.map(({ s }) => s[k]).find((v) => typeof v === "string") || "";
  const required = new Set(list.flatMap(({ s }) => (Array.isArray(s.required) ? s.required : [])));
  const names = [...new Set(list.flatMap(({ s }) => (s.properties && typeof s.properties === "object" ? Object.keys(s.properties) : [])))];
  return {
    description: text("description") || text("title"),
    types: [...new Set(list.flatMap(({ s }) => [].concat(s.type || [])))],
    values: unique(list.flatMap(({ s }) => [...(Array.isArray(s.enum) ? s.enum : []), ...(own(s, "const") ? [s.const] : [])])),
    examples: unique(list.flatMap(({ s }) => (Array.isArray(s.examples) ? s.examples : []))),
    names: [...names.filter((n) => required.has(n)), ...names.filter((n) => !required.has(n))],
    required,
  };
}

// valueOf is the document's value for choosing an if's branch; a text yaml cannot turn into one (a broken alias) chooses as if empty.
function valueOf(doc) {
  try {
    return doc.toJS();
  } catch {
    return undefined;
  }
}

// readYaml is a text read once for the help that follows the caret and the pointer: its document, its lines and its value.
function readYaml(text) {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  return { lines, doc, value: valueOf(doc) };
}

// yamlHere gives the caret's note and suggestions (put in from `from`); a line still being typed has no node yet, so its place comes from indentation.
// appValues(path) gives the app's values for a place whose schema lists none; appKeys(path) the keys the app knows there, after the schema's.
function yamlHere(text, caret, bundle, appValues, appKeys, read = readYaml(text)) {
  const { lines, doc, value } = read;
  const at = (path) => schemaAt(bundle, path, value);
  const entries = [];
  const walk = (node, path) => {
    if (isMap(node)) {
      node.items.forEach((pair) => {
        if (!isScalar(pair.key) || !pair.key.range) return;
        const key = String(pair.key.value);
        entries.push({ path: [...path, key], at: pair.key.range[0], end: pair.key.range[1], node: pair.key });
        walk(pair.value, [...path, key]);
      });
    } else if (isSeq(node)) {
      node.items.forEach((item, i) => {
        if (item && item.range) entries.push({ path: [...path, i], at: item.range[0], item: true });
        walk(item, [...path, i]);
      });
    }
  };
  walk(doc.contents, []);
  const start = text.lastIndexOf("\n", caret - 1) + 1;
  const stop = text.indexOf("\n", caret) < 0 ? text.length : text.indexOf("\n", caret);
  const before = text.slice(start, caret);
  const typed = before.match(/[^\s:,[\]{}]*$/)[0];
  const word = typed === "-" ? "" : typed;
  const from = caret - word.length;
  const fits = (label) => label.toLowerCase().startsWith(word.toLowerCase());
  const onLine = entries.filter((e) => e.at >= start && e.at <= caret);
  const here = onLine[onLine.length - 1];
  const keysOf = (path) => {
    const node = path.length ? doc.getIn(path, true) : doc.contents;
    return new Set(isMap(node) ? node.items.filter((p) => isScalar(p.key) && p.key.range && (p.key.range[0] < start || p.key.range[0] > stop)).map((p) => String(p.key.value)) : []);
  };
  const keys = (path) => {
    const said = facts(at(path));
    const written = keysOf(path);
    const known = knownOf(appKeys, path, said.names);
    return [...said.names.filter((n) => !written.has(n) && fits(n)).map((n) => {
      const its = facts(at([...path, n]));
      return { label: n, insert: n + ": ", description: its.description, type: its.types.join(" or ") };
    }), ...known.filter((o) => !written.has(o.value) && (fits(o.value) || fits(o.label || ""))).map((o) => ({ label: o.label || o.value, insert: o.value + ": ", description: o.doc || "", swatch: o.swatch, icon: o.icon, type: "" }))];
  };
  const values = (path) => {
    const said = facts(at(path));
    const space = before.endsWith(":") ? " " : "";
    const app = (!said.values.length && appValues && appValues(path)) || [];
    const type = said.types.join(" or ");
    return [...app.filter((o) => fits(o.value) || fits(o.label || "")).map((o) => ({ label: o.label || o.value, insert: space + o.value, description: o.doc || "", swatch: o.swatch, icon: o.icon, type })), ...unique([...said.values, ...said.examples]).filter((v) => v === null || typeof v !== "object").map((v) => stringify(v).trimEnd())
      // A multi-line value is a block scalar, which cannot be put in at the caret on one line.
      .filter((label) => !label.includes("\n") && fits(label)).map((label) => ({ label, insert: space + label, description: "", type }))];
  };
  let path = null;
  let suggestions = [];
  if (here && !here.item && text.slice(here.end, caret).includes(":")) {
    path = here.path;
    suggestions = values(path);
  } else if (here && here.item) {
    path = here.path;
    suggestions = [...values(path), ...keys(path)];
  } else if (!text.slice(start, stop).includes(":")) {
    const indent = before.match(/^\s*/)[0].length;
    const col = (e) => lines.linePos(e.at).col - 1 - (e.item ? 1 : 0);
    const parent = entries.filter((e) => e.at < start && col(e) < indent).pop();
    suggestions = keys(parent ? parent.path : []);
  } else if (here) {
    path = here.path;
  }
  const said = path && facts(at(path));
  const note = said && (said.description || said.types.length || said.values.length) ? { path: path.join("."), types: said.types, description: said.description, values: said.values.map((v) => stringify(v).trimEnd()) } : null;
  return { note, suggestions, from, word };
}

// yamlKeyAt is what a pointer resting on a key (or the caret in or just after one, with reach 1) shows: the key, its types, the schema's description and its first example; null off a key or where the schema says nothing.
function yamlKeyAt(text, offset, bundle, reach = 0, read = readYaml(text)) {
  const { doc, value } = read;
  let found = null;
  const walk = (node, path) => {
    if (isMap(node)) {
      node.items.forEach((pair) => {
        if (!isScalar(pair.key) || !pair.key.range) return;
        const at = [...path, String(pair.key.value)];
        if (offset >= pair.key.range[0] && offset < pair.key.range[1] + reach) found = at;
        walk(pair.value, at);
      });
    } else if (isSeq(node)) node.items.forEach((item, i) => walk(item, [...path, i]));
  };
  walk(doc.contents, []);
  if (!found) return null;
  const said = facts(schemaAt(bundle, found, value));
  if (!said.description && !said.types.length) return null;
  return { key: String(found[found.length - 1]), types: said.types, description: said.description, example: said.examples.length ? stringify(said.examples[0]).trimEnd() : "" };
}

// popRoom is how many lines an error popup needs under its line to stand there; with fewer, and more room over it, it stands over.
const popRoom = 3;
// A line's letters take cells of the text's mono font: a tab reaches the next stop of tabCells (the text's tab-size), a wide letter (CJK, emoji) takes two.
const tabCells = 2;
const wideLetter = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u;
const cellsOf = (c, n) => (c === "\t" ? tabCells - (n % tabCells) : wideLetter.test(c) ? 2 : 1);
// cellsTo is how many cells a line's first col letters take; colAt is the letter at a cell, -1 past the line's end.
function cellsTo(line, col) {
  let n = 0;
  for (const c of line.slice(0, col)) n += cellsOf(c, n);
  return n;
}
function colAt(line, cells) {
  let n = 0;
  let i = 0;
  for (const c of line) {
    const w = cellsOf(c, n);
    if (cells < n + w) return i;
    n += w;
    i += c.length;
  }
  return -1;
}

// YamlLine is one coloured line, drawn again only when its letters, their colours, its error or its fold change.
const YamlLine = memo(function YamlLine({ first, tokens, bad, fold }) {
  const under = bad ? badOf(tokens) : null;
  return h(Fragment, null, first ? null : "\n",
    tokens.map((t, j) => (t.kind === "plain" ? t.text : h("span", { key: j, className: "ui-yh-" + t.kind + (under && under.has(j) ? " ui-yh-bad" : "") }, t.text))),
    fold ? h("span", { className: "ui-yh-fold" }, fold) : null);
}, (a, b) => a.sign === b.sign && a.first === b.first && a.bad === b.bad && a.fold === b.fold);

// badOf is which of a line's tokens an error underlines: its value, else its key, else what the line holds; never its spaces, punctuation or comment.
function badOf(tokens) {
  const colon = tokens.findIndex((t) => t.kind === "punct" && t.text === ":");
  const words = (from, to, kinds) => tokens.map((t, i) => (i >= from && i < to && kinds.includes(t.kind) ? i : -1)).filter((i) => i >= 0);
  const value = colon < 0 ? [] : words(colon + 1, tokens.length, ["string", "number", "literal", "text", "keyword", "kind"]);
  if (value.length) return new Set(value);
  return new Set(colon < 0 ? words(0, tokens.length, ["key", "string", "number", "literal", "text", "keyword", "kind"]) : words(0, colon, ["key", "keyword", "kind"]));
}

// changesOf counts the lines changed between two texts: of the larger side, those not in the longest common run of lines, so an edited line is one change.
function changesOf(was, now) {
  const a = was.split("\n");
  const b = now.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  // A long middle is counted by its larger side, as the common run of it would cost too much to find.
  if (x.length * y.length > 250000) return Math.max(x.length, y.length);
  let row = new Array(y.length + 1).fill(0);
  for (const line of x) {
    const next = [0];
    for (let j = 0; j < y.length; j++) next.push(line === y[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]));
    row = next;
  }
  return Math.max(x.length, y.length) - row[y.length];
}

// hexColour is the one colour spelling a colour picker can show and write.
const hexColour = /^#[0-9a-f]{6}$/i;
// isColour is a colour place: format "color", or a pattern that takes "#a0b1c2" but neither "#zzzzzz" nor "a0b1c2", as schemas write hex colours.
function isColour(list) {
  return list.some(({ s }) => {
    if (s.format === "color") return true;
    if (typeof s.pattern !== "string") return false;
    try {
      const re = new RegExp(s.pattern, "u");
      return re.test("#a0b1c2") && !re.test("#zzzzzz") && !re.test("a0b1c2");
    } catch {
      // A pattern this browser cannot read makes no colour field; the text field still writes the value.
      return false;
    }
  });
}

// kindOf is how the form draws a place: from what its schemas say, else from what the text holds there.
function kindOf(list, said, node) {
  const has = (t) => said.types.includes(t);
  if (said.values.length) return "choice";
  if (has("object") || said.names.length || (!said.types.length && isMap(node))) return "section";
  if (has("array") || (!said.types.length && isSeq(node))) return "list";
  if (has("boolean")) return "switch";
  return isColour(list) ? "colour" : "text";
}

// blank is a new list item's first value, so the item draws as its kind at once.
function blank(list) {
  const said = facts(list);
  return { section: {}, list: [], switch: false, choice: said.values[0], colour: "", text: "" }[kindOf(list, said, null)];
}

// asTyped writes a number the field put in as the user typed it ("1e3", "1.50"); yaml would write it as its own, and it is never used to read.
const asTyped = { identify: (v) => typeof v === "number", default: true, tag: "tag:yaml.org,2002:float", format: "AS-TYPED", test: /(?!)/, resolve: Number, stringify: ({ source }) => source };

// typed is a text field's value: undefined for an emptied number field, which is then not set; where the schema takes a number, a YAML number as a Scalar that keeps
// the text typed, else a number where the text reads as one; else the text. The server's check judges it.
function typed(said, t) {
  if (!said.types.some((x) => x === "integer" || x === "number")) return t;
  const n = t.trim();
  if (n === "") return undefined;
  const read = parseDocument(n).contents;
  if (isScalar(read) && Number.isFinite(read.value) && (said.types.includes("number") || Number.isInteger(read.value))) return read;
  // "1." is still being typed, so only a text that ends in a digit is a number.
  return Number.isFinite(Number(n)) && /\d$/.test(n) ? Number(n) : t;
}

// unset is a place with nothing written ("confirm:" with no value), the only one the form fills; any other value of the wrong shape stays as written.
const unset = (node) => !node || (isScalar(node) && node.value === null);

// room makes every unset parent of path a block mapping, or a block list for a number key, keeping its comment, so a field can be written there;
// and yaml keeps the flow style of an empty {} or [] (a new list item is written so), which would write its first field as "- { name: x }".
function room(d, path) {
  path.slice(0, -1).forEach((_, i) => {
    const at = path.slice(0, i + 1);
    const was = d.getIn(at, true);
    if (unset(was)) {
      const made = d.createNode(typeof path[i + 1] === "number" ? [] : {});
      made.commentBefore = [was?.commentBefore, was?.comment].filter(Boolean).join("\n") || undefined;
      d.setIn(at, made);
    }
    const node = d.getIn(at, true);
    if (!node.items.length) node.flow = false;
  });
}

// isMapOf is a section that takes keys the app names (patternProperties, or additionalProperties as a schema), so the form asks the key to add.
const isMapOf = (list) => list.some(({ s }) => (s.patternProperties && typeof s.patternProperties === "object") || (s.additionalProperties && typeof s.additionalProperties === "object"));
// segMost is the most values a choice shows side by side as a segmented control; more go in a select.
const segMost = 5;
// swatchOf draws a suggestion's colour.
const swatchOf = (colour) => h("i", { className: "ui-form-swatch", "aria-hidden": "true", style: { background: colour } });
// addOf is what a "+ add" says: the item named from its schema's title, else from the key in the singular when that is clear ("styles" a style), else nothing.
function addOf(title, key) {
  const one = typeof title === "string" && title ? title.toLowerCase() : typeof key === "string" && /[^su]s$/.test(key) && !/[^aeiou]is$/.test(key) ? (/ies$/.test(key) ? key.slice(0, -3) + "y" : /(x|ch|sh|ss)es$/.test(key) ? key.slice(0, -2) : key.slice(0, -1)) : "";
  return one ? "+ add " + (/^[aeiou]/.test(one) ? "an " : "a ") + one : "+ add";
}
// glyphOf draws a value's icon, a short glyph the app gives.
const glyphOf = (icon) => h("span", { className: "ui-form-glyph", "aria-hidden": "true" }, icon);
// longTypes are the contentMediaType values of a text the Form writes in a text area of many lines.
const longTypes = ["text/markdown", "text/plain-multiline"];
// nameKeys are the fields that name a list item, first found first: its row shows it as the label.
const nameKeys = ["id", "name", "key", "title"];
// shortOf is a value told short for a list item's row: a text as written, a map as its "key: value" pairs, a list as its count.
const shortOf = (v) => (Array.isArray(v) ? v.length + (v.length === 1 ? " item" : " items") : v && typeof v === "object" ? Object.entries(v).map(([k, x]) => k + ": " + (x && typeof x === "object" ? "\u2026" : String(x))).join(", ") : String(v));
// itemOf is a list item's row: its name (the first named field, else fallback), the first other field in grey, the rest at the right.
function itemOf(v, fallback) {
  const o = v && typeof v === "object" && !Array.isArray(v) ? v : {};
  const by = nameKeys.find((k) => typeof o[k] === "string" || typeof o[k] === "number");
  const rest = Object.entries(o).filter(([k]) => k !== by).map(([k, x]) => k + " " + shortOf(x));
  if (!(v && typeof v === "object")) rest.push(v === null || v === undefined ? "" : shortOf(v));
  return { name: by ? String(o[by]) : fallback, small: rest.length > 1 ? rest[0] : "", sum: (rest.length > 1 ? rest.slice(1) : rest).filter(Boolean).join(" \u00b7 ") };
}

// Combo is a text field with the app's values in a list under it, each with its swatch and doc: typing narrows the list, the arrows choose, Enter puts the chosen in and Escape closes it.
function Combo({ id, value, options, described, onValue, readOnly, ...rest }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [active, setActive] = useState(0);
  const typed = value.toLowerCase();
  const list = all ? options : options.filter((o) => (o.value + " " + (o.label || "")).toLowerCase().includes(typed));
  const showing = open && list.length > 0;
  const chosen = Math.min(active, list.length - 1);
  const swatch = options.find((o) => o.value === value && o.swatch);
  const icon = options.find((o) => o.value === value && o.icon);
  const take = (o) => {
    onValue(o.value);
    setOpen(false);
  };
  const keys = (e) => {
    // A read-only field offers no values to put in.
    if (readOnly) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!showing) return (setOpen(true), setAll(true), setActive(0));
      return setActive((chosen + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length);
    }
    // Enter with the list closed is not the editor's Save.
    if (!showing) return void (e.key === "Enter" && e.preventDefault());
    if (e.key === "Enter") {
      e.preventDefault();
      take(list[chosen]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };
  return h("div", { className: "ui-input ui-combo", ...rest }, swatch ? swatchOf(swatch.swatch) : null, icon ? glyphOf(icon.icon) : null,
    h("input", { id, type: "text", value, role: "combobox", "aria-expanded": String(showing), "aria-controls": showing ? id + "-values" : undefined, "aria-autocomplete": "list", "aria-activedescendant": showing ? id + "-value-" + chosen : undefined,
      "aria-describedby": described, readOnly: readOnly || undefined, spellCheck: false, autoComplete: "off", onKeyDown: keys, onBlur: () => setOpen(false),
      onChange: (e) => { onValue(e.target.value); setOpen(true); setAll(false); setActive(0); } }),
    readOnly ? null : h("button", { className: "ui-combo-open", type: "button", tabIndex: -1, "aria-label": "Show the values", onMouseDown: (e) => e.preventDefault(), onClick: () => { setOpen(!showing); setAll(true); setActive(0); } }, "\u25be"),
    showing ? h("ul", { className: "ui-combo-list", id: id + "-values", role: "listbox", "aria-label": "Values" }, list.map((o, i) => h("li", { key: i, id: id + "-value-" + i, role: "option", "aria-selected": String(i === chosen),
      onMouseDown: (e) => e.preventDefault(), onClick: () => take(o) }, o.swatch ? swatchOf(o.swatch) : null, o.icon ? glyphOf(o.icon) : null, h("code", null, o.value), o.label && o.label !== o.value ? h("span", null, o.label) : null,
    o.doc ? h("span", { className: "ui-combo-doc" }, o.doc) : null))) : null);
}

// DocumentForm draws the text as fields from its schema, each section a card headed by its title with its YAML key at the right; every change goes into the text through yaml's Document, so comments and order stay.
// values(path) gives the app's suggestions for a place whose schema lists no values; keys(path) the keys the app knows there, icons(path) a section's header glyph, summary(path, value) a list item's row.
// A document of apiVersion, kind and spec (an envelope) shows spec's sections at the top, its fixed apiVersion and kind in the top line and metadata after them.
// A section is short: only its written and required fields are rows, and one "+ add a field" offers the rest. A locked form changes nothing: its fields are read only and it offers no add, remove or clear.
function DocumentForm({ id, name, text, bundle, values, keys: appKeys, icons, summary, onText, locked }) {
  const [naming, setNaming] = useState({ at: "", key: "" });
  // offering is the section whose "+ add a field" list is open; editing the text field being typed in, which stays a row while emptied so it is not lost mid-word.
  const [offering, setOffering] = useState("");
  const [editing, setEditing] = useState("");
  // wasLong is whether the field being typed in was a text area when it took the focus, so it stays one until the focus leaves it.
  const wasLong = useRef(false);
  // opened is the item open in each list of sections, by the list's path: one at a time, with the list's length then, so an edit that adds or drops items closes it.
  const [opened, setOpened] = useState({});
  // fresh is the row an add opened, given the focus once it is drawn.
  const fresh = useRef("");
  const box = useRef(null);
  // An open "+ add a field" list closes on a press outside it.
  useEffect(() => {
    if (!offering || !box.current) return undefined;
    const page = box.current.ownerDocument;
    const away = (e) => { if (!(e.target.closest && e.target.closest(".ui-form-more"))) setOffering(""); };
    page.addEventListener("mousedown", away);
    return () => page.removeEventListener("mousedown", away);
  }, [offering]);
  useEffect(() => {
    if (!fresh.current || !box.current) return;
    const row = box.current.ownerDocument.getElementById(fresh.current);
    fresh.current = "";
    if (row) row.focus();
  });
  const doc = parseDocument(text);
  const value = valueOf(doc);
  const at = (path) => schemaAt(bundle, path, value);
  const envelope = ["apiVersion", "kind", "spec"].every((k) => facts(at([])).names.includes(k));
  const topPath = envelope ? ["spec"] : [];
  const change = (write) => {
    if (locked) return;
    const next = parseDocument(text, { customTags: [asTyped] });
    write(next);
    onText(String(next));
  };
  const put = (path, value) => change((d) => {
    room(d, path);
    // A Scalar is a value as typed, written from its source: a YAML number, or an emptied list item.
    const [v, source] = isScalar(value) ? [value.value, value.source] : [value];
    let node = d.getIn(path, true);
    if (!isScalar(node)) d.setIn(path, (node = d.createNode(v)));
    // An empty text can only be written quoted, a style its first letters should not keep.
    if (node.value === "") node.type = undefined;
    // A text of many lines reads best as a block; a block stays one whatever is typed.
    if (typeof v === "string" && v.includes("\n") && !/^BLOCK/.test(node.type || "")) node.type = "BLOCK_LITERAL";
    node.value = v;
    if (source !== undefined) Object.assign(node, { source, format: asTyped.format });
  });
  const remove = (path) => change((d) => d.deleteIn(path));
  const add = (path, item) => change((d) => {
    room(d, [...path, 0]);
    d.getIn(path, true).items.push(d.createNode(item));
  });
  const addKey = (path, key) => change((d) => {
    room(d, [...path, key]);
    d.setIn([...path, key], d.createNode(blank(at([...path, key]))));
  });
  // addField writes a field added from "+ add a field" with a value its schema takes: its default, else its first value or the app's first suggestion, else a number's minimum or 0, else as a new item's first value.
  const addField = (path, key) => {
    const its = at([...path, key]);
    const said = facts(its);
    const kind = kindOf(its, said, null);
    const given = its.map(({ s }) => s).find((s) => own(s, "default"));
    const app = kind === "text" || kind === "colour" ? ((values && values([...path, key])) || [])[0] : undefined;
    const number = kind === "text" && said.types.length > 0 && said.types.every((t) => t === "integer" || t === "number");
    const least = its.map(({ s }) => s.minimum).find((n) => typeof n === "number");
    const first = given ? given.default : app ? app.value : number ? (least === undefined ? 0 : least) : blank(its);
    change((d) => {
      room(d, [...path, key]);
      d.setIn([...path, key], d.createNode(first));
    });
  };
  // titleOf is the title the schemas give a place, if any.
  const titleOf = (list) => list.map(({ s }) => s.title).find((v) => typeof v === "string");
  // keyOf is the YAML key shown beside a title, small and mono; a list item has none, and a title that is the key is not said twice.
  // A map's or list's key says how many it holds ("rules · 30"), the count alone when the key is the title.
  const keyOf = (path, numbered, count, title) => {
    if (numbered || !path.length) return null;
    const key = String(path[path.length - 1]);
    const other = key !== title;
    if (!other && count === undefined) return null;
    return h("code", { className: "ui-form-key" }, other ? key : null, count === undefined ? null : (other ? " · " : "") + count);
  };
  // help is a description in a popup on its label, so only errors show under the controls; described names it.
  const help = (fid, text) => (text ? { hint: null, more: h("span", { className: "ui-form-help", id: fid + "-help", role: "tooltip" }, text), described: fid + "-help" } : { hint: null, more: null, described: undefined });
  // tile is the app's glyph for a section's header, if it gives one.
  const tile = (path) => {
    const glyph = icons && icons(path);
    return glyph ? h("span", { className: "ui-form-tile", "aria-hidden": "true" }, glyph) : null;
  };
  // card is a section's card: the header (its glyph, title, the YAML key at the right), its help, then its rows; a head with help takes the focus, so the keyboard reaches the help too.
  const card = (fid, path, title, key, said, ...rows) => h("fieldset", { key: fid, className: "ui-card ui-form-sec", id: fid, "aria-describedby": said.described },
    h("legend", { className: "ui-form-head", tabIndex: said.more ? 0 : undefined }, tile(path), title), key, said.hint, said.more, ...rows);
  // The top's card is a group, not a fieldset, as it holds the document rather than one of its sections.
  const top = (fid, title, said, ...rows) => h("div", { key: fid, className: "ui-card ui-form-sec", id: fid, role: "group", "aria-labelledby": fid + "-head", "aria-describedby": said.described },
    h("div", { className: "ui-form-head", id: fid + "-head", tabIndex: said.more ? 0 : undefined }, title), said.hint, said.more, ...rows);
  // place draws the field at path; a numbered label (a list item's) wins over the schema's title, so items differ, and so does a map entry's key, its schema's title then said beside it ("a style").
  const place = (path, label, numbered, entry) => {
    const list = at(path);
    const said = facts(list);
    const node = path.length ? doc.getIn(path, true) : doc.contents;
    const kind = kindOf(list, said, node);
    const fid = id + "-at-" + path.join("-").replace(/[^\w-]/g, "_");
    const title = (!numbered && !entry && titleOf(list)) || label;
    const kind$ = entry && titleOf(list) ? (/^[aeiou]/i.test(titleOf(list)) ? "an " : "a ") + titleOf(list).toLowerCase() : "";
    // facts falls back to the title for a description, which is no hint under the label that says it.
    const about = help(fid, said.description && ![title, titleOf(list)].includes(said.description) ? said.description : "");
    const { hint, more, described } = about;
    // A number shows as written, so "1e3" or "1.50" stays in the field as typed.
    const value = isScalar(node) && node.value !== null && node.value !== undefined ? String(typeof node.value === "number" && node.source ? node.source : node.value) : "";
    // A written key its parent does not require is removed only by its row's Remove; a list item, a choice (its Clear) and a section are not.
    const parentSaid = path.length ? facts(at(path.slice(0, -1))) : null;
    const removable = parentSaid && typeof path[path.length - 1] === "string" && !parentSaid.required.has(path[path.length - 1]) && node !== undefined && ["text", "colour", "switch"].includes(kind);
    const removeOf = () => (removable && !locked ? h("button", { type: "button", className: "ui-form-remove", title: "Remove", "aria-label": "Remove " + title, onClick: () => remove(path) }, "\u2715") : null);
    const field = (...control) => h("div", { key: fid, className: "ui-field ui-form-row" }, h("label", { htmlFor: fid, id: fid + "-label" }, title), keyOf(path, numbered, undefined, title), ...control, removeOf(), hint, more);
    // A section or list written as another shape is not the form's to overwrite, so it is shown with no fields, as a choice shows a value it does not know.
    const asWritten = (fits) => (unset(node) || fits(node) ? null : h("span", { className: "ui-hint" }, "As written in YAML; edit it there."));
    if (kind === "section") {
      const kept = asWritten(isMap);
      const written = isMap(node) ? node.items.filter((p) => isScalar(p.key)).map((p) => String(p.key.value)) : [];
      // The app's keys come after the schema's, each once.
      const known = knownOf(appKeys, path, said.names);
      const keys = [...said.names, ...written.filter((k) => !said.names.includes(k) && (at([...path, k]).length || known.some((o) => o.value === k)))];
      if (!path.length && envelope) {
        // An envelope's apiVersion and kind are fixed, so the head shows them, never a field; spec's sections come first and metadata after them.
        const others = keys.filter((k) => !["apiVersion", "kind", "spec", "metadata"].includes(k)).map((k) => place([k], k));
        return [...[].concat(place(["spec"], "spec")), keys.includes("metadata") ? place(["metadata"], "metadata") : null, ...others];
      }
      // A field not written is a row only when required, or while it is typed in.
      const shows = (k) => written.includes(k) || said.required.has(k) || editing === JSON.stringify([...path, k]);
      const fields = kept || keys.filter(shows).map((k) => place([...path, k], k, false, isMapOf(list) && !said.names.includes(k)));
      const where = JSON.stringify(path);
      const asking = naming.at === where;
      const named = naming.key.trim();
      const adding = kept || locked || !isMapOf(list) ? null : asking
        ? h("div", { className: "ui-form-adding" }, h("div", { className: "ui-input" }, h("input", { type: "text", value: naming.key, "aria-label": "Key to add to " + title, autoFocus: true, spellCheck: false, autoComplete: "off",
          onChange: (e) => setNaming({ at: where, key: e.target.value }),
          // Enter in the key adds it, as a form would; the editor's own form must not take it for Save.
          // Escape puts the key away, as Cancel does.
          onKeyDown: (e) => {
            if (e.key === "Escape") return (e.preventDefault(), e.stopPropagation(), setNaming({ at: "", key: "" }));
            if (e.key === "Enter") { e.preventDefault(); if (named && !written.includes(named)) { addKey(path, named); setNaming({ at: "", key: "" }); } }
          } })),
        h(Button, { label: "Add", size: "sm", disabled: !named || written.includes(named), onClick: () => { addKey(path, named); setNaming({ at: "", key: "" }); } }),
        h(Button, { label: "Cancel", variant: "quiet", size: "sm", onClick: () => setNaming({ at: "", key: "" }) }))
        : h("div", { className: "ui-form-add" }, h(Button, { label: addOf(list.map(({ s }) => s.additionalProperties && s.additionalProperties.title).find((v) => typeof v === "string"), path[path.length - 1]), variant: "quiet", size: "sm",
          "aria-label": "Add a key to " + title, onClick: () => setNaming({ at: where, key: "" }) }));
      // The schema's fields and the keys the app knows that are not rows are one press away, each with its help, under one "+ add a field".
      const unwritten = [...keys.filter((k) => !shows(k)), ...known.map((o) => o.value).filter((k) => !keys.includes(k))].map((k) => {
        const its = at([...path, k]);
        const app = known.find((o) => o.value === k);
        const doc = (app && app.doc) || facts(its).description;
        return { key: k, title: titleOf(its), doc: doc && doc !== titleOf(its) ? doc : "" };
      });
      const listId = fid + "-more";
      // The top's card is headed by the document's name, so its add is named by it too.
      const named$ = same(path, topPath) ? (envelope ? name : titleOf(list) || name) : title || name;
      const open$ = offering === where;
      // Escape anywhere in it and the focus leaving it close the list.
      const more$ = kept || locked || !unwritten.length ? [] : [h("div", { key: "more", className: "ui-form-add ui-form-more",
        onKeyDown: (e) => { if (open$ && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOffering(""); } },
        onBlur: (e) => { if (open$ && !e.currentTarget.contains(e.relatedTarget)) setOffering(""); } },
        h(Button, { label: "+ add a field", variant: "quiet", size: "sm", "aria-label": "Add a field to " + named$, "aria-expanded": String(open$), "aria-controls": open$ ? listId : undefined, onClick: () => setOffering(open$ ? "" : where) }),
        open$ ? h("ul", { className: "ui-form-offer", id: listId }, unwritten.map((o) => {
          const oid = listId + "-" + o.key.replace(/[^\w-]/g, "_");
          // A press on an offer keeps the focus where it is, so the list is not closed under the press.
          return h("li", { key: o.key }, h("button", { type: "button", title: o.doc || undefined, "aria-label": "Add " + o.key + " to " + named$, "aria-describedby": o.doc ? oid + "-help" : undefined,
            onMouseDown: (e) => e.preventDefault(), onClick: () => { addField(path, o.key); setOffering(""); fresh.current = id + "-at-" + [...path, o.key].join("-").replace(/[^\w-]/g, "_"); } },
          h("code", null, o.key), o.title && o.title !== o.key ? h("span", null, o.title) : null, o.doc ? h("small", { id: oid + "-help" }, o.doc) : null));
        })) : null)];
      if (same(path, topPath)) {
        // The top's own fields are one card under the document's title, before its sections.
        const loose = [...(Array.isArray(fields) ? fields.filter((f) => f.type !== "fieldset") : []), ...more$];
        const cards = Array.isArray(fields) ? fields.filter((f) => f.type === "fieldset") : [fields];
        return [loose.length || adding ? top(fid, named$, about, ...loose, adding) : null, ...cards];
      }
      return card(fid, path, title, kind$ ? h("code", { className: "ui-form-key" }, kind$) : keyOf(path, numbered, isMapOf(list) && !kept ? written.length : undefined, title), about, fields, ...more$, adding);
    }
    if (kind === "list") {
      const kept = asWritten(isSeq);
      const items = isSeq(node) ? node.items : [];
      const next = at([...path, items.length]);
      const named = (i) => (titleOf(at([...path, i])) || "Item") + " " + (i + 1);
      // A list of sections is one row per item, its name, the first other field in grey and the rest at the right; a press opens its fields under it.
      const rowed = !kept && (items.length ? items.every((n) => isMap(n) || unset(n)) : kindOf(next, facts(next), null) === "section");
      const where = JSON.stringify(path);
      const open = opened[where] && opened[where].n === items.length ? opened[where].i : -1;
      const shown = rowed ? items.map((_, i) => {
        const item = items[i] && typeof items[i].toJSON === "function" ? items[i].toJSON() : null;
        // The app may word the row itself: its label as the name, its detail in grey under it and its value as the chip at the right; an answer with none of them is the generic row.
        const said$ = summary && summary([...path, i], item);
        const worded = said$ && ["label", "detail", "value"].some((k) => said$[k] !== undefined) ? said$ : null;
        const plain = itemOf(item, named(i));
        const row = worded ? { name: worded.label || plain.name, small: worded.detail || "", sum: worded.value === undefined ? "" : worded.value } : plain;
        const iid = fid + "-" + i;
        const on = open === i;
        return h("div", { key: i, className: "ui-form-item" },
          h("button", { type: "button", className: "ui-form-item-row", id: iid + "-row", "aria-label": [row.name, row.small, typeof row.sum === "string" ? row.sum : ""].filter(Boolean).join(", "), "aria-expanded": String(on), "aria-controls": on ? id + "-at-" + [...path, i].join("-").replace(/[^\w-]/g, "_") : undefined,
            onClick: () => setOpened({ ...opened, [where]: { i: on ? -1 : i, n: items.length } }) },
          h("span", { className: "ui-form-item-name" }, row.name, row.small ? h("small", null, row.small) : null),
          row.sum ? h("span", { className: "ui-form-item-sum" }, row.sum) : null, h("span", { className: "ui-form-item-arrow", "aria-hidden": "true" }, on ? "▾" : "▸")),
          on ? place([...path, i], named(i), true) : null);
      }) : kept || items.map((_, i) => place([...path, i], named(i), true));
      return card(fid, path, title, keyOf(path, numbered, kept ? undefined : items.length, title), about, shown,
        kept || locked ? null : h("div", { className: "ui-form-add" }, h(Button, { label: addOf(titleOf(next), path[path.length - 1]), variant: "quiet", size: "sm", "aria-label": "Add to " + title,
          onClick: () => { add(path, blank(next)); if (rowed) { setOpened({ ...opened, [where]: { i: items.length, n: items.length + 1 } }); fresh.current = fid + "-" + items.length + "-row"; } } })));
    }
    if (kind === "switch") {
      const on = isScalar(node) && node.value === true;
      return field(h("button", { className: "ui-license-switch", type: "button", role: "switch", id: fid, "aria-checked": String(on), "aria-describedby": described, disabled: locked || undefined, onClick: () => put(path, !on) }));
    }
    if (kind === "choice") {
      const chosen = isScalar(node) ? said.values.findIndex((v) => v === node.value) : -1;
      const other = !unset(node) && chosen < 0;
      // A const is the one value the place may hold, so it has nothing to clear.
      const constant = said.values.length === 1 && list.some(({ s }) => own(s, "const"));
      if (said.values.length <= segMost) {
        // A few values side by side, a radio group: one tab stop (the chosen value, else the first), the arrows move and choose, and Clear unsets.
        // A value the schema does not list shows as written.
        const roam = (e) => {
          const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (!step) return;
          e.preventDefault();
          const all = [...e.currentTarget.querySelectorAll("[role=radio]:not([disabled])")];
          const next = all[(all.indexOf(e.target) + step + all.length) % all.length];
          next.focus();
          next.click();
        };
        return field(h("div", { className: "ui-form-choice" }, h("div", { className: "ui-form-segs", role: "radiogroup", id: fid, "aria-labelledby": fid + "-label", "aria-describedby": described, onKeyDown: roam },
          other ? h("button", { type: "button", role: "radio", "aria-checked": "true", disabled: true, title: "Not one of the schema's values" }, isScalar(node) ? value : "as written in YAML") : null,
          said.values.map((v, i) => {
            const shown = stringify(v).trimEnd();
            return h("button", { key: i, type: "button", role: "radio", "aria-checked": String(i === chosen), tabIndex: i === Math.max(chosen, 0) ? 0 : -1, "data-value": shown, disabled: locked || undefined,
              onClick: () => (i === chosen ? undefined : put(path, v)) }, shown);
          })),
        !unset(node) && !constant && !locked ? h(Button, { label: "Clear", variant: "quiet", size: "sm", "aria-label": "Clear " + title, onClick: () => remove(path) }) : null));
      }
      return field(h("select", { className: "ui-select", id: fid, "aria-describedby": described, disabled: locked || undefined, value: other ? "other" : chosen < 0 ? "" : String(chosen),
        onChange: (e) => (e.target.value === "" ? remove(path) : put(path, said.values[Number(e.target.value)])) },
      h("option", { value: "" }, "Not set"),
      // A value the schema does not list stays shown as written; the server's check says what is wrong with it.
      other ? h("option", { value: "other", disabled: true }, isScalar(node) ? value : "as written in YAML") : null,
      said.values.map((v, i) => h("option", { key: i, value: String(i) }, stringify(v).trimEnd()))));
    }
    // The app's values for a place the schema lists none for are offered in the field, a colour's with its swatch.
    const offered = (values && values(path)) || [];
    // An emptied text is written "", and an emptied number "key:" with nothing after it, so the key keeps its place and comment; only Remove takes the key away.
    const write = (text) => {
      const v = typed(said, text);
      return put(path, v !== undefined ? v : Object.assign(new Scalar(null), { source: "" }));
    };
    // A text the schema calls long (markdown, or plain text of many lines), or one that already has a new line, is a text area that grows with it; it is told when the field takes the focus, so it never turns into a line under the caret.
    const here$ = JSON.stringify(path);
    const longNow = kind === "text" && !offered.length && (value.includes("\n") || list.some(({ s }) => longTypes.includes(s.contentMediaType) || s.format === "markdown"));
    const long = editing === here$ ? wasLong.current : longNow;
    const typing = { onFocus: () => { if (editing !== here$) wasLong.current = longNow; setEditing(here$); }, onBlur: () => setEditing("") };
    const input = long ? h("div", { className: "ui-input ui-form-long", ...typing }, h("textarea", { id: fid, value, rows: Math.max(3, value.split("\n").length), "aria-describedby": described, readOnly: locked || undefined, spellCheck: false, autoComplete: "off", onChange: (e) => write(e.target.value) }))
      : offered.length ? h(Combo, { id: fid, value, options: offered, described, readOnly: locked, onValue: write, ...typing })
      : h("div", { className: "ui-input", ...typing }, h("input", { id: fid, type: "text", value, "aria-describedby": described, readOnly: locked || undefined, spellCheck: false, autoComplete: "off", onChange: (e) => write(e.target.value) }));
    if (kind === "colour") {
      const short = /^#[0-9a-f]{3}$/i.test(value) ? "#" + [...value.slice(1)].map((c) => c + c).join("") : value;
      // A picker always holds a colour, so one it cannot show (none set) is drawn empty rather than as black.
      const shown = hexColour.test(short);
      return field(h("div", { className: "ui-check" }, h("input", { type: "color", className: "ui-config-colour", "data-empty": shown ? undefined : "", disabled: locked || undefined, value: shown ? short : "#000000", "aria-label": title + " colour", onChange: (e) => put(path, e.target.value) }), input));
    }
    return field(input);
  };
  return h("div", { ref: box, className: "ui-section", id: id + "-form", role: "group", "aria-label": name + " as a form" }, place([], ""));
}

// fixedOf is an envelope's kind and apiVersion for the head, as written, else the one value its schema allows; none for another document.
function fixedOf(bundle, text) {
  const doc = parseDocument(text);
  const value = valueOf(doc);
  if (!["apiVersion", "kind", "spec"].every((k) => facts(schemaAt(bundle, [], value)).names.includes(k))) return null;
  const word = (k) => {
    const node = doc.get(k, true);
    if (isScalar(node) && node.value !== null) return String(node.value);
    const one = facts(schemaAt(bundle, [k], value)).values;
    return one.length === 1 ? String(one[0]) : "";
  };
  return h("span", { className: "ui-form-fixed" }, ["kind", "apiVersion"].map((k) => (word(k) ? h("code", { key: k, title: k }, word(k)) : null)));
}

// YamlEditor edits one YAML document in a text area with line numbers; the app gives its text and writes it (onSave), the editor never writes on its own.
// It makes no calls itself: schema(kind) gives the schema for kind when the app gives it, else for the text's header (apiVersion and kind), again when the header changes, and check(text, kind) the text's problems
// after a pause in typing (a rejection, such as a header that names another kind, is shown as a note): problems mark their lines and keep Save off. Without them it uses fetchSchema and fetchCheck at schemas;
// the functions win when both are given. With no schema (undefined, an older app) it is a plain editor; a failed or refused check never blocks. Save and Reload are off without onSave and onReload.
// onSave(text, replaces) gets the text and the text it replaces, and answers { text } (saved, as it is now), { errors } (a 400's problems, drawn at their at[].line), { changed } (a 409's detail,
// with Save again and Reload) or { problem }; onReload() answers { text } or { problem }, asked first when the text was edited. The schema also draws a Form view, unless form is false.
// source is the app's own data: values(path) the values for a place whose schema lists none (the loose values prop is the older form; source.values wins),
// keys(path) adds the keys the app knows for a place to the schema's, icons(path) gives a Form section's header glyph, and actions are the app's own controls at the right of the head.
// note, top, after and children are the app's own lines: under the head, first in the form, after the buttons, and after the form; saveOff names the line that says why Save is off.
// errors and changed are ConfigEditor's: a refused save drawn as the Go partial's cases do.
// readOnly shows the text without letting it change: the text area and the Form take no edits, no suggestions open, and Save, Save again and Cancel are not drawn; note can say why.
// askedBy is how a change asks for the suggestions, from the text before the caret: a word being typed asks (true);
// a blank line, a list's "- " or a key's ": " shows them quietly ("soft"); anything else puts them away.
function askedBy(before) {
  if (/[^\s:,[\]{}-]$/.test(before)) return true;
  if (/(^|\n) *(- )?$/.test(before) || /: $/.test(before)) return "soft";
  return false;
}

// nextIndent is the indent a new line starts with after the text before the caret: its line's own,
// and two more after a key that ends in a colon (or a "|" or ">"), with a list's "- " counted as indent so the new key stays in the item.
function nextIndent(before) {
  const line = before.slice(before.lastIndexOf("\n") + 1);
  const lead = line.match(/^ */)[0];
  if (/^\s*#/.test(line)) return lead;
  const dash = line.slice(lead.length).match(/^(?:- +)*/)[0];
  const item = lead + " ".repeat(dash.length);
  const bare = line.replace(/\s+#.*$/, "").trimEnd();
  if (/:$/.test(bare)) return item + "  ";
  // a block scalar's header ("|", ">-", "|2", "!!str |", "- |") indents its text: by its digit if it has one
  const head = bare.slice(lead.length).match(/(^- +|:\s+)(?:[!&]\S*\s+)*[|>](?:[+-]?(\d)?|(\d)[+-])$/);
  if (head) return head[1].startsWith("-") ? item : item + " ".repeat(Number(head[2] || head[3] || 2));
  // an item's "key: value" keeps the next key in the item
  return dash && /^[^\s#"'[{][^:#]*: /.test(line.slice(item.length)) ? item : lead;
}

// indented is what Tab writes (or, with out, Shift+Tab): two spaces at a caret or over a selection inside one line;
// else two more (not on an empty line), or up to two fewer, at the start of each line the selection touches.
// It gives the place it writes over, the text and the selection after, or null when nothing changes.
function indented(text, start, end, out) {
  if (!out && !text.slice(start, end).includes("\n")) return { from: start, to: end, insert: "  ", sel: [start + 2, start + 2] };
  const first = text.lastIndexOf("\n", start - 1) + 1;
  // A selection that ends just after a line's end does not take the next line.
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const stop = text.indexOf("\n", last) < 0 ? text.length : text.indexOf("\n", last);
  const lines = text.slice(first, stop).split("\n");
  const cut = lines.map((l) => (out ? l.match(/^ {0,2}/)[0].length : 0));
  const add = lines.map((l) => (out || !l.length ? 0 : 2));
  const insert = lines.map((l, i) => (out ? l.slice(cut[i]) : " ".repeat(add[i]) + l)).join("\n");
  if (insert === text.slice(first, stop)) return null;
  // moved is where a place in the lines lands once each line before or at it has gained two spaces or lost its cut.
  const moved = (at) => {
    let n = at;
    let row = first;
    lines.forEach((l, i) => {
      if (row <= at) n += out ? -Math.min(cut[i], at - row) : add[i];
      row += l.length + 1;
    });
    return n;
  };
  return { from: first, to: stop, insert, sel: [moved(start), moved(end)] };
}

export function YamlEditor({ id = "document", title, path, name, what = name, text: given = "", schemas = "/api/schemas", schema: schemaFn, check: checkFn, kind, form: formOn = true, onSave, onReload, busy: held,
  source = {}, values: looseValues, keywords, actions, onDirty, note, top, after, saveOff, readOnly = false, errors: refused = [], changed: stale = "", children }) {
  const values = source.values || looseValues;
  const { keys: appKeys, icons, summary } = source;
  const [base, setBase] = useState(given);
  const [text, setText] = useState(given);
  const [refusal, setRefusal] = useState({ text: given, errors: refused });
  const [changed, setChanged] = useState(stale);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [dropping, setDropping] = useState(false);
  const area = useRef(null);
  const gutter = useRef(null);
  const marks = useRef(null);
  const lit = useRef(null);
  // folds are the first lines of the blocks folded away; the text area shows the rest, and its edits go back into the whole text.
  const [folds, setFolds] = useState(() => new Set());
  // live: folding and colours come once the page runs, so the first draw is the Go partial's, which has neither.
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);
  const [schema, setSchema] = useState({ key: "", bundle: null });
  const [checked, setChecked] = useState(null);
  const [caret, setCaret] = useState(null);
  const [view, setView] = useState("yaml");
  const [unread, setUnread] = useState(null);
  // active is the suggestion Enter or Tab would put in; asked is whether the suggestions are wanted: a word typed or Ctrl+Space asks, a caret move, Escape or leaving puts them away.
  // inside is whether the text area has the focus; hover is the text under the pointer.
  const [active, setActive] = useState(0);
  const [asked, setAsked] = useState(false);
  const [inside, setInside] = useState(false);
  const [hover, setHover] = useState(null);
  // scroll is the text's last scroll, kept so a scroll draws a shown popup again at its line.
  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  const pointer = useRef(null);
  const checks = useRef(0);
  const moveTo = useRef(null);
  // leaving is set by Escape with no list open, so the next Tab or Shift+Tab leaves the text, for the keyboard; any other key clears it.
  const leaving = useRef(false);
  // key names the schema: the app's kind, header or not, so the server decides when the header names another; without it the text's header, so a new header reads it again.
  const key = useMemo(() => kind || headerOf(text), [kind, text]);
  // A schema read for another header is not this text's, so the editor is plain until its own comes.
  const bundle = key && schema.key === key ? schema.bundle : null;
  useEffect(() => {
    if (!key) return;
    let live = true;
    const read = () => Promise.resolve(key).then(schemaFn || ((k) => fetchSchema(k, schemas))).then(bundleOf, () => null).then((got) => live && setSchema({ key, bundle: got }));
    // The first schema is read at once; a header being typed is read when typing rests.
    const first = schema.key === "";
    if (first) read();
    const wait = first ? null : setTimeout(read, checkPause);
    return () => { live = false; clearTimeout(wait); };
  }, [key]);
  useEffect(() => {
    if (!bundle) return;
    const n = ++checks.current;
    const wait = setTimeout(async () => {
      const got = await checkedOf(() => (checkFn || ((t, k) => fetchCheck(t, k, schemas)))(text, kind));
      if (n === checks.current) setChecked(got && { text, ...got });
    }, checkPause);
    return () => clearTimeout(wait);
  }, [bundle, text]);
  const showing = bundle && formOn ? view : "yaml";
  const fixed = useMemo(() => (bundle ? fixedOf(bundle, text) : null), [bundle, text]);
  useEffect(() => {
    if (moveTo.current === null || !area.current) return;
    area.current.focus();
    area.current.setSelectionRange(...moveTo.current);
    moveTo.current = null;
  }, [text, showing, folds]);
  const dirty = text !== base;
  // The app hears whether the text differs from the one given or saved, so it can ask before it closes.
  useEffect(() => { if (onDirty) onDirty(dirty); }, [dirty]);
  const show = (loaded) => {
    setBase(loaded);
    setText(loaded);
    setFolds(new Set());
    setRefusal({ text: "", errors: [] });
    setChanged("");
  };
  const load = async () => {
    const got = onReload ? await onReload() : undefined;
    if (got && typeof got.text === "string") show(got.text);
    else if (got && got.problem) setProblem(got.problem);
  };
  const reload = () => (dirty ? setDropping(true) : load());
  // A refusal belongs to the text that was sent, so it goes as soon as the text differs.
  const errors = refusal.text === text ? refusal.errors : [];
  const problems = (checked && checked.text === text && checked.problems) || [];
  const checkRefused = checked && checked.text === text ? checked.refused : "";
  const blocked = problems.length > 0;
  const busy = held === undefined ? saving : held;
  const save = async (e) => {
    e.preventDefault();
    if (busy || saveOff || blocked || !onSave || readOnly) return;
    // Save again leaves with its box, so the focus goes to the text rather than to nowhere.
    if (changed && area.current) area.current.focus();
    setRefusal({ text: "", errors: [] });
    setChanged("");
    setProblem("");
    const sent = text;
    setSaving(true);
    let got;
    try {
      got = await onSave(sent, base);
    } catch (err) {
      got = { problem: err.message };
    }
    setSaving(false);
    if (!got) return;
    if (typeof got.text === "string") return show(got.text);
    if (got.changed) return setChanged(got.changed);
    if (Array.isArray(got.errors) && got.errors.length) return setRefusal({ text: sent, errors: lineErrors(got.errors) });
    if (got.problem) setProblem(got.problem);
  };
  const jump = (n) => {
    const rows = text.split("\n");
    const start = rows.slice(0, n - 1).reduce((at, r) => at + r.length + 1, 0);
    moveTo.current = [start, start + (rows[n - 1] || "").length];
    // A line is shown only in YAML and may be folded away; the effect selects it once the whole text is drawn.
    if (folds.size) setFolds(new Set());
    if (showing !== "yaml") return setView("yaml");
    if (folds.size) return;
    area.current.focus();
    area.current.setSelectionRange(...moveTo.current);
    moveTo.current = null;
  };
  // A text yaml cannot read has no fields to draw, so the switch says where yaml stopped (the fault is there or before) and stays on YAML.
  const switchTo = (to) => {
    const wrong = to === "form" && parseDocument(text).errors[0];
    setUnread(wrong ? { text, line: (wrong.linePos && wrong.linePos[0].line) || 0 } : null);
    // The form writes the text anew, so folds made before it would fold other lines.
    if (!wrong && to === "form") setFolds(new Set());
    setView(wrong ? "yaml" : to);
  };
  // Reload or a save answer can put such a text in while Form shows, so Form falls back to YAML the same way.
  if (showing === "form" && parseDocument(text).errors.length) switchTo("form");
  const viewButton = (to, label) => h("button", { type: "button", "aria-pressed": String(showing === to), "aria-controls": id + (to === "form" ? "-form" : "-text"), onClick: () => switchTo(to) }, label);
  const at = {};
  [...errors, ...problems].forEach((e) => { if (e.line) at[e.line] = at[e.line] ? at[e.line] + "; " + e.detail : e.detail; });
  const busyMark = busy ? "true" : undefined;
  // The lines, the rows and their colours are worked out again only when the text or the folds change, not on a caret or pointer move.
  const lines = useMemo(() => text.split("\n"), [text]);
  const rows = useMemo(() => foldRows(lines, folds), [lines, folds]);
  const shown = useMemo(() => viewText(rows), [rows]);
  const wordsKey = JSON.stringify(keywords || null);
  const tokens = useMemo(() => (live ? highlightYaml(shown, keywords) : []), [live, shown, wordsKey]);
  const read = useMemo(() => (live && bundle ? readYaml(text) : null), [live, bundle, text]);
  const track = (e) => {
    if (e.target.selectionStart === caret) return;
    setCaret(e.target.selectionStart);
    setActive(0);
    setAsked(false);
  };
  // A change asks for the suggestions when it leaves a word before the caret, as typing one does.
  // A line left blank, a list's "- " or a key's ": " shows them quietly ("soft"): nothing is chosen, so Enter and Tab stay the editor's until an arrow chooses one.
  const typed = (e) => {
    edit(e.target.value);
    track(e);
    setAsked(askedBy(e.target.value.slice(0, e.target.selectionStart)));
  };
  // caret is in the shown text; the schema's help reads the whole text at the same place.
  const textCaret = caret === null ? null : textOffset(text, folds, Math.min(caret, shown.length));
  const here = useMemo(() => {
    try {
      return read && showing === "yaml" && textCaret !== null ? yamlHere(text, textCaret, bundle, values, appKeys, read) : null;
    } catch {
      // The note and suggestions are help only, so a schema they cannot read leaves the editor as without one.
      return null;
    }
  }, [read, showing, textCaret, values, appKeys]);
  // A suggestion that is already what was typed offers nothing, and would take Enter from the new line.
  const offers = here ? here.suggestions.filter((sg) => sg.insert.trim() !== here.word) : [];
  const open = live && Boolean(asked) && !readOnly && offers.length > 0;
  // choosing is a list that an arrow, a typed word or Ctrl+Space opened: Enter or Tab puts its chosen one in.
  const choosing = open && asked === true;
  const chosen = open ? Math.min(active, offers.length - 1) : 0;
  const pick = (s) => {
    // The caret's line is shown, so a suggestion moves the caret by the same amount in both texts.
    const after = caret - (textCaret - here.from) + s.insert.length;
    moveTo.current = [after, after];
    setText(text.slice(0, here.from) + s.insert + text.slice(textCaret));
    setCaret(after);
    setActive(0);
    setAsked(askedBy(text.slice(0, here.from) + s.insert) === "soft" && "soft");
  };
  // cancel puts back the text the editor was given or last saved, asking nothing.
  const cancel = () => {
    setText(base);
    setFolds(new Set());
    setRefusal({ text: "", errors: [] });
    setChanged("");
  };
  const edit = (next) => {
    if (readOnly) return;
    const got = foldedEdit(text, folds, next);
    setText(got.text);
    setFolds(got.folds);
  };
  const fold = (line, closed) => {
    const next = new Set(folds);
    if (closed) next.add(line);
    else next.delete(line);
    setFolds(next);
    return next;
  };
  // put writes insert over from..to of the shown text and leaves the selection at sel. The browser's insertText keeps the change in its undo;
  // where there is none (a test's DOM) the text is set as a typed change would set it.
  const put = (box, from, to, insert, sel) => {
    moveTo.current = sel;
    box.setSelectionRange(from, to);
    let done = false;
    try {
      const doc = box.ownerDocument;
      done = typeof doc.execCommand === "function" && doc.execCommand("insertText", false, insert) === true;
    } catch {
      done = false;
    }
    if (done) return;
    const next = shown.slice(0, from) + insert + shown.slice(to);
    edit(next);
    setCaret(sel[1]);
    setActive(0);
    setAsked(askedBy(next.slice(0, sel[1])));
  };
  // keys: Ctrl or Cmd with / comments the lines out or back in, with Alt and [ folds the block the caret is in, and with Alt and ] opens the fold on the caret's line.
  // Ctrl+Space asks for the suggestions. In a list asked for, the arrows choose one and Enter or Tab puts it in; a quiet list leaves them all to the text. Escape puts a list away (and nothing else).
  // Otherwise Tab indents by two spaces (each line of a selection over lines), Shift+Tab outdents, and Enter starts the new line at its line's indent, two more after a key that ends in a colon.
  // Escape and then Tab leaves the text, so the keyboard can always get out.
  const keys = (e) => {
    // A modifier pressed on its own (the Shift of Shift+Tab) keeps what Escape armed; an input method's keys are its own.
    if (["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock"].includes(e.key)) return;
    if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
    const was = leaving.current;
    leaving.current = false;
    if (live && e.ctrlKey && !e.altKey && !e.metaKey && (e.key === " " || e.code === "Space")) {
      e.preventDefault();
      return setAsked(true);
    }
    if (open && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      // A quiet list leaves the arrows to the caret; Ctrl+Space or a typed word makes it one to choose in.
      if (choosing && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        const down = e.key === "ArrowDown";
        return setActive((chosen + (down ? 1 : offers.length - 1)) % offers.length);
      }
      if (choosing && (e.key === "Enter" || e.key === "Tab")) {
        e.preventDefault();
        return pick(offers[chosen]);
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        // a list shown with none chosen was not asked for, so this Escape is also the one that lets Tab leave
        if (!choosing) leaving.current = true;
        return setAsked(false);
      }
    }
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (plain && !e.shiftKey && e.key === "Escape") {
      leaving.current = true;
      return;
    }
    if (live && !readOnly && plain && e.key === "Tab" && !was) {
      e.preventDefault();
      const box = e.currentTarget;
      const got = indented(shown, box.selectionStart, box.selectionEnd, e.shiftKey);
      if (got) put(box, got.from, got.to, got.insert, got.sel);
      return;
    }
    if (live && !readOnly && plain && !e.shiftKey && e.key === "Enter") {
      e.preventDefault();
      const box = e.currentTarget;
      const before = shown.slice(0, box.selectionStart);
      const insert = "\n" + nextIndent(before);
      // Inside a line's text, the spaces round the caret go: those after it would add to the new line's indent,
      // and those before it would be left at the end of the line. At or in a line's indent, nothing goes, so the line keeps it.
      const inText = /\S/.test(before.slice(before.lastIndexOf("\n") + 1));
      const from = inText ? box.selectionStart - before.match(/ *$/)[0].length : box.selectionStart;
      const to = inText ? box.selectionEnd + shown.slice(box.selectionEnd).match(/^ */)[0].length : box.selectionEnd;
      const after = from + insert.length;
      put(box, from, to, insert, [after, after]);
      return;
    }
    if (!(e.ctrlKey || e.metaKey)) return;
    const box = e.currentTarget;
    if (e.key === "/" && !e.altKey) {
      e.preventDefault();
      if (readOnly) return;
      const got = toggleComment(shown, box.selectionStart, box.selectionEnd);
      moveTo.current = [got.selStart, got.selEnd];
      edit(got.text);
      return;
    }
    if (!e.altKey || (e.code !== "BracketLeft" && e.code !== "BracketRight")) return;
    e.preventDefault();
    const row = rows[rowAtViewOffset(shown, box.selectionStart)];
    const line = e.code === "BracketLeft" ? headerFor(lines, row.line) : row.fold === "closed" ? row.line : null;
    if (line === null) return;
    const next = fold(line, e.code === "BracketLeft");
    const to = viewOffsetOfLine(foldRows(lines, next), line);
    moveTo.current = [to, to];
  };
  const scrolled = (e) => {
    for (const r of [gutter, marks, lit]) if (r.current) r.current.scrollTop = e.target.scrollTop;
    if (lit.current) lit.current.scrollLeft = e.target.scrollLeft;
    if (popped) setScroll({ top: e.target.scrollTop, left: e.target.scrollLeft });
  };
  // metrics is the size of one letter and line and the text's padding, read from the page; with no layout (a test's DOM) they are the kit's at 12px.
  const metrics = () => {
    const box = area.current;
    const one = box && box.parentNode.querySelector(".ui-config-measure");
    const style = box && box.ownerDocument.defaultView.getComputedStyle(box);
    return { ch: (one && one.offsetWidth / 10) || 7.2, lh: (one && one.offsetHeight) || 19.2, top: parseFloat(style && style.paddingTop) || 8, left: parseFloat(style && style.paddingLeft) || 10, x: (box && box.offsetLeft) || 0,
      scrollTop: box ? box.scrollTop : scroll.top, scrollLeft: box ? box.scrollLeft : scroll.left, height: (box && box.clientHeight) || 0, width: (box && box.offsetWidth) || 0 };
  };
  // spot is where a place in the shown text is drawn, under its line (or over it), for a popup to stand there; it is kept inside the text's box.
  // With keep, the popup is also held inside the box's height, so it never covers what is under the editor: on the other side of its line when its side has no room and the other more,
  // unless the caret's line is near on that side, and never taller than its side.
  const spot = (row, col, over, keep) => {
    const m = metrics();
    const line = rows[row] ? rows[row].text : "";
    const y = Math.max(0, Math.min(m.top + row * m.lh - m.scrollTop, m.height ? m.height - m.lh : Infinity));
    const x = Math.max(0, m.x + m.left + cellsTo(line, col) * m.ch - m.scrollLeft);
    const below = m.height - y - m.lh;
    const near = (side) => caretRow >= 0 && caretRow !== row && (caretRow > row) === (side === "down") && Math.abs(caretRow - row) <= popRoom;
    const [here, there] = over ? [y, below] : [below, y];
    // With no layout (no height) there is no box to keep it in.
    const flip = keep && m.height > 0 && here < popRoom * m.lh && there > here && !near(over ? "down" : "up");
    const up = over !== flip;
    // On the caret line's side it stops short of that line.
    const caretY = m.top + caretRow * m.lh - m.scrollTop;
    const toCaret = caretRow < 0 || caretRow === row ? Infinity : up && caretRow < row ? y - caretY - m.lh : !up && caretRow > row ? caretY - y - m.lh : Infinity;
    const most = keep && m.height > 0 ? { maxHeight: Math.floor(Math.max(0, Math.min(Math.max(m.lh, up ? y : below), toCaret))) + "px" } : {};
    return { left: "max(0px, min(" + x + "px, calc(100% - 18rem)))", ...(up ? { bottom: "calc(100% - " + y + "px)" } : { top: y + m.lh + "px" }), ...most };
  };
  // pointed: the pointer over the text names a row and column of the shown text, read once a frame and kept only when they change.
  const pointed = (e) => {
    const el = e.currentTarget;
    const first = pointer.current === null;
    pointer.current = { el, x: e.clientX, y: e.clientY };
    const view = el.ownerDocument.defaultView;
    const run = () => {
      const { el: on, x: px, y: py } = pointer.current;
      pointer.current = null;
      const m = metrics();
      const r = on.getBoundingClientRect();
      const row = Math.floor((py - r.top - m.top + on.scrollTop) / m.lh);
      const cells = Math.floor((px - r.left - m.left + on.scrollLeft) / m.ch);
      const col = row >= 0 && row < rows.length && cells >= 0 ? colAt(rows[row].text, cells) : -1;
      const next = col >= 0 ? { row, col } : null;
      setHover((was) => ((next && was && next.row === was.row && next.col === was.col) || (!next && !was) ? was : next));
    };
    if (!view.requestAnimationFrame) return run();
    if (first) view.requestAnimationFrame(run);
  };
  const viewStart = (row) => rows.slice(0, row).reduce((n, r) => n + r.text.length + 1, 0);
  const caretRow = caret === null ? -1 : rowAtViewOffset(shown, Math.min(caret, shown.length));
  // underOf is the letters an error underlines on a shown row ({ from, to }), as badOf picks its tokens; null on a row with no error.
  const underOf = (row) => {
    const line = tokens[row];
    if (!line || !rows[row] || !at[rows[row].line + 1]) return null;
    const bad = badOf(line);
    let col = 0;
    let from = -1;
    let to = -1;
    line.forEach((t, j) => {
      if (bad.has(j)) [from, to] = [from < 0 ? col : from, col + t.text.length];
      col += t.text.length;
    });
    return from < 0 ? null : { from, to };
  };
  // The error popup shows while the pointer rests on its underline, else for the caret's own line, and only while no suggestions show, so it never covers their list.
  const hoverUnder = live && hover && !open ? underOf(hover.row) : null;
  const byPointer = Boolean(hoverUnder && hover.col >= hoverUnder.from && hover.col < hoverUnder.to);
  const wrongRow = !live ? undefined : byPointer ? hover.row : !open && caretRow >= 0 && caretRow < rows.length && at[rows[caretRow].line + 1] ? caretRow : undefined;
  // The tip is the key under the pointer, else (for the keyboard) the key the caret is in or just after while no suggestions show.
  const pointedAt = hover && rows[hover.row] && !byPointer ? textOffset(text, folds, viewStart(hover.row) + hover.col) : null;
  const tip = useMemo(() => {
    try {
      if (!read) return null;
      if (pointedAt !== null) {
        const got = yamlKeyAt(text, pointedAt, bundle, 0, read);
        return got && { ...got, row: hover.row, col: hover.col };
      }
      if (inside && !open && textCaret !== null && caretRow >= 0) {
        const got = yamlKeyAt(text, textCaret, bundle, 1, read);
        return got && { ...got, row: caretRow, col: rows[caretRow].text.match(/^\s*(?:-\s+)?/)[0].length };
      }
    } catch {
      // A tip is help only.
    }
    return null;
  }, [read, pointedAt, inside, open, textCaret, caretRow]);
  // The error popup stands under its line from the error's column, or over it when the caret's line (or the caret's tip) is below, so it never covers the caret's line or the suggestions under it.
  const wrongSpot = wrongRow === undefined ? null : spot(wrongRow, (underOf(wrongRow) || { from: rows[wrongRow].text.match(/^\s*/)[0].length }).from, caretRow > wrongRow || Boolean(tip && tip.row === wrongRow), true);
  const errorCount = errors.length + problems.length;
  const checkedNow = bundle && checked && checked.text === text;
  const edits = useMemo(() => (live && dirty ? changesOf(base, text) : 0), [live, dirty, base, text]);
  const popped = open || Boolean(tip) || wrongRow !== undefined;
  const badKey = JSON.stringify(at);
  // The gutter's numbers and fold buttons, like the colours, are drawn again only when the rows or the errors change.
  const gutterLines = useMemo(() => h("ol", { className: "ui-config-lines", "aria-hidden": "true", ref: gutter }, rows.map((r) => h("li", { key: r.line, "data-tone": at[r.line + 1] ? "bad" : undefined, title: at[r.line + 1] }, String(r.line + 1)))), [rows, badKey]);
  const foldMarks = useMemo(() => h("div", { className: "ui-config-folds", ref: marks }, rows.map((r) => (r.fold === "none" ? h("span", { key: r.line }) : h("button", { key: r.line, type: "button", tabIndex: -1, "aria-expanded": String(r.fold === "open"),
          "aria-label": (r.fold === "closed" ? "Show the " + r.hidden + (r.hidden === 1 ? " line" : " lines") + " under line " : "Fold the block at line ") + (r.line + 1),
          title: r.fold === "closed" ? "Show the " + r.hidden + " lines under this" : "Fold this block", onClick: () => fold(r.line, r.fold === "open") }, r.fold === "closed" ? "\u25b8" : "\u25be")))), [rows]);
  // The coloured lines are drawn again only when the text, the folds or the lines with errors change.
  const lit$ = useMemo(() => tokens.map((line, i) => {
    const bad = Boolean(at[rows[i].line + 1]);
    const fold = rows[i].fold === "closed" ? " \u22ef " + rows[i].hidden + (rows[i].hidden === 1 ? " line" : " lines") : "";
    return h(YamlLine, { key: i, first: !i, tokens: line, bad, fold, sign: line.map((t) => t.kind + "\u0000" + t.text).join("\u0001") });
  }), [tokens, badKey]);
  const plural = (n, one) => n + " " + one + (n === 1 ? "" : "s");
  const described = [errors.length ? id + "-errors" : "", blocked ? id + "-problems" : "", here && here.note ? id + "-here" : "", live && !readOnly && showing === "yaml" ? id + "-keys" : ""].filter(Boolean).join(" ") || undefined;
  const lineList = (list) => list.map((e, i) => h("li", { key: i }, e.line ? h(Fragment, null, h("button", { className: "ui-config-at", type: "button", onClick: () => jump(e.line) }, "Line " + e.line), " ") : null, e.detail));
  return h("section", { className: "ui-config", "aria-label": title }, editorHead(title, path, title === name, fixed,
    bundle && formOn ? h("div", { className: "ui-seg", role: "group", "aria-label": "Edit as" }, viewButton("form", "Form"), viewButton("yaml", "YAML")) : null, actions),
    note ? h("p", { className: "ui-config-note" }, note) : null,
    h("form", { className: "ui-config-form", method: "dialog", autoComplete: "off", "aria-label": "Edit " + what, "aria-busy": busyMark, onSubmit: save },
      top,
      unread && unread.text === text ? h("div", { className: "ui-box", "data-tone": "warn", role: "status" },
        "The form cannot show this text: ", unread.line ? "YAML stops reading at line " + unread.line : "it is not valid YAML", ". Mend it here, then switch to Form.") : null,
      showing === "form" ? h(DocumentForm, { id, name, text, bundle, values, keys: appKeys, icons, summary, onText: setText, locked: readOnly }) : h("div", { className: "ui-config-edit" },
        gutterLines,
        // The fold buttons are for the mouse; the keys fold from the text area, so the buttons stay out of the tab order.
        live && foldMarks,
        // The colours are drawn over a text area whose own letters are clear, and take no presses, so typing, selecting and undo stay the browser's.
        // The measure is one run of ten letters, for the popups to find a place in the text.
        live && h("span", { className: "ui-config-measure", "aria-hidden": "true" }, "0000000000"),
        // A line with an error has its value (else its key) underlined.
        live && h("pre", { className: "ui-config-hl", "aria-hidden": "true", ref: lit }, lit$),
        h("textarea", { className: "ui-config-text", id: id + "-text", name: "text", rows: 16, wrap: "off", spellCheck: false, autoComplete: "off", autoCapitalize: "off", "aria-label": name, readOnly: readOnly || undefined,
          "aria-invalid": errors.length || blocked ? "true" : undefined, "aria-describedby": described, "aria-keyshortcuts": live ? (readOnly ? "" : "Control+/ Meta+/ Tab Shift+Tab ") + (bundle && !readOnly ? "Control+Space " : "") + "Control+Alt+[ Control+Alt+]" : undefined, value: shown, ref: area,
          "aria-autocomplete": live && bundle && !readOnly ? "list" : undefined, "aria-controls": open ? id + "-hints" : undefined, "aria-activedescendant": choosing ? id + "-hint-" + chosen : undefined,
          onChange: typed, onKeyDown: keys, onSelect: bundle ? track : undefined, onKeyUp: bundle ? track : undefined, onClick: bundle ? track : undefined,
          onFocus: live ? () => setInside(true) : undefined, onBlur: live ? () => { setInside(false); setAsked(false); } : undefined,
          onMouseMove: live && bundle ? pointed : undefined, onMouseLeave: live ? () => setHover(null) : undefined, onScroll: scrolled }),
        // The suggestions stand under the word being typed; a press on one keeps the caret in the text.
        open ? h("div", { className: "ui-config-pop", style: spot(caretRow, Math.max(0, caret - (shown.lastIndexOf("\n", caret - 1) + 1) - here.word.length)) },
          h("ul", { className: "ui-config-hints", id: id + "-hints", role: "listbox", "aria-label": plural(offers.length, "suggestion") }, offers.map((sg, i) => h("li", { key: i, id: id + "-hint-" + i, className: "ui-config-hint", role: "option",
            "aria-selected": String(choosing && i === chosen), title: sg.description || undefined, onMouseDown: (e) => e.preventDefault(), onClick: () => pick(sg) },
            sg.swatch ? swatchOf(sg.swatch) : null, sg.icon ? glyphOf(sg.icon) : null, h("code", null, sg.label), sg.type ? h("span", { className: "ui-config-type" }, sg.type) : null))),
          choosing && offers[chosen].description ? h("p", { className: "ui-config-doc" }, offers[chosen].description) : null) : null,
        tip ? h("div", { className: "ui-config-tip", id: id + "-tip", role: "tooltip", style: spot(tip.row, tip.col) }, h("div", null, h("code", null, tip.key), tip.types.length ? h("span", { className: "ui-config-type" }, tip.types.join(" or ")) : null),
          tip.description ? h("p", null, tip.description) : null, tip.example ? h("p", null, "Example: ", h("code", null, tip.example)) : null) : null,
        // The error is read from the lists under the editor; the popup shows it where the line is.
        wrongSpot ? h("div", { className: "ui-config-tip", "data-tone": "bad", "aria-hidden": "true", style: wrongSpot }, at[rows[wrongRow].line + 1]) : null),
      // The caret's place in the schema is read out with the text area; the pointer's popup shows it.
      here && here.note ? h("p", { className: "ui-config-here ui-sr", id: id + "-here" }, h("code", null, here.note.path), here.note.types.length ? " · " + here.note.types.join(" or ") : null,
        here.note.description ? " · " + here.note.description : null, here.note.values.length ? [" · one of ", here.note.values.map((v, i) => h(Fragment, { key: i }, i ? ", " : null, h("code", null, v)))] : null) : null,
      // The keys are said under the text, so a person sees it is an editor and how to ask it for help.
      live && !readOnly && showing === "yaml" ? h("p", { className: "ui-hint ui-config-keys", id: id + "-keys" }, bundle ? [h("kbd", { key: "s" }, "Ctrl+Space"), h(Fragment, { key: "t" }, ": suggestions \u00b7 ")] : null,
        h("kbd", null, "Tab"), " / ", h("kbd", null, "Shift+Tab"), ": indent \u00b7 ", h("kbd", null, "Esc"), " then ", h("kbd", null, "Tab"), ": leave the text") : null,
      blocked ? h("ul", { className: "ui-config-errors", id: id + "-problems", role: "status", "aria-label": "Problems" }, lineList(problems)) : null,
      errors.length ? h("ul", { className: "ui-config-errors", id: id + "-errors", role: "alert", "aria-label": "Not saved" }, lineList(errors)) : null,
      changed ? h("div", { className: "ui-box ui-config-changed", "data-tone": "warn", role: "alert" }, h("span", null, changed),
        h("div", { className: "ui-config-again" }, readOnly ? null : h("button", { className: "ui-btn", type: "submit", disabled: blocked || undefined }, "Save again"), h("button", { className: "ui-btn", type: "button", onClick: reload }, "Reload"))) : null,
      checkRefused ? h("div", { className: "ui-box", "data-tone": "warn", role: "status" }, checkRefused) : null,
      h("div", { className: "ui-config-acts" }, readOnly ? null : h("button", { className: "ui-btn", type: "submit", "data-variant": "primary", "aria-busy": busyMark, disabled: !onSave || saveOff || blocked || (live && errors.length > 0) || undefined, "aria-describedby": saveOff || (blocked ? id + "-problems" : undefined) }, "Save"),
        h("button", { className: "ui-btn", type: "button", disabled: !onReload || undefined, onClick: reload }, "Reload"),
        live && !readOnly ? h("button", { className: "ui-btn", type: "button", disabled: !dirty || busy || undefined, onClick: cancel }, "Cancel") : null,
        // The foot says what Save would do: wait for the errors to be fixed, or write the changes.
        live && errorCount ? h("span", { className: "ui-config-state" }, h("span", { className: "ui-pill", "data-tone": "bad" }, plural(errorCount, "error")), readOnly ? null : "Save waits until it is fixed") : null,
        live && !errorCount && dirty ? h("span", { className: "ui-config-state" }, (checkedNow && !checkRefused ? "no errors · " : "") + plural(edits, "change")) : null),
      after,
      said(problem)),
    children,
    dropping ? h(Dialog, { id: id + "-drop", title: "Drop your edits and load " + what + " again?", open: true, confirm: { label: "Reload", variant: "danger" }, onClose: () => setDropping(false), onConfirm: load }) : null);
}
