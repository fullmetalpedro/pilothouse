import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bot, ListTodo, Brain, BookMarked, Repeat, AudioLines, PlugZap, Settings2, Pin, PinOff, Minus, Square, X, Copy, GitBranch, Search, ChevronDown, ChevronRight } from 'lucide-react'
import { AppProvider, useApp, type Page } from './store'
import { win } from './api'
import { Composer } from './components/Composer'
import { ActPill, useActivations } from './components/Hud'
import { Tour } from './components/Tour'
import { AgentsPage } from './pages/Agents'
import { TasksPage } from './pages/Tasks'
import { MemoryPage } from './pages/Memory'
import { LibraryPage } from './pages/Library'
import { RoutinesPage } from './pages/Routines'
import { ConnectionsPage } from './pages/Connections'
import { TranscriptsPage } from './pages/Transcripts'
import { SettingsPage } from './pages/Settings'
import { SessionDrawer } from './pages/SessionDrawer'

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

/** Troca de página com fade: a atual some rápido, a nova entra. */
function PageHost({ page }: { page: Page }) {
  const [shown, setShown] = useState(page)
  const [phase, setPhase] = useState<'in' | 'out'>('in')
  useEffect(() => {
    if (page === shown) return
    setPhase('out')
    const t = setTimeout(() => {
      setShown(page)
      setPhase('in')
    }, 110)
    return () => clearTimeout(t)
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
  const acts = useActivations()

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
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        void setSettings({ sidebarPinned: !pinned })
      } else if (e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        focusComposer()
      } else if (e.ctrlKey && /^[1-8]$/.test(e.key)) {
        e.preventDefault()
        go(NAV[Number(e.key) - 1].id)
      } else if (e.key === 'F11') {
        e.preventDefault()
        void win.toggleMaximize()
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [pinned, setSettings, go, focusComposer])

  const live = snap.sessions.filter((s) => s.status === 'live').length
  const asking = snap.sessions.filter((s) => s.attention === 'asking').length
  const current = NAV.find((n) => n.id === page)!
  // repos: os ativos na última semana; o resto fica atrás de "mostrar todos"
  const weekAgo = Date.now() - 7 * 86400_000
  const activeRepos = snap.repos.filter((r) => r.liveSessions > 0 || (r.lastActivity && Date.parse(r.lastActivity) > weekAgo) || r.name === repoFilter)
  const repos = allRepos ? snap.repos : activeRepos

  let group = ''
  const nav: ReactNode[] = []
  for (const n of NAV) {
    if (n.group !== group) {
      group = n.group
      if (group !== 'trabalho') nav.push(<div key={'g' + group} className="nav-label">{group}</div>)
    }
    nav.push(
      <div key={n.id} data-tour={'nav-' + n.id} className={'nav-item' + (page === n.id ? ' active' : '')} onClick={() => go(n.id)} title={`Ctrl+${n.key}`}>
        <n.icon size={15} strokeWidth={1.7} />
        {n.label}
        {n.id === 'agents' && (asking ? <span className="count hot">{asking} ●</span> : live ? <span className="count">{live}</span> : null)}
      </div>
    )
  }

  return (
    <div className={'shell' + (pinned ? '' : ' unpinned')}>
      <div className="hot-top" onMouseEnter={() => setTopShow(true)} />
      {!pinned && <div className="hot-left" onMouseEnter={() => setPeek(true)} />}

      <div className={'topbar' + (topShow ? ' show' : '')} onMouseEnter={() => clearTimeout(hideT.current)}>
        <current.icon size={14} />
        <span>{current.label}</span>
        {repoFilter && (
          <span className="chip click" onClick={() => setRepoFilter(null)} title="Limpar filtro de repo">
            <GitBranch size={11} /> {repoFilter} ×
          </span>
        )}
        <div className="drag" data-tauri-drag-region onDoubleClick={() => void win.toggleMaximize()}>
          <span data-tauri-drag-region>
            pilothouse · {live} ao vivo{asking ? ` · ${asking} aguardando você` : ''}
          </span>
        </div>
        <button className="btn sm ghost" onClick={focusComposer} title="Barra de digitação (Ctrl+K)">
          <Search size={12} /> <span className="kbd">Ctrl K</span>
        </button>
        <button className="btn sm ghost icon" onClick={() => void setSettings({ sidebarPinned: !pinned })} title={pinned ? 'Esconder barra lateral (Ctrl+B)' : 'Fixar barra lateral (Ctrl+B)'}>
          {pinned ? <PinOff size={13} /> : <Pin size={13} />}
        </button>
        <div className="winbtns">
          <button className="winbtn" onClick={() => void win.minimize()} title="Minimizar">
            <Minus size={14} />
          </button>
          <button className="winbtn" onClick={() => void win.toggleMaximize().then(() => win.isMaximized().then(setMaxed))} title={maxed ? 'Restaurar' : 'Maximizar'}>
            {maxed ? <Copy size={12} /> : <Square size={11} />}
          </button>
          <button className="winbtn close" onClick={() => void win.close()} title="Fechar">
            <X size={15} />
          </button>
        </div>
      </div>

      <aside className={'sidebar' + (peek || (tour && !pinned) ? ' peek' : '')} onMouseLeave={() => !pinned && setPeek(false)}>
        <div className="brand" data-tauri-drag-region onDoubleClick={() => void win.toggleMaximize()}>
          <span className="brand-mark" data-tauri-drag-region>
            <i />
          </span>
          <b data-tauri-drag-region>pilothouse</b>
          <span className="grow" data-tauri-drag-region />
          <button className="btn sm ghost icon" onClick={() => void setSettings({ sidebarPinned: !pinned })} title={pinned ? 'Esconder (Ctrl+B) — reaparece com o mouse na borda' : 'Fixar (Ctrl+B)'}>
            {pinned ? <PinOff size={12} /> : <Pin size={12} />}
          </button>
        </div>
        <nav className="nav">{nav}</nav>
        <div className="side-section click" onClick={() => setAllRepos(!allRepos)} title={allRepos ? 'Mostrar só os ativos na semana' : 'Mostrar todos os repos'}>
          <GitBranch size={11} /> repos <span className="grow" />
          <span>{allRepos ? snap.repos.length : `${activeRepos.length}/${snap.repos.length}`}</span>
          {allRepos ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        </div>
        <div className="side-scroll">
          {repos.map((r) => (
            <div
              key={r.path}
              className={'repo-item' + (repoFilter === r.name ? ' active' : '')}
              onClick={() => {
                setRepoFilter(repoFilter === r.name ? null : r.name)
                go('agents')
              }}
              title={r.path}
            >
              <span className={'dot ' + (r.liveSessions ? 'live' : '')} />
              <div className="grow">
                <div className="ellipsis">{r.name}</div>
                <div className="sub ellipsis">
                  {r.branch ?? '—'}
                  {r.task ? ` · ${r.task.label}` : ''}
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="side-foot muted">
          <span className={'dot ' + (live ? 'live' : '')} />
          <span className="grow ellipsis">{snap.generatedAt ? `${live} ao vivo · ${new Date(snap.generatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'lendo sessões…'}</span>
        </div>
      </aside>

      <div className="frame">
        <main className="content">
          <PageHost page={page} />
          <div className="acts" data-tour="acts">
            {tour && acts.length === 0 && <ActPill demo a={{ key: 'demo', sessionId: '', session: '', repo: 'pilothouse', agent: 'claude-code', kind: 'skill', name: 'code-review', ts: '' }} />}
            {acts.map((a) => (
              <ActPill key={a.key} a={a} />
            ))}
          </div>
          <Composer />
          {openSession && <SessionDrawer id={openSession} onClose={() => setOpenSession(null)} />}
        </main>
      </div>
      <Tour />
    </div>
  )
}
