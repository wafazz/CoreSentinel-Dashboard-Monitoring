const path = require('path')
const { HOME, SENTINEL_DIR } = require('./config')

const PROVIDERS = {
  claude: {
    id: 'claude',
    name: 'Claude Code',
    vendor: 'Anthropic',
    color: 'var(--s7)',
    icon: '🟣',
    roots: [path.join(HOME, '.claude', 'projects')]
  },
  antigravity: {
    id: 'antigravity',
    name: 'Google Antigravity',
    vendor: 'Google',
    color: 'var(--s1)',
    icon: '🔵',
    roots: [
      path.join(HOME, '.gemini', 'antigravity-cli', 'brain'),
      path.join(HOME, '.antigravity', 'sessions')
    ]
  },
  gemini: {
    id: 'gemini',
    name: 'Gemini CLI',
    vendor: 'Google',
    color: 'var(--s3)',
    icon: '⚡',
    roots: [path.join(HOME, '.gemini', 'tmp')]
  },
  codex: {
    id: 'codex',
    name: 'OpenAI Codex',
    vendor: 'OpenAI',
    color: 'var(--s6)',
    icon: '🟢',
    roots: [
      path.join(HOME, '.codex', 'sessions'),
      path.join(HOME, '.codex')
    ]
  },
  cursor: {
    id: 'cursor',
    name: 'Cursor IDE',
    vendor: 'Anysphere',
    color: 'var(--s2)',
    icon: '🟠',
    roots: [path.join(HOME, '.cursor')]
  },
  copilot: {
    id: 'copilot',
    name: 'GitHub Copilot',
    vendor: 'GitHub',
    color: 'var(--s5)',
    icon: '🔷',
    roots: [path.join(HOME, '.copilot')]
  },
  coresentinel: {
    id: 'coresentinel',
    name: 'CoreSentinel',
    vendor: 'Daythree / Wafazz',
    color: 'var(--s4)',
    icon: '🛡️',
    roots: SENTINEL_DIR ? [path.join(SENTINEL_DIR, 'records')] : []
  }
}

module.exports = {
  PROVIDERS
}
