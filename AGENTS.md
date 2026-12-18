# AGENTS.md — working on Pilothouse

Guide for coding agents (Claude Code, Codex, Gemini CLI…) and humans changing this repo.
To **install or set up** the app for a user, follow [INSTALL.md](INSTALL.md) instead.

## What this is

A desktop app (Tauri 2 · Rust · React 19) that watches local AI agent sessions
(`~/.claude`, `~/.codex`, `~/.gemini`), groups them by repository → task → session, and lets you
chat with them, see the files they touch, and manage skills, rules, memory, routines and accounts.

## Commands

| | Windows | macOS |
|---|---|---|
| Install deps | `npm ci` | `npm ci` |
| Dev (hot reload) | `npm run dev` | `npx tauri dev` |
| Typecheck UI | `npm run typecheck` | same |
| Rust tests | `npm test` | `cd src-tauri && cargo test --lib` |
| Installer | `npm run build:win` → NSIS `.exe` | `npm run build:mac` → universal `.dmg` |

On Windows every cargo/tauri command needs `source scripts/rust-env.sh` first (the npm scripts do it):
it puts LLVM-MinGW on PATH and builds in `$LOCALAPPDATA/ph-target` (short paths). Toolchain:
`stable-x86_64-pc-windows-gnullvm`, no Visual Studio needed.

The Windows installer lands in `$LOCALAPPDATA/ph-target/release/bundle/nsis/`. macOS builds need a Mac
or the GitHub Actions workflow in `.github/workflows/build.yml` (matrix: windows-latest, macos-latest).

**Releases and auto-update.** Push a `v*` tag; CI builds both systems. Then run
`python scripts/release.py <version> <folder> notes.md` with the Windows `.exe`, the `.dmg` and the
`Pilothouse_universal.app.tar.gz` from the `pilothouse-macos` artifact in `<folder>`. It signs the update
packages with the updater key (kept only on the publisher's machine, `~/.tauri/pilothouse.key`; its public
half is in `tauri.conf.json`), writes `latest.json` and publishes the release. The app checks
`releases/latest/download/latest.json`. Losing the key means users must reinstall by hand once.

**Before you say it works:** `npm run typecheck` and `npm test` must be clean. For UI changes, build,
install, and look at the real window — the app reads live agent files, so mocks miss most bugs.

## Layout

```
src-tauri/src/
  lib.rs          one Tauri command `call(cmd, args)` → dispatch table; emits events (snapshot, stream, login…)
  sessions.rs     incremental parser for Claude/Codex JSONL (1.5 s poll), repo discovery, activations
  chat.rs         JSONL → chat items (messages, tool calls, touched files, edit before/after)
  agent.rs        runs `claude -p --output-format stream-json`, login (`claude auth login`), terminal
  sysrule.rs      the "system rule" block written to each agent's global instructions (pt/en/fr)
  i18n.rs         backend phrasebook (pt key → en/fr)
  taskdetect.rs   regex → task (Azure DevOps / Jira)
  timeline.rs     per-session task segments: start, end, active minutes, done (agent mark, full checklist or user)
  prs.rs          PR Watcher: ADO pull requests → columns, its own window ("prs"), 3-min notifier
  update.rs       in-app update (tauri-plugin-updater, signed latest.json on GitHub Releases)
  catalog.rs studio.rs memory.rs routines.rs remote.rs ado.rs llm.rs transcripts.rs accounts.rs store.rs util.rs
src/renderer/src/
  App.tsx store.tsx runs.ts os.ts      shell, global state, live agent runs, OS differences
  components/Chat.tsx FilePanel.tsx    chat view + side panel (files touched, diffs, previews)
  components/PrWatcher.tsx             the PR window (main.tsx picks it when window.__PH_VIEW__ === 'prs')
  components/Rich.tsx                  markdown, ```chart (SVG), ```html/```svg (sandboxed iframe)
  components/DayLog.tsx                what got done on a day (top of Tarefas), from the task segments
  components/Composer.tsx NewSession.tsx Hud.tsx Tour.tsx ui.tsx
  pages/*.tsx                          Agents, Tasks, Library (skills & rules), Memory, Routines, …
  i18n/                                t() and dictionaries (see docs/i18n.md)
src/shared/types.ts                    types shared by UI and (by convention) the Rust serde structs
```

## Conventions

- **Every user-visible string goes through `t()`** (UI) or `crate::i18n::tr()` (Rust). Portuguese is the
  source text and the key; add the English and French versions to `src/renderer/src/i18n/parts/*.ts`
  or `src-tauri/src/i18n.rs`. Localize, don't translate word by word — see [docs/i18n.md](docs/i18n.md).
- Code comments are in Portuguese; keep them short and about *why*.
- The UI is deliberately minimal: monochrome, JetBrains Mono for chrome, Inter Tight for text, color only
  for state (live, waiting, error). Prefer removing UI to adding it.
- The app only **reads** agent files, except when the user explicitly edits something (skills, rules,
  memory, hooks, the system rule block between `<!-- pilothouse:begin -->` and `<!-- pilothouse:end -->`).
- Secrets: DPAPI on Windows, Keychain on macOS (`store.rs`). Never log or display secret values.
- Platform code: `cfg(windows)` / `cfg(target_os = "macos")` in Rust, `IS_MAC`/`MOD` from `os.ts` in the UI.
  Window config per OS lives in `src-tauri/tauri.windows.conf.json` and `tauri.macos.conf.json`.
- Rich replies: agents may answer with ` ```chart ` JSON (`{"type":"bar|line|area|pie|donut","labels":[…],
  "series":[{"name":"…","data":[…]}]}`) or ` ```html ` / ` ```svg ` blocks (rendered in a sandboxed iframe).
