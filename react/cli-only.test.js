// Tests the CLI-only actions (ADR-S04) in React, in a browser-like DOM (jsdom): what each part reads from GET /api/commands, what it disables and says, and a click refused as CLI only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { commands } from "./commands-server.js";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, FormData: dom.window.FormData, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.HTMLElement = dom.window.HTMLElement;
const { createElement: h, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ConfigEditor, License, LicenseFeatures, LicenseLight } = await import("./index.js");

async function mount(el) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(el));
  return { box, done: () => { root.unmount(); box.remove(); } };
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const press = (form, button) => act(async () => form.requestSubmit(button));
const type = (el, value) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
});
// posts records each request a part sends besides GET /api/commands, and answers it with answer: [status, body, statusText].
function posts(answer) {
  const sent = [];
  globalThis.fetch = async (url, opts = {}) => {
    sent.push([opts.method || "GET", url]);
    if (!answer) throw new Error("nothing should be sent");
    const [status, body, statusText = ""] = answer;
    return { ok: status < 300, status, statusText, json: async () => body };
  };
  return sent;
}

const doc = JSON.parse(readFileSync(new URL("../testdata/commands-answers.json", import.meta.url), "utf8"));
const all = doc.cases[0];
const file = { path: "/home/ada/.config/example/config.yaml", text: "port: 7790\n", version: "sha256:3f1c0a9e8b7d6c5f4e3d2c1b0a9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a19", hidden: "<hidden>" };
const features = [
  { id: "tracing", title: "Tracing", tier: "free", on: false, by: "switch", from: "none" },
  { id: "layout", title: "Layout", tier: "free", on: true, from: "none" },
  { id: "publishing-events", title: "Publishing events", tier: "enterprise", on: false, by: "license", from: "none" },
];
const show = { state: "free", build: { release: true }, features, counts: { free: 2, enterprise: 1, on: 1, locked: 1 } };
const lines = (scope) => [...scope.querySelectorAll(".ui-cli-only")].map((p) => p.textContent);
const offered = (b) => !b.disabled && b.getAttribute("aria-disabled") !== "true";

// settings mounts the Config file section and the License section, as an app's Settings page holds them.
async function settings(props = {}) {
  const config = await mount(h(ConfigEditor, { file, ...props }));
  const license = await mount(h(License, { show, switches: true, add: {}, ...props }));
  await settle();
  const sw = (name) => [...license.box.querySelectorAll(".ui-license-switch")].find((b) => b.textContent === name);
  return {
    config, license, save: config.box.querySelector(".ui-config-acts button[type=submit]"), on: sw("Tracing"), off: sw("Layout"),
    features: license.box.querySelector(".ui-license-features"), add: license.box.querySelector(".ui-license-add-form"),
    done: () => { config.done(); license.done(); },
  };
}

for (const c of doc.cases) {
  test(`GET /api/commands: ${c.name} disables what kit.js disables`, async () => {
    commands.answer = [c.status, c.body, c.statusText];
    posts();
    const x = await settings();
    const off = { "config apply": x.save, "feature enable": x.on, "feature disable": x.off, "license add": x.add.querySelector("button[type=submit]") };
    assert.deepEqual(Object.keys(off).filter((cmd) => !offered(off[cmd])), c.want.cliOnly);
    assert.deepEqual([...lines(x.config.box), ...lines(x.features), ...lines(x.add)], c.want.cliOnly.map((cmd) => `CLI only on this machine, as ${c.body.data.commands.find((e) => e.name === cmd).variable} says: run ${c.want.command} ${cmd} in a terminal`));
    // Each disabled action is described by its line.
    for (const cmd of c.want.cliOnly) assert.equal(document.getElementById(off[cmd].getAttribute("aria-describedby")).querySelectorAll("code")[1].textContent, `${c.want.command} ${cmd}`);
    x.done();
  });
}

test("a CLI-only Save is disabled, its line sits after the buttons, the text stays readable, and a submit sends nothing", async () => {
  commands.answer = [all.status, all.body];
  const sent = posts();
  const x = await settings();
  const form = x.config.box.querySelector("form");
  assert.ok(x.save.disabled);
  assert.equal(form.querySelector(".ui-config-acts").nextElementSibling, form.querySelector(".ui-cli-only"));
  assert.deepEqual([...form.querySelectorAll(".ui-cli-only code")].map((c) => c.textContent), ["NW_EXAMPLE_COMMAND_CONFIG_APPLY_CLI_ONLY", "nw-example config apply"], "the variable as the answer gives it, then the command to run");
  const area = form.querySelector("textarea");
  assert.ok(!area.disabled && !area.readOnly);
  await type(area, "port: 1\n");
  await press(form);
  await settle();
  assert.deepEqual(sent, []);
  assert.equal(area.value, "port: 1\n");
  x.done();
});

test("a CLI-only switch keeps its focus, says why and posts nothing; the add-license form's button is disabled and its form sends nothing", async () => {
  commands.answer = [all.status, all.body];
  const sent = posts();
  const x = await settings();
  assert.equal(x.on.getAttribute("aria-disabled"), "true");
  assert.equal(x.on.title, "CLI only on this machine");
  assert.ok(!x.on.disabled, "a switch keeps its focus");
  assert.ok(offered(x.off), "feature disable is not CLI only");
  await act(async () => x.on.click());
  await type(x.add.querySelector("textarea"), '{"kind":"License"}');
  await press(x.add);
  await settle();
  assert.deepEqual(sent, []);
  assert.equal(lines(x.features).length, 1, "one line for the command, under the table");
  assert.equal(x.features.querySelector("table").nextElementSibling, x.features.querySelector(".ui-cli-only"));
  x.done();
});

test("a row a license locks keeps its lock and reason while feature enable is CLI only", async () => {
  commands.answer = [all.status, all.body];
  posts();
  const x = await settings();
  const locked = [...x.features.querySelectorAll(".ui-license-switch")].find((b) => b.textContent === "Publishing events");
  assert.ok(locked.querySelector("svg"), "the lock icon stays");
  assert.equal(locked.title, "Locked: needs a license or trial");
  assert.equal(locked.getAttribute("aria-describedby"), null);
  assert.equal(x.on.title, "CLI only on this machine");
  x.done();
});

test("the License section reads GET /api/commands once for its parts, and not at all when commands is given", async () => {
  commands.answer = [all.status, all.body];
  posts();
  let before = commands.reads;
  const m = await mount(h(License, { show, switches: true, add: {} }));
  await settle();
  assert.equal(commands.reads - before, 1);
  m.done();
  before = commands.reads;
  const given = await mount(h(License, { show, switches: true, add: {}, commands: { command: "nw-example", commands: [{ name: "license add", cliOnly: true }, { name: "feature enable", cliOnly: false }] } }));
  await settle();
  assert.equal(commands.reads, before);
  assert.ok(given.box.querySelector(".ui-license-add-form button[type=submit]").disabled);
  assert.ok([...given.box.querySelectorAll(".ui-license-switch")].every((b) => b.getAttribute("aria-disabled") !== "true" || b.textContent === "Publishing events"));
  given.done();
});

test("the License panel of the top bar disables its add-license button too", async () => {
  commands.answer = [all.status, all.body];
  posts();
  const m = await mount(h(LicenseLight, { show, add: {}, open: true }));
  await settle();
  assert.ok(m.box.querySelector(".ui-license-add-form button[type=submit]").disabled);
  assert.deepEqual(lines(m.box), ["CLI only on this machine, as NW_EXAMPLE_COMMAND_LICENSE_ADD_CLI_ONLY says: run nw-example license add in a terminal"]);
  m.done();
});

test("a features table reads GET /api/commands once it gets switches", async () => {
  commands.answer = [all.status, all.body];
  posts();
  const before = commands.reads;
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(h(LicenseFeatures, { features, counts: show.counts })));
  await settle();
  assert.equal(commands.reads, before, "no switch, nothing to disable");
  await act(async () => root.render(h(LicenseFeatures, { features, counts: show.counts, switches: true })));
  await settle();
  assert.equal(commands.reads, before + 1);
  assert.equal([...box.querySelectorAll(".ui-license-switch")].find((b) => b.textContent === "Tracing").getAttribute("aria-disabled"), "true");
  root.unmount();
  box.remove();
});

// A list read before a restart can miss a command made CLI only since: the click is refused, 403 cli_only, and the section shows the detail as any problem, keeping what was typed.
for (const [cmd, r] of Object.entries(doc.refused)) {
  test(`a click refused as ${cmd} CLI only shows the detail in its section and keeps the edits`, async () => {
    commands.answer = [404, undefined, "Not Found"];
    const sent = posts([r.status, r.body, r.statusText]);
    const x = await settings();
    let scope;
    if (cmd === "config apply") {
      scope = x.config.box.querySelector("form");
      await type(scope.querySelector("textarea"), "port: 1\n");
      await press(scope);
    } else if (cmd === "feature enable") {
      scope = x.features;
      await act(async () => x.on.click());
    } else {
      scope = x.add;
      await type(scope.querySelector("textarea"), '{"kind":"License"}');
      await press(scope);
    }
    await settle();
    assert.equal(sent.length, 1);
    assert.equal(scope.querySelector(".ui-box[data-tone=bad][role=alert]").textContent, r.body.errors[0].detail);
    if (cmd === "config apply") assert.equal(scope.querySelector("textarea").value, "port: 1\n");
    // From then on the action is CLI only; with no list read, the line names the app's command as the app's.
    const b = { "config apply": x.save, "feature enable": x.on, "license add": x.add.querySelector("button[type=submit]") }[cmd];
    const now = cmd === "feature enable" ? [...x.features.querySelectorAll(".ui-license-switch")].find((s) => s.textContent === "Tracing") : b;
    assert.equal(offered(now), false);
    assert.deepEqual(lines(scope), [`CLI only on this machine: run the app's ${cmd} in a terminal`]);
    assert.equal(now.getAttribute("aria-describedby"), scope.querySelector(".ui-cli-only").id);
    x.done();
  });
}
