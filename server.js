const http = require('http')
const fs = require('fs')
const fsp = require('fs/promises')
const path = require('path')
const os = require('os')

const HOME = os.homedir()
const PROJECTS_DIR = path.join(HOME, '.claude', 'projects')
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

function loadConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) } catch { return {} }
}

const CONFIG = loadConfig()

// Where this user's CoreSentinel install lives. Resolution order:
//   --cs=<path>  →  CORESENTINEL_PATH  →  iris-monitor.config.json  →  auto-detect
const CS_CANDIDATES = [
  path.join(HOME, 'Desktop', 'CS'),
  path.join(HOME, 'Desktop', 'CoreSentinel'),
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
const LIVE_MS = 60_000
const AGENT_LIVE_MS = 300_000
const AGENT_SCAN_DAYS = 7
const MAX_META_LINE = 2_000_000

// The CoreSentinel squad (02-team-protocol.md). Override with "roster" in the
// config file if your setup names its agents differently.
const DEFAULT_ROSTER = [
  'Atlas', 'Kai', 'Nova', 'Rex', 'Luna', 'Vera', 'Cato', 'Sage', 'Argus',
  'Cipher', 'Aegis', 'Delta', 'Indra', 'Echo', 'Probe', 'Scout', 'Ledger'
]
const ROSTER = Array.isArray(CONFIG.roster) && CONFIG.roster.length
  ? CONFIG.roster.map(String)
  : DEFAULT_ROSTER

const PRICING = {
  'claude-fable-5': { in: 10, out: 50 },
  'claude-mythos-5': { in: 10, out: 50 },
  'claude-opus-5': { in: 5, out: 25 },
  'claude-opus-4-8': { in: 5, out: 25 },
  'claude-opus-4-7': { in: 5, out: 25 },
  'claude-opus-4-6': { in: 5, out: 25 },
  'claude-opus-4-5': { in: 5, out: 25 },
  'claude-opus-4-1': { in: 15, out: 75 },
  'claude-sonnet-5': { in: 3, out: 15 },
  'claude-sonnet-4-6': { in: 3, out: 15 },
  'claude-sonnet-4-5': { in: 3, out: 15 },
  'claude-haiku-4-5': { in: 1, out: 5 }
}
const FAST_PRICING = { 'claude-opus-5': { in: 10, out: 50 }, 'claude-opus-4-8': { in: 10, out: 50 } }
const DEFAULT_PRICE = { in: 5, out: 25 }

const sessions = new Map()
const startedAt = Date.now()
let memory = { projects: [] }
let scanInfo = { files: 0, ms: 0, at: 0 }

function priceFor(model, speed) {
  const id = String(model || '').replace(/\[[^\]]*\]\s*$/, '').trim()
  if (speed === 'fast' && FAST_PRICING[id]) return FAST_PRICING[id]
  return PRICING[id] || DEFAULT_PRICE
}

function usdFor(usage, model) {
  const p = priceFor(model, usage.speed)
  const cc = usage.cache_creation || {}
  const w5 = cc.ephemeral_5m_input_tokens || 0
  const w1 = cc.ephemeral_1h_input_tokens || 0
  const declared = usage.cache_creation_input_tokens || 0
  const wRest = Math.max(0, declared - w5 - w1)
  const read = usage.cache_read_input_tokens || 0
  return (
    (usage.input_tokens || 0) * p.in +
    (usage.output_tokens || 0) * p.out +
    read * p.in * 0.1 +
    (w5 + wRest) * p.in * 1.25 +
    w1 * p.in * 2
  ) / 1e6
}

function emptyTokens() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
}

function hourKey(ts) { return ts.slice(0, 13) }
function dayKey(ts) { return ts.slice(0, 10) }

function toolDetail(name, input) {
  if (!input || typeof input !== 'object') return ''
  if (name === 'Bash') {
    return String(input.command || '')
      .replace(/^cd\s+("[^"]*"|'[^']*'|\S+)\s*(?:&&|;)?\s*/, '')
      .replace(/\s+/g, ' ')
      .slice(0, 90)
  }
  if (name === 'Agent') return String(input.description || '')
  if (input.file_path) return String(input.file_path).split('/').slice(-2).join('/')
  if (input.pattern) return String(input.pattern).slice(0, 60)
  if (input.prompt) return String(input.prompt).replace(/\s+/g, ' ').slice(0, 70)
  return ''
}

function newSession(file, dir) {
  return {
    id: path.basename(file, '.jsonl'),
    file,
    dirName: dir,
    project: dir.split('-').pop() || dir,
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
  if (line.length < 20) return false
  if (line.length > MAX_META_LINE) return false
  if (line.startsWith('{"type":"')) {
    return line.startsWith('{"type":"ai-title"') || line.startsWith('{"type":"queue-operation"')
  }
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

function handleLine(s, line) {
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
  if (d.cwd) s.cwd = d.cwd
  if (d.gitBranch) s.branch = d.gitBranch
  if (d.version) s.version = d.version

  if (type === 'user') {
    s.userTurns++
    const content = d.message && d.message.content
    if (typeof content === 'string') noteAgentDone(s, content, ts)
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
    const tok = (u.input_tokens || 0) + (u.output_tokens || 0) +
      (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)
    s.tokens.input += u.input_tokens || 0
    s.tokens.output += u.output_tokens || 0
    s.tokens.cacheRead += u.cache_read_input_tokens || 0
    s.tokens.cacheWrite += u.cache_creation_input_tokens || 0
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

function bump(map, key, tok, cost) {
  const cur = map.get(key)
  if (cur) { cur.tok += tok; cur.cost += cost }
  else map.set(key, { tok, cost })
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
    Object.assign(s, newSession(s.file, s.dirName))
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

const ROSTER_SET = new Set(ROSTER.map(n => n.toLowerCase()))

function agentLabel(description, agentType) {
  const desc = String(description || '').trim()
  const m = /^([A-Za-z][A-Za-z0-9]{1,14})\s*[:—–-]\s+/.exec(desc)
  if (m && ROSTER_SET.has(m[1].toLowerCase())) {
    return { name: m[1], named: true, task: desc.slice(m[0].length) }
  }
  if (m) return { name: m[1], named: false, task: desc.slice(m[0].length) }
  return { name: agentType || 'agent', named: false, task: desc }
}

function countMatches(text, needle) {
  let n = 0
  let i = text.indexOf(needle)
  while (i !== -1) { n++; i = text.indexOf(needle, i + needle.length) }
  return n
}

// CoreSentinel profiles track progress with "## Completed" / "## Remaining" list
// sections instead of [✔] checkboxes, so count items under a named heading.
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
    if (!line.includes('"tool_use"')) continue
    let d
    try { d = JSON.parse(line) } catch { continue }
    const blocks = (d.message && d.message.content) || []
    for (let j = blocks.length - 1; j >= 0; j--) {
      if (blocks[j] && blocks[j].type === 'tool_use') {
        return { tool: blocks[j].name, detail: toolDetail(blocks[j].name, blocks[j].input), ts: d.timestamp }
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

async function loadAgents(s) {
  const dir = path.join(path.dirname(s.file), s.id, 'subagents')
  let entries
  try { entries = await fsp.readdir(dir) } catch { s.agents = []; return }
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

async function scanAll() {
  const t0 = Date.now()
  let dirs = []
  try { dirs = await fsp.readdir(PROJECTS_DIR) } catch { }
  let files = 0
  for (const dir of dirs) {
    const full = path.join(PROJECTS_DIR, dir)
    let entries = []
    try { entries = await fsp.readdir(full) } catch { continue }
    for (const entry of entries) {
      if (!entry.endsWith('.jsonl')) continue
      const file = path.join(full, entry)
      let s = sessions.get(file)
      if (!s) { s = newSession(file, dir); sessions.set(file, s) }
      await ingest(s)
      files++
      await loadAgents(s)
    }
  }
  scanInfo = { files, ms: Date.now() - t0, at: Date.now() }
}

async function refreshFile(file) {
  const s = sessions.get(file)
  if (!s) return scanAll()
  await ingest(s)
  await loadAgents(s)
}

async function scanSentinel() {
  const out = { projects: [] }
  if (!SENTINEL_DIR) { memory = out; return }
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
    project: path.basename(s.cwd || s.project),
    cwd: s.cwd,
    branch: s.branch,
    model: s.model,
    title: s.title,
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
        project: path.basename(s.cwd || s.project),
        sessionId: s.id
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
    return hit ? { ...hit, name, roster: true } : { name, roster: true, status: 'idle', mtime: 0, toolCalls: 0, scanned: true }
  })
  tasks.sort((a, b) => (b.status === 'running') - (a.status === 'running') || b.mtime - a.mtime)
  return { roster, tasks: tasks.slice(0, 14), taskCount: tasks.length }
}

function snapshot() {
  const now = Date.now()
  const all = [...sessions.values()]
  const totals = { tokens: emptyTokens(), cost: 0, toolCalls: 0 }
  const projects = new Map()
  const models = new Map()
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
    const key = path.basename(s.cwd || s.project)
    const p = projects.get(key) || { name: key, sessions: 0, tok: 0, cost: 0, lastTs: '', toolCalls: 0 }
    p.sessions++
    p.tok += s.tokens.input + s.tokens.output + s.tokens.cacheRead + s.tokens.cacheWrite
    p.cost += s.cost
    p.toolCalls += s.toolCalls
    if (s.lastTs > p.lastTs) p.lastTs = s.lastTs
    projects.set(key, p)
    if (s.model) {
      const m = models.get(s.model) || { name: s.model, sessions: 0, tok: 0, cost: 0 }
      m.sessions++
      m.tok += s.tokens.input + s.tokens.output + s.tokens.cacheRead + s.tokens.cacheWrite
      m.cost += s.cost
      models.set(s.model, m)
    }
  }

  const live = all.filter(s => sessionLive(s, now)).sort((a, b) => activeMs(b) - activeMs(a))
  const recentSessions = all.filter(s => s.assistantTurns > 0).sort((a, b) => activeMs(b) - activeMs(a)).slice(0, 30)
  const board = buildBoard(now)

  return {
    now,
    uptime: now - startedAt,
    myrRate: MYR_RATE,
    liveWindow: LIVE_MS,
    scan: scanInfo,
    totals,
    today: { tok: todayTok, cost: todayCost },
    live: live.slice(0, 3).map(s => sessionCard(s, true, now)),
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
    projects: [...projects.values()].sort((a, b) => b.cost - a.cost),
    models: [...models.values()].sort((a, b) => b.cost - a.cost),
    memory,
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

function watchAll() {
  try {
    fs.watch(PROJECTS_DIR, { recursive: true }, (_ev, rel) => {
      if (!rel) return queueWork(null)
      const parts = rel.split(path.sep)
      if (parts.length >= 2 && parts[1].endsWith('.jsonl')) {
        return queueWork(path.join(PROJECTS_DIR, parts[0], parts[1]))
      }
      if (parts.length >= 3 && parts[2] === 'subagents') {
        return queueWork(path.join(PROJECTS_DIR, parts[0], parts[1] + '.jsonl'))
      }
      queueWork(null)
    })
  } catch (e) {
    console.error('watch failed, falling back to polling:', e.message)
    setInterval(() => queueWork(null), 5000)
  }
  if (!SENTINEL.ok) return
  try {
    fs.watch(SENTINEL_DIR, { recursive: true }, () => {
      clearTimeout(watchAll._m)
      watchAll._m = setTimeout(async () => { await scanSentinel(); schedulePush() }, 800)
    })
  } catch { }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' }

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
  console.log('              bind it with one of:')
  console.log('                node server.js --cs=/path/to/CoreSentinel')
  console.log('                CORESENTINEL_PATH=/path/to/CoreSentinel npm start')
  console.log('                echo \'{"coresentinelPath":"~/Desktop/CS"}\' > iris-monitor.config.json')
}

async function main() {
  process.stdout.write('scanning ' + PROJECTS_DIR + ' ... ')
  await scanAll()
  await scanSentinel()
  console.log(`${scanInfo.files} sessions in ${scanInfo.ms}ms`)
  reportSentinel()
  watchAll()
  setInterval(schedulePush, 5000)
  server.listen(PORT, () => {
    console.log(`CoreSentinel Monitoring → http://localhost:${PORT}`)
  })
}

main()
