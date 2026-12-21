// Tests the YAML view of YamlEditor in a browser-like DOM (jsdom): its colours, Ctrl+/ comments and folds, as a user sees and drives them.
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

// No app answers a schema here, so the editor is the plain YAML view.
globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => { throw new Error("no JSON"); } });

async function mount(text) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(h(YamlEditor, { title: "Plan", name: "plan.yaml", text })));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const area = box.querySelector("textarea");
  return { box, area, done: () => { act(() => root.unmount()); box.remove(); } };
}
const type = (el, value) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
});
const key = (area, init) => act(async () => area.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
const click = (m, label) => act(async () => {
  const b = m.box.querySelector(`button[aria-label="${label}"]`);
  assert.equal(b === null, false, "no button " + label);
  b.click();
});
const foldButtons = (m) => [...m.box.querySelectorAll(".ui-config-folds button")].map((b) => b.getAttribute("aria-label"));
const gutter = (m) => [...m.box.querySelectorAll(".ui-config-lines li")].map((li) => Number(li.textContent));
// whole opens every fold, so the text area shows the whole document.
async function whole(m) {
  for (let b = m.box.querySelector(".ui-config-folds button[aria-expanded=false]"); b; b = m.box.querySelector(".ui-config-folds button[aria-expanded=false]")) {
    await act(async () => b.click());
  }
  return m.area.value;
}

// coloured is each line of the colour layer as kind(letters) tokens; letters with no colour are plain.
function coloured(m) {
  const out = [[]];
  for (const n of m.box.querySelector(".ui-config-hl").childNodes) {
    if (n.nodeType === 3) {
      n.data.split("\n").forEach((part, i) => {
        if (i) out.push([]);
        if (part) out.at(-1).push(`plain(${part})`);
      });
    } else {
      out.at(-1).push(`${[...n.classList].find((c) => c.startsWith("ui-yh-")).slice(6)}(${n.textContent})`);
    }
  }
  return out.map((l) => l.join(" "));
}
async function colours(text) {
  const m = await mount(text);
  assert.equal(m.box.querySelector(".ui-config-hl").textContent, text, "the colours lie under the text, letter for letter");
  const got = coloured(m);
  m.done();
  return got;
}

test("a mapping entry is a key, a colon and a value; indentation and trailing spaces are carried through uncoloured", async () => {
  assert.deepEqual(await colours("kind: Risk\n  id: RSK-1\nk: v  "), [
    "key(kind) punct(:) plain( ) text(Risk)",
    "plain(  ) key(id) punct(:) plain( ) text(RSK-1)",
    "key(k) punct(:) plain( ) text(v) plain(  )",
  ]);
});

test("numbers, booleans and nulls are coloured as such, and a word that starts with a digit is text", async () => {
  assert.deepEqual(await colours("a: 12\nb: -3.5e2\nc: 12ab"), ["key(a) punct(:) plain( ) number(12)", "key(b) punct(:) plain( ) number(-3.5e2)", "key(c) punct(:) plain( ) text(12ab)"]);
  const words = ["true", "False", "yes", "no", "null", "~"];
  assert.deepEqual(await colours(words.map((w) => `k: ${w}`).join("\n")), words.map((w) => `key(k) punct(:) plain( ) literal(${w})`));
});

test("a quoted scalar keeps its quotes, a quoted key is a key, and an unterminated quote still colours while it is typed", async () => {
  assert.deepEqual(await colours(`k: "a: b"\nk: 'it''s'\n"a b": 1\nk: "half`), [
    `key(k) punct(:) plain( ) string("a: b")`,
    `key(k) punct(:) plain( ) string('it''s')`,
    `key("a b") punct(:) plain( ) number(1)`,
    `key(k) punct(:) plain( ) string("half)`,
  ]);
});

test("a comment needs whitespace before its hash, a whole-line comment is one token, and a hash inside quotes is not a comment", async () => {
  const got = await colours(`k: a # why\nk: http://x/#frag\n  # all of it\nk: "a # b"`);
  assert.equal(got[0], "key(k) punct(:) plain( ) text(a) plain( ) comment(# why)");
  assert.equal(got[1].includes("comment"), false);
  assert.equal(got[2], "plain(  ) comment(# all of it)");
  assert.equal(got[3], `key(k) punct(:) plain( ) string("a # b")`);
});

test("a colon with no space after it is not an entry; list dashes, a bare dash and the document separator are structure", async () => {
  const got = await colours("k: a:b\n- a\n  - b\n-\n  x: 1\n---");
  assert.equal(got[0], "key(k) punct(:) plain( ) text(a:b)");
  assert.equal(got[1], "punct(-) plain( ) text(a)");
  assert.equal(got[2], "plain(  ) punct(-) plain( ) text(b)");
  assert.equal(got[3], "punct(-)");
  assert.equal(got[5], "punct(---)");
});

test("a block scalar body is text, with or without a chomping indicator, and ends at its key's or its item's indent", async () => {
  assert.deepEqual(await colours("description: |\n  # Heading\n  key: not an entry\n\nkind: Risk"), [
    "key(description) punct(:) plain( ) punct(|)",
    "text(  # Heading)",
    "text(  key: not an entry)",
    "",
    "key(kind) punct(:) plain( ) text(Risk)",
  ]);
  assert.deepEqual(await colours("text: >-\n  wrapped\nk: 1"), ["key(text) punct(:) plain( ) punct(>-)", "text(  wrapped)", "key(k) punct(:) plain( ) number(1)"]);
  assert.deepEqual(await colours("k: a | b\n  still: text"), ["key(k) punct(:) plain( ) text(a | b)", "plain(  ) key(still) punct(:) plain( ) text(text)"]);
  const item = await colours("- note: |\n    body\n- next: 1");
  assert.deepEqual(item.slice(1), ["text(    body)", "punct(-) plain( ) key(next) punct(:) plain( ) number(1)"]);
});

test("an empty document and a whole one are drawn letter for letter", async () => {
  assert.deepEqual(await colours(""), [""]);
  await colours(["apiVersion: example/plan/v1", "kind: Risk", "metadata:", "  id: RSK-THING", '  title: "The thing: it breaks"', "spec:", "  severity: high   # set by hand", "  tags: [a, b]", "  detail: |", "    Two lines,", "    one of them # not a comment.", "  owner: null", ""].join("\n"));
});

// comment selects from..to and presses Ctrl+/; it gives the text and the selection after.
async function comment(text, from = 0, to = text.length) {
  const m = await mount(text);
  m.area.setSelectionRange(from, to);
  await key(m.area, { key: "/", ctrlKey: true });
  const got = { text: m.area.value, sel: [m.area.selectionStart, m.area.selectionEnd] };
  m.done();
  return got;
}

test("Ctrl+/ comments a block at one marker column, the shallowest line's, so the depth between lines survives, and again uncomments it", async () => {
  const block = "  schemas:\n    Actor:\n      properties:";
  const once = await comment(block);
  assert.deepEqual(once, { text: "  # schemas:\n  #   Actor:\n  #     properties:", sel: [0, once.text.length] });
  assert.deepEqual(await comment(once.text, ...once.sel), { text: block, sel: [0, block.length] });
  assert.equal((await comment("      deep: 1\n  shallow: 2")).text, "  #     deep: 1\n  # shallow: 2");
});

test("Ctrl+/ on a mixed selection comments the rest, leaves blank lines alone, and uncomments a commented empty line with its block", async () => {
  assert.equal((await comment("  # schemas:\n  Actor:")).text, "  # # schemas:\n  # Actor:");
  assert.equal((await comment("  # # schemas:\n  # Actor:")).text, "  # schemas:\n  Actor:");
  assert.equal((await comment("a:\n\n  b: 1")).text, "# a:\n\n#   b: 1");
  assert.equal((await comment("  # schemas:\n  #\n  #   Actor:")).text, "  schemas:\n  \n    Actor:");
  const blank = "\n\n  \n";
  assert.deepEqual(await comment(blank), { text: blank, sel: [0, blank.length] });
});

test("Ctrl+/ with only a caret toggles its line; a caret in the indentation stays put, and one in the text moves with it", async () => {
  const lines = "a: 1\nb: 2\nc: 3";
  assert.equal((await comment(lines, 5, 5)).text, "a: 1\n# b: 2\nc: 3");
  assert.deepEqual(await comment("    properties:", 2, 2), { text: "    # properties:", sel: [2, 2] });
  const moved = await comment("    properties:", 4, 4);
  assert.deepEqual(moved, { text: "    # properties:", sel: [6, 6] });
});

const COMMENTED = ["# plan.yml", "#", "# Uncomment a line to override it.", "", "apiVersion: example/plan/v1", "kind: Plan", "metadata: { id: plan }", "spec:", "  # schemas:", "  #   Actor:", "  #     properties:", "  #       - name", "  #", "  #   Service:", "  #     properties:", "  #       - name"];
const PLAN = COMMENTED.join("\n");
// Lines here are counted from 1, as the gutter counts them.
const SPEC = 8, SCHEMAS = 9, ACTOR = 10;

test("a commented block folds as the block it is, separators and all; a line with nothing under it has no fold", async () => {
  const m = await mount(PLAN);
  assert.deepEqual(foldButtons(m), [8, 9, 10, 11, 14, 15].map((n) => "Fold the block at line " + n));
  await click(m, "Fold the block at line " + SCHEMAS);
  assert.deepEqual(gutter(m), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(m.box.querySelector(".ui-yh-fold").textContent, " ⋯ 7 lines");
  await click(m, "Show the 7 lines under line " + SCHEMAS);
  await click(m, "Fold the block at line " + ACTOR);
  assert.equal(m.box.querySelector(".ui-yh-fold").textContent, " ⋯ 2 lines", "the block ends at the blank comment line");
  m.done();
});

test("a block stops before the blank line after it, and a half-uncommented block nests the way it looks", async () => {
  const m = await mount("a:\n  b: 1\n\nc: 2");
  await click(m, "Fold the block at line 1");
  assert.deepEqual(gutter(m), [1, 3, 4]);
  m.done();
  // The marker counts as indentation: "  # schemas:" is as deep as "    Actor:", so Actor is its sibling and "      name: 1" its child.
  const half = await mount("  # schemas:\n    Actor:\n      name: 1\nkind: Plan");
  assert.deepEqual(foldButtons(half), ["Fold the block at line 2"]);
  half.done();
});

test("Ctrl+Alt+[ folds the block the caret is in, not the line it is on, and nothing where no block holds it", async () => {
  const m = await mount(PLAN);
  m.area.setSelectionRange(PLAN.indexOf("  #       - name"), PLAN.indexOf("  #       - name"));
  await key(m.area, { key: "[", code: "BracketLeft", ctrlKey: true, altKey: true });
  assert.deepEqual(foldButtons(m).filter((l) => l.startsWith("Show")), ["Show the 1 line under line 11"]);
  m.area.setSelectionRange(PLAN.indexOf("kind: Plan"), PLAN.indexOf("kind: Plan"));
  await key(m.area, { key: "[", code: "BracketLeft", ctrlKey: true, altKey: true });
  assert.deepEqual(foldButtons(m).filter((l) => l.startsWith("Show")), ["Show the 1 line under line 11"]);
  m.done();
});

test("a fold inside a fold comes back when its parent opens", async () => {
  const m = await mount(PLAN);
  await click(m, "Fold the block at line " + ACTOR);
  await click(m, "Fold the block at line " + SPEC);
  assert.deepEqual(gutter(m), [1, 2, 3, 4, 5, 6, 7, 8]);
  await click(m, "Show the 8 lines under line " + SPEC);
  assert.equal(foldButtons(m).includes("Show the 2 lines under line " + ACTOR), true);
  m.done();
});

test("an edit above a fold lands in the document, the fold survives it and moves with the lines it names, and what it hides is kept", async () => {
  const m = await mount(PLAN);
  await click(m, "Fold the block at line " + SPEC);
  assert.equal(m.area.value.includes("Actor"), false);
  await type(m.area, m.area.value.replace("kind: Plan", "kind: Plan ").replace("spec:", "note: x\nspec:"));
  assert.equal(foldButtons(m).includes("Show the 8 lines under line " + (SPEC + 1)), true);
  assert.equal(await whole(m), PLAN.replace("kind: Plan", "kind: Plan ").replace("spec:", "note: x\nspec:"));
  m.done();
});

test("the folded line itself may be typed on without unfolding, and a paste above it moves it by the lines pasted", async () => {
  const m = await mount(PLAN);
  await click(m, "Fold the block at line " + SCHEMAS);
  await type(m.area, m.area.value + " ");
  assert.equal(foldButtons(m).includes("Show the 7 lines under line " + SCHEMAS), true);
  await type(m.area, m.area.value.replace("apiVersion: example/plan/v1", "apiVersion: example/plan/v1\n# pasted\n# lines"));
  assert.equal(foldButtons(m).includes("Show the 7 lines under line " + (SCHEMAS + 2)), true);
  assert.equal(await whole(m), PLAN.replace("  # schemas:", "  # schemas: ").replace("apiVersion: example/plan/v1", "apiVersion: example/plan/v1\n# pasted\n# lines"));
  m.done();
});

test("deleting across a fold deletes what it was standing in front of", async () => {
  const m = await mount(PLAN);
  await click(m, "Fold the block at line " + SCHEMAS);
  await type(m.area, m.area.value.slice(0, m.area.value.indexOf("spec:")));
  assert.equal(m.area.value, COMMENTED.slice(0, SPEC - 1).join("\n") + "\n");
  assert.deepEqual(foldButtons(m), []);
  m.done();
});

test("the colours are drawn over the text area, so a selected line's letters show over its fill in light and dark", () => {
  const css = readFileSync(new URL("../css/kit.css", import.meta.url), "utf8");
  const rule = (sel) => (css.match(new RegExp("(?:^|})" + sel.replace(/[.+:]/g, "\\$&") + "\\{([^}]*)\\}", "m")) || [])[1] || "";
  assert.match(rule(".ui-config-hl"), /z-index:1/, "the colour layer stands over the text area");
  assert.match(rule(".ui-config-hl"), /pointer-events:none/, "and lets every press through to it");
  assert.doesNotMatch(rule(".ui-config-hl"), /background/, "with no fill of its own, so the selection shows under its letters");
  assert.doesNotMatch(rule(".ui-yh-fold"), /background/, "a folded line's chip lets the selection show through too");
  assert.match(rule(".ui-config-hl+.ui-config-text::selection"), /color:transparent/, "the text area's own letters stay clear when selected");
});
