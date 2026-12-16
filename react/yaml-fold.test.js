/** Folding and the two documents it makes: the view the textarea shows, and the real document, which a fold never changes. */
import test from 'node:test'
import assert from 'node:assert/strict'

import { blockEnd, contentColumn, foldedEdit, foldRows, headerFor, isFoldBlank, rowAtViewOffset, viewOffsetOfLine, viewText } from './yaml-text.js'

/** A plan file, shortened, with every body line a comment. */
const COMMENTED = [
  '# plan.yml',
  '#',
  '# Uncomment a line to override it.',
  '',
  `apiVersion: example/plan/v1`,
  'kind: Plan',
  'metadata: { id: plan }',
  'spec:',
  '  # schemas:',
  '  #   Actor:',
  '  #     properties:',
  '  #       - name',
  '  #',
  '  #   Service:',
  '  #     properties:',
  '  #       - name',
]
const lines = () => [...COMMENTED]

const SPEC = COMMENTED.indexOf('spec:')
const SCHEMAS = COMMENTED.indexOf('  # schemas:')
const ACTOR = COMMENTED.indexOf('  #   Actor:')

/** Depth counts the marker, so a commented block nests like the block it is. */
test('the column content starts at counts the comment marker as part of the way in', () => {
  assert.equal(contentColumn('spec:'), 0)
  assert.equal(contentColumn('  # schemas:'), 4)
  assert.equal(contentColumn('  #   Actor:'), 6)
  assert.equal(contentColumn('  #     properties:'), 8)
  // An uncommented line is just its indentation, so a half-uncommented file nests the way it looks.
  assert.equal(contentColumn('    Actor:'), 4)
})

test('a line with nothing after its marker is as blank as an empty one', () => {
  assert.equal(isFoldBlank('  #'), true)
  assert.equal(isFoldBlank(''), true)
  assert.equal(isFoldBlank('   '), true)
  assert.equal(isFoldBlank('  # schemas:'), false)
})

/** A block that is entirely commented out still folds, and folds as one. */
test('a commented block folds, separators and all', () => {
  assert.equal(blockEnd(lines(), SCHEMAS), COMMENTED.length - 1)
  assert.equal(blockEnd(lines(), ACTOR), ACTOR + 2)
  // And `spec:` heads the whole commented body under it.
  assert.equal(blockEnd(lines(), SPEC), COMMENTED.length - 1)
})

test('a line with nothing under it heads no block', () => {
  const at = COMMENTED.indexOf('kind: Plan')
  assert.equal(blockEnd(lines(), at), at)
  assert.equal(foldRows(lines(), new Set())[at].fold, 'none')
})

/** Trailing blanks belong to the gap before whatever comes next, or folding would make the file jump. */
test('a block stops before the blank line that follows it', () => {
  const doc = ['a:', '  b: 1', '', 'c: 2']
  assert.equal(blockEnd(doc, 0), 1)
})

test('the cursor folds the block it is inside, not the line it is on', () => {
  const doc = lines()
  // On a line that heads a block: that block.
  assert.equal(headerFor(doc, SCHEMAS), SCHEMAS)
  // On a leaf: the block it belongs to.
  assert.equal(headerFor(doc, COMMENTED.indexOf('  #       - name')), COMMENTED.indexOf('  #     properties:'))
  // With nothing above that contains it, nothing folds.
  assert.equal(headerFor(doc, COMMENTED.indexOf('kind: Plan')), null)
})

/** The gutter, coloured layer and textarea are three renderings of one Row[], so a fold renumbers the gutter instead of shearing it. */
test('the view has exactly one line per row, folded or not', () => {
  for (const folds of [new Set(), new Set([SCHEMAS]), new Set([SPEC]), new Set([ACTOR, SCHEMAS])]) {
    const rows = foldRows(lines(), folds)
    assert.equal(viewText(rows).split('\n').length, rows.length)
  }
})

test('folding the commented block hides it and says how much it is hiding', () => {
  const rows = foldRows(lines(), new Set([SCHEMAS]))
  assert.deepEqual(
    rows.map((r) => r.line),
    [0, 1, 2, 3, 4, 5, 6, SPEC, SCHEMAS],
  )
  const shut = rows[rows.length - 1]
  assert.equal(shut.fold, 'closed')
  assert.equal(shut.hidden, COMMENTED.length - 1 - SCHEMAS)
  // The gutter draws `row.line + 1`, so the numbers stay the file's own.
  assert.equal(shut.line + 1, SCHEMAS + 1)
})

/** A fold the document has grown out of draws as an ordinary line, so the view never describes a structure that is gone. */
test('a fold on a line that no longer heads anything is simply ignored', () => {
  const rows = foldRows(lines(), new Set([COMMENTED.indexOf('kind: Plan')]))
  assert.equal(rows.length, COMMENTED.length)
  assert.equal(rows[COMMENTED.indexOf('kind: Plan')].fold, 'none')
})

test('a fold inside a fold comes back when its parent opens', () => {
  const both = new Set([SPEC, ACTOR])
  assert.equal(foldRows(lines(), both).length, SPEC + 1)
  const opened = new Set([ACTOR])
  const rows = foldRows(lines(), opened)
  assert.equal(rows.find((r) => r.line === ACTOR)?.fold, 'closed')
})

test('a row can be found by its document line, and an offset by its row', () => {
  const rows = foldRows(lines(), new Set([SCHEMAS]))
  const at = viewOffsetOfLine(rows, SCHEMAS)
  assert.notEqual(at, null)
  assert.equal(viewText(rows).slice(at), '  # schemas:')
  assert.equal(viewOffsetOfLine(rows, ACTOR), null)
  assert.equal(rowAtViewOffset(viewText(rows), at), rows.length - 1)
})

const doc = () => lines().join('\n')

/** Nothing about a fold reaches the file: typing on a visible line edits that line of the document and leaves hidden lines in place. */
test('an edit made above a fold lands in the document, and the fold survives it', () => {
  const folds = new Set([SCHEMAS])
  const rows = foldRows(lines(), folds)
  const view = viewText(rows).replace('kind: Plan', 'kind: Plan ')
  const out = foldedEdit(doc(), folds, view)
  assert.equal(out.text, doc().replace('kind: Plan', 'kind: Plan '))
  assert.deepEqual([...out.folds], [SCHEMAS])
})

/** The folded lines are still there to be saved. */
test('what a fold hides is still in the document it came from', () => {
  const folds = new Set([SPEC])
  const rows = foldRows(lines(), folds)
  assert.equal(viewText(rows).includes('Actor'), false)
  assert.equal(foldedEdit(doc(), folds, viewText(rows)).text, doc())
})

/** A line inserted above a fold pushes it down, or the next keystroke folds the wrong block. */
test('a fold moves with the lines it names', () => {
  const folds = new Set([SCHEMAS])
  const rows = foldRows(lines(), folds)
  const view = viewText(rows).replace('spec:', 'note: x\nspec:')
  const out = foldedEdit(doc(), folds, view)
  assert.deepEqual([...out.folds], [SCHEMAS + 1])
  assert.equal(out.text.split('\n')[SCHEMAS + 1], '  # schemas:')
})

/** Typing at the end of a folded line does not throw the fold open. */
test('the folded line itself may be typed on without unfolding', () => {
  const folds = new Set([SCHEMAS])
  const rows = foldRows(lines(), folds)
  const view = viewText(rows) + ' '
  const out = foldedEdit(doc(), folds, view)
  assert.deepEqual([...out.folds], [SCHEMAS])
  assert.equal(out.text.split('\n')[SCHEMAS], '  # schemas: ')
})

/** Selecting across a shut block and deleting takes the block with it, as every editor does, rather than orphaning hidden lines. */
test('deleting across a fold deletes what it was standing in front of', () => {
  const folds = new Set([SCHEMAS])
  const rows = foldRows(lines(), folds)
  const view = viewText(rows)
  const from = viewOffsetOfLine(rows, SPEC)
  const out = foldedEdit(doc(), folds, view.slice(0, from))
  assert.equal(out.text, COMMENTED.slice(0, SPEC).join('\n') + '\n')
  assert.deepEqual([...out.folds], [])
})

/** The change is recovered from what the textarea now holds, so a paste, an undo and an IME commit arrive like a keystroke. */
test('a whole-view replacement is read as the one change it is', () => {
  const folds = new Set([SCHEMAS])
  const rows = foldRows(lines(), folds)
  const view = viewText(rows).replace(`apiVersion: example/plan/v1`, `apiVersion: example/plan/v1\n# pasted\n# lines`)
  const out = foldedEdit(doc(), folds, view)
  assert.equal(out.text.split('\n').slice(4, 7).join('\n'), `apiVersion: example/plan/v1\n# pasted\n# lines`)
  assert.deepEqual([...out.folds], [SCHEMAS + 2])
})

test('a view that did not change changes nothing', () => {
  const folds = new Set([SCHEMAS])
  const out = foldedEdit(doc(), folds, viewText(foldRows(lines(), folds)))
  assert.equal(out.text, doc())
  assert.deepEqual([...out.folds], [SCHEMAS])
})
