# Changelog

All notable changes to the CoreSentinel Monitoring project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.1.0] - 2026-08-17

### Added
- **Multi-AI Host Telemetry Separation**: Dedicated per-host breakdown for Tokens (Input, Output, Cache Read/Write), Cost (USD and MYR), and Tool Calls across Claude Code, Google Antigravity, Gemini CLI, and OpenAI Codex.
- **Dedicated AI Host Cards Grid**: Real-time visual comparison cards for active AI providers.
- **Provider Comparison Matrix**: Sortable table comparing sessions, token consumption, tools, and cost share.
- **Comprehensive Test Suite**: 11 unit tests running on native `node:test` covering pricing, token calculations, and transcript step parsers.
- **Modular Architecture (`lib/`)**: Submodules for config, pricing, providers, parsers, scanner, and state management.
- **Architecture & Setup Guides**: [ARCHITECTURE.md](ARCHITECTURE.md) and [GETTING_STARTED.md](GETTING_STARTED.md).
- **Automated CI Workflow**: GitHub Actions workflow (`.github/workflows/ci.yml`) matrix-testing Node.js 20 and 22.

### Changed
- Refactored `server.js` from a monolithic script into a clean, lightweight entrypoint (< 200 lines).
- Enforced strict CoreSentinel anti-pattern compliance with zero empty catch blocks or superficial patches.

---

## [1.0.0] - 2026-08-16

### Added
- Initial release of CoreSentinel local dashboard monitoring for Claude Code sessions.
- Real-time Server-Sent Events (SSE) log streaming.
- CoreSentinel project progress visualization.
