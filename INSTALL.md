# Installing Pilothouse

For people and for agents. If you are an AI agent asked to "install Pilothouse", follow the steps in
order, run the **Check** after each one, and stop to ask the user only where it says **user step**.
Never type passwords, tokens or API keys on the user's behalf.

## 1. Prerequisites

Pilothouse shows and drives agent sessions; the agents themselves come from their own CLIs.

| Needed for | What | Check |
|---|---|---|
| Chat, tasks, routines | Claude Code CLI | `claude --version` |
| Showing Codex sessions (optional) | Codex CLI | `codex --version` |
| Showing Gemini sessions (optional) | Gemini CLI | `gemini --version` |
| Windows only | WebView2 (ships with Windows 11; the installer fetches it if missing) | — |

If `claude` is missing, install it from the official docs: <https://docs.claude.com/en/docs/claude-code>.

**Check:** `claude auth status --json` prints `"loggedIn": true`. If it doesn't, that's fine — Pilothouse
offers a **Sign in** button that opens the browser (**user step**: the user confirms the login there).

## 2. Install

### Windows 10/11

```powershell
# from the repo root
Start-Process .\releases\Pilothouse_0.1.6_x64-setup.exe -ArgumentList '/S' -Wait
```

Installs per user (no admin) to `%LOCALAPPDATA%\Pilothouse\`. Drop `/S` for the normal wizard.

**Check:**

```powershell
Test-Path "$env:LOCALAPPDATA\Pilothouse\pilothouse.exe"
Get-FileHash .\releases\Pilothouse_0.1.6_x64-setup.exe -Algorithm SHA256   # compare with releases/SHA256SUMS.txt
```

### macOS 11+

The `.dmg` is built by the GitHub Actions workflow (`.github/workflows/build.yml`, job `macos-latest`,
universal binary). Download the `Pilothouse_*_universal.dmg` artifact from the latest run, or build it
yourself on a Mac:

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm ci && npm run build:mac
open src-tauri/target/universal-apple-darwin/release/bundle/dmg/
```

Drag **Pilothouse** to Applications. The build is not notarized yet: the first launch needs right-click →
**Open** (**user step**), or `xattr -dr com.apple.quarantine /Applications/Pilothouse.app`.

**Check:** `test -d /Applications/Pilothouse.app && echo ok`

## 3. First run

Open Pilothouse. There is nothing to configure:

- **Accounts** — signed-in Claude Code (and Codex, Gemini, Copilot, Ollama…) are detected automatically.
- **Repositories** — found from your agent sessions, from common folders (`~/source/repos`, `~/code`,
  `~/dev`, `~/projects`, `~/Developer`, …) and next to repos you already use. New clones appear within ~10 s.
  More folders: Settings → Repository folders.
- **System rule** — Pilothouse adds a short block to each agent's global instructions (`~/.claude/CLAUDE.md`,
  `~/.codex/AGENTS.md`, `~/.gemini/GEMINI.md`) between `<!-- pilothouse:begin -->` and
  `<!-- pilothouse:end -->`, so agents declare which task they're on. Turn it off or edit it in
  Settings → System rule; nothing outside that block is touched.
- **Language** — follows the system (English, Português, Français); change it in Settings → Appearance.
- A one-minute tour starts on first launch. `Esc` skips it.

**Check:** the sidebar lists at least one repository and **Agents** shows recent sessions. In Connections,
each Claude account shows a green dot (amber means "sign in again" → click **Sign in**, **user step**).

## 4. Optional

- **More Claude accounts** — Connections → *+ Claude Code account*: give it a name (e.g. `work`), the browser
  opens for that account's login (**user step**). Each account lives in `~/.claude-<name>`.
- **Phone** — Connections → turn on the remote server, then pair by QR code. For access outside your Wi-Fi,
  install Tailscale on both devices and enable *Tailscale serve*.
- **Attention hooks** — Connections → hooks: Claude Code tells Pilothouse when it needs permission or
  finishes (a backup of `settings.json` is kept).
- **Azure DevOps / Jira** — org and project in Settings; a PAT in Connections → Keys (encrypted with DPAPI on
  Windows, Keychain on macOS). If the Azure DevOps MCP server is set up in Claude Code, the org is detected.

## Uninstall

- Windows: *Settings → Apps → Pilothouse → Uninstall*. App data: `%APPDATA%\dev.pilothouse.app`.
- macOS: delete `/Applications/Pilothouse.app`. App data: `~/Library/Application Support/dev.pilothouse.app`.
- To remove the system rule, turn it off in Settings first (it removes its own block), or delete the
  `pilothouse:begin … pilothouse:end` block by hand.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Claude Code account signed out" card in a chat | Click **Sign in**; the message is resent after the browser login. |
| "Claude Code CLI not found" | Install Claude Code; on macOS make sure it's on your login shell `PATH` (Pilothouse reads it). |
| A repo doesn't appear | It needs a `.git` folder. Add its parent in Settings → Repository folders. |
| Sessions land in the wrong task | Check Settings → System rule is on; older sessions (before the rule) fall back to branch/prompt detection. |
| Blank window on Windows | Install WebView2 Runtime: <https://developer.microsoft.com/microsoft-edge/webview2/>. |
