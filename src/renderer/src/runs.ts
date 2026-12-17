// Execuções do agente disparadas pelo app (nova conversa ou continuação), compartilhadas entre
// a caixa de texto e o chat. O backend manda os pedaços pelo evento "stream".
import { useEffect, useState } from 'react'
import { call, on } from './api'
import { uid } from './util'
import type { StreamChunk, AgentEvent } from '@shared/types'

export interface Run {
  id: string
  prompt: string
  cwd: string
  resume?: string
  mode?: string
  profile?: string
  /** sessão do Claude Code (chega no init; numa continuação já é conhecida) */
  sessionId?: string
  /** quantas mensagens do arquivo já existiam quando a execução começou */
  base: number
  text: string
  events: AgentEvent[]
  error?: string
  needsLogin?: string
  done: boolean
}

const runs = new Map<string, Run>()
const subs = new Set<() => void>()
const notify = () => subs.forEach((f) => f())

let wired = false
function wire() {
  if (wired) return
  wired = true
  on<StreamChunk>('stream', (c) => {
    const r = runs.get(c.streamId)
    if (!r) return
    const n: Run = { ...r }
    if (c.delta) n.text += c.delta
    if (c.event) n.events = [...n.events, c.event]
    if (c.sessionId) n.sessionId = c.sessionId
    if (c.needsLogin) n.needsLogin = c.needsLogin
    if (c.error) n.error = c.error
    if (c.done) n.done = true
    runs.set(n.id, n)
    notify()
  })
}

export function startRun(p: { prompt: string; cwd: string; resume?: string; mode?: string; profile?: string; base?: number }): Run {
  wire()
  const r: Run = { id: uid(), prompt: p.prompt, cwd: p.cwd, resume: p.resume, mode: p.mode, profile: p.profile, sessionId: p.resume, base: p.base ?? 0, text: '', events: [], done: false }
  runs.set(r.id, r)
  notify()
  void call('agent:run', { streamId: r.id, prompt: r.prompt, cwd: r.cwd, resume: r.resume ?? '', mode: r.mode ?? '', profile: r.profile ?? '' }).catch((e) => {
    runs.set(r.id, { ...r, error: String(e), done: true })
    notify()
  })
  return r
}

/** Tenta de novo a mesma execução (depois de entrar na conta, p.ex.). */
export function retryRun(id: string): Run | null {
  const r = runs.get(id)
  if (!r) return null
  runs.delete(id)
  return startRun({ prompt: r.prompt, cwd: r.cwd, resume: r.resume, mode: r.mode, profile: r.profile, base: r.base })
}

export function stopRun(id: string) {
  void call('agent:stop', { streamId: id })
  const r = runs.get(id)
  if (r) runs.set(id, { ...r, done: true })
  notify()
}

export function dropRun(id: string) {
  if (runs.delete(id)) notify()
}

export function getRun(id: string) {
  return runs.get(id)
}

/** Lista reativa das execuções. */
export function useRuns(): Run[] {
  wire()
  const [, set] = useState(0)
  useEffect(() => {
    const f = () => set((n) => n + 1)
    subs.add(f)
    return () => {
      subs.delete(f)
    }
  }, [])
  return [...runs.values()]
}
