const test = require('node:test')
const assert = require('node:assert/strict')

const { priceFor, usdFor } = require('../lib/pricing')
const { emptyTokens, toolDetail, agentLabel, agentStatus } = require('../lib/parsers/common')
const { handleAntigravityLine } = require('../lib/parsers/antigravity')

test('pricing: should resolve pricing for Claude, Gemini, and Codex models', () => {
  const pClaude = priceFor('claude-3-7-sonnet')
  assert.equal(pClaude.provider, 'claude')
  assert.equal(pClaude.in, 3.0)

  const pGemini = priceFor('Gemini 3.7 Flash')
  assert.equal(pGemini.provider, 'gemini')
  assert.equal(pGemini.in, 0.10)

  const pCodex = priceFor('gpt-4o')
  assert.equal(pCodex.provider, 'codex')
  assert.equal(pCodex.in, 2.50)
})

test('pricing: should calculate USD cost accurately', () => {
  const usage = { input_tokens: 1_000_000, output_tokens: 1_000_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  const cost = usdFor(usage, 'claude-3-7-sonnet')
  assert.equal(cost, 18.0) // 3 + 15 = 18 USD
})

test('parsers/common: should extract tool details cleanly', () => {
  const cmd = toolDetail('run_command', { CommandLine: 'cd "C:\\test" && git status' })
  assert.equal(cmd, 'git status')

  const vf = toolDetail('view_file', { AbsolutePath: 'C:\\project\\server.js' })
  assert.equal(vf, 'server.js')
})

test('parsers/common: should detect agent status correctly', () => {
  const now = Date.now()
  assert.equal(agentStatus({ done: true }, now), 'done')
  assert.equal(agentStatus({ done: false, mtime: 0 }, now), 'idle')
  assert.equal(agentStatus({ done: false, mtime: now - 10_000 }, now), 'running')
  assert.equal(agentStatus({ done: false, mtime: now - 400_000 }, now), 'stalled')
})

test('parsers/antigravity: should parse USER_INPUT step', () => {
  const session = {
    provider: 'antigravity',
    userTurns: 0,
    title: '',
    model: '',
    tokens: emptyTokens(),
    cost: 0,
    hourly: new Map(),
    daily: new Map()
  }

  const line = JSON.stringify({
    type: 'USER_INPUT',
    created_at: '2026-08-17T12:00:00Z',
    content: '<USER_REQUEST>\nImplement test suite\n</USER_REQUEST>\n<USER_SETTINGS_CHANGE>\nThe user changed setting `Model Selection` from None to Gemini 3.7 Flash (High).\n</USER_SETTINGS_CHANGE>'
  })

  handleAntigravityLine(session, line)
  assert.equal(session.userTurns, 1)
  assert.equal(session.title, 'Implement test suite')
  assert.equal(session.model, 'Gemini 3.7 Flash (High)')
  assert.ok(session.tokens.input > 0)
})
