/** Every case first checks that tokens joined equal the input, or the colour layer drifts out of line with the textarea. */
import assert from 'node:assert/strict'
import test from 'node:test'

import { highlightYaml } from './yaml-text.js'

/** The kinds of a line, as a compact string, for readable assertions. */
function kinds(tokens) {
  return tokens.map((t) => `${t.kind}(${t.text})`).join(' ')
}

/** Assert the invariant over a whole document, then hand back the lines. */
function lines(text) {
  const rows = highlightYaml(text)
  const back = rows.map((r) => r.map((t) => t.text).join('')).join('\n')
  assert.equal(back, text, 'tokens did not reconstruct the input')
  return rows
}

test('a mapping entry is a key, a colon and a value', () => {
  assert.equal(kinds(lines('kind: Risk')[0]), 'key(kind) punct(:) plain( ) text(Risk)')
})

test('indentation is carried through uncoloured', () => {
  assert.equal(kinds(lines('  id: RSK-1')[0]), 'plain(  ) key(id) punct(:) plain( ) text(RSK-1)')
})

test('a number is not a word', () => {
  const [a, b, c] = lines('a: 12\nb: -3.5e2\nc: 12ab')
  assert.equal(kinds(a), 'key(a) punct(:) plain( ) number(12)')
  assert.equal(kinds(b), 'key(b) punct(:) plain( ) number(-3.5e2)')
  assert.equal(kinds(c), 'key(c) punct(:) plain( ) text(12ab)')
})

test('booleans and nulls read as literals', () => {
  for (const w of ['true', 'False', 'yes', 'no', 'null', '~']) {
    assert.equal(kinds(lines(`k: ${w}`)[0]), `key(k) punct(:) plain( ) literal(${w})`)
  }
})

test('a quoted scalar keeps its quotes', () => {
  assert.equal(kinds(lines('k: "a: b"')[0]), 'key(k) punct(:) plain( ) string("a: b")')
  assert.equal(kinds(lines("k: 'it''s'")[0]), `key(k) punct(:) plain( ) string('it''s')`)
})

test('a quoted key is a key', () => {
  assert.equal(kinds(lines('"a b": 1')[0]), 'key("a b") punct(:) plain( ) number(1)')
})

test('an unterminated quote still colours, because typing passes through one', () => {
  assert.equal(kinds(lines('k: "half')[0]), 'key(k) punct(:) plain( ) string("half)')
})

test('a comment needs whitespace before its hash', () => {
  assert.equal(
    kinds(lines('k: a # why')[0]),
    'key(k) punct(:) plain( ) text(a) plain( ) comment(# why)',
  )
  assert.equal(
    kinds(lines('k: http://x/#frag')[0]),
    'key(k) punct(:) plain( ) text(http://x/#frag)',
  )
})

test('a whole-line comment is one token', () => {
  assert.equal(kinds(lines('  # note')[0]), 'plain(  ) comment(# note)')
})

test('a hash inside quotes is not a comment', () => {
  assert.equal(kinds(lines('k: "a # b"')[0]), 'key(k) punct(:) plain( ) string("a # b")')
})

test('a colon without a space after it is not an entry', () => {
  assert.equal(kinds(lines('k: a:b')[0]), 'key(k) punct(:) plain( ) text(a:b)')
})

test('list dashes are structure, and nest', () => {
  assert.equal(kinds(lines('  - one')[0]), 'plain(  ) punct(-) plain( ) text(one)')
  assert.equal(kinds(lines('- id: X')[0]), 'punct(-) plain( ) key(id) punct(:) plain( ) text(X)')
  assert.equal(kinds(lines('- - deep')[0]), 'punct(-) plain( ) punct(-) plain( ) text(deep)')
})

test('a bare dash opens an item on the next line', () => {
  assert.equal(kinds(lines('-')[0]), 'punct(-)')
})

test('the document separator is structure', () => {
  assert.equal(kinds(lines('---')[0]), 'punct(---)')
})

test('a block scalar body is text, not structure', () => {
  const rows = lines(
    ['description: |', '  # Heading', '  key: not an entry', '', 'kind: Risk'].join('\n'),
  )
  assert.equal(kinds(rows[0]), 'key(description) punct(:) plain( ) punct(|)')
  assert.equal(kinds(rows[1]), 'text(  # Heading)')
  assert.equal(kinds(rows[2]), 'text(  key: not an entry)')
  assert.equal(
    kinds(rows[3]),
    '',
    'a blank line inside a block scalar carries no token — it has no characters',
  )
  assert.equal(kinds(rows[4]), 'key(kind) punct(:) plain( ) text(Risk)')
})

test('a block scalar with a chomping indicator still opens one', () => {
  const rows = lines(['text: >-', '  wrapped', 'k: 1'].join('\n'))
  assert.equal(kinds(rows[0]), 'key(text) punct(:) plain( ) punct(>-)')
  assert.equal(kinds(rows[1]), 'text(  wrapped)')
  assert.equal(kinds(rows[2]), 'key(k) punct(:) plain( ) number(1)')
})

test('a pipe that is part of a value does not open a block', () => {
  const rows = lines(['k: a | b', '  still: text'].join('\n'))
  assert.equal(kinds(rows[0]), 'key(k) punct(:) plain( ) text(a | b)')
  assert.equal(kinds(rows[1]), 'plain(  ) key(still) punct(:) plain( ) text(text)')
})

test('a block scalar under a list item ends at the item indent', () => {
  const rows = lines(['- note: |', '    body', '- next: 1'].join('\n'))
  assert.equal(kinds(rows[1]), 'text(    body)')
  assert.equal(kinds(rows[2]), 'punct(-) plain( ) key(next) punct(:) plain( ) number(1)')
})

test('trailing whitespace is kept where it was written', () => {
  assert.equal(kinds(lines('k: v  ')[0]), 'key(k) punct(:) plain( ) text(v) plain(  )')
})

test('an empty document is one empty line', () => {
  assert.deepEqual(highlightYaml(''), [[]])
})

test('a real component reconstructs exactly', () => {
  lines(
    [
      `apiVersion: example/plan/v1`,
      'kind: Risk',
      'metadata:',
      '  id: RSK-THING',
      '  title: "The thing: it breaks"',
      'spec:',
      '  severity: high   # set by hand',
      '  tags: [a, b]',
      '  detail: |',
      '    Two lines,',
      '    one of them # not a comment.',
      '  owner: null',
      '',
    ].join('\n'),
  )
})
