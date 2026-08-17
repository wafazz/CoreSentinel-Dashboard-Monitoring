const test = require('node:test')
const assert = require('node:assert/strict')

const { emptyTokens, bump } = require('../lib/parsers/common')
const { buildBoard, mergeBuckets } = require('../lib/state')

test('parsers/common: emptyTokens returns zeroed counters', () => {
  const t = emptyTokens()
  assert.equal(t.input, 0)
  assert.equal(t.output, 0)
  assert.equal(t.cacheRead, 0)
  assert.equal(t.cacheWrite, 0)
})

test('parsers/common: bump accumulates tokens and costs accurately', () => {
  const map = new Map()
  bump(map, '2026-08-17T12', 500, 0.05)
  bump(map, '2026-08-17T12', 300, 0.03)
  const entry = map.get('2026-08-17T12')
  assert.equal(entry.tok, 800)
  assert.equal(entry.cost, 0.08)
})

test('state: buildBoard returns initialized squad roster', () => {
  const board = buildBoard(Date.now())
  assert.ok(Array.isArray(board.roster))
  assert.ok(board.roster.length >= 17)
  const scout = board.roster.find(r => r.name === 'Scout')
  assert.ok(scout)
  assert.equal(scout.roster, true)
})
