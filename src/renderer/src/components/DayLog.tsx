// O que foi feito num dia: cada tarefa com início, fim, tempo ativo e se terminou. Sai dos trechos das
// sessões (timeline.rs); sessão sem tarefa declarada entra pelo próprio título. Copiar gera o texto do dia.
import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Copy } from 'lucide-react'
import { useApp } from '../store'
import { segsOf, taskKey, isGeneral, markDone, dur, hhmm } from '../util'
import type { AgentSession } from '@shared/types'
import { t, locale } from '../i18n'

interface Row {
  id: string
  key: string
  label: string
  repo: string
  start: string
  end: string
  min: number
  done: boolean
  sessions: AgentSession[]
}

const DAY = 86400_000

export function DayLog() {
  const { snap, setOpenSession, toast } = useApp()
  const [offset, setOffset] = useState(0) // 0 = hoje, -1 = ontem…
  const from = new Date()
  from.setHours(0, 0, 0, 0)
  const start = from.getTime() + offset * DAY
  const end = start + DAY

  const rows = useMemo(() => {
    const m = new Map<string, Row>()
    for (const s of snap.sessions)
      for (const k of segsOf(s)) {
        if (Date.parse(k.start) >= end || Date.parse(k.end) < start) continue
        const key = taskKey(k)
        const repo = isGeneral(s) ? t('geral') : s.repoName!
        const geral = k.task?.id === 'geral'
        const id = repo + '|' + (key || (geral ? 'geral' : 's:' + s.id))
        let r = m.get(id)
        if (!r) m.set(id, (r = { id, key, label: key ? k.task!.label : geral ? t('geral') : s.title, repo, start: k.start, end: k.end, min: 0, done: false, sessions: [] }))
        r.min += k.activeMin
        if (!r.sessions.includes(s)) r.sessions.push(s)
        if (k.start < r.start) r.start = k.start
        if (k.end >= r.end) {
          r.end = k.end
          r.done = !!k.done
        }
      }
    return [...m.values()].sort((a, b) => a.start.localeCompare(b.start))
  }, [snap.sessions, start, end])

  const total = rows.reduce((n, r) => n + r.min, 0)
  const date = new Date(start).toLocaleDateString(locale(), { weekday: 'long', day: '2-digit', month: 'short' })
  const copy = () => {
    const lines = rows.map((r) => `- [${r.done ? 'x' : ' '}] ${r.label} · ${r.repo} · ${hhmm(r.start)}–${hhmm(r.end)} · ${dur(r.min)}`)
    void navigator.clipboard.writeText([`${date} — ${t('{d} ativas', { d: dur(total) })}`, ...lines].join('\n')).then(() => toast(t('Dia copiado')))
  }

  return (
    <section className="daylog">
      <div className="daylog-head">
        <button className="btn sm ghost icon" onClick={() => setOffset(offset - 1)} title={t('Dia anterior')}>
          <ChevronLeft size={13} />
        </button>
        <b>{offset === 0 ? t('Hoje') : date}</b>
        <button className="btn sm ghost icon" disabled={offset === 0} onClick={() => setOffset(offset + 1)} title={t('Próximo dia')}>
          <ChevronRight size={13} />
        </button>
        <span className="muted">
          {rows.length ? `${rows.filter((r) => r.done).length}/${rows.length} ${t('concluídas')} · ${t('{d} ativas', { d: dur(total) })}` : t('nada registrado')}
        </span>
        <span className="grow" />
        {rows.length > 0 && (
          <button className="btn sm ghost" onClick={copy} title={t('Copiar o dia como lista')}>
            <Copy size={12} /> {t('copiar')}
          </button>
        )}
      </div>
      {rows.map((r) => (
        <div key={r.id} className={'day-row' + (r.done ? ' done' : '')}>
          <span
            className={'tk-mark' + (r.key ? ' click' : '')}
            onClick={() => r.key && void markDone(r, !r.done).catch((e) => toast(String(e), true))}
            title={r.key ? (r.done ? t('Concluída — clique para reabrir') : t('Marcar como concluída')) : t('Sessão sem tarefa declarada')}
          >
            {r.done ? '✓' : '○'}
          </span>
          <span className="ellipsis grow click" onClick={() => setOpenSession(r.sessions[0].id)} title={r.label}>
            {r.label}
          </span>
          <span className="muted ellipsis day-repo">{r.repo}</span>
          <span className="muted mono">
            {hhmm(r.start)}–{hhmm(r.end)}
          </span>
          <span className="mono day-min">{dur(r.min)}</span>
        </div>
      ))}
    </section>
  )
}
