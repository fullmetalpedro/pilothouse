# Pilothouse

A ponte de comando dos seus agentes de IA. Um app de desktop leve (Tauri + Rust) que mostra,
em tempo real, o que o Claude Code, o Codex e o Gemini CLI estão fazendo: em qual repo,
em qual tarefa, quais skills, regras, MCPs e subagentes estão sendo chamados — e quem está
esperando por você. Funciona também pelo celular.

![Agentes](docs/agentes.png)

## Instalar

Rode `Pilothouse_0.1.0_x64-setup.exe` (instala só para o seu usuário, sem admin). O WebView2
já vem no Windows 11; se faltar, o instalador baixa.

Na primeira abertura não há nada para configurar: o app lê `~/.claude`, `~/.codex`, `~/.gemini`,
o Wispr Flow e o MCP do Azure DevOps já configurado no Claude Code.

## O que tem

| Página | |
|---|---|
| **Agentes** | Sessões agrupadas por repo, status ao vivo, quem pede permissão ou terminou, task detectada, última ação e o que foi carregado (✦ skill, § regra, ⌁ MCP, ◇ subagente), feed de atividade. Clique numa sessão para a linha do tempo completa. |
| **Tasks** | Kanban interno; sessões entram sozinhas na task (por `AB#123`, `feature/12345-x`, `PROJ-12`…). Painel do Azure DevOps: meus itens, sprint, mudar estado, criar, importar, mandar para um agente. |
| **Memória** | Memórias do Claude por projeto, CLAUDE.md, Codex, Gemini e a memória do próprio Pilothouse (notas e ditados). Editar, apagar (vai para a Lixeira), exportar para um projeto. |
| **Skills & Regras** | Studio: criar/editar skills (`SKILL.md`), editar CLAUDE.md/AGENTS.md/`.claude/rules`, biblioteca de regras guardada no app e publicada nos repos que você escolher. MCP, hooks, subagentes, comandos, plugins. |
| **Rotinas** | Prompts agendados (intervalo / diário / manual) que rodam `claude -p` num repo e te notificam. |
| **Transcrições** | Wispr Flow e uma pasta sua viram memória diária, ligada ao repo e à task que você mencionou. |
| **Conexões** | Contas detectadas (só as que têm login; várias contas do Claude Code via `~/.claude-<nome>`), chaves de API (criptografadas com DPAPI), celular, Tailscale, hooks de atenção, token do widget, MCPs. |
| **Configurações** | Pastas de repos, regras de detecção de task com teste ao vivo, Azure DevOps, Jira, modelos, permissões dos agentes. |

**Barra de digitação** (Ctrl+K, ou Ctrl+Shift+Space de qualquer lugar): perguntar ao Claude/ChatGPT/Gemini
com contexto dos seus agentes, disparar um agente headless num repo, salvar nota, criar task. Microfone grava
e transcreve via Groq ou OpenAI (ou use Win+H).

**Indicador de ativação**: quando um agente chama uma skill, carrega uma regra/CLAUDE.md, usa um MCP ou um
subagente, um aviso discreto aparece por alguns segundos, no canto da janela ou, com outro app em foco (o
Claude Desktop, por exemplo), num canto da tela, sem roubar foco nem cliques. Desligável em Configurações.

**Tour**: na primeira abertura, um tour de um minuto com spotlight (Esc ou "pular" sai na hora; fica em
Configurações para rever).

**Temas**: escuro (padrão), papel (claro) ou o do sistema.

**Janela Zen**: sem moldura. Encoste o mouse no topo para minimizar/maximizar/fechar; na borda esquerda para
a barra lateral. Ctrl+B fixa a barra, Ctrl+1…8 troca de página.

## Celular

1. Conexões → ligue o **servidor remoto**.
2. Para alcançar o PC: ative **rede local** (mesmo Wi-Fi) ou, melhor, instale o **Tailscale** no PC e no
   iPhone e ligue o **Tailscale serve** (HTTPS só dentro da sua tailnet, sem abrir portas).
3. **Gerar código de pareamento** → aponte a câmera do iPhone para o QR. No Safari, Compartilhar →
   *Adicionar à Tela de Início* para virar app.

O celular mostra contadores, agentes por repo, quem pede atenção, linha do tempo e permite iniciar um agente.
Cada aparelho tem um token próprio (30 dias, renovado no uso) que você revoga em Conexões. Os **hooks de
atenção** (Conexões) fazem o Claude Code avisar o Pilothouse quando pede permissão ou termina — com backup
do `settings.json`.

<img src="docs/celular.jpg" width="260" alt="celular">

Inspirado no [remotty](https://github.com/pablowinck/remotty); reimplementado em Rust dentro do app.

### Widget do iPhone

O endpoint `/api/status` com o **token do widget** (somente leitura, Conexões) devolve contadores e agentes em
JSON. Com o Tailscale serve ligado, peça ao Claude no app do iPhone para criar o widget a partir desse endereço.

## Números (v0.1, Windows 11)

- Instalador: **3 MB** · instalado: **7,5 MB**
- Processo Rust: ~17 MB de RAM privada; com o WebView2: ~250 MB no total

## Desenvolvimento

Requisitos: Node 22+, Rust (`stable-x86_64-pc-windows-gnullvm`) e LLVM-MinGW
(`winget install MartinStorsjo.LLVM-MinGW.UCRT`). Não precisa de Visual Studio.

```bash
npm install
npm run dev        # tauri dev (Vite na 1420 + app)
npm run typecheck
npm test           # cargo test
npm run build      # instalador NSIS em $LOCALAPPDATA/ph-target/release/bundle/nsis
```

`scripts/rust-env.sh` coloca o LLVM-MinGW no PATH e usa `$LOCALAPPDATA/ph-target` como pasta de build
(evita caminhos longos no Windows). Com a toolchain GNU o `WebView2Loader.dll` precisa ir junto do exe —
ele está em `src-tauri/` e o instalador já o inclui.

## Arquitetura

```
src-tauri/src/
  lib.rs          um comando Tauri `call(cmd, args)` → dispatch; eventos snapshot/stream/...
  sessions.rs     parser incremental dos JSONL do Claude e do Codex (polling 1,5 s)
  taskdetect.rs   regex → task (ADO / Jira)
  catalog.rs      skills, regras, MCP, hooks, plugins, subagentes, comandos + uso
  memory.rs       memórias de todos os agentes
  studio.rs       criar skills, biblioteca de regras → .claude/rules/ph-*.md
  routines.rs     agendador de `claude -p`
  remote.rs       servidor do celular (tiny_http), pareamento, SSE, hooks, Tailscale
  ado.rs llm.rs agent.rs transcripts.rs accounts.rs store.rs util.rs
src/renderer/     React 19 — páginas, barra de digitação, tema analógico de terminal (escuro e papel)
```

Dados do app ficam em `%APPDATA%/dev.pilothouse.app` (JSON + segredos DPAPI). O Pilothouse só lê os arquivos
dos agentes, exceto quando você edita algo explicitamente (skills, regras, memória, hooks).
