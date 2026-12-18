import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bot, GitPullRequest, ListTodo, Brain, BookMarked, Repeat, AudioLines, PlugZap, Settings2, Pin, PinOff, Minus, Square, X, Copy, GitBranch, Search, ChevronRight, Plus } from 'lucide-react'
import { AppProvider, useApp, type Page } from './store'
import { win, call, on } from './api'
import { Composer } from './components/Composer'
import { isGeneral, byTask, sessionState, markDone, dur } from './util'
import type { AgentSession } from '@shared/types'
import { Tour } from './components/Tour'
import { AgentsPage } from './pages/Agents'
import { TasksPage } from './pages/Tasks'
import { MemoryPage } from './pages/Memory'
import { LibraryPage } from './pages/Library'
import { RoutinesPage } from './pages/Routines'
import { ConnectionsPage } from './pages/Connections'
import { TranscriptsPage } from './pages/Transcripts'
import { SettingsPage } from './pages/Settings'
import { ChatView } from './components/Chat'
import { NewSession } from './components/NewSession'
import { Notices } from './components/Hud'
import { MOD, isMod } from './os'
import { t, tn, locale } from './i18n'

// rótulos e grupos em português; t() na hora de mostrar
const NAV: { id: Page; label: string; icon: any; key: string; group: string }[] = [
  { id: 'agents', label: 'Agentes', icon: Bot, key: '1', group: 'trabalho' },
  { id: 'tasks', label: 'Tarefas', icon: ListTodo, key: '2', group: 'trabalho' },
  { id: 'library', label: 'Skills & Regras', icon: BookMarked, key: '3', group: 'contexto' },
  { id: 'memory', label: 'Memória', icon: Brain, key: '4', group: 'contexto' },
  { id: 'routines', label: 'Rotinas', icon: Repeat, key: '5', group: 'contexto' },
  { id: 'transcripts', label: 'Transcrições', icon: AudioLines, key: '6', group: 'contexto' },
  { id: 'connections', label: 'Conexões', icon: PlugZap, key: '7', group: 'sistema' },
  { id: 'settings', label: 'Configurações', icon: Settings2, key: '8', group: 'sistema' }
]

function renderPage(p: Page) {
  switch (p) {
    case 'agents':
      return <AgentsPage />
    case 'tasks':
      return <TasksPage />
    case 'memory':
      return <MemoryPage />
    case 'library':
      return <LibraryPage />
    case 'routines':
      return <RoutinesPage />
    case 'transcripts':
      return <TranscriptsPage />
    case 'connections':
      return <ConnectionsPage />
    case 'settings':
      return <SettingsPage />
  }
}

/** Nó recolhível da árvore (abre e fecha com animação). */
function TreeNode(p: { id: string; open: boolean; onToggle: () => void; label: string; sub?: string; live?: boolean; count?: number; active?: boolean; onLabel?: () => void; onAdd?: () => void; children: ReactNode }) {
  return (
    <div className="tree-node">
      <div className={'repo-item' + (p.active ? ' active' : '')} title={p.id.startsWith('__') ? undefined : p.id}>
        <span className={'chev click' + (p.open ? ' open' : '')} onClick={p.onToggle}>
          <ChevronRight size={11} />
        </span>
        <span className={'dot ' + (p.live ? 'live' : '')} />
        <div className="grow click" onClick={p.onLabel ?? p.onToggle} style={{ minWidth: 0 }}>
          <div className="ellipsis">{p.label}</div>
          {p.sub && <div className="sub ellipsis">{p.sub}</div>}
        </div>
        {p.count ? <span className="sub">{p.count}</span> : null}
        {p.onAdd && (
          <button className="tree-add" onClick={p.onAdd} title={t('Nova sessão em {repo}', { repo: p.label })}>
            <Plus size={12} />
          </button>
        )}
      </div>
      <div className={'collapse' + (p.open ? ' open' : '')}>
        <div className="tree-kids">{p.children}</div>
      </div>
    </div>
  )
}

function SessionLeaf({ s, onOpen, active, task }: { s: AgentSession; onOpen: () => void; active?: boolean; task?: string }) {
  return (
    <div className={'leaf click' + (active ? ' active' : '')} onClick={onOpen} title={s.title}>
      <span className={'dot ' + sessionState(s, task)} />
      <span className="ellipsis grow">{s.title}</span>
    </div>
  )
}

/** Troca de página com fade: a atual some rápido, a nova entra. */
function PageHost({ page }: { page: Page }) {
  const [shown, setShown] = useState(page)
  const [phase, setPhase] = useState<'in' | 'out'>('in')
  useEffect(() => {
    if (page === shown) return
    setPhase('out')
    const tm = setTimeout(() => {
      setShown(page)
      setPhase('in')
    }, 110)
    return () => clearTimeout(tm)
  }, [page]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div key={shown} className={'page-host ' + phase}>
      {renderPage(shown)}
    </div>
  )
}

export function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  )
}

function Shell() {
  const { settings, setSettings, page, go, snap, repoFilter, setRepoFilter, openSession, setOpenSession, focusComposer, tour } = useApp()
  const pinned = settings?.sidebarPinned ?? true
  const [topShow, setTopShow] = useState(false)
  const [peek, setPeek] = useState(false)
  const [maxed, setMaxed] = useState(false)
  const [allRepos, setAllRepos] = useState(false)
  const hideT = useRef(0)
  const { toast } = useApp()
  const [prsMine, setPrsMine] = useState(0)
  useEffect(() => on<number>('prs:mine', setPrsMine), [])

  // versão nova: avisa uma vez ao abrir (e a cada 6 h); instalar fica em Configurações → Sobre
  useEffect(() => {
    let told = ''
    const look = () =>
      call<{ version: string } | null>('update:check')
        .then((u) => {
          if (u && u.version !== told) {
            told = u.version
            toast(t('Pilothouse {v} disponível. Atualize em Configurações → Sobre.', { v: u.version }))
          }
        })
        .catch(() => {})
    const first = setTimeout(look, 8000)
    const every = setInterval(look, 6 * 3600 * 1000)
    return () => {
      clearTimeout(first)
      clearInterval(every)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Zen: cromo escondido, revelado por hover nas bordas
  useEffect(() => {
    const move = (e: MouseEvent) => {
      if (e.clientY <= 6) {
        clearTimeout(hideT.current)
        setTopShow(true)
      } else if (e.clientY > 60) {
        setTopShow(false)
      }
      if (!pinned) {
        if (e.clientX <= 6) setPeek(true)
        else if (e.clientX > 300) setPeek(false)
      }
    }
    const leave = () => {
      hideT.current = window.setTimeout(() => setTopShow(false), 700)
    }
    document.addEventListener('mousemove', move)
    document.documentElement.addEventListener('mouseleave', leave)
    return () => {
      document.removeEventListener('mousemove', move)
      document.documentElement.removeEventListener('mouseleave', leave)
    }
  }, [pinned])

  useEffect(() => {
    win.isMaximized().then(setMaxed).catch(() => {})
    const r = () => win.isMaximized().then(setMaxed).catch(() => {})
    window.addEventListener('resize', r)
    return () => window.removeEventListener('resize', r)
  }, [])

  // atalhos globais
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (isMod(e) && !e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        void setSettings({ sidebarPinned: !pinned })
      } else if (isMod(e) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        focusComposer()
      } else if (isMod(e) && /^[1-8]$/.test(e.key)) {
        e.preventDefault()
        go(NAV[Number(e.key) - 1].id)
      } else if (e.key === 'Escape' && openSession && !(document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement)) {
        setOpenSession(null)
      } else if (e.key === 'F11') {
        e.preventDefault()
        void win.toggleMaximize()
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [pinned, setSettings, go, focusComposer, openSession, setOpenSession])

  const live = snap.sessions.filter((s) => s.status === 'live').length
  const asking = snap.sessions.filter((s) => s.attention === 'asking').length
  const current = NAV.find((n) => n.id === page)!
  // repos: os ativos na última semana; o resto fica atrás de "mostrar todos"
  const weekAgo = Date.now() - 7 * 86400_000
  const activeRepos = snap.repos.filter((r) => r.liveSessions > 0 || (r.lastActivity && Date.parse(r.lastActivity) > weekAgo) || r.name === repoFilter)
  const otherRepos = snap.repos.filter((r) => !activeRepos.includes(r))
  const recent = snap.sessions.filter((x) => Date.parse(x.lastActivity) > weekAgo || x.status !== 'done')
  const general = recent.filter(isGeneral)
  const [openMap, setOpenMap] = useState<Record<string, boolean>>(() => JSON.parse(localStorage.getItem('ph.tree') ?? '{}'))
  const isOpen = (id: string, def: boolean) => openMap[id] ?? def
  const toggle = (id: string, def: boolean) => {
    const next = { ...openMap, [id]: !isOpen(id, def) }
    setOpenMap(next)
    localStorage.setItem('ph.tree', JSON.stringify(next))
  }
  const repoNodes = (list: typeof snap.repos) =>
    list.map((r) => {
      const ss = snap.sessions.filter((x) => x.repoName === r.name && !isGeneral(x))
      // só as tarefas da última semana (ou ainda em aberto com sessão viva)
      const tasks = byTask(ss.slice(0, 24), (k) => Date.parse(k.end) > weekAgo)
      const def = r.liveSessions > 0
      return (
        <TreeNode
          key={r.path}
          id={r.path}
          open={isOpen(r.path, def)}
          onToggle={() => toggle(r.path, def)}
          label={r.name}
          sub={r.branch ?? undefined}
          live={r.liveSessions > 0}
          count={ss.length || undefined}
          active={repoFilter === r.name}
          onAdd={() => setOpenSession('new:' + r.path)}
          onLabel={() => {
            setRepoFilter(repoFilter === r.name ? null : r.name)
            go('agents')
          }}
        >
          {tasks.length === 0 && <div className="leaf muted">{t('sem sessões')}</div>}
          {tasks.map((tk) => (
            <div key={tk.key || '_'} className="task-node">
              <div className={'task-label' + (tk.done ? ' done' : '')} title={tk.key ? `${tk.label} · ${dur(tk.activeMin)}` : undefined}>
                {tk.key ? (
                  <span
                    className="tk-mark click"
                    onClick={() => void markDone(tk, !tk.done).catch((e) => toast(String(e), true))}
                    title={tk.done ? t('Concluída — clique para reabrir') : t('Marcar como concluída')}
                  >
                    {tk.done ? '✓' : '○'}
                  </span>
                ) : null}
                <span className="ellipsis grow">{tk.label}</span>
              </div>
              {tk.sessions.slice(0, 4).map((x) => (
                <SessionLeaf key={x.id} s={x} task={tk.key} active={openSession === x.id} onOpen={() => setOpenSession(x.id)} />
              ))}
            </div>
          ))}
        </TreeNode>
      )
    })

  let group = ''
  const nav: ReactNode[] = []
  for (const n of NAV) {
    if (n.group !== group) {
      group = n.group
      if (group !== 'trabalho') nav.push(<div key={'g' + group} className="nav-label">{t(group)}</div>)
    }
    nav.push(
      <div key={n.id} data-tour={'nav-' + n.id} className={'nav-item' + (page === n.id ? ' active' : '')} onClick={() => go(n.id)} title={`${MOD}${n.key}`}>
        <n.icon size={15} strokeWidth={1.7} />
        {t(n.label)}
        {n.id === 'agents' && (asking ? <span className="count hot">{asking} ●</span> : live ? <span className="count">{live}</span> : null)}
      </div>
    )
    // PRs abre a janela própria do PR Watcher (não é uma página)
    if (n.id === 'tasks')
      nav.push(
        <div key="prs" className="nav-item" onClick={() => void call('prs:open').catch((e) => toast(String(e), true))}>
          <GitPullRequest size={15} strokeWidth={1.7} />
          {t('Pull requests')}
          {prsMine > 0 && <span className="count hot">{prsMine} ●</span>}
        </div>
      )
  }

  return (
    <div className={'shell' + (pinned ? '' : ' unpinned')}>
      <div className="hot-top" onMouseEnter={() => setTopShow(true)} />
      {!pinned && <div className="hot-left" onMouseEnter={() => setPeek(true)} />}

      <div className={'topbar' + (topShow ? ' show' : '')} onMouseEnter={() => clearTimeout(hideT.current)}>
        <current.icon size={14} />
        <span>{t(current.label)}</span>
        {repoFilter && (
          <span className="chip click" onClick={() => setRepoFilter(null)} title={t('Limpar filtro de repo')}>
            <GitBranch size={11} /> {repoFilter} ×
          </span>
        )}
        <div className="drag" data-tauri-drag-region onDoubleClick={() => void win.toggleMaximize()}>
          <span data-tauri-drag-region>
            pilothouse · {t('{n} ao vivo', { n: live })}
            {asking ? ' · ' + t('{n} aguardando você', { n: asking }) : ''}
          </span>
        </div>
        <button className="btn sm ghost" onClick={focusComposer} title={t('Barra de digitação ({atalho})', { atalho: MOD + 'K' })}>
          <Search size={12} /> <span className="kbd">{MOD}K</span>
        </button>
        <button className="btn sm ghost icon" onClick={() => void setSettings({ sidebarPinned: !pinned })} title={pinned ? t('Esconder barra lateral ({atalho})', { atalho: MOD + 'B' }) : t('Fixar barra lateral ({atalho})', { atalho: MOD + 'B' })}>
          {pinned ? <PinOff size={13} /> : <Pin size={13} />}
        </button>
        <div className="winbtns">
          <button className="winbtn" onClick={() => void win.minimize()} title={t('Minimizar')}>
            <Minus size={14} />
          </button>
          <button className="winbtn" onClick={() => void win.toggleMaximize().then(() => win.isMaximized().then(setMaxed))} title={maxed ? t('Restaurar') : t('Maximizar')}>
            {maxed ? <Copy size={12} /> : <Square size={11} />}
          </button>
          <button className="winbtn close" onClick={() => void win.close()} title={t('Fechar')}>
            <X size={15} />
          </button>
        </div>
      </div>

      <aside className={'sidebar' + (peek || (tour && !pinned) ? ' peek' : '')} onMouseLeave={() => !pinned && setPeek(false)}>
        <div className="brand" data-tauri-drag-region onDoubleClick={() => void win.toggleMaximize()}>
          <span className="brand-mark" data-tauri-drag-region>
            {'</>'}
          </span>
          <b data-tauri-drag-region>pilothouse</b>
          <span className="grow" data-tauri-drag-region />
          <button className="btn sm ghost icon" onClick={() => void setSettings({ sidebarPinned: !pinned })} title={pinned ? t('Esconder ({atalho}) — reaparece com o mouse na borda', { atalho: MOD + 'B' }) : t('Fixar ({atalho})', { atalho: MOD + 'B' })}>
            {pinned ? <PinOff size={12} /> : <Pin size={12} />}
          </button>
        </div>
        <nav className="nav">{nav}</nav>
        <div className="side-scroll" data-tour="side-tree">
          {general.length > 0 && (
            <TreeNode
              id="__geral"
              open={isOpen('__geral', false)}
              onToggle={() => toggle('__geral', false)}
              label={t('geral')}
              live={general.some((x) => x.status === 'live')}
              count={general.length}
            >
              {general.slice(0, 8).map((x) => (
                <SessionLeaf key={x.id} s={x} active={openSession === x.id} onOpen={() => setOpenSession(x.id)} />
              ))}
            </TreeNode>
          )}
          {repoNodes(activeRepos)}
          {otherRepos.length > 0 && (
            <>
              <div className="side-section click" onClick={() => setAllRepos(!allRepos)} title={allRepos ? t('Esconder os sem atividade na semana') : t('Mostrar todos os repositórios')}>
                <span className={'chev' + (allRepos ? ' open' : '')}>
                  <ChevronRight size={11} />
                </span>
                {allRepos ? t('menos') : tn(otherRepos.length, 'mais {n} repositório', 'mais {n} repositórios')}
              </div>
              <div className={'collapse' + (allRepos ? ' open' : '')}>
                <div>{repoNodes(otherRepos)}</div>
              </div>
            </>
          )}
        </div>
        <div className="side-foot muted">
          <span className={'dot ' + (live ? 'live' : '')} />
          <span className="grow ellipsis">{snap.generatedAt ? `${t('{n} ao vivo', { n: live })} · ${new Date(snap.generatedAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}` : t('lendo sessões…')}</span>
        </div>
      </aside>

      <div className="frame">
        <main className="content">
          {openSession?.startsWith('new:') ? (
            <NewSession key={openSession} repo={openSession.slice(4)} />
          ) : openSession ? (
            <ChatView id={openSession} />
          ) : (
            <>
              <PageHost page={page} />
              {page === 'agents' && <Composer />}
            </>
          )}
          <Notices />
        </main>
      </div>
      <Tour />
    </div>
  )
}
