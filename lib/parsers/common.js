const fs = require('fs')
const path = require('path')
const { ROSTER_SET, AGENT_LIVE_MS } = require('../config')

function emptyTokens() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
}

function hourKey(ts) {
  return String(ts || '').slice(0, 13)
}

function dayKey(ts) {
  return String(ts || '').slice(0, 10)
}

function bump(map, key, tok, cost) {
  if (!key) return
  const cur = map.get(key)
  if (cur) {
    cur.tok += tok
    cur.cost += cost
  } else {
    map.set(key, { tok, cost })
  }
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

function toolDetail(name, input) {
  if (!input) return ''
  if (typeof input === 'string') return input.slice(0, 90)
  if (typeof input !== 'object') return ''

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

function countMatches(text, needle) {
  let n = 0
  let i = text.indexOf(needle)
  while (i !== -1) {
    n++
    i = text.indexOf(needle, i + needle.length)
  }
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

function agentStatus(a, now) {
  if (a.done) return 'done'
  if (!a.mtime) return 'idle'
  return now - a.mtime < AGENT_LIVE_MS ? 'running' : 'stalled'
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

module.exports = {
  emptyTokens,
  hourKey,
  dayKey,
  bump,
  agentLabel,
  toolDetail,
  countMatches,
  countListItems,
  agentStatus,
  readRange
}
