# Pilothouse — plano

Harness de observabilidade e controle para os agentes de IA do dia a dia do dev.
Visão geral do que os agentes fazem: quais **skills** e **regras** estão sendo chamadas,
em qual **repo** e em qual **tarefa**, com memória, conexões, Azure DevOps, celular e widget.

## Princípios

- **Local-first**: lê o que já existe na máquina (`~/.claude`, `~/.codex`, `~/.gemini`,
  Wispr Flow). Nada sai da máquina sem uma chave que você mesmo colocou.
- **Zero configuração para começar**: contas, repos, org do Azure DevOps (pelo MCP já
  configurado no Claude Code) e transcrições do Wispr Flow são detectados sozinhos.
- **Leve**: Rust + WebView2 do sistema (Tauri). Sem Chromium embutido, sem Node em runtime.
- **Terminal analógico**: escuro por padrão (papel como tema claro), monocromático; tipos de evento por símbolo (✦ § ⌁ ◇), cor só para estado (ao vivo, aguardando, erro). JetBrains Mono no cromo, Inter Tight no texto e nos títulos.
  Navegação estilo Arc, janela estilo Zen (cromo escondido, revelado por hover).

## Stack

- **Tauri 2** — backend em Rust, UI em WebView2
- React 19 + Vite + TypeScript na interface
- Rust: `rusqlite` (Wispr/Codex, só leitura), `ureq` (ADO / LLMs), `tiny_http` (servidor do celular),
  DPAPI via `windows-sys` para segredos
- Toolchain: `stable-x86_64-pc-windows-gnullvm` + LLVM-MinGW (não precisa de Visual Studio)
- Instalador NSIS por usuário (sem admin)

## Módulos

| Área | O que faz | Fonte |
|---|---|---|
| Agentes | Cards por sessão: status ao vivo, atenção (pedindo permissão / terminou), repo/branch/tarefa, última ação, skills, regras, MCP, subagentes. Timeline por sessão. Feed ao vivo. | `~/.claude/projects/**/*.jsonl`, `~/.codex/sessions/**` |
| Separação automática | Repo = raiz git do `cwd`. Tarefa = regex na branch/título/prompt (`AB#123`, `feature/12345-x`, `PROJ-12`). Regras editáveis com teste ao vivo. | sessões + `.git/HEAD` |
| Skills & Regras (Studio) | Catálogo e uso de skills; **criar/editar skills** (`SKILL.md`); ler/editar CLAUDE.md, AGENTS.md, `.claude/rules`; **biblioteca de regras** guardada no app e publicada como `.claude/rules/ph-*.md` (e bloco no AGENTS.md); MCP, hooks, subagentes, comandos, plugins. | `~/.claude/*`, repos |
| Rotinas | Prompts agendados (intervalo, diário, manual) que rodam `claude -p` no repo e notificam. Estilo "bots" do Orca. | store local |
| Memória | Memórias do Claude (`projects/*/memory`), CLAUDE.md, Codex, GEMINI.md e memória própria (notas + ditados). Ver, editar, mover para a Lixeira, exportar para um projeto do Claude. | arquivos locais |
| Conexões | Contas autodetectadas, chaves (DPAPI), servidor remoto, pareamento por QR, dispositivos, Tailscale, hooks de atenção, token do widget, MCP. | configs locais |
| Tasks | Kanban interno com vínculo a work item do Azure DevOps / Jira; sessões entram sozinhas na task certa. | store local |
| Azure DevOps | Meus itens / sprint / recentes (WIQL), mudar estado, criar, comentar, importar como task, mandar para um agente. | REST 7.1 |
| Transcrições | Wispr Flow + pasta observada → memória diária, ligadas a repo/task mencionados. | `%APPDATA%/Wispr Flow/flow.sqlite`, pasta |
| Barra de digitação | Perguntar (Claude/ChatGPT/Gemini via chave), Agente (`claude -p` no repo), Nota, Task. Voz: gravação → Groq/OpenAI, ou Win+H. | chaves locais |
| Celular | Página PWA servida pelo app: contadores, agentes por repo, quem pede atenção, timeline, disparar agente. SSE ao vivo. Pareamento de uso único, token por aparelho. Inspirado no remotty. | `tiny_http` |
| Widget iPhone | Lê `/api/status` com token somente leitura (via Tailscale HTTPS). | — |

## Etapas

1. Scaffold Tauri + React + janela Zen ✅
2. Backend Rust: sessões, catálogo, memória, contas ✅
3. Rust: ADO, tasks, transcrições, studio, rotinas ✅
4. Servidor remoto + hooks de atenção + página mobile ✅
5. UI completa ✅
6. Instalador NSIS, testes, widget ✅

## Próximos passos

- Jira REST completo (hoje: vínculo por chave/URL)
- Tray com contador de agentes
- Atualização automática (tauri-plugin-updater)
- Gráfico interativo agente ↔ MCP ↔ memória
