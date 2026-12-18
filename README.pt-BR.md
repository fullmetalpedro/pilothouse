<p align="center">
  <img src="docs/screens/hero.png" alt="Pilothouse" width="860">
</p>

<h1 align="center">Pilothouse</h1>

<p align="center">
  A ponte de comando dos seus agentes de IA. Veja o que o Claude Code, o Codex e o Gemini estão fazendo —<br>
  em qual repositório, em qual tarefa, com quais skills e regras — e converse com eles numa janela só, sem barulho.
</p>

<p align="center">
  <a href="INSTALL.md"><b>Instalar</b></a> ·
  <a href="AGENTS.md">Contribuir</a> ·
  <a href="README.md">English</a> ·
  <a href="docs/showcase.mp4">Vídeo</a>
  <br>Windows · macOS · Português · English · Français
</p>

---

## Por quê

Com vários agentes rodando ao mesmo tempo, vira uma sopa de abas: qual sessão ainda está trabalhando, qual
está esperando você, que repositório era aquele, será que ele leu a regra que você escreveu? O Pilothouse
lê os arquivos de sessão que os agentes já gravam e monta uma árvore ao vivo — **repositório → tarefa →
sessão** —, com um chat de verdade para cada sessão e um painel lateral com cada arquivo que o agente leu
ou alterou. O **+** ao lado de um repositório abre uma sessão nova nele; conta, permissão e se roda numa
worktree nova são opcionais.

Cada sessão é dividida pelas tarefas em que trabalhou: uma sessão que passou por três tarefas conta nas três, cada
uma com seu início, fim e tempo ativo (pausas de mais de 15 minutos não contam). A tarefa fica concluída quando o
agente avisa, quando o checklist dela fica todo marcado ou quando você clica nela. **Tarefas** abre com o seu dia: no
que você trabalhou, de que horas a que horas e o que terminou, pronto para copiar num apontamento de horas.

Nada para configurar: ele usa as contas que já estão logadas na sua máquina.

## O que tem

**As sessões se organizam sozinhas.** Uma regra curta pede que cada agente declare a tarefa num comentário
invisível (`AB#4821 Ajustar login`, `Refatorar fila de notas` ou `geral`). Sessões com o mesmo número de
card ficam juntas; perguntas que não são de nenhum repositório vão para *geral*. Repositórios recém-clonados
aparecem sozinhos em poucos segundos.

**Um chat de verdade, não um log.** Clique numa sessão e leia como uma conversa: mensagens, ações do agente
agrupadas, skills e subagentes em destaque. Responda ali mesmo e a conversa continua na mesma sessão.
Terminou com `?`, o agente só lê; começou com `nota:`, vai para a memória. O resto é tarefa.

**Checklist nas demandas de várias etapas.** Quando o pedido tem várias etapas — testar a entrega de
outro dev: rodar os testes, abrir o bug, atualizar o card —, o agente abre um checklist e vai riscando
conforme avança. O Pilothouse prende a lista acima do campo de mensagem, com o progresso, e você também marca.

**Pull requests numa janela própria.** Pull requests abre uma janela maior com os PRs abertos da organização
no Azure DevOps, em quatro colunas: esperando você, em revisão, conflitos e prontos para merge. Usa o mesmo
PAT das Tarefas e avisa quando um PR novo passa a esperar por você.

**Veja o que o agente mexe.** O painel de arquivos lista o que foi lido, editado e criado, com o diff de
cada edição e a prévia do arquivo — Markdown, código, imagem, vídeo, áudio, PDF, HTML e CSV. Enquanto o
agente trabalha, o painel acompanha a última alteração.

**Respostas ricas.** As respostas aparecem em Markdown completo (tabelas, listas, links, imagens). O agente
pode responder com um bloco `chart` e virar um gráfico SVG nativo e animado, com `mermaid` para diagramas,
ou com `html` / `svg` para um visual isolado (sem rede e sem acesso a arquivos).

**Discreto de propósito.** Monocromático, duas fontes, cor só para estado. Quando um agente usa uma skill,
segue uma regra ou chama um MCP, uma linha verde em mono aparece no canto — `✦ usou revisar-codigo` — e
some. Com outro app em foco, o aviso aparece num canto da tela.

**O resto num lugar só.** Estúdio de skills e regras, memória de todos os agentes, rotinas agendadas,
transcrições de voz, tarefas do Azure DevOps e do Jira, várias contas do Claude Code (login pelo navegador,
sem terminal) e uma visão para o celular pela sua tailnet.

<p align="center">
  <img src="docs/screens/chat.png" alt="Chat com o painel de arquivos" width="860">
</p>

## Instalar

Baixe o instalador do seu sistema em [`releases/`](releases/) e rode. Verificações e solução de problemas
estão no **[INSTALL.md](INSTALL.md)** (escrito para que um agente consiga seguir por você).
Depois disso, as atualizações vêm pelo próprio app: **Configurações → Sobre → Procurar atualização** baixa a
versão nova, confere a assinatura, instala e reinicia. Quando sai versão nova, um aviso aparece.

| | Instalador | |
|---|---|---|
| Windows 10/11 (x64) | `Pilothouse_0.1.6_x64-setup.exe` | por usuário, sem admin, ~4 MB |
| macOS 11+ (Apple Silicon e Intel) | `Pilothouse_0.1.6_universal.dmg` | gerado pelo CI (`.github/workflows/build.yml`) |

Para conversar com os agentes é preciso o [Claude Code](https://docs.claude.com/en/docs/claude-code). Sessões
do Codex e do Gemini CLI aparecem quando existem.

## Leve

- Instalador de ~4 MB: usa o webview do sistema, sem Chromium embutido, sem Node rodando.
- ~17 MB de RAM no processo Rust; os arquivos de sessão são lidos de forma incremental a cada 1,5 s.
- Local: só lê os arquivos dos agentes. Nada sai da máquina a não ser que você coloque uma chave ou ligue o
  servidor do celular.

## Idiomas

A interface segue o idioma do sistema — Português (Brasil), English ou Français — e pode ser trocada em
Configurações. A regra gravada nas instruções dos agentes acompanha o mesmo idioma.

## Celular

1. Conexões → ligue o **servidor remoto**.
2. Para alcançar o PC: **rede local** (mesmo Wi-Fi) ou, melhor, **Tailscale** no PC e no celular com o
   **Tailscale serve** ligado (HTTPS só dentro da sua tailnet, sem abrir portas).
3. **Gerar código de pareamento** e apontar a câmera para o QR. No Safari, Compartilhar → *Adicionar à Tela
   de Início*.

<img src="docs/celular.jpg" width="260" alt="celular">

## Compilar

```bash
npm ci
npm run dev          # app com recarga automática
npm run typecheck && npm test
npm run build:win    # instalador do Windows (NSIS)
npm run build:mac    # .dmg universal do macOS (num Mac)
```

No Windows a toolchain é `stable-x86_64-pc-windows-gnullvm` com LLVM-MinGW, sem Visual Studio. Veja o
[AGENTS.md](AGENTS.md) para a estrutura, as convenções e como validar mudanças.

## Licença

MIT
