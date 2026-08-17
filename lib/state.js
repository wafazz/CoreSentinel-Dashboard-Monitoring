const path = require('path')
const { LIVE_MS, ROSTER, MYR_RATE, SENTINEL_DIR, SENTINEL } = require('./config')
const { PROVIDERS } = require('./providers')
const { emptyTokens, dayKey, agentStatus } = require('./parsers/common')
const { sessions, getMemory, getTelemetryData, getScanInfo } = require('./scanner')

const startedAt = Date.now()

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

function mergeBuckets(getter, limit) {
  const acc = new Map()
  for (const s of sessions.values()) {
    for (const [k, v] of getter(s)) {
      const cur = acc.get(k)
      if (cur) {
        cur.tok += v.tok
        cur.cost += v.cost
      } else {
        acc.set(k, { tok: v.tok, cost: v.cost })
      }
    }
  }
  return [...acc.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .slice(-limit)
    .map(([k, v]) => ({ k, tok: v.tok, cost: v.cost }))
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
    if (d) {
      todayTok += d.tok
      todayCost += d.cost
    }

    const key = path.basename(s.cwd || s.project || 'General').replace(/^["']|["']$/g, '')
    const p = projects.get(key) || {
      name: key,
      sessions: 0,
      tok: 0,
      cost: 0,
      lastTs: '',
      toolCalls: 0,
      providers: new Set()
    }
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
    scan: getScanInfo(),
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
    memory: getMemory(),
    telemetry: getTelemetryData(),
    sentinel: { dir: SENTINEL_DIR, source: SENTINEL.source, ok: SENTINEL.ok }
  }
}

module.exports = {
  activeMs,
  sessionLive,
  sessionCard,
  buildBoard,
  mergeBuckets,
  snapshot
}
