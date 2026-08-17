# CoreSentinel Multi-AI Monitoring Dashboard

A local, zero-dependency real-time observability dashboard for **multi-AI coding assistants** (Claude Code, Google Antigravity, Gemini CLI, OpenAI Codex, Cursor IDE, etc.) and [CoreSentinel](https://github.com/wafazz/CoreSentinel) project progress & telemetry.

It automatically aggregates session transcripts, token burn, live squad sub-agents, and project milestones across multiple AI environments into a single unified dashboard on localhost.

---

## 🌟 Key Features

- **Multi-AI Host Aggregation**:
  - 🟣 **Claude Code** (`~/.claude/projects`)
  - 🔵 **Google Antigravity & Gemini CLI** (`~/.gemini/antigravity-cli/brain`, `~/.gemini/tmp`)
  - 🟢 **OpenAI Codex** (`~/.codex/sessions`)
  - 🟠 **Cursor IDE** (`~/.cursor`)
  - 🛡️ **CoreSentinel Records & Telemetry** (`records/metrics.jsonl`, `records/events.jsonl`)
- **Instant AI Host Filter**: Switch effortlessly between *All AI Hosts* or drill down into a specific AI provider (Claude, Antigravity, etc.).
- **Live Activity Stream**: Real-time tool invocations (`run_command`, `view_file`, `replace_file_content`, `grep_search`, `Bash`, etc.) with sub-second SSE updates.
- **Squad Board**: Monitors the 17 CoreSentinel squad specialist agents (`Scout`, `Architect`, `Builder`, `Tester`, `Security`, `Reviewer`, `Optimizer`, `DevOps`, etc.) and ad-hoc task agents with `running`, `completed`, `stalled`, or `idle` indicators.
- **Multi-AI Token & Cost Analytics**: Accurate pricing engine supporting Anthropic Claude (3.7 Sonnet, 3.5 Sonnet, Haiku, Opus), Google Gemini (3.7 Flash, 2.5 Pro, 2.0 Flash, 1.5 Pro), OpenAI (GPT-4o, o1, o3-mini), DeepSeek, and custom models.
- **CoreSentinel Progress & Telemetry**: Visual milestone tracking from `Projects/*.md` plus real-time core telemetry events and latency metrics.

---

## 🚀 Quick Start

### 1. Start the Dashboard
```bash
npm start
```
Then open <http://localhost:7777> in your browser.

---

## ⚙️ Configuration (`iris-monitor.config.json`)

```json
{
  "coresentinelPath": "C:/Users/fakrul.hakim/OneDrive - Daythree Digital Berhad/Desktop/CS",
  "port": 7777,
  "myrRate": 4.25,
  "roster": [
    "Scout", "Architect", "Builder", "Tester", "Security", "Reviewer",
    "Optimizer", "DevOps", "Migrator", "Database", "API", "AI-Spec",
    "Debugger", "Flaky-Fixer", "Incident", "Doc-Writer", "Evolver"
  ],
  "aiSources": [
    { "id": "claude", "name": "Claude Code", "path": "~/.claude/projects" },
    { "id": "antigravity", "name": "Google Antigravity", "path": "~/.gemini/antigravity-cli/brain" }
  ]
}
```

---

## 🛡️ CoreSentinel Integration

The dashboard binds automatically to your CoreSentinel root (`CORESENTINEL_PATH`, `--cs=`, or config) to surface project progress, squad contracts, and telemetry records in real time.
