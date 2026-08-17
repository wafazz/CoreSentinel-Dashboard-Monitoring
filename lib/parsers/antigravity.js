const path = require('path')
const { bump, hourKey, dayKey, toolDetail, agentLabel } = require('./common')

function handleAntigravityLine(s, line) {
  if (line.length < 10) return
  let d
  try {
    d = JSON.parse(line)
  } catch (err) {
    return
  }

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
      const m1 = /`Model Selection` from .*? to ([^\n\r]+?)\.(?:\s*No need|\s*<\/USER_SETTINGS_CHANGE>|\s*$)/i.exec(content)
      const m2 = /Model Selection\` from .*? to ([^\n\r]+?)\.(?:\s*No need|\s*<\/USER_SETTINGS_CHANGE>|\s*$)/i.exec(content)
      if (m1) s.model = m1[1].trim()
      else if (m2) s.model = m2[1].trim()
      else if (!s.model) s.model = 'Gemini 3.7 Flash'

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

        // Project / CWD extraction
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

  if (d.usage) {
    const u = d.usage
    const inTok = u.input_tokens || u.prompt_tokens || 0
    const outTok = u.output_tokens || u.completion_tokens || 0
    s.tokens.input = Math.max(s.tokens.input, inTok)
    s.tokens.output = Math.max(s.tokens.output, outTok)
  }
}

module.exports = {
  handleAntigravityLine
}
