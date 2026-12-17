import { useMemo, useState } from 'react'
import { useApp } from '../store'
import { ago, isGeneral, byTask } from '../util'
import { KIND_GLYPH } from '../theme'
import { t } from '../i18n'
import type { AgentSession } from '@shared/types'

type Range = 'live' | '24h' | '7d'
const RANGES: { id: Range; label: string }[] = [
  { id: 'live', label: 'ativos' },
  { id: '24h', label: '24h' },
  { id: '7d', label: '7 dias' }
]

export function AgentsPage() {
  const { snap, repoFilter, setRepoFilter, setOpenSession, lastAct } = useApp()
  const [range, setRange] = useState<Range>(() => (localStorage.getItem('ph.range') as Range) || '24h')
  const now = Date.now()

  const sessions = useMemo(
    () =>
      snap.sessions.filter((s) => {
        if (repoFilter && s.repoName !== repoFilter) return false
        const age = now - Date.parse(s.lastActivity)
        if (range === 'live') return s.status !== 'done' || s.attention === 'asking'
        return age < (range === '24h' ? 1 : 7) * 86400_000
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snap, range, repoFilter]
  )

  const groups = useMemo(() => {
    const m = new Map<string, AgentSession[]>()
    for (const s of sessions) {
      const k = isGeneral(s) ? 'geral' : s.repoName!
      m.set(k, [...(m.get(k) ?? []), s])
    }
    return [...m.entries()].sort((a, b) => {
      const la = a[1].some((s) => s.status === 'live') ? 1 : 0
      const lb = b[1].some((s) => s.status === 'live') ? 1 : 0
      return lb - la || (b[1][0]?.lastActivity ?? '').localeCompare(a[1][0]?.lastActivity ?? '')
    })
  }, [sessions])

  const live = snap.sessions.filter((s) => s.status === 'live').length
  const asking = snap.sessions.filter((s) => s.attention === 'asking').length
  let first = true

  return (
    <div className="page slim">
      <div className="slim-head">
        <h1>{repoFilter ?? t('Agentes')}</h1>
        {repoFilter && (
          <span className="link" onClick={() => setRepoFilter(null)}>
            {t('todos')}
          </span>
        )}
        <span className="grow" />
        <span className="slim-stat">
          <span className={live ? 'live' : ''}>{t('{n} ao vivo', { n: live })}</span>
          {asking > 0 && <span className="ask"> · {t('{n} esperando você', { n: asking })}</span>}
        </span>
        <span className="text-tabs">
          {RANGES.map((r) => (
            <span
              key={r.id}
              className={range === r.id ? 'on' : ''}
              onClick={() => {
                setRange(r.id)
                localStorage.setItem('ph.range', r.id)
              }}
            >
              {t(r.label)}
            </span>
          ))}
        </span>
      </div>

      <div data-tour="overview" className="slim-list">
        {groups.length === 0 && <div className="slim-empty">{t('Nada por aqui. Escreva abaixo o que o agente deve fazer.')}</div>}
        {groups.map(([repo, list]) => (
          <section key={repo} className="slim-group">
            <div className="slim-repo">{repo === 'geral' ? t('geral') : repo}</div>
            {(repo === 'geral' ? [{ key: '', label: '', sessions: list }] : byTask(list)).map((g) => (
              <div key={g.key || '_'}>
                {g.key && <div className="slim-task">{g.label}</div>}
                {g.sessions.map((s) => {
                  const tour = first
                  first = false
                  return <Row key={s.id} s={s} tour={tour} pulse={(lastAct[s.id] ?? 0) > now - 1500} onOpen={() => setOpenSession(s.id)} />
                })}
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}

function Row({ s, onOpen, pulse, tour }: { s: AgentSession; onOpen: () => void; pulse: boolean; tour: boolean }) {
  const skill = Object.keys(s.skills)[0]
  const state = s.attention === 'asking' ? 'ask' : s.status === 'live' ? 'live' : ''
  return (
    <div data-tour={tour ? 'agent-card' : undefined} className={'srow' + (pulse ? ' pulse' : '')} onClick={onOpen}>
      <span className={'dot ' + state} />
      <span className="t ellipsis">{s.title}</span>
      <span className="a ellipsis">{s.attention === 'asking' ? t('esperando você') : skill ? `${KIND_GLYPH.skill} ${skill.split(':').pop()}` : s.lastAction ?? ''}</span>
      <span className="w">{ago(s.lastActivity)}</span>
    </div>
  )
}
