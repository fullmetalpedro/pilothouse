import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { call, on } from './api'
import type { Snapshot, Settings, Activation } from '@shared/types'
import { applyTheme } from './theme'
import { setLang } from './i18n'

export type Page = 'agents' | 'tasks' | 'memory' | 'library' | 'routines' | 'connections' | 'transcripts' | 'settings'

interface Ctx {
  snap: Snapshot
  settings: Settings | null
  setSettings: (patch: Partial<Settings>) => Promise<void>
  page: Page
  go: (p: Page) => void
  repoFilter: string | null
  setRepoFilter: (r: string | null) => void
  openSession: string | null
  setOpenSession: (id: string | null) => void
  toast: (msg: string, err?: boolean) => void
  composerFocusTick: number
  focusComposer: () => void
  composerPreset: { text: string; mode?: string; repo?: string } | null
  presetComposer: (p: { text: string; mode?: string; repo?: string }) => void
  /** sessão → instante da última ativação (para o pulso no card) */
  lastAct: Record<string, number>
  /** tour aberto: 'main' (geral) ou o id de uma página */
  tour: string | null
  setTour: (v: string | null) => void
}

const C = createContext<Ctx>(null as any)
export const useApp = () => useContext(C)

const EMPTY: Snapshot = { sessions: [], repos: [], generatedAt: '' }

export function AppProvider({ children }: { children: ReactNode }) {
  const [snap, setSnap] = useState<Snapshot>(EMPTY)
  const [settings, setS] = useState<Settings | null>(null)
  const [page, setPage] = useState<Page>(() => (localStorage.getItem('ph.page') as Page) || 'agents')
  const [repoFilter, setRepoFilter] = useState<string | null>(null)
  const [openSession, setOpenSession] = useState<string | null>(null)
  const [toastMsg, setToast] = useState<{ msg: string; err?: boolean } | null>(null)
  const [composerFocusTick, setTick] = useState(0)
  const [composerPreset, setPreset] = useState<Ctx['composerPreset']>(null)
  const tRef = useRef<number>(0)
  const [lastAct, setLastAct] = useState<Record<string, number>>({})
  const [tour, setTour] = useState<string | null>(null)

  useEffect(() => {
    call<Snapshot>('snapshot:get').then((s) => s.generatedAt && setSnap(s))
    call<Settings>('settings:get').then(async (s) => {
      setS(s)
      applyTheme(s.theme ?? 'dark')
      setLang(s.language ?? 'auto')
      if (!s.tourDone) setTimeout(() => setTour('main'), 900)
      // detecta a org do Azure DevOps sozinho (MCP do Claude Code) na primeira vez
      if (!s.ado.org) {
        const ado = await call<Settings['ado']>('ado:detect').catch(() => null)
        if (ado?.org) setS({ ...s, ado })
      }
    })
    const offs = [
      on<Snapshot>('snapshot', setSnap),
      on('composer:focus', () => setTick((t) => t + 1)),
      on<Activation[]>('activation', (acts) => setLastAct((m) => ({ ...m, ...Object.fromEntries(acts.map((a) => [a.sessionId, Date.now()])) })))
    ]
    return () => offs.forEach((f) => f())
  }, [])

  const toast = useCallback((msg: string, err?: boolean) => {
    setToast({ msg, err })
    clearTimeout(tRef.current)
    tRef.current = window.setTimeout(() => setToast(null), err ? 6000 : 2800)
  }, [])

  useEffect(() => {
    // avisos vindos de fora do React (ex.: caminho clicado no chat que não existe)
    const f = (e: Event) => {
      const d = (e as CustomEvent<{ msg: string; err?: boolean }>).detail
      toast(d.msg, d.err)
    }
    window.addEventListener('ph:toast', f)
    return () => window.removeEventListener('ph:toast', f)
  }, [toast])

  const setSettings = useCallback(async (patch: Partial<Settings>) => {
    try {
      const s = await call<Settings>('settings:set', { patch })
      setS(s)
      if (patch.theme) applyTheme(s.theme)
      if (patch.language) setLang(s.language)
    } catch (e) {
      toast(String(e), true)
    }
  }, [toast])

  const go = useCallback((p: Page) => {
    setOpenSession(null)
    setPage(p)
    localStorage.setItem('ph.page', p)
  }, [])

  const value = useMemo<Ctx>(
    () => ({
      snap,
      settings,
      setSettings,
      page,
      go,
      repoFilter,
      setRepoFilter,
      openSession,
      setOpenSession,
      toast,
      composerFocusTick,
      focusComposer: () => {
        if (!openSession) go('agents')
        setTick((t) => t + 1)
      },
      composerPreset,
      presetComposer: (p) => {
        setPreset(p)
        setTick((t) => t + 1)
      },
      lastAct,
      tour,
      setTour
    }),
    [snap, settings, setSettings, page, go, repoFilter, openSession, toast, composerFocusTick, composerPreset, lastAct, tour]
  )

  return (
    <C.Provider value={value}>
      {children}
      {toastMsg && <div className={'toast' + (toastMsg.err ? ' err' : '')}>{toastMsg.msg}</div>}
    </C.Provider>
  )
}

/** Carrega dados via call() e recarrega quando algum evento chega. */
export function useLoad<T>(cmd: string, args?: Record<string, unknown>, events: string[] = [], deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const reload = useCallback(() => {
    setLoading(true)
    return call<T>(cmd, args)
      .then((d) => {
        setData(d)
        setError(null)
        return d
      })
      .catch((e) => {
        setError(String(e))
        return null
      })
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cmd, JSON.stringify(args ?? null)])
  useEffect(() => {
    void reload()
    const offs = events.map((e) => on(e, () => void reload()))
    return () => offs.forEach((f) => f())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, ...deps])
  return { data, setData, error, loading, reload }
}
