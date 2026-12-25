import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { Notice } from "./index.js";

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

test("a notice's Close calls onClose, and Copy copies the Technical details as lines", () => {
  const n = Notice({ meaning: "error", title: "Could not save", details: { detail: "column Review has no name" }, traceparent: "00-aa-bb-01", onClose: () => "closed" });
  const kids = n.props.children.flat(Infinity).filter(Boolean);
  assert.equal(kids.at(-1).props.onClick(), "closed");
  const copy = kids.find((k) => k.type === "details").props.children.at(-1);
  assert.equal(copy.props["data-ui-copy"], "Detail: column Review has no name\nTrace id: 00-aa-bb-01");
});

test("a notice with no meaning keeps the tone look it always had", () => {
  assert.equal(render(h(Notice, { tone: "warn", title: "Update ready" })).includes('data-tone="warn"'), true);
  assert.equal(render(h(Notice, { tone: "warn", title: "Update ready" })).includes("data-meaning"), false);
});
