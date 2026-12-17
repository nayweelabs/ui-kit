/** The fold cases the editor cannot be driven into: a fold left on a line that heads nothing, the row and offset lookups on their own, and a view handed back unchanged. The rest are in yaml-view.test.js, through the component. */
import test from 'node:test'
import assert from 'node:assert/strict'

import { foldedEdit, foldRows, rowAtViewOffset, viewOffsetOfLine, viewText } from './yaml-text.js'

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

const SCHEMAS = COMMENTED.indexOf('  # schemas:')
const ACTOR = COMMENTED.indexOf('  #   Actor:')

test('a fold on a line that no longer heads anything is simply ignored', () => {
  const rows = foldRows(lines(), new Set([COMMENTED.indexOf('kind: Plan')]))
  assert.equal(rows.length, COMMENTED.length)
  assert.equal(rows[COMMENTED.indexOf('kind: Plan')].fold, 'none')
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

test('a view that did not change changes nothing', () => {
  const folds = new Set([SCHEMAS])
  const out = foldedEdit(doc(), folds, viewText(foldRows(lines(), folds)))
  assert.equal(out.text, doc())
  assert.deepEqual([...out.folds], [SCHEMAS])
})
