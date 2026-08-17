const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('path')

const { expandHome, HOME, ROSTER, isDir, isFile } = require('../lib/config')

test('config: expandHome handles ~ and relative paths', () => {
  assert.equal(expandHome('~'), HOME)
  assert.equal(expandHome('~/Desktop'), path.join(HOME, 'Desktop'))
  assert.equal(expandHome(''), '')
})

test('config: roster contains CoreSentinel squad agents', () => {
  assert.ok(ROSTER.includes('Scout'))
  assert.ok(ROSTER.includes('Architect'))
  assert.ok(ROSTER.includes('Builder'))
  assert.ok(ROSTER.includes('Tester'))
  assert.ok(ROSTER.includes('Security'))
  assert.ok(ROSTER.includes('Reviewer'))
})

test('config: filesystem helpers detect directories and files correctly', () => {
  assert.equal(isDir(__dirname), true)
  assert.equal(isFile(__filename), true)
  assert.equal(isDir(path.join(__dirname, 'nonexistent_directory')), false)
})
