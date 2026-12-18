import type { AgentSession, SessionTask } from '@shared/types'
import { call } from './api'
import { t, locale } from './i18n'
export function ago(iso: string | null | undefined): string {
  if (!iso) return '—'
  const s = (Date.now() - Date.parse(iso)) / 1000
  if (!Number.isFinite(s)) return '—'
  if (s < 45) return t('agora')
  if (s < 3600) return t('{n} min', { n: Math.round(s / 60) })
  if (s < 86400) return t('{n} h', { n: Math.round(s / 3600) })
  if (s < 86400 * 7) return t('{n} d', { n: Math.round(s / 86400) })
  return new Date(iso).toLocaleDateString(locale(), { day: '2-digit', month: 'short' })
}

export function hhmm(iso: string) {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : ''
}

export function fmtTokens(n: number) {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M'
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'k'
  return String(n)
}

export function top(map: Record<string, number>, n = 5): [string, number][] {
  return Object.entries(map ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
}

export function short(path: string) {
  return path.replace(/^(?:[A-Z]:\\Users\\[^\\]+|\/Users\/[^/]+)/i, '~')
}

export const KIND_COLOR: Record<string, string> = {
  prompt: 'var(--k-prompt)',
  tool: 'var(--k-tool)',
  skill: 'var(--k-skill)',
  subagent: 'var(--k-subagent)',
  mcp: 'var(--k-mcp)',
  rule: 'var(--k-rule)',
  hook: 'var(--k-hook)',
  memory: 'var(--k-memory)',
  error: 'var(--k-error)',
  text: 'var(--k-text)'
}

/** Rótulos em português (chaves de tradução): na tela, use kindLabel(kind). */
export const KIND_LABEL: Record<string, string> = {
  prompt: 'prompt',
  tool: 'ferramenta',
  skill: 'skill',
  subagent: 'subagente',
  mcp: 'MCP',
  rule: 'regra',
  hook: 'hook',
  memory: 'memória',
  error: 'erro',
  text: 'resultado'
}

export const kindLabel = (kind: string) => (KIND_LABEL[kind] ? t(KIND_LABEL[kind]) : kind)

export const AGENT_LABEL: Record<string, string> = { 'claude-code': 'Claude', codex: 'Codex', gemini: 'Gemini', pilothouse: 'Pilothouse' }

export function uid() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

/** Sessão "geral": sem repositório (ou aberta sem pasta) ou que só trabalhou em tarefa "geral". */
export const isGeneral = (s: AgentSession) => !s.repoName || s.repoName === 'scratch' || (s.tasks.length ? s.tasks.every((k) => k.task?.id === 'geral') : s.task?.id === 'geral')

export interface TaskGroup {
  key: string
  label: string
  url?: string
  sessions: AgentSession[]
  /** o trecho mais recente da tarefa está concluído */
  done: boolean
  start: string
  end: string
  activeMin: number
}

/** Trechos da sessão (sessões antigas, sem trechos, viram um só). */
export const segsOf = (s: AgentSession): SessionTask[] =>
  s.tasks.length ? s.tasks : [{ task: s.task, start: s.startedAt, end: s.lastActivity, activeMin: 0, done: null, manual: false, checks: null }]

export const taskKey = (k: SessionTask) => (k.task && k.task.id !== 'geral' ? k.task.id : '')

/** Agrupa por tarefa, da mais recente para a mais antiga; sem tarefa fica por último.
 *  Uma sessão que passou por várias tarefas entra em cada uma delas. */
export function byTask(list: AgentSession[], keep?: (k: SessionTask) => boolean): TaskGroup[] {
  const m = new Map<string, TaskGroup>()
  for (const s of list)
    for (const k of segsOf(s)) {
      // pergunta solta ("geral") no meio de uma sessão de repo não vira grupo
      if ((keep && !keep(k)) || (k.task?.id === 'geral' && segsOf(s).some((x) => x.task?.id !== 'geral'))) continue
      const key = taskKey(k)
      let g = m.get(key)
      if (!g) m.set(key, (g = { key, label: key ? k.task!.label : t('sem tarefa'), url: k.task?.url, sessions: [], done: false, start: k.start, end: '', activeMin: 0 }))
      if (!g.sessions.includes(s)) g.sessions.push(s)
      g.activeMin += k.activeMin
      if (k.start < g.start) g.start = k.start
      if (k.end >= g.end) {
        g.end = k.end
        g.done = !!k.done
        if (key) g.label = k.task!.label
      }
    }
  return [...m.values()].sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : b.end.localeCompare(a.end)))
}

/** Estado de uma sessão (numa tarefa, se dada): esperando você, ao vivo, concluída, parada sem concluir
 *  ou '' quando não há tarefa para concluir (pergunta solta, sessão sem declaração). */
export function sessionState(s: AgentSession, key?: string): 'ask' | 'live' | 'done' | 'stale' | '' {
  if (s.attention === 'asking') return 'ask'
  if (s.status === 'live') return 'live'
  const last = segsOf(s).filter((k) => key === undefined || taskKey(k) === key).pop()
  return !last || !taskKey(last) ? '' : last.done ? 'done' : 'stale'
}

/** Marca ou desmarca a conclusão de uma tarefa em todas as sessões dela. */
export const markDone = (g: { key: string; sessions: AgentSession[] }, done: boolean) => Promise.all(g.sessions.map((s) => call('session:done', { id: s.id, taskId: g.key, done })))

/** "1 h 25" / "40 min" */
export function dur(min: number) {
  return min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ' ' + String(min % 60).padStart(2, '0') : ''}` : t('{n} min', { n: min })
}
