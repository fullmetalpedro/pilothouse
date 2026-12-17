import { useState } from 'react'
import { Plus, Play, Save, Trash2, Repeat, Clock, Hand } from 'lucide-react'
import { useApp, useLoad } from '../store'
import { call } from '../api'
import { Empty, Field, Switch, Tabs } from '../components/ui'
import { ago } from '../util'
import type { Routine } from '@shared/types'
import { OS_NAME } from '../os'

const TEMPLATES: { name: string; prompt: string; schedule: Routine['schedule'] }[] = [
  { name: 'Resumo diário do repo', prompt: 'Resuma os commits e PRs das últimas 24h deste repositório em 5 bullets, e aponte riscos ou pendências.', schedule: { kind: 'daily', time: '09:00', weekdays: true } },
  { name: 'Vigia de testes', prompt: 'Rode a suíte de testes do projeto. Se algo falhar, explique a causa provável em poucas linhas. Não altere arquivos.', schedule: { kind: 'interval', minutes: 120 } },
  { name: 'Triagem de TODOs', prompt: 'Liste os TODO/FIXME novos do código e sugira qual atacar primeiro. Não altere arquivos.', schedule: { kind: 'manual' } }
]

function describe(s: Routine['schedule']) {
  if (s.kind === 'interval') return s.minutes >= 60 && s.minutes % 60 === 0 ? `a cada ${s.minutes / 60}h` : `a cada ${s.minutes} min`
  if (s.kind === 'daily') return `todo dia${s.weekdays ? ' útil' : ''} às ${s.time}`
  return 'manual'
}

export function RoutinesPage() {
  const { snap, toast } = useApp()
  const list = useLoad<Routine[]>('routines:list', undefined, ['routines:changed'])
  const [sel, setSel] = useState<Routine | null>(null)
  const blank = (t?: (typeof TEMPLATES)[number]): Routine => ({ id: '', name: t?.name ?? '', prompt: t?.prompt ?? '', repo: snap.repos[0]?.path ?? null, schedule: t?.schedule ?? { kind: 'manual' }, enabled: true, lastRun: null, lastStatus: null, lastOutput: '', runs: 0 })
  const live = sel?.id ? list.data?.find((r) => r.id === sel.id) : undefined
  const repoName = (p: string | null) => (p ? snap.repos.find((r) => r.path === p)?.name ?? p.split(/[\\/]/).pop() : 'sem repo')

  const save = async (r: Routine) => {
    try {
      const saved = await call<Routine>('routines:save', { routine: r })
      setSel(saved)
      await list.reload()
      toast('Rotina salva')
    } catch (e) {
      toast(String(e), true)
    }
  }

  return (
    <div className="page flush">
      <div className="split">
        <div className="left">
          <div className="left-head">
            <div className="row">
              <div className="grow">
                <div className="eyebrow">Automação</div>
                <div className="h2" style={{ marginTop: 4 }}>Rotinas</div>
              </div>
              <button className="btn primary sm" data-tour="rt-new" onClick={() => setSel(blank())}>
                <Plus size={12} /> nova
              </button>
            </div>
          </div>
          <div className="left-list" data-tour="rt-list">
            {(list.data ?? []).length === 0 && (
              <div style={{ padding: 12 }}>
                <div className="eyebrow" style={{ marginBottom: 8 }}>Comece por um modelo</div>
                {TEMPLATES.map((t) => (
                  <div key={t.name} className="list-row" onClick={() => setSel(blank(t))}>
                    <Repeat size={13} />
                    <span className="grow">{t.name}</span>
                    <span className="muted" style={{ fontSize: 11 }}>{describe(t.schedule)}</span>
                  </div>
                ))}
              </div>
            )}
            {(list.data ?? []).map((r) => (
              <div key={r.id} className={'list-row' + (sel?.id === r.id ? ' active' : '')} style={{ alignItems: 'flex-start' }} onClick={() => setSel(r)}>
                <span className={'dot ' + (r.lastStatus === 'running' ? 'live' : r.enabled ? 'idle' : '')} style={{ marginTop: 5 }} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row">
                    <b className="grow ellipsis">{r.name}</b>
                    {r.lastStatus === 'error' && <span className="chip ask" style={{ height: 18, fontSize: 10 }}>erro</span>}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5 }}>
                    {describe(r.schedule)} · {repoName(r.repo)}
                  </div>
                  <div className="muted mono" style={{ fontSize: 10.5 }}>
                    {r.runs} execuções{r.lastRun ? ' · última ' + ago(r.lastRun) : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="right">
          {!sel ? (
            <div className="col gap12" style={{ maxWidth: 620 }}>
              <div className="eyebrow">rotinas</div>
              <h2 className="h1" style={{ fontSize: 26 }}>Agentes que trabalham sozinhos</h2>
              <p className="muted">Uma rotina é um prompt que um agente executa sozinho, num repositório, quando você quiser.</p>
              <div className="col gap8">
                {[
                  ['01', 'Escreva o que fazer', 'Ex.: “revise os PRs abertos e resuma os riscos”.'],
                  ['02', 'Escolha onde e quando', 'Um repositório; manual, a cada N minutos ou todo dia num horário.'],
                  ['03', 'Receba o resultado', `Uma notificação do ${OS_NAME} quando termina; a saída fica salva aqui.`]
                ].map(([n, t, d]) => (
                  <div key={n} className="row" style={{ alignItems: 'baseline' }}>
                    <span className="mono muted" style={{ width: 28 }}>{n}</span>
                    <b style={{ width: 190 }}>{t}</b>
                    <span className="muted" style={{ fontSize: 13 }}>{d}</span>
                  </div>
                ))}
              </div>
              <div className="eyebrow" style={{ marginTop: 8 }}>comece por um modelo</div>
              <div className="card">
                {TEMPLATES.map((t) => (
                  <div key={t.name} className="list-row" onClick={() => setSel(blank(t))}>
                    <Repeat size={13} />
                    <span className="grow">{t.name}</span>
                    <span className="muted" style={{ fontSize: 11 }}>{describe(t.schedule)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="col gap12">
              <div className="row">
                <div className="h2 grow">{sel.id ? sel.name || 'Rotina' : 'Nova rotina'}</div>
                <span className="row muted" style={{ fontSize: 12 }}>
                  ativa <Switch on={sel.enabled} onChange={(v) => setSel({ ...sel, enabled: v })} />
                </span>
                {sel.id && (
                  <>
                    <button
                      className="btn sm"
                      disabled={live?.lastStatus === 'running'}
                      onClick={async () => {
                        await call('routines:run', { id: sel.id })
                        toast('Rotina iniciada')
                        void list.reload()
                      }}
                    >
                      <Play size={12} /> rodar agora
                    </button>
                    <button
                      className="btn sm danger"
                      onClick={async () => {
                        if (!confirm('Apagar esta rotina?')) return
                        await call('routines:delete', { id: sel.id })
                        setSel(null)
                        void list.reload()
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </>
                )}
                <button className="btn sm primary" disabled={!sel.name.trim() || !sel.prompt.trim()} onClick={() => void save(sel)}>
                  <Save size={12} /> salvar
                </button>
              </div>
              <div className="grid2">
                <Field label="Nome">
                  <input className="input" value={sel.name} onChange={(e) => setSel({ ...sel, name: e.target.value })} />
                </Field>
                <Field label="Repositório">
                  <select className="select" value={sel.repo ?? ''} onChange={(e) => setSel({ ...sel, repo: e.target.value || null })}>
                    <option value="">(pasta pessoal)</option>
                    {snap.repos.map((r) => (
                      <option key={r.path} value={r.path}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Prompt">
                <textarea className="textarea" rows={7} value={sel.prompt} onChange={(e) => setSel({ ...sel, prompt: e.target.value })} />
              </Field>
              <Field label="Quando">
                <div className="col gap8">
                  <Tabs
                    value={sel.schedule.kind}
                    onChange={(k) =>
                      setSel({ ...sel, schedule: k === 'interval' ? { kind: 'interval', minutes: 60 } : k === 'daily' ? { kind: 'daily', time: '09:00', weekdays: true } : { kind: 'manual' } })
                    }
                    items={[
                      { id: 'manual', label: <><Hand size={12} /> manual</> },
                      { id: 'interval', label: <><Repeat size={12} /> intervalo</> },
                      { id: 'daily', label: <><Clock size={12} /> diária</> }
                    ]}
                  />
                  {sel.schedule.kind === 'interval' && (
                    <div className="row">
                      a cada
                      <input
                        className="input"
                        type="number"
                        min={5}
                        style={{ width: 90 }}
                        value={sel.schedule.minutes}
                        onChange={(e) => setSel({ ...sel, schedule: { kind: 'interval', minutes: Math.max(5, Number(e.target.value) || 5) } })}
                      />
                      minutos
                    </div>
                  )}
                  {sel.schedule.kind === 'daily' && (
                    <div className="row">
                      às
                      <input className="input" type="time" style={{ width: 120 }} value={sel.schedule.time} onChange={(e) => setSel({ ...sel, schedule: { ...(sel.schedule as any), time: e.target.value } })} />
                      <Switch on={(sel.schedule as any).weekdays} onChange={(v) => setSel({ ...sel, schedule: { ...(sel.schedule as any), weekdays: v } })} /> só dias úteis
                    </div>
                  )}
                </div>
              </Field>
              {live && (live.lastOutput || live.lastStatus === 'running') && (
                <div>
                  <div className="row" style={{ marginBottom: 6 }}>
                    <div className="eyebrow grow">Última execução {live.lastRun ? '· ' + ago(live.lastRun) : ''}</div>
                    <span className={'chip ' + (live.lastStatus === 'error' ? 'ask' : live.lastStatus === 'running' ? 'task' : 'fin')}>{live.lastStatus === 'running' ? 'rodando…' : live.lastStatus}</span>
                  </div>
                  <pre className="card pad mono" style={{ whiteSpace: 'pre-wrap', fontSize: 12, maxHeight: '40vh', overflow: 'auto', margin: 0 }}>
                    {live.lastOutput || '…'}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
