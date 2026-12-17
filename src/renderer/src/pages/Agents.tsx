import { useMemo, useState } from 'react'
import { Clock, GitBranch, ExternalLink, Bell } from 'lucide-react'
import { useApp } from '../store'
import { open } from '../api'
import { Dot, Empty, PageHead, Tabs } from '../components/ui'
import { ago, hhmm, top, KIND_LABEL, AGENT_LABEL } from '../util'
import { KIND_GLYPH } from '../theme'
import type { AgentSession } from '@shared/types'

type Range = 'live' | '24h' | '7d' | 'all'
const ACT = new Set(['skill', 'rule', 'mcp', 'subagent', 'hook', 'memory', 'error', 'prompt'])

export function AgentsPage() {
  const { snap, repoFilter, setRepoFilter, setOpenSession, lastAct } = useApp()
  const [range, setRange] = useState<Range>(() => (localStorage.getItem('ph.range') as Range) || '24h')
  const [agent, setAgent] = useState<string>('all')
  const [q, setQ] = useState('')
  const [hideScratch, setHideScratch] = useState(() => localStorage.getItem('ph.hideScratch') !== '0')

  const now = Date.now()
  const inRange = (s: AgentSession) => {
    const age = now - Date.parse(s.lastActivity)
    if (range === 'live') return s.status !== 'done' || s.attention === 'asking'
    if (range === '24h') return age < 86400_000
    if (range === '7d') return age < 7 * 86400_000
    return true
  }

  const sessions = useMemo(
    () =>
      snap.sessions.filter(
        (s) =>
          inRange(s) &&
          (agent === 'all' || s.agent === agent) &&
          (!repoFilter || s.repoName === repoFilter) &&
          (!hideScratch || s.repoName !== 'scratch') &&
          (!q || (s.title + ' ' + (s.repoName ?? '') + ' ' + (s.branch ?? '') + ' ' + (s.task?.label ?? '') + ' ' + Object.keys(s.skills).join(' ')).toLowerCase().includes(q.toLowerCase()))
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snap, range, agent, repoFilter, q, hideScratch]
  )

  // agrupamento automático por repo
  const groups = useMemo(() => {
    const m = new Map<string, AgentSession[]>()
    for (const s of sessions) {
      const k = s.repoName ?? 'sem repo'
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
  const today = snap.sessions.filter((s) => now - Date.parse(s.lastActivity) < 86400_000).length
  const agentKinds = [...new Set(snap.sessions.map((s) => s.agent))]
  const hasScratch = snap.sessions.some((s) => s.repoName === 'scratch')

  // feed: só o que importa (prompts, skills, regras, MCP, subagentes, erros) — sem a enxurrada de tools
  const feed = useMemo(() => {
    const all: (AgentSession['events'][number] & { s: AgentSession })[] = []
    for (const s of sessions.slice(0, 30)) for (const e of s.events.filter((e) => ACT.has(e.kind)).slice(-25)) all.push({ ...e, s })
    return all.sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 60)
  }, [sessions])

  return (
    <div className="page">
      <PageHead
        eyebrow="agentes"
        title={repoFilter ? repoFilter : 'O que seus agentes estão fazendo'}
        sub={repoFilter ? <span className="chip click" onClick={() => setRepoFilter(null)}>limpar filtro ×</span> : undefined}
      >
        <input className="input" style={{ width: 200 }} placeholder="filtrar…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Tabs
          value={range}
          onChange={(v) => {
            setRange(v)
            localStorage.setItem('ph.range', v)
          }}
          items={[
            { id: 'live', label: 'ativos' },
            { id: '24h', label: '24h' },
            { id: '7d', label: '7d' },
            { id: 'all', label: 'tudo' }
          ]}
        />
      </PageHead>

      <div className="summary">
        <span className={live ? 'live' : ''}>
          <b>{live}</b>ao vivo
        </span>
        <span className={asking ? 'ask' : ''}>
          <b>{asking}</b>aguardando você
        </span>
        <span>
          <b>{today}</b>sessões hoje
        </span>
        <span className="grow" />
        {agentKinds.length > 1 &&
          ['all', ...agentKinds].map((a) => (
            <span key={a} className={'chip click' + (agent === a ? ' on' : '')} onClick={() => setAgent(a)}>
              {a === 'all' ? 'todos' : AGENT_LABEL[a] ?? a}
            </span>
          ))}
        {hasScratch && (
          <span
            className={'chip click' + (hideScratch ? ' on' : '')}
            title="Sessões abertas sem pasta de projeto"
            onClick={() => {
              setHideScratch(!hideScratch)
              localStorage.setItem('ph.hideScratch', hideScratch ? '0' : '1')
            }}
          >
            ocultar scratch
          </span>
        )}
      </div>

      <div className="overview">
        <div data-tour="overview">
          {groups.length === 0 && <Empty>Nenhuma sessão nesse filtro. Rode um agente (Claude Code / Codex) ou use a barra abaixo no modo Agente.</Empty>}
          {groups.map(([repo, list], gi) => {
            const r = snap.repos.find((x) => x.name === repo)
            const tasks = [...new Map(list.filter((s) => s.task).map((s) => [s.task!.id, s.task!])).values()]
            return (
              <section key={repo} className="repo-group">
                <div className="repo-group-head">
                  <span className={'dot ' + (list.some((s) => s.status === 'live') ? 'live' : '')} />
                  <b>{repo}</b>
                  {r?.branch && (
                    <span className="muted">
                      <GitBranch size={11} style={{ verticalAlign: -1 }} /> {r.branch}
                    </span>
                  )}
                  {tasks.map((t) => (
                    <span key={t.id} className="chip task click" onClick={() => t.url && void open.url(t.url)} title={t.url ?? 'Configure a org do Azure DevOps/Jira para abrir'}>
                      {t.label}
                    </span>
                  ))}
                  <span className="grow" />
                  <span className="muted">{list.length}</span>
                </div>
                <div className="agents-grid">
                  {list.map((s, i) => (
                    <AgentCard key={s.id} s={s} pulse={(lastAct[s.id] ?? 0) > now - 1500} tour={gi === 0 && i === 0} onOpen={() => setOpenSession(s.id)} />
                  ))}
                </div>
              </section>
            )
          })}
        </div>

        <aside className="feed">
          <div className="card">
            <div className="row" style={{ padding: '12px 14px 8px' }}>
              <span className="eyebrow grow">atividade</span>
              <span className="muted mono" style={{ fontSize: 10.5 }} title="✦ skill · § regra/contexto · ⌁ MCP · ◇ subagente · ↯ hook · ¶ memória · › prompt">
                ✦ § ⌁ ◇
              </span>
            </div>
            <div className="feed-list">
              {feed.length === 0 && <div className="muted" style={{ padding: '4px 14px 14px' }}>Sem eventos.</div>}
              {feed.map((e, i) => (
                <div key={e.s.id + e.ts + i} className={'ev' + (now - Date.parse(e.ts) < 8000 ? ' fresh' : '')} onClick={() => setOpenSession(e.s.id)} title={`${KIND_LABEL[e.kind] ?? e.kind} · ${e.s.title}`}>
                  <span className="g" style={e.kind === 'error' ? { color: 'var(--err)' } : undefined}>
                    {KIND_GLYPH[e.kind] ?? '·'}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="nm ellipsis">{e.kind === 'prompt' ? e.detail ?? e.name : e.name}</div>
                    <div className="dt ellipsis">{e.s.repoName ?? e.s.title}</div>
                  </div>
                  <span className="t">{hhmm(e.ts)}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}

function AgentCard({ s, onOpen, pulse, tour }: { s: AgentSession; onOpen: () => void; pulse: boolean; tour: boolean }) {
  const skills = top(s.skills, 2)
  const mcp = top(s.mcp, 1)
  const chips: { g: string; label: string; n?: number; title: string }[] = [
    ...skills.map(([k, n]) => ({ g: '✦', label: k.split(':').pop()!, n, title: 'skill ' + k })),
    ...(s.rules.length ? [{ g: '§', label: `${s.rules.length} regra${s.rules.length > 1 ? 's' : ''}`, title: s.rules.map((r) => r.path).join('\n') }] : []),
    ...mcp.map(([k, n]) => ({ g: '⌁', label: k, n, title: 'MCP ' + k }))
  ].slice(0, 3)
  return (
    <div data-tour={tour ? 'agent-card' : undefined} className={'card hover agent-card' + (s.attention === 'asking' ? ' ask' : '') + (pulse ? ' pulse' : '')} onClick={onOpen}>
      <div className="row">
        <Dot s={s} />
        <span className="agent-badge">{AGENT_LABEL[s.agent] ?? s.agent}</span>
        {s.profile && <span className="agent-badge">{s.profile}</span>}
        {s.attention === 'asking' && (
          <span className="chip ask">
            <Bell size={10} /> precisa de você
          </span>
        )}
        {s.attention === 'finished' && <span className="chip fin">terminou</span>}
        <span className="grow" />
        <span className="meta">
          <Clock size={10} style={{ verticalAlign: -1 }} /> {ago(s.lastActivity)}
        </span>
      </div>
      <div className="title">{s.title}</div>
      {(s.branch || s.task) && (
        <div className="meta row gap4 wrap">
          {s.branch && (
            <span className="ellipsis" style={{ maxWidth: 220 }}>
              <GitBranch size={10} style={{ verticalAlign: -1 }} /> {s.branch}
            </span>
          )}
          {s.task && (
            <span
              className="chip task click"
              onClick={(e) => {
                e.stopPropagation()
                s.task?.url && void open.url(s.task.url)
              }}
            >
              {s.task.label} {s.task.url && <ExternalLink size={9} />}
            </span>
          )}
        </div>
      )}
      {s.lastAction && <div className="action ellipsis">{s.lastAction}</div>}
      {chips.length > 0 && (
        <div className="row gap4 wrap">
          {chips.map((c) => (
            <span key={c.g + c.label} className="chip" title={c.title}>
              <span className="g" style={{ width: 'auto' }}>
                {c.g}
              </span>
              {c.label}
              {c.n && c.n > 1 ? <span className="n">{c.n}</span> : null}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
