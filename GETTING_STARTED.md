# Getting Started with CoreSentinel Monitoring

This guide covers getting up and running with the CoreSentinel Monitoring dashboard.

---

## 📋 Prerequisites

- **Node.js**: v20 or newer (no external npm dependencies required)
- At least one supported AI coding environment:
  - **Claude Code** (`~/.claude/projects`)
  - **Google Antigravity / Gemini CLI** (`~/.gemini/antigravity-cli/brain`, `~/.gemini/tmp`)
  - **OpenAI Codex** (`~/.codex/sessions`)
  - **Cursor IDE** (`~/.cursor`)
  - **GitHub Copilot** (`~/.copilot`)
- (Optional) A local [CoreSentinel](https://github.com/wafazz/CoreSentinel) folder.

---

## 🚀 Quick Setup

### 1. Clone & Launch
```bash
git clone https://github.com/wafazz/CoreSentinel-Dashboard-Monitoring.git
cd CoreSentinel-Dashboard-Monitoring
npm start
```

Open your browser and navigate to:
**<http://localhost:7777>**

---

## ⚙️ Configuration

The dashboard works out-of-the-box with auto-detection. To customize settings, create `iris-monitor.config.json`:

```json
{
  "coresentinelPath": "~/Desktop/CS",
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

## 🛡️ CoreSentinel Verification

Run verification checks using the CoreSentinel CLI:

```bash
coresentinel doctor    # Check core and project diagnostics
coresentinel score     # View multi-dimensional health scorecard
coresentinel verify    # Run 6-point evidence-based verification
```
