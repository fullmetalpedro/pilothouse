import { useState } from 'react'
import { FolderOpen, TerminalSquare, FileText, ListPlus, GitBranch, ExternalLink, Clipboard } from 'lucide-react'
import { useApp } from '../store'
import { call, open } from '../api'
import { Drawer, Dot, Tabs } from '../components/ui'
import { ago, hhmm, fmtTokens, top, short, KIND_COLOR, KIND_LABEL, AGENT_LABEL } from '../util'
import { KIND_GLYPH } from '../theme'

type T = 'timeline' | 'tools' | 'rules' | 'memory'

export function SessionDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { snap, toast, go } = useApp()
  const s = snap.sessions.find((x) => x.id === id)
  const [tab, setTab] = useState<T>('timeline')
  const [kinds, setKinds] = useState<string[]>([])
  if (!s) return null
  const events = [...s.events].reverse().filter((e) => !kinds.length || kinds.includes(e.kind))
  const allKinds = [...new Set(s.events.map((e) => e.kind))]

  return (
    <Drawer
      onClose={onClose}
      head={
        <div className="col" style={{ gap: 8 }}>
          <div className="row">
            <Dot s={s} />
            <span className={'agent-badge ' + s.agent}>{AGENT_LABEL[s.agent]}</span>
            <span className="muted mono" style={{ fontSize: 11 }}>
              {s.status} · {ago(s.lastActivity)} · iniciada {new Date(s.startedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
            </span>
          </div>
          <div className="h2" style={{ fontSize: 18 }}>
            {s.title}
          </div>
          <div className="row wrap gap4 mono" style={{ fontSize: 11.5 }}>
            {s.repoName && <span className="chip">{s.repoName}</span>}
            {s.branch && (
              <span className="chip">
                <GitBranch size={10} /> {s.branch}
              </span>
            )}
            {s.task && (
              <span className="chip task click" onClick={() => s.task?.url && void open.url(s.task.url)}>
                {s.task.label} {s.task.url && <ExternalLink size={9} />}
              </span>
            )}
            {s.model && <span className="chip">{s.model}</span>}
            <span className="chip">{s.turns} prompts</span>
            <span className="chip">{s.toolCalls} ações</span>
            <span className="chip" title="entrada (com cache) / saída">
              {fmtTokens(s.tokens.input + s.tokens.cacheRead)} ↓ · {fmtTokens(s.tokens.output)} ↑
            </span>
          </div>
          <div className="row wrap gap4">
            {s.cwd && (
              <button className="btn sm" onClick={() => void open.path(s.repo ?? s.cwd)}>
                <FolderOpen size={12} /> pasta
              </button>
            )}
            {s.cwd && (
              <button className="btn sm" onClick={() => void call('agent:terminal', { cwd: s.repo ?? s.cwd, withClaude: true }).catch((e) => toast(String(e), true))}>
                <TerminalSquare size={12} /> terminal + Claude
              </button>
            )}
            <button className="btn sm" onClick={() => void open.reveal(s.file)}>
              <FileText size={12} /> transcript
            </button>
            {s.agent === 'claude-code' && (
              <button
                className="btn sm"
                title="Copia o comando para retomar esta sessão"
                onClick={() => {
                  void navigator.clipboard.writeText(`claude --resume ${s.id}`)
                  toast('Copiado: claude --resume ' + s.id.slice(0, 8) + '…')
                }}
              >
                <Clipboard size={12} /> retomar
              </button>
            )}
            <button
              className="btn sm"
              onClick={async () => {
                await call('tasks:save', { task: { title: s.title, status: s.status === 'done' ? 'done' : 'doing', repo: s.repoName, link: s.task, notes: s.lastPrompt ?? '', sessionIds: [s.id] } })
                toast('Tarefa criada a partir da sessão')
                go('tasks')
              }}
            >
              <ListPlus size={12} /> virar tarefa
            </button>
          </div>
        </div>
      }
    >
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: 'timeline', label: `Timeline ${s.events.length}` },
          { id: 'tools', label: 'Ferramentas & skills' },
          { id: 'rules', label: `Regras ${s.rules.length}` },
          { id: 'memory', label: `Memória ${s.memoryWrites.length}` }
        ]}
      />
      <div style={{ height: 14 }} />
      {tab === 'timeline' && (
        <>
          <div className="row wrap gap4" style={{ marginBottom: 12 }}>
            {allKinds.map((k) => (
              <span key={k} className={'chip click' + (kinds.includes(k) ? ' on' : '')} onClick={() => setKinds(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k])}>
                <span className="g">{KIND_GLYPH[k] ?? '·'}</span> {KIND_LABEL[k] ?? k}
              </span>
            ))}
          </div>
          <div className="timeline selectable">
            {events.map((e, i) => (
              <div key={i} className={'tl ' + e.kind} data-g={KIND_GLYPH[e.kind] ?? '·'} style={{ ['--kc' as any]: KIND_COLOR[e.kind] }}>
                <div className="row">
                  <span className="nm">
                    {e.kind === 'prompt' ? 'você' : `${KIND_LABEL[e.kind] ?? e.kind} · ${e.name}`}
                  </span>
                  <span className="grow" />
                  <span className="muted mono" style={{ fontSize: 10.5 }}>
                    {hhmm(e.ts)}
                  </span>
                </div>
                {e.detail && <div className="dt">{e.kind === 'rule' || e.kind === 'memory' ? short(e.detail) : e.detail}</div>}
              </div>
            ))}
          </div>
        </>
      )}
      {tab === 'tools' && (
        <div className="col gap16">
          <Bars title="Skills" color="var(--ink-3)" data={top(s.skills, 20)} />
          <Bars title="Subagentes" color="var(--ink-3)" data={top(s.subagents, 20)} />
          <Bars title="Servidores MCP" color="var(--ink-3)" data={top(s.mcp, 20)} />
          <Bars title="Ferramentas" color="var(--ink)" data={top(s.tools, 30)} />
          {s.hooks > 0 && <div className="chip k-hook">{s.hooks} hooks disparados</div>}
        </div>
      )}
      {tab === 'rules' && (
        <div className="card">
          {s.rules.length === 0 && <div className="muted" style={{ padding: 16 }}>Nenhum arquivo de instruções registrado nesta sessão.</div>}
          {s.rules.map((r) => (
            <div key={r.path} className="list-row" onClick={() => void open.path(r.path)} title="Abrir arquivo">
              <span className="chip k-rule">{r.type}</span>
              <span className="mono grow ellipsis" style={{ fontSize: 12 }}>
                {short(r.path)}
              </span>
              <span className="muted">{r.count}×</span>
            </div>
          ))}
        </div>
      )}
      {tab === 'memory' && (
        <div className="card">
          {s.memoryWrites.length === 0 && <div className="muted" style={{ padding: 16 }}>Esta sessão não escreveu memória.</div>}
          {s.memoryWrites.map((p) => (
            <div key={p} className="list-row" onClick={() => void open.path(p)}>
              <span className="chip k-memory">escreveu</span>
              <span className="mono grow ellipsis" style={{ fontSize: 12 }}>
                {short(p)}
              </span>
            </div>
          ))}
        </div>
      )}
    </Drawer>
  )
}

function Bars({ title, data, color }: { title: string; data: [string, number][]; color: string }) {
  if (!data.length) return null
  const max = data[0][1]
  return (
    <div>
      <div className="eyebrow" style={{ marginBottom: 8 }}>
        {title}
      </div>
      {data.map(([k, v]) => (
        <div key={k} className="row" style={{ marginBottom: 5 }}>
          <span className="mono ellipsis" style={{ width: 220, fontSize: 12 }}>
            {k}
          </span>
          <div className="bar grow">
            <i style={{ width: `${(v / max) * 100}%`, background: color }} />
          </div>
          <span className="mono muted" style={{ width: 36, textAlign: 'right', fontSize: 11 }}>
            {v}
          </span>
        </div>
      ))}
    </div>
  )
}
