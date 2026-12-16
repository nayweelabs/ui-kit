/** These are the cases where a slightly wrong toggle would hand the app a document it refuses. */
import test from 'node:test'
import assert from 'node:assert/strict'

import { toggleComment } from './yaml-text.js'

function toggle(text, from = 0, to = text.length) {
  return toggleComment(text, from, to)
}

test('a block keeps its shape: one marker column, relative depth preserved', () => {
  const block = ['  schemas:', '    Actor:', '      properties:'].join('\n')
  const { text } = toggle(block)
  assert.equal(text, ['  # schemas:', '  #   Actor:', '  #     properties:'].join('\n'))
  assert.equal(toggle(text).text, block)
})

/** Commenting wins, so one press reaches the state it was asked for. */
test('a mixed selection commments the rest rather than uncommenting the half', () => {
  const mixed = ['  # schemas:', '  Actor:'].join('\n')
  assert.equal(toggle(mixed).text, ['  # # schemas:', '  # Actor:'].join('\n'))
  // Uncommenting once returns the mixture it started from.
  assert.equal(toggle(toggle(mixed).text).text, mixed)
})

/** The marker never lands on a blank line, since a `#` nobody typed would survive a round trip. */
test('blank lines inside a block are left alone', () => {
  const block = ['a:', '', '  b: 1'].join('\n')
  assert.equal(toggle(block).text, ['# a:', '', '#   b: 1'].join('\n'))
  assert.equal(toggle(toggle(block).text).text, block)
})

/** `  #` is a commented line, not a blank one, so it goes with its block. */
test('a commented empty line is uncommented with its block', () => {
  const { text } = toggle(['  # schemas:', '  #', '  #   Actor:'].join('\n'))
  assert.equal(text, ['  schemas:', '  ', '    Actor:'].join('\n'))
})

/** One column for the whole block, so the depth between lines survives. */
test('the marker column is the shallowest line in the selection', () => {
  const block = ['      deep: 1', '  shallow: 2'].join('\n')
  const { text } = toggle(block)
  assert.equal(text, ['  #     deep: 1', '  # shallow: 2'].join('\n'))
  assert.equal(toggle(text).text, block)
})

/** Same rule as `handleTabKey`, so the two gestures behave alike. */
test('a cursor with no selection toggles the line it is on', () => {
  const text = ['a: 1', 'b: 2', 'c: 3'].join('\n')
  const at = text.indexOf('b')
  assert.equal(toggleComment(text, at, at).text, ['a: 1', '# b: 2', 'c: 3'].join('\n'))
})

/** Pressing twice puts back the text and the selection, which makes it a toggle. */
test('twice is a round trip, selection included', () => {
  const text = ['  schemas:', '    Actor:'].join('\n')
  const once = toggleComment(text, 0, text.length)
  const twice = toggleComment(once.text, once.selStart, once.selEnd)
  assert.deepEqual(twice, { text, selStart: 0, selEnd: text.length })
  assert.equal(once.text.slice(once.selStart, once.selEnd), once.text)
})

/** The marker goes inside the line, so a caret in the indentation in front of it has not moved. */
test('a caret in the indentation stays a caret, and stays where it was', () => {
  const out = toggleComment('    properties:', 2, 2)
  assert.equal(out.text, '    # properties:')
  assert.deepEqual([out.selStart, out.selEnd], [2, 2])
})

test('a caret in the text moves with the text', () => {
  const at = '    properties:'.indexOf('p')
  const out = toggleComment('    properties:', at, at)
  assert.equal(out.text.slice(out.selStart), 'properties:')
  assert.equal(out.selStart, out.selEnd)
})

test('a selection of nothing but blank lines changes nothing', () => {
  const text = '\n\n  \n'
  assert.deepEqual(toggleComment(text, 0, text.length), {
    text,
    selStart: 0,
    selEnd: text.length,
  })
})
