// Tests the YAML view's keyword colours: the app's word list in, golden tokens out, for a rule file in each form it can be written in.
// The words are invented here, as the app gives them; ui-kit holds no list of its own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { highlightYaml } from "./yaml-text.js";

const keywords = {
  words: ["given","when","then","always","from","to","spec","data","view","Thing","onCreate","onDelete","onChange","onIdleFor","onLoad","onEvent","links","about","flow","in","out","count","->","!"],
  kinds: ["Card","Blocker","Question","Event","Link"],
};

// shown is each line's coloured tokens as kind(letters), spaces left out; the tokens joined must give the text back, letter for letter.
function shown(text, words = keywords) {
  const lines = highlightYaml(text, words);
  assert.equal(lines.map((l) => l.map((t) => t.text).join("")).join("\n"), text);
  return lines.map((l) => l.filter((t) => t.kind !== "plain").map((t) => t.kind + "(" + t.text + ")").join(" "));
}

test("the default form: a state rule, and a moment rule with a change on the field", () => {
  const text = `- id: blocked-look
  given:
    - Card
    - links.about.Blocker.settled: false
  when: always
  then:
    - looks: blocker-linked
- id: ready-to-done
  given: Card
  when:
    status: { from: ready, to: done }
  then:
    - notify:
        to: owner
        text: "skipped review"`;
  assert.deepEqual(shown(text), [
    "punct(-) key(id) punct(:) text(blocked-look)",
    "keyword(given) punct(:)",
    "punct(-) kind(Card)",
    "punct(-) keyword(links) key(.) keyword(about) key(.) kind(Blocker) key(.settled) punct(:) literal(false)",
    "keyword(when) punct(:) keyword(always)",
    "keyword(then) punct(:)",
    "punct(-) key(looks) punct(:) text(blocker-linked)",
    "punct(-) key(id) punct(:) text(ready-to-done)",
    "keyword(given) punct(:) kind(Card)",
    "keyword(when) punct(:)",
    "key(status) punct(:) punct({) keyword(from) punct(:) text(ready) punct(,) keyword(to) punct(:) text(done) punct(})",
    "keyword(then) punct(:)",
    "punct(-) key(notify) punct(:)",
    "keyword(to) punct(:) text(owner)",
    "key(text) punct(:) string(\"skipped review\")",
  ]);
});

test("a change written as the arrow, on lines of its own, and with the word onChange", () => {
  const text = `- id: r1
  given: Card
  when: status ready -> done
- id: r2
  given: Card
  when:
    status:
      from: ready
      to: done
- id: r3
  given: Card
  when:
    onChange:
      from:
        status: ready
      to:
        status: done
- id: r4
  given: Card
  when:
    onChange:
      status: { from: ready, to: done }
- id: r5
  given: Card
  when:
    onChange: status ready -> done
- id: r6
  given: Card
  when: status -> !done
- id: r7
  given: Card
  when: status "in review" -> done`;
  assert.deepEqual(shown(text), [
    "punct(-) key(id) punct(:) text(r1)",
    "keyword(given) punct(:) kind(Card)",
    "keyword(when) punct(:) text(status) text(ready) keyword(->) text(done)",
    "punct(-) key(id) punct(:) text(r2)",
    "keyword(given) punct(:) kind(Card)",
    "keyword(when) punct(:)",
    "key(status) punct(:)",
    "keyword(from) punct(:) text(ready)",
    "keyword(to) punct(:) text(done)",
    "punct(-) key(id) punct(:) text(r3)",
    "keyword(given) punct(:) kind(Card)",
    "keyword(when) punct(:)",
    "keyword(onChange) punct(:)",
    "keyword(from) punct(:)",
    "key(status) punct(:) text(ready)",
    "keyword(to) punct(:)",
    "key(status) punct(:) text(done)",
    "punct(-) key(id) punct(:) text(r4)",
    "keyword(given) punct(:) kind(Card)",
    "keyword(when) punct(:)",
    "keyword(onChange) punct(:)",
    "key(status) punct(:) punct({) keyword(from) punct(:) text(ready) punct(,) keyword(to) punct(:) text(done) punct(})",
    "punct(-) key(id) punct(:) text(r5)",
    "keyword(given) punct(:) kind(Card)",
    "keyword(when) punct(:)",
    "keyword(onChange) punct(:) text(status) text(ready) keyword(->) text(done)",
    "punct(-) key(id) punct(:) text(r6)",
    "keyword(given) punct(:) kind(Card)",
    "keyword(when) punct(:) text(status) keyword(->) keyword(!) text(done)",
    "punct(-) key(id) punct(:) text(r7)",
    "keyword(given) punct(:) kind(Card)",
    "keyword(when) punct(:) text(status) string(\"in review\") keyword(->) text(done)",
  ]);
});

test("a given as a list, a kind key, Thing, full paths, nested kinds and links, and a count", () => {
  const text = `given:
  - Card
  - tags: release
given:
  kind: Card
given:
  - Thing
  - selected: true
given:
  - Card.tags: release
  - Card.links.about.Blocker.settled: false
given:
  Card:
    tags: release
    links.about.Blocker.settled: false
given:
  Card:
    links:
      about:
        Blocker:
          settled: false
given:
  - Thing.kind: [Card, Question]
given:
  Card:
    status: ready
  Question:
    status: open
given:
  - Card.links.about.Question[status=open].count: { over: 3 }
given:
  - Event
  - data.paid: true`;
  assert.deepEqual(shown(text), [
    "keyword(given) punct(:)",
    "punct(-) kind(Card)",
    "punct(-) key(tags) punct(:) text(release)",
    "keyword(given) punct(:)",
    "key(kind) punct(:) kind(Card)",
    "keyword(given) punct(:)",
    "punct(-) keyword(Thing)",
    "punct(-) key(selected) punct(:) literal(true)",
    "keyword(given) punct(:)",
    "punct(-) kind(Card) key(.tags) punct(:) text(release)",
    "punct(-) kind(Card) key(.) keyword(links) key(.) keyword(about) key(.) kind(Blocker) key(.settled) punct(:) literal(false)",
    "keyword(given) punct(:)",
    "kind(Card) punct(:)",
    "key(tags) punct(:) text(release)",
    "keyword(links) key(.) keyword(about) key(.) kind(Blocker) key(.settled) punct(:) literal(false)",
    "keyword(given) punct(:)",
    "kind(Card) punct(:)",
    "keyword(links) punct(:)",
    "keyword(about) punct(:)",
    "kind(Blocker) punct(:)",
    "key(settled) punct(:) literal(false)",
    "keyword(given) punct(:)",
    "punct(-) keyword(Thing) key(.kind) punct(:) punct([) kind(Card) punct(,) kind(Question) punct(])",
    "keyword(given) punct(:)",
    "kind(Card) punct(:)",
    "key(status) punct(:) text(ready)",
    "kind(Question) punct(:)",
    "key(status) punct(:) text(open)",
    "keyword(given) punct(:)",
    "punct(-) kind(Card) key(.) keyword(links) key(.) keyword(about) key(.) kind(Question) key([status=open].) keyword(count) punct(:) punct({) key(over) punct(:) number(3) punct(})",
    "keyword(given) punct(:)",
    "punct(-) kind(Event)",
    "punct(-) keyword(data) key(.paid) punct(:) literal(true)",
  ]);
});

test("when and then in the other forms: no when, always, the events, an action as a map or a one-line map", () => {
  const text = `when:
when: always
when: onLoad
when:
  - onCreate
  - severity: high
when:
  onIdleFor: 3d
when:
  onEvent: shop.order.shipped
then:
  - notify: { to: owner, text: "New: {Blocker.title}" }
then:
  notify:
    to: owner
then: {}`;
  assert.deepEqual(shown(text), [
    "keyword(when) punct(:)",
    "keyword(when) punct(:) keyword(always)",
    "keyword(when) punct(:) keyword(onLoad)",
    "keyword(when) punct(:)",
    "punct(-) keyword(onCreate)",
    "punct(-) key(severity) punct(:) text(high)",
    "keyword(when) punct(:)",
    "keyword(onIdleFor) punct(:) text(3d)",
    "keyword(when) punct(:)",
    "keyword(onEvent) punct(:) text(shop.order.shipped)",
    "keyword(then) punct(:)",
    "punct(-) key(notify) punct(:) punct({) keyword(to) punct(:) text(owner) punct(,) key(text) punct(:) string(\"New: {Blocker.title}\") punct(})",
    "keyword(then) punct(:)",
    "key(notify) punct(:)",
    "keyword(to) punct(:) text(owner)",
    "keyword(then) punct(:) punct({) punct(})",
  ]);
});

test("a word inside a quoted value, a quoted key, a comment or a block scalar is not coloured; free text with no arrow is not either", () => {
  const text = `given: "Card"
when: 'always'
then:
  - text: "given when then -> !"
  - "!Card.links.about.Blocker"
  - Card.links.flow.in[label="when then"].Blocker
description: given when it is Thing
given: Card # given when then
text: |
  given: Card
  when: always`;
  assert.deepEqual(shown(text), [
    "keyword(given) punct(:) string(\"Card\")",
    "keyword(when) punct(:) string('always')",
    "keyword(then) punct(:)",
    "punct(-) key(text) punct(:) string(\"given when then -> !\")",
    "punct(-) string(\"!Card.links.about.Blocker\")",
    "punct(-) kind(Card) text(.) keyword(links) text(.) keyword(flow) text(.) keyword(in) text([label=\"when then\"].) kind(Blocker)",
    "key(description) punct(:) text(given when it is Thing)",
    "keyword(given) punct(:) kind(Card) comment(# given when then)",
    "key(text) punct(:) punct(|)",
    "text(  given: Card)",
    "text(  when: always)",
  ]);
});

test("with no word list, or an empty one, the colours are the plain YAML colours", () => {
  const text = "given: Card\nwhen: status ready -> done\nthen:\n  - looks: { to: x }";
  assert.deepEqual(highlightYaml(text, undefined), highlightYaml(text));
  assert.deepEqual(highlightYaml(text, {}), highlightYaml(text));
  assert.deepEqual(highlightYaml(text, { words: [], kinds: [] }), highlightYaml(text));
  assert.equal(highlightYaml(text).flat().some((t) => t.kind === "keyword" || t.kind === "kind"), false);
});

test("only the words the app lists are coloured, and a word is matched whole and in its own case", () => {
  const got = shown("given: Cardinal\nwhen: given\nthen: card\nk: onCreated\nk: Thing", { words: ["given", "Thing"], kinds: ["Card"] });
  assert.deepEqual(got, [
    "keyword(given) punct(:) text(Cardinal)",
    "key(when) punct(:) keyword(given)",
    "key(then) punct(:) text(card)",
    "key(k) punct(:) text(onCreated)",
    "key(k) punct(:) keyword(Thing)",
  ]);
});

test("a half-typed line still colours: an open quote, an open flow map and a lone sign", () => {
  assert.deepEqual(shown("when: \"status -> do\nwhen: { from: re\nwhen: ->\nwhen: !"), [
    "keyword(when) punct(:) string(\"status -> do)",
    "keyword(when) punct(:) punct({) keyword(from) punct(:) text(re)",
    "keyword(when) punct(:) keyword(->)",
    "keyword(when) punct(:) keyword(!)",
  ]);
});

// The YAML view draws the same tokens as spans of ui-yh-<kind>, with the words the app gives it.
const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, FormData: dom.window.FormData, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.HTMLElement = dom.window.HTMLElement;
const { createElement: h, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { YamlEditor } = await import("./index.js");
globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => { throw new Error("no JSON"); } });

async function mount(props) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(h(YamlEditor, { title: "Rules", name: "rules.yaml", ...props })));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return { box, done: () => { act(() => root.unmount()); box.remove(); } };
}

test("the YAML view colours the app's words as keywords and kinds, over the text letter for letter", async () => {
  const text = "given: Card\nwhen: status ready -> done\nthen:\n  - looks: \"when\"";
  const m = await mount({ text, keywords });
  const of = (kind) => [...m.box.querySelectorAll(".ui-config-hl .ui-yh-" + kind)].map((s) => s.textContent);
  assert.deepEqual(of("keyword"), ["given", "when", "->", "then"]);
  assert.deepEqual(of("kind"), ["Card"]);
  assert.deepEqual(of("string"), ["\"when\""]);
  assert.equal(m.box.querySelector(".ui-config-hl").textContent, m.box.querySelector("textarea").value);
  m.done();
});

test("the YAML view with no keywords has no keyword or kind spans", async () => {
  const m = await mount({ text: "given: Card\nwhen: always" });
  assert.equal(m.box.querySelectorAll(".ui-yh-keyword, .ui-yh-kind").length, 0);
  m.done();
});

test("a word or sign is coloured only where a path part starts, never inside another word", () => {
  const got = shown([
    "url: http://x/to/given",
    "title: Done!",
    "x: a->b",
    "status ready->done",
    "status ready -> done",
    "given: !Card.when",
    "given: x.!when",
    "given: Thing.to.given",
    "status: ready -> !done",
  ].join("\n"));
  assert.deepEqual(got, [
    "key(url) punct(:) text(http://x/to/given)",
    "key(title) punct(:) text(Done!)",
    "key(x) punct(:) text(a->b)",
    "text(status ready->done)",
    "text(status) text(ready) keyword(->) text(done)",
    "keyword(given) punct(:) keyword(!) kind(Card) text(.) keyword(when)",
    "keyword(given) punct(:) text(x.) keyword(!when)",
    "keyword(given) punct(:) keyword(Thing) text(.) keyword(to) text(.) keyword(given)",
    "key(status) punct(:) text(ready) keyword(->) keyword(!) text(done)",
  ]);
});

test("several kinds in given: a list, a one-line list, both, a Thing.kind list, and a map with a key per kind", () => {
  const got = shown([
    "given:",
    "  - Card",
    "  - Question",
    "  - Thing.status: open",
    "given: [Card, Question]",
    "given: [Card, Question, Thing.status: open]",
    "given:",
    "  - Card",
    "  - Thing.kind: [Card, Question]",
    "given:",
    "  Card:",
    "    status: ready",
    "  Question:",
    "    status: open",
    "given: Card, Question",
  ].join("\n"));
  assert.deepEqual(got, [
    "keyword(given) punct(:)",
    "punct(-) kind(Card)",
    "punct(-) kind(Question)",
    "punct(-) keyword(Thing) key(.status) punct(:) text(open)",
    "keyword(given) punct(:) punct([) kind(Card) punct(,) kind(Question) punct(])",
    "keyword(given) punct(:) punct([) kind(Card) punct(,) kind(Question) punct(,) keyword(Thing) key(.status) punct(:) text(open) punct(])",
    "keyword(given) punct(:)",
    "punct(-) kind(Card)",
    "punct(-) keyword(Thing) key(.kind) punct(:) punct([) kind(Card) punct(,) kind(Question) punct(])",
    "keyword(given) punct(:)",
    "kind(Card) punct(:)",
    "key(status) punct(:) text(ready)",
    "kind(Question) punct(:)",
    "key(status) punct(:) text(open)",
    "keyword(given) punct(:) text(Card, Question)",
  ]);
});
