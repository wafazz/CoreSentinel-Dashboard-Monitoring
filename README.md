# CoreSentinel Monitoring

A local, zero-dependency dashboard for [Claude Code](https://claude.com/claude-code) sessions
and [CoreSentinel](https://github.com/wafazz/CoreSentinel) project progress.

It reads the JSONL transcripts Claude Code already writes to `~/.claude/projects` and renders
live token burn, cost, per-agent status and project progress in the browser. Nothing is sent
anywhere — the server binds to localhost and only ever reads from your own disk.

## What it shows

- **Live now** — sessions active in the last 60 seconds, with model, project and current tool
- **Squad board** — one card per roster agent: running, completed, stalled or idle
- **Task agents** — ad-hoc subagents outside the named roster
- **Token & cost charts** — hourly burn and daily spend, cache-aware pricing, optional MYR conversion
- **Projects / Token mix** — cost split by project and by model
- **CoreSentinel progress** — completion percentage per project profile in your `Projects/` folder

## Requirements

- Node.js 20 or newer (no npm dependencies)
- Claude Code, having written at least one session to `~/.claude/projects`
- Optionally, a CoreSentinel install to bind to

## Install

```bash
git clone https://github.com/wafazz/CoreSentinel-Dashboard-Monitoring.git
cd CoreSentinel-Dashboard-Monitoring
npm start
```

Then open <http://localhost:7777>.

## Binding your CoreSentinel path

The dashboard needs to know where *your* CoreSentinel folder lives. It looks in four places,
first match wins:

| Priority | Source | Example |
| --- | --- | --- |
| 1 | `--cs=` flag | `node server.js --cs=~/Desktop/CS` |
| 2 | `CORESENTINEL_PATH` env var | `CORESENTINEL_PATH=~/dev/CoreSentinel npm start` |
| 3 | `iris-monitor.config.json` | `{ "coresentinelPath": "~/Desktop/CS" }` |
| 4 | Auto-detect | `~/Desktop/CS`, `~/Desktop/CoreSentinel`, `~/CoreSentinel`, `~/.coresentinel` |

`~` is expanded, and relative paths resolve against your current directory.

For a permanent binding, copy the example config and edit it:

```bash
cp iris-monitor.config.example.json iris-monitor.config.json
```

```json
{
  "coresentinelPath": "~/Desktop/CS",
  "port": 7777,
  "myrRate": 4.25,
  "roster": ["Atlas", "Kai", "Nova"]
}
```

`iris-monitor.config.json` is gitignored, so your local path never ends up in a commit.

The resolved path is printed at startup and shown under the **CoreSentinel progress** panel,
so you can confirm the binding took. If nothing is bound, session and token monitoring still
work in full — only the progress panel goes quiet.

## Configuration reference

| Key | Flag | Env | Default |
| --- | --- | --- | --- |
| `coresentinelPath` | `--cs=` | `CORESENTINEL_PATH` | auto-detected |
| `port` | `--port=` | — | `7777` |
| `myrRate` | `--myr=` | — | `4.25` |
| `roster` | — | — | the 17 CoreSentinel squad agents |

`roster` is the list of named agents given a permanent card on the Squad board. Agents not on
the list still appear under **Task agents**. Override it if your setup names its agents
differently.

## How progress is read

Each `Projects/*.md` profile in your CoreSentinel folder is scanned for completion markers, in
this order:

1. `[✔]` and `[ ]` checkboxes, if the profile uses them
2. Otherwise, list items under the `## Completed` and `## Remaining` headings

Files starting with `_` (such as `_template.md`) are skipped. Profiles with no markers of
either kind are omitted from the panel.

The panel also flags mojibake — `[✔]` markers that were mangled into `[â` by an encoding
round-trip — so you can spot corrupted profiles.

## Running it in the background (macOS)

Create `~/Library/LaunchAgents/com.example.coresentinel-monitor.plist` pointing at
`node /full/path/to/server.js`, with `RunAtLoad` and `KeepAlive` set, then:

```bash
launchctl load ~/Library/LaunchAgents/com.example.coresentinel-monitor.plist
```

The dashboard is then always at <http://localhost:7777> after login.

## Privacy

Everything is local. The server reads `~/.claude/projects` and your CoreSentinel folder, holds
the parsed result in memory, and serves it over `http://localhost`. There is no telemetry, no
outbound request, and no dependency tree to audit.

Note that session transcripts contain your prompts and file paths. Do not expose the port
beyond localhost, and do not commit screenshots of the dashboard without checking what is in
them.

## License

MIT — see [LICENSE](LICENSE).
