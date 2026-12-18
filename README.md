<p align="center">
  <img src="docs/screens/hero.png" alt="Pilothouse" width="860">
</p>

<h1 align="center">Pilothouse</h1>

<p align="center">
  The bridge for your AI coding agents. See what Claude Code, Codex and Gemini are doing —<br>
  in which repo, on which task, with which skills and rules — and talk to them from one quiet window.
</p>

<p align="center">
  <a href="INSTALL.md"><b>Install</b></a> ·
  <a href="AGENTS.md">Contributing</a> ·
  <a href="README.pt-BR.md">Português</a> ·
  <a href="docs/showcase.mp4">Video</a>
  <br>Windows · macOS · English · Português · Français
</p>

---

## Why

Running several agents at once turns into tab soup: which session is still working, which one is waiting
for you, which repo was that, did it actually load the rule you wrote? Pilothouse reads the session files
your agents already write and turns them into one live tree — **repository → task → session** — with a
real chat for each session and a side panel showing every file the agent read or changed. The **+** next to a
repository starts a new session there; account, permissions and whether to run in a fresh git worktree are
optional.

Each session is split by the tasks it worked on, so a session that moved through three tasks counts in all three,
each with its own start, end and active time (pauses over 15 minutes don't count). A task is marked done when the
agent says so, when its checklist is fully ticked, or when you click it. **Tarefas** opens with your day: what you
worked on, from when to when, and what got finished, ready to copy into a timesheet.

Nothing to configure. It picks up the accounts already signed in on your machine.

## Highlights

**Sessions organize themselves.** A small system rule asks each agent to declare its task in an invisible
comment (`AB#4821 Fix login`, `Refactor invoice queue`, or `general`). Sessions that share a ticket number
land together; questions that don't belong to any repo go to *general*. Newly cloned repos show up on
their own within seconds.

**A real chat, not a log.** Click a session to read it like a conversation: messages, collapsed tool
calls, skills and subagents called out. Keep talking and the reply resumes the same session. End with `?`
and the agent only reads; start with `note:` and it goes to memory. Everything else is a task.

**A checklist for multi-step work.** When a request has several steps — testing another dev's delivery:
run the tests, file the bug, update the ticket — the agent opens a checklist and re-ticks it as it goes.
Pilothouse pins it above the message box, with progress, and you can tick items yourself.

**Pull requests in their own window.** Pull requests opens a larger window with the organization's open
Azure DevOps PRs in four columns: waiting on you, in review, conflicts, ready to merge. It uses the same PAT
as Tasks, and you get a notification when a new PR starts waiting on you.

**See what the agent touches.** The file panel lists what was read, edited and created, with a line diff
for each edit and a live preview of the file — Markdown, code, images, video, audio, PDF, HTML and CSV.
While the agent works, the panel follows the latest change.

**Rich answers.** Replies render as full Markdown (tables, task lists, links, images). Agents can answer
with a `chart` code block and get a native, animated SVG chart, use `mermaid` for diagrams, or send
`html` / `svg` blocks for a sandboxed visual (no network, no file access).

**Quiet by design.** Monochrome, two typefaces, color only for state. When an agent uses a skill, follows a
rule or calls an MCP server, a single green monospace line appears in the corner — `✦ used revisar-codigo`
— and fades away. With another app in front, the same notice floats in a corner of the screen.

**Everything else in one place.** Skills & rules studio, memory across agents, scheduled routines, voice
transcripts, Azure DevOps and Jira tasks, multiple Claude Code accounts (sign in through the browser, no
terminal), and a phone view over your tailnet.

<p align="center">
  <img src="docs/screens/chat.png" alt="Chat with the file panel" width="860">
</p>

## Install

Download the installer for your system from [`releases/`](releases/) and run it. Checks and
troubleshooting are in **[INSTALL.md](INSTALL.md)**, written so an agent can follow it for you, too.
After that, updates come through the app: **Settings → About → Check for updates** downloads the new
version, checks its signature, installs it and restarts. You also get a notice when a new version is out.

| | Installer | |
|---|---|---|
| Windows 10/11 (x64) | `Pilothouse_0.1.6_x64-setup.exe` | per-user, no admin, ~4 MB |
| macOS 11+ (Apple Silicon & Intel) | `Pilothouse_0.1.6_universal.dmg` | built by CI (`.github/workflows/build.yml`) |

Chatting with agents requires [Claude Code](https://docs.claude.com/en/docs/claude-code). Codex and Gemini CLI
sessions are shown when present.

## Light on your machine

- ~4 MB installer: it uses the system webview, no bundled Chromium, no Node at runtime.
- ~17 MB of RAM for the Rust process; session files are parsed incrementally every 1.5 s.
- Local-first: it only reads agent files. Nothing leaves your machine unless you add a key or turn on the
  phone server yourself.

## Languages

The interface follows your system language — English, Português (Brasil) or Français — and can be changed
in Settings. The system rule written to your agents' instructions follows the same language.

## Build from source

```bash
npm ci
npm run dev          # hot-reload app
npm run typecheck && npm test
npm run build:win    # Windows installer (NSIS)
npm run build:mac    # macOS universal .dmg (on a Mac)
```

Windows builds use the `stable-x86_64-pc-windows-gnullvm` toolchain with LLVM-MinGW, no Visual Studio.
See [AGENTS.md](AGENTS.md) for the layout, conventions and how to verify changes.

## License

MIT
