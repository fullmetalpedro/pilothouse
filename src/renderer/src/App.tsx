import { useEffect, useRef, useState } from 'react'
import { Bot, ListTodo, Brain, BookMarked, Repeat, AudioLines, PlugZap, Settings2, Pin, PinOff, Minus, Square, X, Copy, GitBranch, Search } from 'lucide-react'
import { AppProvider, useApp, type Page } from './store'
import { win } from './api'
import { Composer } from './components/Composer'
import { AgentsPage } from './pages/Agents'
import { TasksPage } from './pages/Tasks'
import { MemoryPage } from './pages/Memory'
import { LibraryPage } from './pages/Library'
import { RoutinesPage } from './pages/Routines'
import { ConnectionsPage } from './pages/Connections'
import { TranscriptsPage } from './pages/Transcripts'
import { SettingsPage } from './pages/Settings'
import { SessionDrawer } from './pages/SessionDrawer'

const NAV: { id: Page; label: string; icon: any; key: string }[] = [
  { id: 'agents', label: 'Agentes', icon: Bot, key: '1' },
  { id: 'tasks', label: 'Tarefas', icon: ListTodo, key: '2' },
  { id: 'memory', label: 'Memória', icon: Brain, key: '3' },
  { id: 'library', label: 'Skills & Regras', icon: BookMarked, key: '4' },
  { id: 'routines', label: 'Rotinas', icon: Repeat, key: '5' },
  { id: 'transcripts', label: 'Transcrições', icon: AudioLines, key: '6' },
  { id: 'connections', label: 'Conexões', icon: PlugZap, key: '7' },
  { id: 'settings', label: 'Configurações', icon: Settings2, key: '8' }
]

export function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  )
}

function Shell() {
  const { settings, setSettings, page, go, snap, repoFilter, setRepoFilter, openSession, setOpenSession, focusComposer } = useApp()
  const pinned = settings?.sidebarPinned ?? true
  const [topShow, setTopShow] = useState(false)
  const [peek, setPeek] = useState(false)
  const [maxed, setMaxed] = useState(false)
  const hideT = useRef(0)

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
        <button className="btn sm ghost" onClick={focusComposer} title="Composer (Ctrl+K)">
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

      <aside className={'sidebar' + (peek ? ' peek' : '')} onMouseLeave={() => !pinned && setPeek(false)}>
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
        <nav className="nav">
          {NAV.map((n) => (
            <div key={n.id} className={'nav-item' + (page === n.id ? ' active' : '')} onClick={() => go(n.id)} title={`Ctrl+${n.key}`}>
              <n.icon size={15} strokeWidth={1.8} />
              {n.label}
              {n.id === 'agents' && (asking ? <span className="count hot">{asking}</span> : live ? <span className="count">{live} ●</span> : null)}
            </div>
          ))}
        </nav>
        <div className="side-section">
          <GitBranch size={11} /> Repos <span className="grow" />
          <span>{snap.repos.length}</span>
        </div>
        <div className="side-scroll">
          {snap.repos.map((r) => (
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
              {r.sessions > 0 && <span className="muted" style={{ fontSize: 10.5 }}>{r.sessions}</span>}
            </div>
          ))}
        </div>
        <div className="side-foot muted">
          <span className={'dot ' + (live ? 'live' : '')} />
          <span className="grow ellipsis">{snap.generatedAt ? `atualizado ${new Date(snap.generatedAt).toLocaleTimeString('pt-BR')}` : 'lendo sessões…'}</span>
        </div>
      </aside>

      <div className="frame">
        <main className="content">
          {page === 'agents' && <AgentsPage />}
          {page === 'tasks' && <TasksPage />}
          {page === 'memory' && <MemoryPage />}
          {page === 'library' && <LibraryPage />}
          {page === 'routines' && <RoutinesPage />}
          {page === 'transcripts' && <TranscriptsPage />}
          {page === 'connections' && <ConnectionsPage />}
          {page === 'settings' && <SettingsPage />}
          <Composer />
          {openSession && <SessionDrawer id={openSession} onClose={() => setOpenSession(null)} />}
        </main>
      </div>
    </div>
  )
}
