# CoreSentinel Dashboard Architecture & Design

## 1. System Overview

**CoreSentinel Dashboard Monitoring** is a high-performance, zero-dependency real-time observability platform designed for multi-AI coding agent workflows (Claude Code, Google Antigravity, Gemini CLI, OpenAI Codex, Cursor IDE, etc.) and CoreSentinel project progress.

```mermaid
graph TD
    A[AI Transcripts & Sessions] -->|JSONL Stream| B(Multi-AI Scanner & Parsers)
    C[CoreSentinel Core] -->|Projects & Telemetry| B
    B --> D[State Aggregator & Board Engine]
    D --> E[HTTP & Server-Sent Events SSE]
    E --> F[Reactive UI Dashboard on Localhost:7777]
```

---

## 2. Core Architectural Principles

- **Zero NPM Dependencies**: Relies exclusively on Node.js built-in standard libraries (`http`, `fs`, `path`, `os`) for maximum portability, security, and startup performance (< 15ms bootstrap).
- **Multi-AI Provider Abstraction**: Unified session and telemetry schemas that normalize disparate AI transcript formats (Claude JSONL, Antigravity steps, Codex prompts, Cursor workspaces) into standardized metrics.
- **Sub-second Push Architecture**: Uses Server-Sent Events (`/events`) driven by recursive `fs.watch` event queues, eliminating wasteful HTTP polling.
- **Separated Per-Host Accounting**: Tracks Token usage (input, output, cache-read, cache-write), USD/MYR costs, and tool invocations discretely per AI provider.

---

## 3. Directory & Module Structure

```
CoreSentinel-Dashboard-Monitoring/
├── lib/
│   ├── config.js          # CoreSentinel path resolution, CLI arguments, and runtime constants
│   ├── pricing.js         # Multi-AI token pricing table and cache-aware USD cost calculators
│   ├── providers.js       # AI Host definitions (Claude, Antigravity, Codex, Cursor, etc.)
│   ├── parsers/
│   │   ├── common.js      # Shared string, token bucket, tool detail, and status helpers
│   │   ├── claude.js      # Claude Code JSONL log & subagent metadata parser
│   │   └── antigravity.js # Google Antigravity & Gemini CLI step parser
│   ├── scanner.js         # Multi-directory file scanner, incremental reader, and watchers
│   └── state.js           # Telemetry snapshot synthesis, squad board orchestration
├── public/
│   └── index.html         # Responsive, zero-framework reactive UI dashboard
├── server.js              # Lightweight HTTP & SSE server entrypoint (< 150 lines)
├── ARCHITECTURE.md        # This architectural specification
├── README.md              # Getting started and user documentation
└── package.json           # Minimal package manifest
```

---

## 4. Multi-AI Ingestion & Parsing Pipeline

```mermaid
sequenceDiagram
    participant W as fs.watch File System
    participant S as lib/scanner.js (Range Ingestion)
    participant P as lib/parsers/ (Claude & Antigravity)
    participant ST as lib/state.js (Snapshot Aggregator)
    participant UI as Browser (SSE /events)

    W->>S: Change Event Triggered
    S->>S: Incremental Byte Range Read (offset -> size)
    S->>P: Dispatch Lines to Provider Parser
    P->>P: Extract Tokens, Cost, Tool Calls, Subagents
    P->>ST: Update In-Memory Session Map
    ST->>UI: SSE Broadcast State Snapshot
```

### Ingestion Details by Provider

1. **Claude Code (`lib/parsers/claude.js`)**:
   - Ingests `~/.claude/projects/<project>/*.jsonl`.
   - Normalizes `usage` objects into `input_tokens`, `output_tokens`, `cache_read_input_tokens`, and `cache_creation_input_tokens`.
   - Reads `subagents/*.meta.json` and deep-inspects subagent transcripts for squad board mapping.
2. **Google Antigravity & Gemini CLI (`lib/parsers/antigravity.js`)**:
   - Ingests `~/.gemini/antigravity-cli/brain/<conv-id>/.system_generated/logs/transcript.jsonl`.
   - Parses step types (`USER_INPUT`, `PLANNER_RESPONSE`), user prompts, model headers, and tool invocations (`run_command`, `view_file`, `invoke_subagent`, etc.).
   - Computes cache and stream token estimations.
3. **CoreSentinel Core Telemetry (`lib/scanner.js`)**:
   - Ingests `CS/records/metrics.jsonl` (latencies, timer counts) and `CS/records/events.jsonl` (governance decisions, verification gates).
   - Scans `CS/Projects/*.md` for task completion markers (`[✔]` vs `[ ]`).

---

## 5. Frontend Reactive Architecture (`public/index.html`)

- **State Model**: Single unidirectional client state object updated via `/events` SSE stream.
- **Provider Filtering**: Instant client-side filtering by AI Host (`all`, `claude`, `antigravity`, `codex`, `cursor`) without roundtrip network requests.
- **Dynamic CSS Variables**: Full dark/light theming with semantic color tokens (`--s1` through `--s8`, `--good`, `--warn`, `--crit`).
- **Zero Heavy Graphing Libraries**: Uses custom inline SVG vector charts (micro-sparklines, interactive 48h token sparklines, daily spend bars, and stacked cost shares) rendering in under 1ms.
