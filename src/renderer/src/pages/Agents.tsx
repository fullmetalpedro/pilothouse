import { useMemo, useState } from 'react'
import { Activity, Sparkles, ScrollText, Plug, Users, Clock, GitBranch, ExternalLink, Bell } from 'lucide-react'
import { useApp } from '../store'
import { open } from '../api'
import { Dot, Empty, PageHead, Tabs } from '../components/ui'
import { ago, hhmm, fmtTokens, top, KIND_COLOR, KIND_LABEL, AGENT_LABEL } from '../util'
import type { AgentSession } from '@shared/types'

type Range = 'live' | '24h' | '7d' | 'all'

export function AgentsPage() {
  const { snap, repoFilter, setRepoFilter, setOpenSession } = useApp()
  const [range, setRange] = useState<Range>(() => (localStorage.getItem('ph.range') as Range) || '24h')
  const [agent, setAgent] = useState<string>('all')
  const [q, setQ] = useState('')
  const [hideScratch, setHideScratch] = useState(() => localStorage.getItem('ph.hideScratch') === '1')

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

  // agrupamento automático: repo → tarefa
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

  const day = snap.sessions.filter((s) => now - Date.parse(s.lastActivity) < 86400_000)
  const live = snap.sessions.filter((s) => s.status === 'live').length
  const asking = snap.sessions.filter((s) => s.attention === 'asking').length
  const skillCalls = day.reduce((n, s) => n + Object.values(s.skills).reduce((a, b) => a + b, 0), 0)
  const rulesApplied = new Set(day.flatMap((s) => s.rules.map((r) => r.path.toLowerCase()))).size
  const mcpCalls = day.reduce((n, s) => n + Object.values(s.mcp).reduce((a, b) => a + b, 0), 0)

  const feed = useMemo(() => {
    const all: (AgentSession['events'][number] & { s: AgentSession })[] = []
    for (const s of sessions.slice(0, 30)) for (const e of s.events.slice(-40)) if (e.kind !== 'tool' || s.status === 'live') all.push({ ...e, s })
    return all.sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 80)
  }, [sessions])

  const skillRank = useMemo(() => {
    const m: Record<string, number> = {}
    for (const s of sessions) for (const [k, v] of Object.entries(s.skills)) m[k] = (m[k] ?? 0) + v
    return top(m, 8)
  }, [sessions])
  const ruleRank = useMemo(() => {
    const m: Record<string, number> = {}
    for (const s of sessions) for (const r of s.rules) m[r.path] = (m[r.path] ?? 0) + 1
    return top(m, 6)
  }, [sessions])
  const maxSkill = skillRank[0]?.[1] ?? 1

  return (
    <div className="page">
      <PageHead eyebrow="Visão geral" title={repoFilter ? repoFilter : 'O que seus agentes estão fazendo'} sub={repoFilter ? <span className="chip click" onClick={() => setRepoFilter(null)}>limpar filtro ×</span> : 'Sessões do Claude Code e do Codex, agrupadas por repo e tarefa automaticamente.'}>
        <input className="input" style={{ width: 220 }} placeholder="filtrar…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Tabs
          value={range}
          onChange={(v) => {
            setRange(v)
            localStorage.setItem('ph.range', v)
          }}
          items={[
            { id: 'live', label: 'ativos' },
            { id: '24h', label: '24h' },
            { id: '7d', label: '7 dias' },
            { id: 'all', label: 'tudo' }
          ]}
        />
      </PageHead>

      <div className="stats">
        <div className="stat hl good">
          <div className="v">{live}</div>
          <div className="l">ao vivo</div>
        </div>
        <div className={'stat' + (asking ? ' warn' : '')}>
          <div className="v">{asking}</div>
          <div className="l">aguardando você</div>
        </div>
        <div className="stat">
          <div className="v">{day.length}</div>
          <div className="l">sessões 24h</div>
        </div>
        <div className="stat">
          <div className="v" style={{ color: 'var(--k-skill)' }}>{skillCalls}</div>
          <div className="l">skills chamadas</div>
        </div>
        <div className="stat">
          <div className="v" style={{ color: 'var(--k-rule)' }}>{rulesApplied}</div>
          <div className="l">regras aplicadas</div>
        </div>
        <div className="stat">
          <div className="v" style={{ color: 'var(--k-mcp)' }}>{mcpCalls}</div>
          <div className="l">chamadas MCP</div>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 14 }}>
        {['all', 'claude-code', 'codex'].map((a) => (
          <span key={a} className={'chip click' + (agent === a ? ' on' : '')} onClick={() => setAgent(a)}>
            {a === 'all' ? 'todos os agentes' : AGENT_LABEL[a]}
          </span>
        ))}
        <span
          className={'chip click' + (hideScratch ? ' on' : '')}
          onClick={() => {
            setHideScratch(!hideScratch)
            localStorage.setItem('ph.hideScratch', hideScratch ? '0' : '1')
          }}
        >
          ocultar scratch
        </span>
        <span className="grow" />
        <span className="muted mono" style={{ fontSize: 11 }}>
          {sessions.length} sessões · {groups.length} repos
        </span>
      </div>

      <div className="overview">
        <div>
          {groups.length === 0 && <Empty>Nenhuma sessão nesse filtro. Rode um agente (Claude Code / Codex) ou use o composer abaixo no modo Agente.</Empty>}
          {groups.map(([repo, list]) => {
            const r = snap.repos.find((x) => x.name === repo)
            const tasks = [...new Map(list.filter((s) => s.task).map((s) => [s.task!.id, s.task!])).values()]
            return (
              <section key={repo} className="repo-group">
                <div className="repo-group-head">
                  <span className={'dot ' + (list.some((s) => s.status === 'live') ? 'live' : '')} />
                  <b>{repo}</b>
                  {r?.branch && (
                    <span className="chip">
                      <GitBranch size={11} /> {r.branch}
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
                  {list.map((s) => (
                    <AgentCard key={s.id} s={s} onOpen={() => setOpenSession(s.id)} />
                  ))}
                </div>
              </section>
            )
          })}
        </div>

        <aside className="feed">
          <div className="card">
            <div className="row" style={{ padding: '12px 14px 8px' }}>
              <Activity size={14} />
              <b className="h2" style={{ fontSize: 13 }}>
                Atividade ao vivo
              </b>
            </div>
            <div className="feed-list">
              {feed.length === 0 && <div className="muted" style={{ padding: '4px 14px 14px' }}>Sem eventos.</div>}
              {feed.map((e, i) => (
                <div key={i} className="ev" onClick={() => setOpenSession(e.s.id)} title={e.s.title}>
                  <span className="k" style={{ background: KIND_COLOR[e.kind] }} />
                  <div style={{ minWidth: 0 }}>
                    <div className="nm ellipsis" style={{ color: KIND_COLOR[e.kind] }}>
                      {KIND_LABEL[e.kind]} · {e.name}
                    </div>
                    <div className="dt ellipsis">
                      {e.s.repoName} — {e.detail ?? e.s.title}
                    </div>
                  </div>
                  <span className="t">{hhmm(e.ts)}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="card pad">
            <div className="row" style={{ marginBottom: 10 }}>
              <Sparkles size={14} color="var(--k-skill)" />
              <b className="h2" style={{ fontSize: 13 }}>
                Skills mais chamadas
              </b>
            </div>
            {skillRank.length === 0 && <div className="muted">Nenhuma skill neste período.</div>}
            {skillRank.map(([k, v]) => (
              <div key={k} style={{ marginBottom: 8 }}>
                <div className="row mono" style={{ fontSize: 11.5 }}>
                  <span className="grow ellipsis">{k}</span>
                  <span className="muted">{v}</span>
                </div>
                <div className="bar">
                  <i style={{ width: `${(v / maxSkill) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="card pad">
            <div className="row" style={{ marginBottom: 10 }}>
              <ScrollText size={14} color="var(--k-rule)" />
              <b className="h2" style={{ fontSize: 13 }}>
                Regras carregadas
              </b>
            </div>
            {ruleRank.length === 0 && <div className="muted">Nenhum CLAUDE.md/regra carregado neste período.</div>}
            {ruleRank.map(([p, n]) => (
              <div key={p} className="row mono" style={{ fontSize: 11.5, marginBottom: 6 }} title={p}>
                <span className="chip k-rule ellipsis grow" style={{ justifyContent: 'flex-start' }}>
                  {p.split(/[\\/]/).slice(-2).join('/')}
                </span>
                <span className="muted">{n}×</span>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}

function AgentCard({ s, onOpen }: { s: AgentSession; onOpen: () => void }) {
  const skills = top(s.skills, 3)
  const mcp = top(s.mcp, 2)
  const subs = top(s.subagents, 2)
  const tools = top(s.tools, 6)
  const total = tools.reduce((a, [, n]) => a + n, 0) || 1
  const palette = ['#101012', '#4b4b52', '#85858c', '#b3b3b8', '#d4d4cd', '#e7e7e1']
  return (
    <div className={'card hover agent-card' + (s.attention === 'asking' ? ' ask' : '')} onClick={onOpen}>
      <div className="row">
        <Dot s={s} />
        <span className={'agent-badge ' + s.agent}>{AGENT_LABEL[s.agent] ?? s.agent}</span>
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
      <div className="meta row gap4 wrap">
        {s.branch && (
          <span className="ellipsis" style={{ maxWidth: 200 }}>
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
        {s.model && <span>{s.model.replace(/^claude-/, '')}</span>}
      </div>
      {s.lastAction && <div className="action ellipsis">{s.lastAction}</div>}
      <div className="row gap4 wrap">
        {skills.map(([k, n]) => (
          <span key={k} className="chip k-skill" title="skill">
            <Sparkles size={10} /> {k.split(':').pop()} {n > 1 && <span className="n">{n}</span>}
          </span>
        ))}
        {s.rules.length > 0 && (
          <span className="chip k-rule" title={s.rules.map((r) => r.path).join('\n')}>
            <ScrollText size={10} /> {s.rules.length} regra{s.rules.length > 1 ? 's' : ''}
          </span>
        )}
        {mcp.map(([k, n]) => (
          <span key={k} className="chip k-mcp" title="MCP">
            <Plug size={10} /> {k} <span className="n">{n}</span>
          </span>
        ))}
        {subs.map(([k, n]) => (
          <span key={k} className="chip k-subagent" title="subagente">
            <Users size={10} /> {k} <span className="n">{n}</span>
          </span>
        ))}
      </div>
      <div className="toolbar-mini" title={tools.map(([k, n]) => `${k}: ${n}`).join('\n')}>
        {tools.map(([k, n], i) => (
          <i key={k} style={{ width: `${(n / total) * 100}%`, background: palette[i] }} />
        ))}
      </div>
      <div className="meta row">
        <span>{s.turns} prompts</span>
        <span>· {s.toolCalls} ações</span>
        <span className="grow" />
        <span title="tokens entrada / saída">
          {fmtTokens(s.tokens.input + s.tokens.cacheRead)} ↓ {fmtTokens(s.tokens.output)} ↑
        </span>
      </div>
    </div>
  )
}
