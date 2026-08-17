# Contributing to CoreSentinel Monitoring

Thank you for your interest in contributing to **CoreSentinel Monitoring**! This project is built to provide high-performance, real-time observability across multi-AI coding agent environments with zero bloat and maximum reliability.

---

## 📜 Table of Contents
1. [Core Principles](#-core-principles)
2. [Development Environment](#-development-environment)
3. [Project Structure](#-project-structure)
4. [Testing & Quality Gates](#-testing--quality-gates)
5. [CoreSentinel Anti-Pattern Rules](#-coresentinel-anti-pattern-rules)
6. [Commit & Pull Request Conventions](#-commit--pull-request-conventions)

---

## 🎯 Core Principles

1. **Zero External Dependencies**: The core server and ingestion engines MUST rely strictly on native Node.js standard libraries (`http`, `fs`, `path`, `os`, `node:test`). Do not add external npm runtime dependencies.
2. **Modular Architecture**: All source modules in `lib/` must remain focused and well under **300 lines of code** per module.
3. **Multi-AI First**: Any new feature or telemetry parser should accommodate variant AI transcript formats (Claude Code, Google Antigravity, Gemini CLI, OpenAI Codex, Cursor, etc.).
4. **Evidence-Based Verification**: Code changes must be accompanied by unit tests and pass `coresentinel verify` before committing.

---

## 💻 Development Environment

### Prerequisites
- **Node.js**: v20.x or newer
- **Git**
- (Optional) CoreSentinel CLI environment

### Local Setup
```bash
# Clone the repository
git clone https://github.com/wafazz/CoreSentinel-Dashboard-Monitoring.git
cd CoreSentinel-Dashboard-Monitoring

# Start the dashboard server locally
npm start

# Run the test suite
npm test
```

The live dashboard will be accessible at: **<http://localhost:7777>**

---

## 📁 Project Structure

```
CoreSentinel-Dashboard-Monitoring/
├── .github/workflows/
│   └── ci.yml                 # Automated CI workflow
├── lib/
│   ├── config.js              # Environment & CoreSentinel path resolution
│   ├── pricing.js             # Multi-AI token pricing & cost computation
│   ├── providers.js           # Multi-AI Host definitions & search roots
│   ├── parsers/
│   │   ├── common.js          # Shared token buckets, tool details & status helpers
│   │   ├── claude.js          # Claude Code transcript & subagent parser
│   │   └── antigravity.js     # Google Antigravity & Gemini step parser
│   ├── scanner.js             # Ingestion pipeline, multi-watcher & Sentinel scanner
│   └── state.js               # Telemetry snapshot aggregator & squad board builder
├── tests/
│   ├── unit.test.js           # Pricing & parser unit tests
│   ├── config.test.js         # Configuration & path resolution tests
│   └── state.test.js          # Snapshot & board state tests
├── public/
│   └── index.html             # Responsive multi-AI dashboard UI
├── server.js                  # Modular HTTP & SSE server entrypoint (< 150 lines)
├── ARCHITECTURE.md            # Architecture specification
├── CHANGELOG.md               # Version release history
├── GETTING_STARTED.md         # Setup and configuration guide
└── package.json               # Project manifest & test scripts
```

---

## 🧪 Testing & Quality Gates

All contributions must maintain our **100/100 Health Scorecard** and **Zero-Defect Delivery** standard.

### 1. Run Unit Tests
```bash
npm test
```
Tests are executed using the built-in `node:test` runner. All tests must pass with 0 failures.

### 2. Run CoreSentinel Verification
If you have the CoreSentinel CLI installed:
```bash
# Run evidence-based verification
coresentinel verify

# Check static review & diff cleanliness
coresentinel review

# Inspect the 7-dimension health scorecard
coresentinel score --explain
```

---

## 🛡️ CoreSentinel Anti-Pattern Rules

When writing code, you must strictly follow these rules:

- **AP-001 (No Superficial Masking)**: NEVER use empty catch blocks or silent exception swallowing without explicit handling. Always log warnings or handle explicit fallbacks.
- **AP-002 (Verified Completion)**: NEVER submit changes or claim completion without attaching clean execution logs.
- **AP-003 (Self-Documenting Code)**: Keep logic expressive with clean naming; avoid redundant, cluttering comments.
- **AP-004 (Security & Secrets)**: NEVER commit hardcoded API keys, private keys, authentication tokens, or environment files (`.env`).
- **AP-005 (Deterministic Tests)**: No hardcoded `sleep` delays or flaky shared test states.

---

## 🚀 Commit & Pull Request Conventions

We follow [Conventional Commits](https://www.conventionalcommits.org/):

- `feat: add support for Windsurf transcript parsing`
- `fix: resolve token cache estimation for Gemini 2.5`
- `refactor: extract tool detail parser into separate helper`
- `docs: update Getting Started guide with port configuration`
- `test: add unit tests for state snapshot merging`

### Pull Request Checklist
- [ ] `npm test` passes 100% cleanly.
- [ ] Working tree is clean with no temporary logs or `.env` files.
- [ ] Any new module adheres to the `< 300 lines` threshold.
- [ ] Documentation updated if introducing new configurations or AI providers.
