import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { Bar, License, LicenseFeatures, LicenseLight } from "./index.js";

const read = (name) => readFileSync(new URL(`../testdata/golden/${name}`, import.meta.url), "utf8");
// same is markup with each tag's attributes in one order, since React and html/template write them in their own.
const same = (html) => html.replace(/\n/g, "").replace(/<([a-z]+)((?:\s+[^\s=>]+(?:="[^"]*")?)*)>/g, (_, tag, attrs) => `<${tag}${(attrs.match(/\s+[^\s=>]+(?:="[^"]*")?/g) || []).map((a) => a.trim()).sort().map((a) => " " + a).join("")}>`);
// react is React's drawing in html/template's spelling; goPosts takes kit.js's data-ui-post hooks (and the add-license form's mark, and each action's CLI-only command) out of a Go golden, as React posts from its own click and submit.
const react = (html) => html.replace(/\/>/g, ">").replace(/ (disabled|open|checked|hidden)=""/g, " $1").replace(/ (spellCheck|autoComplete)=/g, (_, a) => ` ${a.toLowerCase()}=`);
const goPosts = (html) => {
  const posts = [...html.matchAll(/ data-ui-post="([^"]*)" data-ui-post-name="[^"]*" data-ui-post-label="[^"]*"/g)].map((m) => m[1]);
  const clis = [...html.matchAll(/ data-ui-cli="([^"]*)"/g)].map((m) => m[1]);
  return { html: html.replace(/ data-ui-post="[^"]*" data-ui-post-name="[^"]*" data-ui-post-label="[^"]*"/g, "").replace(/ data-ui-license-add| data-ui-cli="[^"]*"/g, ""), posts, clis };
};
const parts = { "ui/license": License, "ui/license-features": LicenseFeatures, "ui/license-light": LicenseLight };

// The cases are the Go preview's own (written by go test -run Golden -update), so React must draw each Go golden.
for (const [name, { template, props }] of Object.entries(JSON.parse(read("license-cases.json")))) {
  test(`license ${name} draws the same markup as the Go partial`, () => {
    // data-ui-light is kit.js's hook to make the badge a button that opens the panel; React draws the button itself.
    const g = goPosts(read(`license--${name}.html`).replace(" data-ui-light", ' role="button"'));
    assert.equal(same(react(render(h(parts[template], props)))), same(g.html));
    // Both post where React posts: the add-license part to mankit's license route, then each switch to the route for its row, disable when on, enable when off;
    // a row a license locks or this machine holds off (by: env) posts nothing.
    const rows = props.switches ? (props.features || (props.show && props.show.features) || []).filter((f) => f.by !== "license" && f.by !== "env") : [];
    assert.deepEqual(g.posts, [...(props.add ? ["/api/licenses"] : []), ...rows.map((f) => `/api/features/${f.id}/${f.on ? "disable" : "enable"}`)]);
    // Each names the command it runs, which kit.js disables when GET /api/commands says it is CLI only, as React does.
    assert.deepEqual(g.clis, [...(props.add ? ["license add"] : []), ...rows.map((f) => `feature ${f.on ? "disable" : "enable"}`)]);
  });
}

test("license draws a state and a closing word it has no words for as given", () => {
  const html = render(h(License, { show: { state: "public", build: { release: true }, features: [{ id: "share", tier: "enterprise", on: false, by: "public_mode", from: "none" }] } }));
  assert.match(html, /<span class="ui-pill ui-license-badge">public<\/span><b class="ui-license-title">public<\/b>/);
  assert.match(html, /<td>public_mode<\/td>/);
  assert.match(html, /<span class="ui-dot" data-tone="none"><\/span>Off/);
});

test("a button that goes to another site opens in a new tab, as the Go partial does", () => {
  assert.match(render(h(License, { show: { state: "free", build: { release: true } }, actions: [{ label: "Buy a license", href: "https://example.com/buy" }] })), /href="https:\/\/example.com\/buy" target="_blank" rel="noopener noreferrer"/);
});

test("license draws its lines apart from until, in the row and in the facts, as the Go partial does", () => {
  const file = { id: "lic-1", place: "app", for: "Ada Example", lines: { "": [7], designer: [1] }, until: "2027-10-31", daysLeft: 335, keyId: "k", active: true };
  const html = render(h(License, { show: { state: "licensed", build: { release: true }, license: file }, list: { licenses: [file] } }));
  assert.match(html, /<span>Designer 1<\/span><span class="ui-item-sub">until <code>2027-10-31<\/code><\/span>/);
  assert.match(html, /<div><dt>Lines<\/dt><dd>Designer 1<\/dd><\/div><div><dt>Until<\/dt><dd><code>2027-10-31<\/code><\/dd><\/div>/);
});

test("the badge says the state and only warn colours it, in the Settings card and the bar, as the Go partial does", () => {
  const words = { free: "Free", trial: "Trial", licensed: "Licensed" };
  for (const [state, word] of Object.entries(words)) {
    for (const warn of [false, true]) {
      const want = `<span class="ui-pill ui-license-badge"${warn ? ' data-tone="warn"' : ""}>${word}</span>`;
      assert.ok(render(h(License, { show: { state, warn, build: { release: true } } })).includes(want), `License ${state} warn=${warn}`);
      assert.ok(render(h(Bar, { app: "Designer", license: { show: { state, warn } } })).includes(want), `Bar ${state} warn=${warn}`);
    }
  }
});

test("the bar's badge links to the Settings page and holds the hidden License panel, with no trial-key button", () => {
  const html = render(h(Bar, { app: "Designer", license: { href: "/settings#license", show: { state: "trial", warn: true, sentence: "Trial: 2 days left, until 2026-11-27.", features: [{ id: "publishing-events", tier: "enterprise", on: true, from: "trial" }] }, add: {} } }));
  assert.match(html, /<a class="ui-light-btn" href="\/settings#license" role="button" aria-controls="license-pop" aria-expanded="false" aria-haspopup="dialog" title="License">/);
  assert.match(html, /<div class="ui-pop ui-license-pop" id="license-pop" role="dialog" aria-label="License" tabindex="-1" hidden="">/);
  assert.match(html, /<span class="ui-sr">License: <\/span><span class="ui-pill ui-license-badge" data-tone="warn">Trial<\/span><span class="ui-sr">. Trial: 2 days left, until 2026-11-27.<\/span><\/a>/);
  assert.match(html, /<p class="ui-license-sentence">Trial: 2 days left, until 2026-11-27.<\/p>/);
  assert.match(html, /<summary class="ui-btn">Add a license<\/summary>/);
  assert.doesNotMatch(html, /trial key/i);
});

test("a feature switch is drawn from its license show row as a switch button, asking nothing before the server does; a license locks with its reason", () => {
  const features = [
    { id: "publishing-events", title: "Publishing events", tier: "enterprise", on: false, by: "license", from: "none" },
    { id: "layout", title: "Layout", tier: "free", on: true, from: "none" },
    { id: "tracing", tier: "free", on: false, by: "switch", from: "none" },
  ];
  const html = render(h(LicenseFeatures, { features, switches: true }));
  assert.match(html, /<button class="ui-license-switch" type="button" role="switch" aria-checked="false" aria-disabled="true" title="Locked: needs a license or trial"><svg [^>]*><rect [^>]*><\/rect><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"><\/path><\/svg><span class="ui-sr">Publishing events<\/span><\/button>/);
  assert.match(html, /<button class="ui-license-switch" type="button" role="switch" aria-checked="true"><span class="ui-sr">Layout<\/span><\/button>/);
  assert.match(html, /<button class="ui-license-switch" type="button" role="switch" aria-checked="false"><span class="ui-sr">tracing<\/span><\/button>/);
  assert.doesNotMatch(html, / disabled=""|aria-haspopup|<form|<dialog/);
  assert.doesNotMatch(render(h(LicenseFeatures, { features })), /ui-license-switch|>Switch<\/th>/);
});
