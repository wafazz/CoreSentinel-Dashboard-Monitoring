const fs = require('fs')
const path = require('path')
const os = require('os')

const HOME = os.homedir()
const ROOT_DIR = path.resolve(__dirname, '..')
const PUBLIC_DIR = path.join(ROOT_DIR, 'public')
const CONFIG_FILE = path.join(ROOT_DIR, 'iris-monitor.config.json')

function argValue(prefix) {
  const hit = process.argv.find(a => a.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : ''
}

function expandHome(p) {
  const t = String(p || '').trim().replace(/^["']|["']$/g, '')
  if (!t) return ''
  if (t === '~') return HOME
  if (t.startsWith('~/') || t.startsWith('~\\')) return path.join(HOME, t.slice(2))
  return path.resolve(t)
}

function isDir(p) {
  try { return fs.statSync(p).isDirectory() } catch (err) { return false }
}

function isFile(p) {
  try { return fs.statSync(p).isFile() } catch (err) { return false }
}

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))
  } catch (err) {
    return {}
  }
}

const CONFIG = loadConfig()

// CoreSentinel path candidates for auto-detection
const CS_CANDIDATES = [
  path.join(HOME, 'Desktop', 'CS'),
  path.join(HOME, 'Desktop', 'CoreSentinel'),
  path.join(HOME, 'OneDrive - Daythree Digital Berhad', 'Desktop', 'CS'),
  path.join(HOME, 'OneDrive - Daythree Digital Berhad', 'Desktop', 'CoreSentinel'),
  path.join(HOME, 'CoreSentinel'),
  path.join(HOME, '.coresentinel')
]

function resolveSentinel() {
  const sources = [
    ['--cs= flag', argValue('--cs=')],
    ['CORESENTINEL_PATH', process.env.CORESENTINEL_PATH],
    ['iris-monitor.config.json', CONFIG.coresentinelPath]
  ]
  for (const [source, raw] of sources) {
    if (!raw) continue
    const dir = expandHome(raw)
    return { dir, source, ok: isDir(dir) }
  }
  for (const dir of CS_CANDIDATES) {
    if (isDir(dir)) return { dir, source: 'auto-detected', ok: true }
  }
  return { dir: '', source: 'unset', ok: false }
}

const SENTINEL = resolveSentinel()
const SENTINEL_DIR = SENTINEL.dir

const PORT = Number(argValue('--port=')) || Number(CONFIG.port) || 7777
const MYR_RATE = Number(argValue('--myr=')) || Number(CONFIG.myrRate) || 4.25
const LIVE_MS = 120_000
const AGENT_LIVE_MS = 300_000
const AGENT_SCAN_DAYS = 7
const MAX_META_LINE = 2_000_000

// CoreSentinel squad roster (02-team-protocol.md)
const DEFAULT_ROSTER = [
  'Scout', 'Architect', 'Builder', 'Tester', 'Security', 'Reviewer',
  'Optimizer', 'DevOps', 'Migrator', 'Database', 'API', 'AI-Spec',
  'Debugger', 'Flaky-Fixer', 'Incident', 'Doc-Writer', 'Evolver'
]
const ROSTER = Array.isArray(CONFIG.roster) && CONFIG.roster.length
  ? CONFIG.roster.map(String)
  : DEFAULT_ROSTER

const ROSTER_SET = new Set(ROSTER.map(n => n.toLowerCase()))

module.exports = {
  HOME,
  ROOT_DIR,
  PUBLIC_DIR,
  CONFIG_FILE,
  CONFIG,
  SENTINEL,
  SENTINEL_DIR,
  PORT,
  MYR_RATE,
  LIVE_MS,
  AGENT_LIVE_MS,
  AGENT_SCAN_DAYS,
  MAX_META_LINE,
  ROSTER,
  ROSTER_SET,
  argValue,
  expandHome,
  isDir,
  isFile
}
