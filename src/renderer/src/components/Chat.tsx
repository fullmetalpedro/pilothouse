import { useEffect, useMemo, useRef, useState } from 'react'
import { X, FolderOpen, TerminalSquare, ListPlus, ChevronRight, PanelRight } from 'lucide-react'
import { call, on, open } from '../api'
import { useApp } from '../store'
import { Md } from './ui'
import { Composer } from './Composer'
import { useRuns, retryRun, dropRun, type Run } from '../runs'
import { AGENT_LABEL } from '../util'
import { KIND_GLYPH } from '../theme'
import type { AgentSession } from '@shared/types'
import { FilePanel, touchedFiles } from './FilePanel'
import { LinkCtx, Linkify, LinkCards } from './Links'
import { useLand } from '../fly'
import { Checklist } from './Checklist'
import { t, tn, useT } from '../i18n'

export interface ChatItem {
  role: 'user' | 'assistant' | 'tool'
  text: string
  kind?: string
  name?: string
  ts: string
  path?: string
  op?: 'read' | 'edit' | 'write'
  old?: string
  new?: string
}

/** Pede ao chat aberto para mostrar um arquivo no painel (links do agente, linhas de ação). */
export function showFile(path: string) {
  window.dispatchEvent(new CustomEvent('ph:file', { detail: path }))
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
  useT()
  const { snap, setOpenSession, toast, go } = useApp()
  const [panel, setPanel] = useState(() => localStorage.getItem('ph.files') !== '0')
  const [sel, setSel] = useState<string | null>(null)
  const pinned = useRef(false)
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

  // quem acabou de enviar quer ver a própria mensagem chegar: volta para o fim mesmo se tinha rolado para cima
  useEffect(() => {
    if (live) stick.current = true
  }, [live?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [shown.length, live?.id, live?.text, live?.events.length, id])

  const groups = useMemo(() => group(shown), [shown])
  const said = useMemo(() => [...shown.filter((x) => x.role === 'assistant').map((x) => x.text), ...(live?.text ? [live.text] : [])], [shown, live?.text])
  const files = useMemo(() => touchedFiles(items, s?.repo ?? s?.cwd), [items, s?.repo, s?.cwd])

  const togglePanel = (v: boolean) => {
    setPanel(v)
    localStorage.setItem('ph.files', v ? '1' : '0')
  }
  // acompanha: enquanto o agente trabalha, o painel mostra o último arquivo alterado
  const lastEdit = files.find((f) => f.op !== 'read')
  useEffect(() => {
    if (live && lastEdit && !pinned.current) setSel(lastEdit.path)
  }, [live, lastEdit?.path, lastEdit?.last]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    pinned.current = false
    setSel(null)
  }, [id])
  useEffect(() => {
    const f = (e: Event) => {
      togglePanel(true)
      pinned.current = true
      setSel((e as CustomEvent<string>).detail)
    }
    window.addEventListener('ph:file', f)
    return () => window.removeEventListener('ph:file', f)
  }, [])
  const selFile = sel && !files.some((f) => f.path === sel) ? [{ path: sel, name: sel.split(/[\\/]/).pop() ?? sel, dir: '', op: 'read' as const, edits: [], last: '' }, ...files] : files

  if (!s && !pendingRun) {
    return (
      <div className="chat">
        <div className="chat-empty muted">{t('Sessão não encontrada.')}</div>
      </div>
    )
  }

  const repo = s?.repoName ?? pendingRun?.cwd.split(/[\\/]/).pop()
  const title = s?.title ?? pendingRun?.prompt ?? ''

  return (
    <LinkCtx.Provider value={{ base: s?.repo ?? s?.cwd ?? pendingRun?.cwd, previews: true }}>
    <div className="chat">
      <div className="chat-main">
      <header className="chat-head">
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="chat-title ellipsis">{title}</div>
          <div className="chat-meta ellipsis">
            {[s ? AGENT_LABEL[s.agent] ?? s.agent : 'Claude', s?.profile, repo, s?.branch, s?.task?.label].filter(Boolean).join(' · ')}
          </div>
        </div>
        {s && (
          <>
            <button className="btn sm ghost icon" title={t('Abrir a pasta')} onClick={() => void open.path(s.repo ?? s.cwd)}>
              <FolderOpen size={13} />
            </button>
            <button className="btn sm ghost icon" title={t('Continuar no terminal')} onClick={() => void call('agent:terminal', { cwd: s.repo ?? s.cwd, withClaude: true, profile: s.profile ?? '' }).catch((e) => toast(String(e), true))}>
              <TerminalSquare size={13} />
            </button>
            <button
              className="btn sm ghost icon"
              title={t('Virar tarefa')}
              onClick={async () => {
                await call('tasks:save', { task: { title: s.title, status: s.status === 'done' ? 'done' : 'doing', repo: s.repoName, link: s.task, notes: s.lastPrompt ?? '', sessionIds: [s.id] } })
                toast(t('Tarefa criada a partir da sessão'))
                go('tasks')
              }}
            >
              <ListPlus size={13} />
            </button>
          </>
        )}
        {!panel && (
          <button className="btn sm ghost icon" title={t('Arquivos')} onClick={() => togglePanel(true)}>
            <PanelRight size={13} />
            {files.some((f) => f.op !== 'read') && <span className="dot-badge" />}
          </button>
        )}
        <button className="btn sm ghost icon" title={t('Fechar (Esc)')} onClick={() => setOpenSession(null)}>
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
                <Linkify text={g.item.text} />
                <LinkCards text={g.item.text} />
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
      {s ? <Composer session={s} base={items.length} top={<Checklist texts={said} sid={s.id} task={s.task && s.task.id !== 'geral' ? s.task.id : undefined} />} /> : <div className="composer-spacer" />}
      </div>
      {panel && (
        <FilePanel
          files={selFile}
          selected={sel}
          live={!!live}
          onSelect={(p) => {
            pinned.current = p != null
            setSel(p)
          }}
          onClose={() => togglePanel(false)}
        />
      )}
    </div>
    </LinkCtx.Provider>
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

const ABS = /^([a-zA-Z]:[\\/]|\/)/
function ToolLine({ t: it }: { t: { kind?: string; name?: string; text: string; path?: string } }) {
  const path = it.path ?? (ABS.test(it.text) ? it.text : undefined)
  return (
    <div className={'tool-line' + (path ? ' has-file' : '')} onClick={path ? () => showFile(path) : undefined} title={path}>
      <span className="g">{KIND_GLYPH[it.kind ?? 'tool'] ?? '·'}</span>
      <span className="nm">{it.name}</span>
      {it.text && <span className="dt ellipsis">{path ? path.split(/[\\/]/).slice(-2).join('/') : it.text}</span>}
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
          {tn(items.length, '{n} ação', '{n} ações')}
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
          toast(t('Conta conectada'))
          retryRun(r.id)
        } else toast(res.message || t('Não foi possível entrar'), true)
      }),
    [r.id, toast]
  )

  const tools = r.events.filter((e) => e.kind !== 'text' && e.kind !== 'error')
  return (
    <>
      <UserBubble text={r.prompt} />
      {r.needsLogin ? (
        <div className="login-card">
          <div>
            <b>{t('Conta do Claude Code desconectada')}</b>
            <div className="muted">
              {r.needsLogin === 'principal'
                ? t('A conta principal precisa entrar de novo. O navegador abre, você confirma e a mensagem é enviada sozinha.')
                : t('A conta “{nome}” precisa entrar de novo. O navegador abre, você confirma e a mensagem é enviada sozinha.', { nome: r.needsLogin })}
            </div>
          </div>
          <button
            className="btn primary sm"
            disabled={waiting}
            onClick={() => {
              setWaiting(true)
              void call('claude:login', { profile: r.needsLogin })
            }}
          >
            {waiting ? t('esperando o navegador…') : t('Entrar')}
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
              <Md text={r.text.replace(/<!--\s*pilothouse[^>]*-->/g, '').replace(/^[ \t]*(pilothouse\s*:\s*)?(tarefa|task|t[âa]che)\s*=\s*"[^"<>]{1,120}"[ \t]*$/gim, '').trim()} />
            </div>
          )}
          {!r.done && <div className="working">{t('trabalhando…')}</div>}
          {r.error && <div className="chat-err">{r.error}</div>}
        </>
      )}
    </>
  )
}

/** A mensagem que acabou de sair do composer: anima o caminho até aqui. */
function UserBubble({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLand(ref, text)
  return (
    <div ref={ref} className="msg user">
      <Linkify text={text} />
    </div>
  )
}
