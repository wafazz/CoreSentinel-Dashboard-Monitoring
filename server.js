const http = require('http')
const fs = require('fs')
const fsp = require('fs/promises')
const path = require('path')
const os = require('os')

const HOME = os.homedir()
const PUBLIC_DIR = path.join(__dirname, 'public')
const CONFIG_FILE = path.join(__dirname, 'iris-monitor.config.json')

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
  try { return fs.statSync(p).isDirectory() } catch { return false }
}

function isFile(p) {
  try { return fs.statSync(p).isFile() } catch { return false }
}

function loadConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) } catch { return {} }
}

const CONFIG = loadConfig()

// CoreSentinel path resolution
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

// Multi-AI Pricing table (USD per 1M tokens)
const PRICING = {
  // Anthropic Claude
  'claude-3-7-sonnet': { in: 3.0, out: 15.0, name: 'Claude 3.7 Sonnet', provider: 'claude' },
  'claude-3-7-sonnet-20250219': { in: 3.0, out: 15.0, name: 'Claude 3.7 Sonnet', provider: 'claude' },
  'claude-3-5-sonnet': { in: 3.0, out: 15.0, name: 'Claude 3.5 Sonnet', provider: 'claude' },
  'claude-3-5-sonnet-20241022': { in: 3.0, out: 15.0, name: 'Claude 3.5 Sonnet', provider: 'claude' },
  'claude-3-5-haiku': { in: 0.8, out: 4.0, name: 'Claude 3.5 Haiku', provider: 'claude' },
  'claude-3-5-haiku-20241022': { in: 0.8, out: 4.0, name: 'Claude 3.5 Haiku', provider: 'claude' },
  'claude-3-opus': { in: 15.0, out: 75.0, name: 'Claude 3 Opus', provider: 'claude' },
  'claude-opus-5': { in: 5.0, out: 25.0, name: 'Claude Opus 5', provider: 'claude' },
  'claude-opus-4-8': { in: 5.0, out: 25.0, name: 'Claude Opus 4.8', provider: 'claude' },
  'claude-opus-4-7': { in: 5.0, out: 25.0, name: 'Claude Opus 4.7', provider: 'claude' },
  'claude-opus-4-6': { in: 5.0, out: 25.0, name: 'Claude Opus 4.6', provider: 'claude' },
  'claude-opus-4-5': { in: 5.0, out: 25.0, name: 'Claude Opus 4.5', provider: 'claude' },
  'claude-sonnet-5': { in: 3.0, out: 15.0, name: 'Claude Sonnet 5', provider: 'claude' },
  'claude-sonnet-4-6': { in: 3.0, out: 15.0, name: 'Claude Sonnet 4.6', provider: 'claude' },
  'claude-sonnet-4-5': { in: 3.0, out: 15.0, name: 'Claude Sonnet 4.5', provider: 'claude' },
  'claude-haiku-4-5': { in: 1.0, out: 5.0, name: 'Claude Haiku 4.5', provider: 'claude' },
  'claude-fable-5': { in: 10.0, out: 50.0, name: 'Claude Fable 5', provider: 'claude' },
  'claude-mythos-5': { in: 10.0, out: 50.0, name: 'Claude Mythos 5', provider: 'claude' },

  // Google Gemini / Antigravity
  'gemini-3.7-flash': { in: 0.10, out: 0.40, name: 'Gemini 3.7 Flash', provider: 'gemini' },
  'gemini 3.7 flash': { in: 0.10, out: 0.40, name: 'Gemini 3.7 Flash', provider: 'gemini' },
  'gemini 3.7 flash (high)': { in: 0.10, out: 0.40, name: 'Gemini 3.7 Flash (High)', provider: 'gemini' },
  'gemini-3.7-pro': { in: 1.25, out: 5.0, name: 'Gemini 3.7 Pro', provider: 'gemini' },
  'gemini-2.5-pro': { in: 1.25, out: 5.0, name: 'Gemini 2.5 Pro', provider: 'gemini' },
  'gemini-2.5-flash': { in: 0.075, out: 0.30, name: 'Gemini 2.5 Flash', provider: 'gemini' },
  'gemini-2.0-flash': { in: 0.10, out: 0.40, name: 'Gemini 2.0 Flash', provider: 'gemini' },
  'gemini-2.0-flash-exp': { in: 0.10, out: 0.40, name: 'Gemini 2.0 Flash Exp', provider: 'gemini' },
  'gemini-1.5-pro': { in: 1.25, out: 5.0, name: 'Gemini 1.5 Pro', provider: 'gemini' },
  'gemini-1.5-flash': { in: 0.075, out: 0.30, name: 'Gemini 1.5 Flash', provider: 'gemini' },
  'gemini': { in: 0.10, out: 0.40, name: 'Gemini 3.7 Flash', provider: 'gemini' },

  // OpenAI Codex / Models
  'gpt-4o': { in: 2.50, out: 10.0, name: 'GPT-4o', provider: 'codex' },
  'gpt-4o-mini': { in: 0.15, out: 0.60, name: 'GPT-4o Mini', provider: 'codex' },
  'o1': { in: 15.0, out: 60.0, name: 'OpenAI o1', provider: 'codex' },
  'o1-preview': { in: 15.0, out: 60.0, name: 'OpenAI o1 Preview', provider: 'codex' },
  'o1-mini': { in: 1.10, out: 4.40, name: 'OpenAI o1 Mini', provider: 'codex' },
  'o3-mini': { in: 1.10, out: 4.40, name: 'OpenAI o3 Mini', provider: 'codex' },
  'gpt-4-turbo': { in: 10.0, out: 30.0, name: 'GPT-4 Turbo', provider: 'codex' },
  'codex': { in: 2.50, out: 10.0, name: 'OpenAI Codex', provider: 'codex' },

  // DeepSeek / Open Standard
  'deepseek-chat': { in: 0.14, out: 0.28, name: 'DeepSeek V3', provider: 'generic' },
  'deepseek-reasoner': { in: 0.55, out: 2.19, name: 'DeepSeek R1', provider: 'generic' }
}

const DEFAULT_PRICE = { in: 2.5, out: 10.0, name: 'Default Model', provider: 'generic' }

function priceFor(model, speed) {
  const raw = String(model || '').toLowerCase().replace(/\[[^\]]*\]\s*$/, '').trim()
  for (const [key, p] of Object.entries(PRICING)) {
    if (raw.includes(key.toLowerCase())) return p
  }
  return PRICING[raw] || DEFAULT_PRICE
}

function usdFor(usage, model) {
  const p = priceFor(model)
  const inTok = usage.input_tokens || usage.prompt_tokens || usage.input || 0
  const outTok = usage.output_tokens || usage.completion_tokens || usage.output || 0
  const cc = usage.cache_creation || {}
  const w5 = cc.ephemeral_5m_input_tokens || 0
  const w1 = cc.ephemeral_1h_input_tokens || 0
  const declared = usage.cache_creation_input_tokens || usage.cacheWrite || 0
  const wRest = Math.max(0, declared - w5 - w1)
  const read = usage.cache_read_input_tokens || usage.cached_input_tokens || usage.cacheRead || 0
  return (
    inTok * p.in +
    outTok * p.out +
    read * p.in * 0.1 +
    (w5 + wRest) * p.in * 1.25 +
    w1 * p.in * 2
  ) / 1e6
}

function emptyTokens() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
}

function hourKey(ts) { return String(ts || '').slice(0, 13) }
function dayKey(ts) { return String(ts || '').slice(0, 10) }

// AI Provider definitions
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

// Global active sessions map
const sessions = new Map()
const startedAt = Date.now()
let memory = { projects: [] }
let telemetryData = { metrics: [], events: [], totalEvents: 0 }
let scanInfo = { files: 0, ms: 0, at: 0, providers: {} }

function toolDetail(name, input) {
  if (!input) return ''
  if (typeof input === 'string') return input.slice(0, 90)
  if (typeof input !== 'object') return ''

  // Claude & generic tools
  if (name === 'Bash' || name === 'run_command') {
    const cmd = String(input.command || input.CommandLine || '')
    return cmd.replace(/^cd\s+("[^"]*"|'[^']*'|\S+)\s*(?:&&|;)?\s*/, '')
      .replace(/\s+/g, ' ')
      .slice(0, 90)
  }
  if (name === 'Agent') return String(input.description || '')
  if (name === 'view_file') return path.basename(String(input.AbsolutePath || input.file_path || ''))
  if (name === 'replace_file_content' || name === 'write_to_file') return path.basename(String(input.TargetFile || input.file_path || ''))
  if (name === 'list_dir') return path.basename(String(input.DirectoryPath || ''))
  if (name === 'grep_search') return String(input.Query || input.pattern || '').slice(0, 60)
  if (name === 'schedule') return String(input.Prompt || '').slice(0, 60)
  if (name === 'manage_task') return `${input.Action || ''} ${input.TaskId || ''}`.trim()
  if (name === 'invoke_subagent') {
    const s = Array.isArray(input.Subagents) && input.Subagents[0]
    return s ? `${s.Role || s.TypeName}: ${(s.Prompt || '').slice(0, 50)}` : 'subagent'
  }
  if (input.file_path) return String(input.file_path).split(/[/\\]/).slice(-2).join('/')
  if (input.pattern) return String(input.pattern).slice(0, 60)
  if (input.prompt) return String(input.prompt).replace(/\s+/g, ' ').slice(0, 70)
  return ''
}

function newSession(file, provider, dirName) {
  return {
    id: path.basename(file, '.jsonl'),
    file,
    provider: provider.id,
    providerName: provider.name,
    providerIcon: provider.icon,
    providerColor: provider.color,
    dirName: dirName || '',
    project: dirName ? (dirName.split('-').pop() || dirName) : 'General',
    cwd: '',
    branch: '',
    model: '',
    version: '',
    title: '',
    firstTs: '',
    lastTs: '',
    mtime: 0,
    tokens: emptyTokens(),
    cost: 0,
    tools: {},
    toolCalls: 0,
    userTurns: 0,
    assistantTurns: 0,
    hourly: new Map(),
    daily: new Map(),
    recent: [],
    agentCalls: new Map(),
    resolvedTools: new Set(),
    asyncLaunch: new Set(),
    agentDone: new Map(),
    agents: [],
    agentMtime: 0,
    offset: 0,
    tail: ''
  }
}

function shouldParse(line) {
  if (line.length < 10) return false
  if (line.length > MAX_META_LINE) return false
  return true
}

const TASK_NOTE = /<task-id>([A-Za-z0-9]+)<\/task-id>/g

function noteAgentDone(s, text, ts) {
  if (typeof text !== 'string' || !text.includes('<task-notification>')) return
  const at = Date.parse(ts || '') || Date.now()
  let m
  TASK_NOTE.lastIndex = 0
  while ((m = TASK_NOTE.exec(text))) {
    s.agentDone.set(m[1], Math.max(at, s.agentDone.get(m[1]) || 0))
  }
}

function bump(map, key, tok, cost) {
  if (!key) return
  const cur = map.get(key)
  if (cur) { cur.tok += tok; cur.cost += cost }
  else map.set(key, { tok, cost })
}

// Handle Claude-style JSONL lines
function handleClaudeLine(s, line) {
  if (!shouldParse(line)) return
  let d
  try { d = JSON.parse(line) } catch { return }
  const type = d.type

  if (type === 'ai-title') {
    if (d.aiTitle) s.title = d.aiTitle
    return
  }
  if (type === 'queue-operation') {
    noteAgentDone(s, d.content, d.timestamp)
    return
  }
  if (d.isSidechain) return

  const ts = d.timestamp
  if (ts) {
    if (!s.firstTs || ts < s.firstTs) s.firstTs = ts
    if (ts > s.lastTs) s.lastTs = ts
  }
  if (d.cwd) {
    s.cwd = d.cwd
    s.project = path.basename(d.cwd) || s.project
  }
  if (d.gitBranch) s.branch = d.gitBranch
  if (d.version) s.version = d.version

  if (type === 'user') {
    s.userTurns++
    const content = d.message && d.message.content
    if (typeof content === 'string') {
      noteAgentDone(s, content, ts)
      if (!s.title) {
        const m = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(content)
        s.title = m ? m[1].trim().split('\n')[0].slice(0, 80) : content.split('\n')[0].slice(0, 80)
      }
    }
    if (Array.isArray(content)) {
      for (const b of content) {
        if (!b || b.type !== 'tool_result' || !b.tool_use_id) continue
        s.resolvedTools.add(b.tool_use_id)
        const inner = Array.isArray(b.content)
          ? b.content.map(x => (x && typeof x.text === 'string' ? x.text : '')).join('')
          : typeof b.content === 'string' ? b.content : ''
        if (inner.includes('Async agent launched')) s.asyncLaunch.add(b.tool_use_id)
        noteAgentDone(s, inner, ts)
      }
    }
    return
  }

  if (type !== 'assistant') return
  s.assistantTurns++

  const msg = d.message || {}
  if (msg.model) s.model = msg.model

  const u = msg.usage
  if (u) {
    const cost = usdFor(u, msg.model || s.model)
    const inTok = u.input_tokens || 0
    const outTok = u.output_tokens || 0
    const rTok = u.cache_read_input_tokens || 0
    const wTok = u.cache_creation_input_tokens || 0
    const tok = inTok + outTok + rTok + wTok
    s.tokens.input += inTok
    s.tokens.output += outTok
    s.tokens.cacheRead += rTok
    s.tokens.cacheWrite += wTok
    s.cost += cost
    if (ts) {
      bump(s.hourly, hourKey(ts), tok, cost)
      bump(s.daily, dayKey(ts), tok, cost)
    }
  }

  for (const b of msg.content || []) {
    if (!b || b.type !== 'tool_use') continue
    s.tools[b.name] = (s.tools[b.name] || 0) + 1
    s.toolCalls++
    s.recent.push({ ts, tool: b.name, detail: toolDetail(b.name, b.input) })
    if (s.recent.length > 60) s.recent.splice(0, s.recent.length - 60)
    if (b.name === 'Agent') {
      s.agentCalls.set(b.id, { id: b.id, ts, description: (b.input && b.input.description) || '' })
    }
  }
}

// Handle Google Antigravity / Gemini CLI JSONL lines
function handleAntigravityLine(s, line) {
  if (!shouldParse(line)) return
  let d
  try { d = JSON.parse(line) } catch { return }

  const ts = d.created_at || d.timestamp || d.time
  if (ts) {
    if (!s.firstTs || ts < s.firstTs) s.firstTs = ts
    if (ts > s.lastTs) s.lastTs = ts
  }

  const type = d.type
  const content = d.content || ''

  if (type === 'USER_INPUT' || d.source === 'USER_EXPLICIT') {
    s.userTurns++
    if (content) {
      if (!s.title) {
        const req = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(content)
        s.title = req ? req[1].trim().split('\n')[0].slice(0, 80) : content.split('\n')[0].slice(0, 80)
      }
      const m1 = /`Model Selection` from .* to (.*?)\./i.exec(content)
      const m2 = /Model Selection\` from .* to (.*?)\./i.exec(content)
      if (m1) s.model = m1[1].trim()
      else if (m2) s.model = m2[1].trim()
      else if (!s.model) s.model = 'Gemini 3.7 Flash'

      // Tokens estimate if no usage block
      const inTok = Math.round(content.length / 3.8)
      s.tokens.input += inTok
      const cost = (inTok * 0.10) / 1e6
      s.cost += cost
      if (ts) {
        bump(s.hourly, hourKey(ts), inTok, cost)
        bump(s.daily, dayKey(ts), inTok, cost)
      }
    }
    return
  }

  if (type === 'PLANNER_RESPONSE' || d.source === 'MODEL') {
    s.assistantTurns++
    if (!s.model) s.model = 'Gemini 3.7 Flash'

    const outText = (d.thinking || '') + (content || '')
    const outTok = Math.round(outText.length / 3.8)
    s.tokens.output += outTok
    const cost = (outTok * 0.40) / 1e6
    s.cost += cost
    if (ts) {
      bump(s.hourly, hourKey(ts), outTok, cost)
      bump(s.daily, dayKey(ts), outTok, cost)
    }

    if (Array.isArray(d.tool_calls)) {
      for (const tc of d.tool_calls) {
        if (!tc || !tc.name) continue
        const name = tc.name
        s.tools[name] = (s.tools[name] || 0) + 1
        s.toolCalls++
        const args = tc.args || {}
        s.recent.push({ ts, tool: name, detail: toolDetail(name, args) })
        if (s.recent.length > 60) s.recent.splice(0, s.recent.length - 60)

        // Try extracting project / CWD
        if (!s.cwd && args) {
          const cand = args.Cwd || args.DirectoryPath || args.SearchPath || (args.AbsolutePath && path.dirname(args.AbsolutePath))
          if (cand && typeof cand === 'string') {
            s.cwd = cand.replace(/^["']|["']$/g, '')
            s.project = path.basename(s.cwd) || s.project
          }
        }

        // Subagent detection via invoke_subagent
        if (name === 'invoke_subagent' && args.Subagents && Array.isArray(args.Subagents)) {
          for (const sub of args.Subagents) {
            const roleName = sub.Role || sub.TypeName || 'Specialist'
            const taskId = `${s.id}-${roleName}-${Date.now()}`
            const label = agentLabel(roleName, sub.TypeName)
            s.agents.push({
              id: taskId,
              name: label.name,
              named: label.named,
              task: sub.Prompt ? sub.Prompt.slice(0, 100) : roleName,
              type: sub.TypeName || 'subagent',
              description: sub.Prompt || '',
              mtime: Date.parse(ts || '') || Date.now(),
              size: 0,
              toolCalls: 1,
              scanned: true,
              lastTool: { tool: 'invoke_subagent', detail: roleName, ts },
              done: false
            })
          }
        }
      }
    }
    return
  }

  // Generic usage block if present
  if (d.usage) {
    const u = d.usage
    const inTok = u.input_tokens || u.prompt_tokens || 0
    const outTok = u.output_tokens || u.completion_tokens || 0
    s.tokens.input = Math.max(s.tokens.input, inTok)
    s.tokens.output = Math.max(s.tokens.output, outTok)
  }
}

// General line dispatcher
function handleLine(s, line) {
  if (s.provider === 'claude') {
    handleClaudeLine(s, line)
  } else {
    handleAntigravityLine(s, line)
  }
}

function readRange(file, start, end) {
  return new Promise((resolve, reject) => {
    if (end <= start) return resolve('')
    const chunks = []
    fs.createReadStream(file, { start, end: end - 1, encoding: 'utf8' })
      .on('data', c => chunks.push(c))
      .on('end', () => resolve(chunks.join('')))
      .on('error', reject)
  })
}

async function ingest(s) {
  let st
  try { st = await fsp.stat(s.file) } catch { return false }
  s.mtime = st.mtimeMs
  if (st.size === s.offset) return false
  if (st.size < s.offset) {
    const prov = PROVIDERS[s.provider] || PROVIDERS.claude
    Object.assign(s, newSession(s.file, prov, s.dirName))
    st = await fsp.stat(s.file)
  }
  const text = await readRange(s.file, s.offset, st.size)
  s.offset = st.size
  s.tail += text
  const lines = s.tail.split('\n')
  s.tail = lines.pop() || ''
  for (const line of lines) handleLine(s, line)
  return true
}

function agentLabel(description, agentType) {
  const desc = String(description || '').trim()
  const m = /^([A-Za-z][A-Za-z0-9_-]{1,18})\s*[:—–-]\s*/.exec(desc)
  if (m && ROSTER_SET.has(m[1].toLowerCase())) {
    return { name: m[1], named: true, task: desc.slice(m[0].length) }
  }
  if (m) return { name: m[1], named: false, task: desc.slice(m[0].length) }
  if (agentType && ROSTER_SET.has(agentType.toLowerCase())) {
    return { name: agentType, named: true, task: desc }
  }
  return { name: agentType || 'Specialist', named: false, task: desc }
}

function countMatches(text, needle) {
  let n = 0
  let i = text.indexOf(needle)
  while (i !== -1) { n++; i = text.indexOf(needle, i + needle.length) }
  return n
}

function countListItems(text, heading) {
  const head = new RegExp(`^#{1,6}[ \\t]+${heading}[ \\t]*$`, 'im').exec(text)
  if (!head) return 0
  const rest = text.slice(head.index + head[0].length)
  const next = /^#{1,6}[ \t]+/m.exec(rest)
  const body = next ? rest.slice(0, next.index) : rest
  return body.split('\n').filter(l => /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\S/.test(l)).length
}

function lastToolFrom(text) {
  const lines = text.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (!line.includes('"tool_use"') && !line.includes('"tool_calls"')) continue
    let d
    try { d = JSON.parse(line) } catch { continue }
    const blocks = (d.message && d.message.content) || d.tool_calls || []
    for (let j = blocks.length - 1; j >= 0; j--) {
      const b = blocks[j]
      if (b && (b.type === 'tool_use' || b.name)) {
        return { tool: b.name, detail: toolDetail(b.name, b.input || b.args), ts: d.timestamp || d.created_at }
      }
    }
  }
  return null
}

function agentStatus(a, now) {
  if (a.done) return 'done'
  if (!a.mtime) return 'idle'
  return now - a.mtime < AGENT_LIVE_MS ? 'running' : 'stalled'
}

async function loadClaudeSubagents(s) {
  const dir = path.join(path.dirname(s.file), s.id, 'subagents')
  let entries
  try { entries = await fsp.readdir(dir) } catch { return }
  const metas = entries.filter(f => f.endsWith('.meta.json'))
  const cache = new Map(s.agents.map(a => [a.id, a]))
  const out = []
  for (const metaFile of metas) {
    const base = metaFile.replace(/\.meta\.json$/, '')
    let meta = {}
    try { meta = JSON.parse(await fsp.readFile(path.join(dir, metaFile), 'utf8')) } catch { continue }
    const jsonl = path.join(dir, base + '.jsonl')
    let st = null
    try { st = await fsp.stat(jsonl) } catch { }
    let spawnedAt = 0
    try { spawnedAt = (await fsp.stat(path.join(dir, metaFile))).mtimeMs } catch { }
    const label = agentLabel(meta.description, meta.agentType)
    const agent = {
      id: base,
      name: label.name,
      named: label.named,
      task: label.task,
      type: meta.agentType || '',
      description: meta.description || '',
      toolUseId: meta.toolUseId || '',
      depth: meta.spawnDepth || 1,
      mtime: st ? st.mtimeMs : spawnedAt,
      size: st ? st.size : 0,
      toolCalls: 0,
      scanned: false,
      lastTool: null,
      done: false
    }
    const prev = cache.get(base)
    const deep = st && Date.now() - st.mtimeMs < AGENT_SCAN_DAYS * 86400_000
    if (prev && prev.scanned && prev.size === agent.size) {
      agent.toolCalls = prev.toolCalls
      agent.lastTool = prev.lastTool
      agent.scanned = true
    } else if (deep && st.size < 8_000_000) {
      try {
        const text = await fsp.readFile(jsonl, 'utf8')
        agent.toolCalls = countMatches(text, '"type":"tool_use"')
        agent.lastTool = lastToolFrom(text.slice(-120_000))
        agent.scanned = true
      } catch { }
    }
    const notifiedAt = s.agentDone.get(base.replace(/^agent-/, '')) || 0
    const returned = agent.toolUseId &&
      s.resolvedTools.has(agent.toolUseId) &&
      !s.asyncLaunch.has(agent.toolUseId)
    agent.done = !!returned || (notifiedAt > 0 && agent.mtime <= notifiedAt + 2000)
    out.push(agent)
  }
  out.sort((a, b) => b.mtime - a.mtime)
  s.agents = out
  s.agentMtime = out.length ? out[0].mtime : 0
}

// Multi-AI Scanner
async function scanAll() {
  const t0 = Date.now()
  let files = 0
  const provCounts = {}

  // 1. Scan Claude Code
  const claudeRoot = PROVIDERS.claude.roots[0]
  if (isDir(claudeRoot)) {
    let dirs = []
    try { dirs = await fsp.readdir(claudeRoot) } catch { }
    for (const dir of dirs) {
      const full = path.join(claudeRoot, dir)
      let entries = []
      try { entries = await fsp.readdir(full) } catch { continue }
      for (const entry of entries) {
        if (!entry.endsWith('.jsonl')) continue
        const file = path.join(full, entry)
        let s = sessions.get(file)
        if (!s) { s = newSession(file, PROVIDERS.claude, dir); sessions.set(file, s) }
        await ingest(s)
        await loadClaudeSubagents(s)
        files++
        provCounts.claude = (provCounts.claude || 0) + 1
      }
    }
  }

  // 2. Scan Google Antigravity / Gemini CLI Brain
  const geminiBrain = PROVIDERS.antigravity.roots[0]
  if (isDir(geminiBrain)) {
    let convs = []
    try { convs = await fsp.readdir(geminiBrain) } catch { }
    for (const convId of convs) {
      const logFile = path.join(geminiBrain, convId, '.system_generated', 'logs', 'transcript.jsonl')
      if (!isFile(logFile)) continue
      let s = sessions.get(logFile)
      if (!s) { s = newSession(logFile, PROVIDERS.antigravity, convId); sessions.set(logFile, s) }
      await ingest(s)
      files++
      provCounts.antigravity = (provCounts.antigravity || 0) + 1
    }
  }

  // 3. Scan other configured AI sources
  if (Array.isArray(CONFIG.aiSources)) {
    for (const src of CONFIG.aiSources) {
      const sPath = expandHome(src.path)
      if (!isDir(sPath)) continue
      const prov = PROVIDERS[src.id] || { id: src.id, name: src.name || src.id, vendor: 'Custom', color: 'var(--s5)', icon: '🤖' }
      let entries = []
      try { entries = await fsp.readdir(sPath) } catch { continue }
      for (const entry of entries) {
        if (!entry.endsWith('.jsonl')) continue
        const file = path.join(sPath, entry)
        let s = sessions.get(file)
        if (!s) { s = newSession(file, prov, path.basename(sPath)); sessions.set(file, s) }
        await ingest(s)
        files++
        provCounts[prov.id] = (provCounts[prov.id] || 0) + 1
      }
    }
  }

  scanInfo = { files, ms: Date.now() - t0, at: Date.now(), providers: provCounts }
}

async function refreshFile(file) {
  const s = sessions.get(file)
  if (!s) return scanAll()
  await ingest(s)
  if (s.provider === 'claude') await loadClaudeSubagents(s)
}

// CoreSentinel Progress and Telemetry Scanner
async function scanSentinel() {
  const out = { projects: [] }
  if (!SENTINEL_DIR) { memory = out; return }

  // 1. Projects Progress
  const dir = path.join(SENTINEL_DIR, 'Projects')
  let files = []
  try { files = await fsp.readdir(dir) } catch { }
  for (const f of files.filter(x => x.endsWith('.md') && !x.startsWith('_'))) {
    let text = ''
    try { text = await fsp.readFile(path.join(dir, f), 'utf8') } catch { continue }
    const clean = countMatches(text, '[✔]')
    const broken = countMatches(text, '[â')
    let done = clean + broken
    let pending = countMatches(text, '[ ]')
    if (!done && !pending) {
      done = countListItems(text, 'Completed')
      pending = countListItems(text, 'Remaining')
    }
    if (!done && !pending) continue
    const heading = /^#\s+(.+)$/m.exec(text)
    out.projects.push({
      file: f,
      title: heading ? heading[1].trim() : f.replace(/\.md$/, ''),
      done,
      pending,
      total: done + pending,
      pct: done + pending ? Math.round((done / (done + pending)) * 100) : 0,
      mojibake: broken
    })
  }
  out.projects.sort((a, b) => b.total - a.total)
  memory = out

  // 2. Telemetry Records (metrics.jsonl & events.jsonl)
  const recDir = path.join(SENTINEL_DIR, 'records')
  const metricsFile = path.join(recDir, 'metrics.jsonl')
  const eventsFile = path.join(recDir, 'events.jsonl')
  const metrics = []
  const events = []

  if (isFile(metricsFile)) {
    try {
      const lines = (await fsp.readFile(metricsFile, 'utf8')).trim().split('\n')
      for (const line of lines.slice(-20)) {
        try { metrics.push(JSON.parse(line)) } catch { }
      }
    } catch { }
  }

  if (isFile(eventsFile)) {
    try {
      const lines = (await fsp.readFile(eventsFile, 'utf8')).trim().split('\n')
      for (const line of lines.slice(-20)) {
        try { events.push(JSON.parse(line)) } catch { }
      }
    } catch { }
  }

  telemetryData = { metrics, events, totalEvents: events.length }
}

function mergeBuckets(getter, limit) {
  const acc = new Map()
  for (const s of sessions.values()) {
    for (const [k, v] of getter(s)) bump(acc, k, v.tok, v.cost)
  }
  return [...acc.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .slice(-limit)
    .map(([k, v]) => ({ k, tok: v.tok, cost: v.cost }))
}

function activeMs(s) {
  return Math.max(s.mtime, s.agentMtime || 0)
}

function sessionLive(s, now) {
  return now - s.mtime < LIVE_MS || s.agents.some(a => agentStatus(a, now) === 'running')
}

function sessionCard(s, withDetail, now) {
  const card = {
    id: s.id,
    provider: s.provider,
    providerName: s.providerName,
    providerIcon: s.providerIcon,
    providerColor: s.providerColor,
    project: path.basename(s.cwd || s.project || 'General').replace(/^["']|["']$/g, ''),
    cwd: s.cwd,
    branch: s.branch,
    model: s.model || (s.provider === 'claude' ? 'Claude 3.7 Sonnet' : 'Gemini 3.7 Flash'),
    title: s.title || s.project,
    lastTs: s.lastTs,
    mtime: activeMs(s),
    tokens: s.tokens,
    cost: s.cost,
    toolCalls: s.toolCalls,
    userTurns: s.userTurns,
    agentCount: s.agents.length,
    running: s.agents.filter(a => agentStatus(a, now) === 'running').length
  }
  if (withDetail) {
    card.recent = s.recent.slice(-25).reverse()
    card.tools = s.tools
    card.agents = s.agents.slice(0, 24).map(a => ({ ...a, status: agentStatus(a, now) }))
    card.firstTs = s.firstTs
  }
  return card
}

function buildBoard(now) {
  const named = new Map()
  const tasks = []
  for (const s of sessions.values()) {
    for (const a of s.agents) {
      const entry = {
        name: a.name,
        task: a.task,
        type: a.type,
        description: a.description,
        status: agentStatus(a, now),
        mtime: a.mtime,
        toolCalls: a.toolCalls,
        scanned: a.scanned,
        lastTool: a.lastTool,
        project: path.basename(s.cwd || s.project || 'General').replace(/^["']|["']$/g, ''),
        sessionId: s.id,
        provider: s.provider,
        providerIcon: s.providerIcon
      }
      if (a.named) {
        const key = a.name.toLowerCase()
        const prev = named.get(key)
        const better = !prev ||
          (entry.status === 'running' && prev.status !== 'running') ||
          (entry.status === 'running' === (prev.status === 'running') && entry.mtime > prev.mtime)
        if (better) {
          if (prev && prev.status === 'running') tasks.push(prev)
          named.set(key, entry)
        } else if (entry.status === 'running') {
          tasks.push(entry)
        }
      } else {
        tasks.push(entry)
      }
    }
  }
  const roster = ROSTER.map(name => {
    const hit = named.get(name.toLowerCase())
    return hit
      ? { ...hit, name, roster: true }
      : { name, roster: true, status: 'idle', mtime: 0, toolCalls: 0, scanned: true, provider: 'coresentinel', providerIcon: '🛡️' }
  })
  tasks.sort((a, b) => (b.status === 'running') - (a.status === 'running') || b.mtime - a.mtime)
  return { roster, tasks: tasks.slice(0, 16), taskCount: tasks.length }
}

function snapshot() {
  const now = Date.now()
  const all = [...sessions.values()]
  const totals = { tokens: emptyTokens(), cost: 0, toolCalls: 0 }
  const projects = new Map()
  const models = new Map()
  const providerStats = new Map()
  const today = dayKey(new Date().toISOString())
  let todayTok = 0
  let todayCost = 0

  for (const s of all) {
    totals.tokens.input += s.tokens.input
    totals.tokens.output += s.tokens.output
    totals.tokens.cacheRead += s.tokens.cacheRead
    totals.tokens.cacheWrite += s.tokens.cacheWrite
    totals.cost += s.cost
    totals.toolCalls += s.toolCalls

    const d = s.daily.get(today)
    if (d) { todayTok += d.tok; todayCost += d.cost }

    const key = path.basename(s.cwd || s.project || 'General').replace(/^["']|["']$/g, '')
    const p = projects.get(key) || { name: key, sessions: 0, tok: 0, cost: 0, lastTs: '', toolCalls: 0, providers: new Set() }
    p.sessions++
    p.tok += s.tokens.input + s.tokens.output + s.tokens.cacheRead + s.tokens.cacheWrite
    p.cost += s.cost
    p.toolCalls += s.toolCalls
    if (s.provider) p.providers.add(s.provider)
    if (s.lastTs > p.lastTs) p.lastTs = s.lastTs
    projects.set(key, p)

    const modelName = s.model || (s.provider === 'claude' ? 'Claude 3.7 Sonnet' : 'Gemini 3.7 Flash')
    const m = models.get(modelName) || { name: modelName, sessions: 0, tok: 0, cost: 0, provider: s.provider }
    m.sessions++
    m.tok += s.tokens.input + s.tokens.output + s.tokens.cacheRead + s.tokens.cacheWrite
    m.cost += s.cost
    models.set(modelName, m)

    const provKey = s.provider || 'claude'
    const pv = providerStats.get(provKey) || {
      id: provKey,
      name: s.providerName || provKey,
      vendor: (PROVIDERS[provKey] && PROVIDERS[provKey].vendor) || 'AI',
      icon: s.providerIcon || '🤖',
      color: s.providerColor || 'var(--s1)',
      sessions: 0,
      liveCount: 0,
      tokens: emptyTokens(),
      tok: 0,
      todayTok: 0,
      cost: 0,
      todayCost: 0,
      toolCalls: 0,
      todayToolCalls: 0,
      tools: {},
      lastActive: 0
    }
    pv.sessions++
    pv.tokens.input += s.tokens.input
    pv.tokens.output += s.tokens.output
    pv.tokens.cacheRead += s.tokens.cacheRead
    pv.tokens.cacheWrite += s.tokens.cacheWrite
    const sTotalTok = s.tokens.input + s.tokens.output + s.tokens.cacheRead + s.tokens.cacheWrite
    pv.tok += sTotalTok
    pv.cost += s.cost
    pv.toolCalls += s.toolCalls
    if (s.mtime > pv.lastActive) pv.lastActive = s.mtime
    if (sessionLive(s, now)) pv.liveCount++

    if (d) {
      pv.todayTok += d.tok
      pv.todayCost += d.cost
    }

    for (const [tName, tCount] of Object.entries(s.tools || {})) {
      pv.tools[tName] = (pv.tools[tName] || 0) + tCount
    }

    providerStats.set(provKey, pv)
  }

  // Format top tools for each provider
  for (const pv of providerStats.values()) {
    pv.topTools = Object.entries(pv.tools)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, count]) => ({ name, count }))
  }

  const live = all.filter(s => sessionLive(s, now)).sort((a, b) => activeMs(b) - activeMs(a))
  const recentSessions = all.filter(s => s.assistantTurns > 0 || s.userTurns > 0).sort((a, b) => activeMs(b) - activeMs(a)).slice(0, 40)
  const board = buildBoard(now)

  return {
    now,
    uptime: now - startedAt,
    myrRate: MYR_RATE,
    liveWindow: LIVE_MS,
    scan: scanInfo,
    totals,
    today: { tok: todayTok, cost: todayCost },
    live: live.slice(0, 5).map(s => sessionCard(s, true, now)),
    liveCount: live.length,
    sessions: recentSessions.map(s => sessionCard(s, false, now)),
    sessionCount: all.length,
    board: board.roster,
    tasks: board.tasks,
    agentsRunning: all.reduce((n, s) =>
      n + s.agents.filter(a => agentStatus(a, now) === 'running').length, 0),
    taskCount: board.taskCount,
    hourly: mergeBuckets(s => s.hourly, 48),
    daily: mergeBuckets(s => s.daily, 30),
    projects: [...projects.values()].map(p => ({ ...p, providers: [...p.providers] })).sort((a, b) => b.cost - a.cost),
    models: [...models.values()].sort((a, b) => b.cost - a.cost),
    providers: [...providerStats.values()].sort((a, b) => b.cost - a.cost),
    memory,
    telemetry: telemetryData,
    sentinel: { dir: SENTINEL_DIR, source: SENTINEL.source, ok: SENTINEL.ok }
  }
}

const clients = new Set()
let pushTimer = null

function broadcast() {
  if (!clients.size) return
  const payload = 'data: ' + JSON.stringify(snapshot()) + '\n\n'
  for (const res of clients) {
    try { res.write(payload) } catch { clients.delete(res) }
  }
}

function schedulePush() {
  if (pushTimer) return
  pushTimer = setTimeout(() => { pushTimer = null; broadcast() }, 400)
}

const dirty = new Set()
let workTimer = null

function queueWork(file) {
  if (file) dirty.add(file)
  if (workTimer) return
  workTimer = setTimeout(async () => {
    workTimer = null
    const batch = [...dirty]
    dirty.clear()
    if (!batch.length) await scanAll()
    else for (const f of batch) await refreshFile(f)
    schedulePush()
  }, 350)
}

// Multi-Directory Watcher
function watchAll() {
  // Watch Claude
  const claudeRoot = PROVIDERS.claude.roots[0]
  if (isDir(claudeRoot)) {
    try {
      fs.watch(claudeRoot, { recursive: true }, (_ev, rel) => {
        if (!rel) return queueWork(null)
        const parts = rel.split(path.sep)
        if (parts.length >= 2 && parts[1].endsWith('.jsonl')) {
          return queueWork(path.join(claudeRoot, parts[0], parts[1]))
        }
        queueWork(null)
      })
    } catch { }
  }

  // Watch Antigravity / Gemini Brain
  const geminiBrain = PROVIDERS.antigravity.roots[0]
  if (isDir(geminiBrain)) {
    try {
      fs.watch(geminiBrain, { recursive: true }, (_ev, rel) => {
        if (!rel) return queueWork(null)
        if (rel.endsWith('transcript.jsonl')) {
          return queueWork(path.join(geminiBrain, rel))
        }
        queueWork(null)
      })
    } catch { }
  }

  // Watch CoreSentinel
  if (SENTINEL.ok) {
    try {
      fs.watch(SENTINEL_DIR, { recursive: true }, () => {
        clearTimeout(watchAll._m)
        watchAll._m = setTimeout(async () => { await scanSentinel(); schedulePush() }, 800)
      })
    } catch { }
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.json': 'application/json'
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')

  if (url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    })
    res.write('retry: 2000\n\n')
    res.write('data: ' + JSON.stringify(snapshot()) + '\n\n')
    clients.add(res)
    const ping = setInterval(() => { try { res.write(': ping\n\n') } catch { } }, 25000)
    req.on('close', () => { clearInterval(ping); clients.delete(res) })
    return
  }

  if (url.pathname === '/api/state') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify(snapshot()))
  }

  if (url.pathname === '/api/rescan') {
    await scanAll()
    await scanSentinel()
    broadcast()
    res.writeHead(200, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({ ok: true, scan: scanInfo }))
  }

  const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '')
  const file = path.join(PUBLIC_DIR, rel)
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('forbidden') }
  try {
    const body = await fsp.readFile(file)
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
})

function reportSentinel() {
  if (SENTINEL.ok) {
    console.log(`CoreSentinel  → ${SENTINEL_DIR} (${SENTINEL.source})`)
    if (!isDir(path.join(SENTINEL_DIR, 'Projects'))) {
      console.log('              ⚠ no Projects/ subfolder — the progress panel will stay empty')
    }
    return
  }
  if (SENTINEL_DIR) {
    console.log(`CoreSentinel  → ⚠ not found: ${SENTINEL_DIR} (from ${SENTINEL.source})`)
  } else {
    console.log('CoreSentinel  → ⚠ not configured — session monitoring still works')
  }
}

async function main() {
  process.stdout.write('Scanning all active AI sources across CoreSentinel...\n')
  await scanAll()
  await scanSentinel()
  console.log(`✓ Scanned ${scanInfo.files} sessions across providers (${Object.entries(scanInfo.providers).map(([k, v]) => `${k}: ${v}`).join(', ')}) in ${scanInfo.ms}ms`)
  reportSentinel()
  watchAll()
  setInterval(schedulePush, 5000)
  server.listen(PORT, () => {
    console.log(`\n🛡️  CoreSentinel Multi-AI Dashboard → http://localhost:${PORT}`)
  })
}

main()
