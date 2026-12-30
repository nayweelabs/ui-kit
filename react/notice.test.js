import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { NotificationCenter, Notice, Toasts } from "./index.js";

const read = (name) => readFileSync(new URL(`../testdata/golden/${name}`, import.meta.url), "utf8");
// same is markup with each tag's attributes in one order, since React and html/template write them in their own.
const same = (html) => html.replace(/\n/g, "").replace(/<([a-z]+)((?:\s+[^\s=>]+(?:="[^"]*")?)*)>/g, (_, tag, attrs) => `<${tag}${(attrs.match(/\s+[^\s=>]+(?:="[^"]*")?/g) || []).map((a) => a.trim()).sort().map((a) => " " + a).join("")}>`);
// marks keeps an icon's shapes and drops its stroke settings, which the Go icons and React's Icon set in different places.
const marks = (html) => html.replace(/<svg[^>]*>/g, "<svg>").replace(/ stroke-width="[^"]*"/g, "").replace(/\/>/g, ">").replace(/<(path|circle)([^>]*)><\/\1>/g, "<$1$2>");
// goClose takes kit.js's data-ui-close hook out of a Go golden, as React closes from its own click.
const goClose = (html) => html.replace(/ data-ui-close/g, "");

// The cases are the Go preview's own (written by go test -run Golden -update), so React must draw each Go golden.
for (const [name, { close, ...props }] of Object.entries(JSON.parse(read("notice-cases.json")))) {
  test(`notice ${name} draws the same markup as the Go partial`, () => {
    const got = render(h(Notice, { ...props, onClose: close ? () => {} : undefined }));
    assert.equal(same(marks(got.replace(/&#x27;/g, "&#39;"))), same(marks(goClose(read(`notice--${name}.html`)))));
  });
}

test("a notice drawn with live false has no live role, for a message already told", () => {
  assert.equal(/ role=/.test(render(h(Notice, { meaning: "error", title: "Could not save", live: false }))), false);
  assert.equal(/ role=/.test(render(h(Notice, { tone: "warn", title: "Update ready", live: false }))), false);
});

test("a notice with no meaning keeps the tone look it always had", () => {
  assert.equal(render(h(Notice, { tone: "warn", title: "Update ready" })).includes('data-tone="warn"'), true);
  assert.equal(render(h(Notice, { tone: "warn", title: "Update ready" })).includes("data-meaning"), false);
});

test("an unknown word with shownAs info is drawn as info, and the sender's word stays in Technical details", () => {
  const html = render(h(Notice, { meaning: "celebration", shownAs: "info", title: "Board saved", details: { detail: "3 cards written" } }));
  assert.equal(html.includes('data-meaning="info"'), true);
  assert.equal(html.includes('data-meaning="warning"'), false);
  assert.equal(html.includes("<dt>Meaning</dt><dd>celebration</dd>"), true);
});

test("an unknown word with no shownAs, or a shownAs the kit has no look for, is still drawn as a warning", () => {
  assert.equal(render(h(Notice, { meaning: "celebration", title: "Board saved" })).includes('data-meaning="warning"'), true);
  const html = render(h(Notice, { meaning: "celebration", shownAs: "party", title: "Board saved" }));
  assert.equal(html.includes('data-meaning="warning"'), true);
  assert.equal(html.includes("<dt>Meaning</dt><dd>celebration</dd>"), true);
});

test("a known meaning with no shownAs is unchanged, and names no Meaning", () => {
  const html = render(h(Notice, { meaning: "success", title: "Board saved", details: { detail: "3 cards written" } }));
  assert.equal(html.includes('data-meaning="success"'), true);
  assert.equal(html.includes("<dt>Meaning</dt>"), false);
});

test("a toast and the bell list draw the shownAs of a notice.shown", () => {
  const e = { id: "e1", time: "2026-12-18T09:14:05Z", traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", type: "shop.notice.shown", subject: "notice",
    data: { text: "Board saved", meaning: "celebration", shownAs: "error", kind: "toast", place: "bottom-right", time: "10s" } };
  const toast = render(h(Toasts, { events: [e] }));
  assert.equal(toast.includes('data-meaning="error"'), true);
  assert.equal(toast.includes('role="alert"'), true, "an error shown as is live as an alert");
  assert.equal(toast.includes("<dt>Meaning</dt><dd>celebration</dd>"), true);
  const bell = render(h(NotificationCenter, { events: [e] }));
  assert.equal(bell.includes('data-meaning="error"'), true);
  assert.equal(bell.includes("<dt>Meaning</dt><dd>celebration</dd>"), true);
  assert.equal(/class="ui-count"[^>]*data-tone="bad"|data-tone="bad"[^>]*class="ui-count"/.test(bell), true, "the bell count is bad for an error shown as");
  const plain = render(h(NotificationCenter, { events: [{ ...e, data: { ...e.data, shownAs: undefined } }] }));
  assert.equal(plain.includes('data-tone="bad"'), false, "no shownAs: a warning, so the bell count is not bad");
});

test("a word that is a property of every object is an unknown word, drawn as a warning", () => {
  const html = render(h(Notice, { meaning: "constructor", title: "Board saved" }));
  assert.equal(html.includes('data-meaning="warning"'), true);
  assert.equal(html.includes("<dt>Meaning</dt><dd>constructor</dd>"), true);
  assert.equal(render(h(Notice, { meaning: "celebration", shownAs: "toString", title: "Board saved" })).includes('data-meaning="warning"'), true);
});

test("a known meaning with a different shownAs is drawn as its own, with no Meaning line", () => {
  const html = render(h(Notice, { meaning: "success", shownAs: "error", title: "Board saved", details: { detail: "3 cards written" } }));
  assert.equal(html.includes('data-meaning="success"'), true);
  assert.equal(html.includes("<dt>Meaning</dt>"), false);
});

test("a standard message shown as a question is drawn as a standard message with the question look, not as a dialog", () => {
  const e = { id: "e2", time: "2026-12-18T09:14:05Z", traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01", type: "shop.notice.shown", subject: "notice",
    data: { text: "Board saved", meaning: "celebration", shownAs: "question", kind: "standard", place: "bottom-right" } };
  const html = render(h(Toasts, { events: [e] }));
  assert.equal(html.includes("Board saved"), true, "the layout is the kind's, so a standard is drawn");
  assert.equal(html.includes('data-meaning="question"'), true);
  assert.equal(html.includes("ui-dialog") || html.includes("<dialog"), false);
  assert.equal(html.includes("ui-notice-close"), true, "a standard has its Close, as any standard");
});
