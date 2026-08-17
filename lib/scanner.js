const fs = require('fs')
const fsp = require('fs/promises')
const path = require('path')
const { CONFIG, SENTINEL, SENTINEL_DIR, isDir, isFile, expandHome } = require('./config')
const { PROVIDERS } = require('./providers')
const { emptyTokens, countMatches, countListItems, readRange } = require('./parsers/common')
const { handleClaudeLine, loadClaudeSubagents } = require('./parsers/claude')
const { handleAntigravityLine } = require('./parsers/antigravity')

const sessions = new Map()
let memory = { projects: [] }
let telemetryData = { metrics: [], events: [], totalEvents: 0 }
let scanInfo = { files: 0, ms: 0, at: 0, providers: {} }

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

function handleLine(s, line) {
  if (s.provider === 'claude') {
    handleClaudeLine(s, line)
  } else {
    handleAntigravityLine(s, line)
  }
}

async function ingest(s) {
  let st
  try {
    st = await fsp.stat(s.file)
  } catch (err) {
    return false
  }
  s.mtime = st.mtimeMs
  if (st.size === s.offset) return false
  if (st.size < s.offset) {
    const prov = PROVIDERS[s.provider] || PROVIDERS.claude
    Object.assign(s, newSession(s.file, prov, s.dirName))
    try {
      st = await fsp.stat(s.file)
    } catch (err) {
      return false
    }
  }
  const text = await readRange(s.file, s.offset, st.size)
  s.offset = st.size
  s.tail += text
  const lines = s.tail.split('\n')
  s.tail = lines.pop() || ''
  for (const line of lines) handleLine(s, line)
  return true
}

async function scanAll() {
  const t0 = Date.now()
  let files = 0
  const provCounts = {}

  // 1. Scan Claude Code
  const claudeRoot = PROVIDERS.claude.roots[0]
  if (isDir(claudeRoot)) {
    let dirs = []
    try {
      dirs = await fsp.readdir(claudeRoot)
    } catch (err) {
      dirs = []
    }
    for (const dir of dirs) {
      const full = path.join(claudeRoot, dir)
      let entries = []
      try {
        entries = await fsp.readdir(full)
      } catch (err) {
        continue
      }
      for (const entry of entries) {
        if (!entry.endsWith('.jsonl')) continue
        const file = path.join(full, entry)
        let s = sessions.get(file)
        if (!s) {
          s = newSession(file, PROVIDERS.claude, dir)
          sessions.set(file, s)
        }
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
    try {
      convs = await fsp.readdir(geminiBrain)
    } catch (err) {
      convs = []
    }
    for (const convId of convs) {
      const logFile = path.join(geminiBrain, convId, '.system_generated', 'logs', 'transcript.jsonl')
      if (!isFile(logFile)) continue
      let s = sessions.get(logFile)
      if (!s) {
        s = newSession(logFile, PROVIDERS.antigravity, convId)
        sessions.set(logFile, s)
      }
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
      const prov = PROVIDERS[src.id] || {
        id: src.id,
        name: src.name || src.id,
        vendor: 'Custom',
        color: 'var(--s5)',
        icon: '🤖'
      }
      let entries = []
      try {
        entries = await fsp.readdir(sPath)
      } catch (err) {
        continue
      }
      for (const entry of entries) {
        if (!entry.endsWith('.jsonl')) continue
        const file = path.join(sPath, entry)
        let s = sessions.get(file)
        if (!s) {
          s = newSession(file, prov, path.basename(sPath))
          sessions.set(file, s)
        }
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

async function scanSentinel() {
  const out = { projects: [] }
  if (!SENTINEL_DIR) {
    memory = out
    return
  }

  // Projects Progress
  const dir = path.join(SENTINEL_DIR, 'Projects')
  let files = []
  try {
    files = await fsp.readdir(dir)
  } catch (err) {
    files = []
  }
  for (const f of files.filter(x => x.endsWith('.md') && !x.startsWith('_'))) {
    let text = ''
    try {
      text = await fsp.readFile(path.join(dir, f), 'utf8')
    } catch (err) {
      continue
    }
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

  // Telemetry Records (metrics.jsonl & events.jsonl)
  const recDir = path.join(SENTINEL_DIR, 'records')
  const metricsFile = path.join(recDir, 'metrics.jsonl')
  const eventsFile = path.join(recDir, 'events.jsonl')
  const metrics = []
  const events = []

  if (isFile(metricsFile)) {
    try {
      const lines = (await fsp.readFile(metricsFile, 'utf8')).trim().split('\n')
      for (const line of lines.slice(-20)) {
        try {
          metrics.push(JSON.parse(line))
        } catch (err) {
          continue
        }
      }
    } catch (err) {
      console.warn('Telemetry metrics unreadable', err)
    }
  }

  if (isFile(eventsFile)) {
    try {
      const lines = (await fsp.readFile(eventsFile, 'utf8')).trim().split('\n')
      for (const line of lines.slice(-20)) {
        try {
          events.push(JSON.parse(line))
        } catch (err) {
          continue
        }
      }
    } catch (err) {
      console.warn('Telemetry events unreadable', err)
    }
  }

  telemetryData = { metrics, events, totalEvents: events.length }
}

module.exports = {
  sessions,
  getMemory: () => memory,
  getTelemetryData: () => telemetryData,
  getScanInfo: () => scanInfo,
  newSession,
  ingest,
  scanAll,
  refreshFile,
  scanSentinel
}
