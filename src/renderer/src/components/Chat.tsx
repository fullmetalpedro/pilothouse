import { useEffect, useMemo, useRef, useState } from 'react'
import { X, FolderOpen, TerminalSquare, ListPlus, ChevronRight } from 'lucide-react'
import { call, on, open } from '../api'
import { useApp } from '../store'
import { Md } from './ui'
import { Composer } from './Composer'
import { useRuns, retryRun, dropRun, type Run } from '../runs'
import { AGENT_LABEL } from '../util'
import { KIND_GLYPH } from '../theme'
import type { AgentSession } from '@shared/types'

export interface ChatItem {
  role: 'user' | 'assistant' | 'tool'
  text: string
  kind?: string
  name?: string
  ts: string
}

/** Id do chat aberto: uma sessão do snapshot, ou "run:<id>" enquanto a conversa nova não tem arquivo. */
export function chatSession(id: string, sessions: AgentSession[], runs: Run[]) {
  if (id.startsWith('run:')) {
    const r = runs.find((x) => x.id === id.slice(4))
    return { run: r, session: r?.sessionId ? sessions.find((s) => s.id === r.sessionId) : undefined }
  }
  return { run: undefined, session: sessions.find((s) => s.id === id) }
}

export function ChatView({ id }: { id: string }) {
  const { snap, setOpenSession, toast, go } = useApp()
  const runs = useRuns()
  const { run: pendingRun, session: s } = chatSession(id, snap.sessions, runs)
  const [items, setItems] = useState<ChatItem[]>([])
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  // conversa nova: quando a sessão aparecer no snapshot, o chat passa a ser dela
  useEffect(() => {
    if (pendingRun && s) setOpenSession(s.id)
  }, [pendingRun, s, setOpenSession])

  const sid = s?.id
  const myRuns = runs.filter((r) => (sid && r.sessionId === sid) || (pendingRun && r.id === pendingRun.id))
  const live = myRuns.find((r) => !r.done || r.needsLogin)
  const doneRuns = myRuns.filter((r) => r.done && !r.needsLogin)

  // relê o arquivo quando a sessão muda (o leitor de sessões avisa a cada 1,5 s)
  useEffect(() => {
    if (!s?.file) return
    let off = false
    call<ChatItem[]>('session:messages', { file: s.file }).then((m) => {
      if (off) return
      setItems(m)
      // execuções que já acabaram: o arquivo já tem tudo, pode largar o rascunho
      for (const r of doneRuns) if (!r.error) dropRun(r.id)
    })
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?.file, s?.lastActivity, doneRuns.length])

  // enquanto o agente trabalha, mostra o arquivo até onde estava + o que chega pelo stream
  const shown = live ? items.slice(0, live.base) : items

  useEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [shown.length, live?.text, live?.events.length, id])

  const groups = useMemo(() => group(shown), [shown])

  if (!s && !pendingRun) {
    return (
      <div className="chat">
        <div className="chat-empty muted">Sessão não encontrada.</div>
      </div>
    )
  }

  const repo = s?.repoName ?? pendingRun?.cwd.split(/[\\/]/).pop()
  const title = s?.title ?? pendingRun?.prompt ?? ''

  return (
    <div className="chat">
      <header className="chat-head">
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="chat-title ellipsis">{title}</div>
          <div className="chat-meta ellipsis">
            {[s ? AGENT_LABEL[s.agent] ?? s.agent : 'Claude', s?.profile, repo, s?.branch, s?.task?.label].filter(Boolean).join(' · ')}
          </div>
        </div>
        {s && (
          <>
            <button className="btn sm ghost icon" title="Abrir a pasta" onClick={() => void open.path(s.repo ?? s.cwd)}>
              <FolderOpen size={13} />
            </button>
            <button className="btn sm ghost icon" title="Continuar no terminal" onClick={() => void call('agent:terminal', { cwd: s.repo ?? s.cwd, withClaude: true, profile: s.profile ?? '' }).catch((e) => toast(String(e), true))}>
              <TerminalSquare size={13} />
            </button>
            <button
              className="btn sm ghost icon"
              title="Virar tarefa"
              onClick={async () => {
                await call('tasks:save', { task: { title: s.title, status: s.status === 'done' ? 'done' : 'doing', repo: s.repoName, link: s.task, notes: s.lastPrompt ?? '', sessionIds: [s.id] } })
                toast('Tarefa criada a partir da sessão')
                go('tasks')
              }}
            >
              <ListPlus size={13} />
            </button>
          </>
        )}
        <button className="btn sm ghost icon" title="Fechar (Esc)" onClick={() => setOpenSession(null)}>
          <X size={14} />
        </button>
      </header>

      <div
        className="chat-body"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
      >
        <div className="chat-col">
          {groups.map((g, i) =>
            g.type === 'tools' ? (
              <ToolGroup key={i} items={g.items} />
            ) : g.item.role === 'user' ? (
              <div key={i} className="msg user">
                {g.item.text}
              </div>
            ) : (
              <div key={i} className="msg">
                <Md text={g.item.text} />
              </div>
            )
          )}
          {live && <LiveRun r={live} />}
          {!live && doneRuns.filter((r) => r.error).map((r) => (
            <div key={r.id} className="chat-err">{r.error}</div>
          ))}
        </div>
      </div>
      {s ? <Composer session={s} base={items.length} /> : <div className="composer-spacer" />}
    </div>
  )
}

type Group = { type: 'msg'; item: ChatItem } | { type: 'tools'; items: ChatItem[] }
function group(items: ChatItem[]): Group[] {
  const out: Group[] = []
  for (const it of items) {
    const last = out[out.length - 1]
    if (it.role === 'tool') {
      if (last?.type === 'tools') last.items.push(it)
      else out.push({ type: 'tools', items: [it] })
    } else out.push({ type: 'msg', item: it })
  }
  return out
}

function ToolLine({ t }: { t: { kind?: string; name?: string; text: string } }) {
  return (
    <div className="tool-line">
      <span className="g">{KIND_GLYPH[t.kind ?? 'tool'] ?? '·'}</span>
      <span className="nm">{t.name}</span>
      {t.text && <span className="dt ellipsis">{t.text}</span>}
    </div>
  )
}

/** Ações seguidas viram uma linha só; clica para abrir. Skills e MCP ficam visíveis no resumo. */
function ToolGroup({ items }: { items: ChatItem[] }) {
  const [openG, setOpen] = useState(false)
  const notable = [...new Set(items.filter((t) => t.kind === 'skill' || t.kind === 'subagent').map((t) => `${KIND_GLYPH[t.kind!]} ${t.name}`))]
  const names = [...new Set(items.map((t) => t.name))].slice(0, 4).join(', ')
  return (
    <div className="tool-group">
      <div className="tool-sum click" onClick={() => setOpen(!openG)}>
        <span className={'chev' + (openG ? ' open' : '')}>
          <ChevronRight size={11} />
        </span>
        <span>
          {items.length} {items.length === 1 ? 'ação' : 'ações'}
        </span>
        <span className="dt ellipsis">{notable.length ? notable.join('  ') : names}</span>
      </div>
      <div className={'collapse' + (openG ? ' open' : '')}>
        <div>
          {items.map((t, i) => (
            <ToolLine key={i} t={t} />
          ))}
        </div>
      </div>
    </div>
  )
}

function LiveRun({ r }: { r: Run }) {
  const [waiting, setWaiting] = useState(false)
  const { toast } = useApp()

  useEffect(
    () =>
      on<{ ok: boolean; message: string }>('login', (res) => {
        setWaiting(false)
        if (res.ok) {
          toast('Conta conectada')
          retryRun(r.id)
        } else toast(res.message || 'Não foi possível entrar', true)
      }),
    [r.id, toast]
  )

  const tools = r.events.filter((e) => e.kind !== 'text' && e.kind !== 'error')
  return (
    <>
      <div className="msg user">{r.prompt}</div>
      {r.needsLogin ? (
        <div className="login-card">
          <div>
            <b>Conta do Claude Code desconectada</b>
            <div className="muted">{r.needsLogin === 'principal' ? 'A conta principal' : `A conta “${r.needsLogin}”`} precisa entrar de novo. O navegador abre, você confirma e a mensagem é enviada sozinha.</div>
          </div>
          <button
            className="btn primary sm"
            disabled={waiting}
            onClick={() => {
              setWaiting(true)
              void call('claude:login', { profile: r.needsLogin })
            }}
          >
            {waiting ? 'esperando o navegador…' : 'Entrar'}
          </button>
        </div>
      ) : (
        <>
          {tools.length > 0 && (
            <div className="tool-group live">
              {tools.slice(-6).map((e, i) => (
                <ToolLine key={i} t={{ kind: e.kind, name: e.name, text: e.detail ?? '' }} />
              ))}
            </div>
          )}
          {r.text && (
            <div className="msg">
              <Md text={r.text.replace(/<!--\s*pilothouse[^>]*-->/g, '').replace(/^[ \t]*(pilothouse\s*:\s*)?tarefa\s*=\s*"[^"<>]{1,120}"[ \t]*$/gim, '').trim()} />
            </div>
          )}
          {!r.done && <div className="working">trabalhando…</div>}
          {r.error && <div className="chat-err">{r.error}</div>}
        </>
      )}
    </>
  )
}
