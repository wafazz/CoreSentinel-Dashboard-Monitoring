const fs = require('fs')
const fsp = require('fs/promises')
const path = require('path')
const { usdFor } = require('../pricing')
const { bump, hourKey, dayKey, toolDetail, agentLabel, countMatches } = require('./common')
const { AGENT_SCAN_DAYS } = require('../config')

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

function handleClaudeLine(s, line) {
  if (line.length < 10) return
  let d
  try {
    d = JSON.parse(line)
  } catch (err) {
    return
  }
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

function lastToolFromClaude(text) {
  const lines = text.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (!line.includes('"tool_use"')) continue
    let d
    try {
      d = JSON.parse(line)
    } catch (err) {
      continue
    }
    const blocks = (d.message && d.message.content) || []
    for (let j = blocks.length - 1; j >= 0; j--) {
      const b = blocks[j]
      if (b && b.type === 'tool_use') {
        return { tool: b.name, detail: toolDetail(b.name, b.input), ts: d.timestamp }
      }
    }
  }
  return null
}

async function loadClaudeSubagents(s) {
  const dir = path.join(path.dirname(s.file), s.id, 'subagents')
  let entries
  try {
    entries = await fsp.readdir(dir)
  } catch (err) {
    return
  }
  const metas = entries.filter(f => f.endsWith('.meta.json'))
  const cache = new Map(s.agents.map(a => [a.id, a]))
  const out = []
  for (const metaFile of metas) {
    const base = metaFile.replace(/\.meta\.json$/, '')
    let meta = {}
    try {
      meta = JSON.parse(await fsp.readFile(path.join(dir, metaFile), 'utf8'))
    } catch (err) {
      continue
    }
    const jsonl = path.join(dir, base + '.jsonl')
    let st = null
    try {
      st = await fsp.stat(jsonl)
    } catch (err) {
      st = null
    }
    let spawnedAt = 0
    try {
      spawnedAt = (await fsp.stat(path.join(dir, metaFile))).mtimeMs
    } catch (err) {
      spawnedAt = Date.now()
    }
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
        agent.lastTool = lastToolFromClaude(text.slice(-120_000))
        agent.scanned = true
      } catch (err) {
        agent.scanned = false
      }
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

module.exports = {
  handleClaudeLine,
  loadClaudeSubagents,
  lastToolFromClaude
}
