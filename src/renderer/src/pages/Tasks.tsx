import { useEffect, useMemo, useState } from 'react'
import { Plus, RefreshCw, ExternalLink, Bot, ListPlus, Trash2, Settings2, Link2 } from 'lucide-react'
import { useApp, useLoad } from '../store'
import { call, open } from '../api'
import { Empty, Field, Modal, PageHead, Tabs } from '../components/ui'
import { ago } from '../util'
import type { AdoWorkItem, InternalTask, TaskRef } from '@shared/types'

const COLS: { id: InternalTask['status']; label: string }[] = [
  { id: 'todo', label: 'A fazer' },
  { id: 'doing', label: 'Fazendo' },
  { id: 'done', label: 'Feito' }
]

// tipo do item: só o bug tem cor; o resto é tinta
const TYPE_COLOR: Record<string, string> = { Bug: 'var(--err)' }
const COMMON_STATES = ['New', 'To Do', 'Active', 'Doing', 'In Progress', 'Resolved', 'Done', 'Closed']

export function TasksPage() {
  const { snap, settings, toast, go, presetComposer } = useApp()
  const tasks = useLoad<InternalTask[]>('tasks:list')
  const [edit, setEdit] = useState<Partial<InternalTask> | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)

  const save = async (t: Partial<InternalTask>) => {
    try {
      await call('tasks:save', { task: { notes: '', sessionIds: [], repo: null, link: null, status: 'todo', ...t } })
      await tasks.reload()
    } catch (e) {
      toast(String(e), true)
    }
  }

  // separação automática: sessões cujo task detectado bate com o vínculo
  const sessionsFor = (t: InternalTask) => snap.sessions.filter((s) => t.sessionIds.includes(s.id) || (t.link && s.task && s.task.id === t.link.id))

  return (
    <div className="page">
      <PageHead eyebrow="Tarefas" title="O que está em andamento" sub="Seus cards (internos, Azure DevOps ou Jira). As sessões entram sozinhas na tarefa que o agente declarar.">
        <button className="btn primary" data-tour="tasks-new" onClick={() => setEdit({ status: 'todo', title: '' })}>
          <Plus size={13} /> Nova tarefa
        </button>
      </PageHead>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 440px', gap: 20, alignItems: 'start' }}>
        <div className="kanban" data-tour="tasks-board">
          {COLS.map((c) => {
            const list = (tasks.data ?? []).filter((t) => t.status === c.id)
            return (
              <div
                key={c.id}
                className={'kcol' + (over === c.id ? ' drop' : '')}
                onDragOver={(e) => {
                  e.preventDefault()
                  setOver(c.id)
                }}
                onDragLeave={() => setOver(null)}
                onDrop={() => {
                  setOver(null)
                  const t = tasks.data?.find((x) => x.id === dragId)
                  if (t && t.status !== c.id) void save({ ...t, status: c.id })
                }}
              >
                <div className="row eyebrow" style={{ padding: '2px 4px 4px' }}>
                  {c.label} <span className="grow" /> {list.length}
                </div>
                {list.map((t) => {
                  const ss = sessionsFor(t)
                  return (
                    <div key={t.id} className="kcard" draggable onDragStart={() => setDragId(t.id)} onClick={() => setEdit(t)}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{t.title}</div>
                      {t.notes && <div className="muted ellipsis" style={{ fontSize: 12 }}>{t.notes}</div>}
                      <div className="row wrap gap4">
                        {t.link && (
                          <span
                            className="chip task click"
                            onClick={(e) => {
                              e.stopPropagation()
                              t.link?.url && void open.url(t.link.url)
                            }}
                          >
                            {t.link.label} {t.link.url && <ExternalLink size={9} />}
                          </span>
                        )}
                        {t.repo && <span className="chip">{t.repo}</span>}
                        {ss.length > 0 && (
                          <span className="chip" title={ss.map((s) => s.title).join('\n')}>
                            <span className={'dot ' + (ss.some((s) => s.status === 'live') ? 'live' : '')} /> {ss.length} sessõ{ss.length > 1 ? 'es' : 'ão'}
                          </span>
                        )}
                        <span className="grow" />
                        <span className="muted mono" style={{ fontSize: 10.5 }}>
                          {ago(t.updatedAt)}
                        </span>
                      </div>
                    </div>
                  )
                })}
                {list.length === 0 && <div className="muted" style={{ fontSize: 12, padding: 8 }}>arraste para cá</div>}
              </div>
            )
          })}
        </div>

        <AdoPanel
          onImport={async (w) => {
            await save({ title: w.title, status: /active|doing|progress/i.test(w.state) ? 'doing' : /done|closed|resolved/i.test(w.state) ? 'done' : 'todo', link: { id: String(w.id), source: 'ado', label: '#' + w.id, url: w.url } })
            toast(`#${w.id} virou tarefa interna`)
          }}
          onAgent={(w) =>
            presetComposer({ mode: 'agent', text: `Trabalhe no work item #${w.id} (${w.type}): ${w.title}\n\nAntes de começar, crie/use uma branch com o id ${w.id} no nome.` })
          }
          configured={!!settings?.ado.org}
          goSettings={() => go('settings')}
        />
      </div>

      {edit && (
        <Modal onClose={() => setEdit(null)}>
          <TaskEditor
            task={edit}
            repos={snap.repos.map((r) => r.name)}
            onClose={() => setEdit(null)}
            onSave={async (t) => {
              await save(t)
              setEdit(null)
            }}
            onDelete={async (id) => {
              await call('tasks:delete', { id })
              await tasks.reload()
              setEdit(null)
            }}
          />
        </Modal>
      )}
    </div>
  )
}

function TaskEditor({ task, repos, onSave, onDelete, onClose }: { task: Partial<InternalTask>; repos: string[]; onSave: (t: Partial<InternalTask>) => void; onDelete: (id: string) => void; onClose: () => void }) {
  const { settings } = useApp()
  const [t, setT] = useState(task)
  const [linkText, setLinkText] = useState(task.link ? (task.link.source === 'ado' ? '#' + task.link.id : task.link.id) : '')
  const parseLink = (s: string): TaskRef | null => {
    s = s.trim()
    if (!s) return null
    const ado = /(?:AB)?#?(\d{2,7})$/.exec(s) || /_workitems\/edit\/(\d+)/.exec(s)
    if (ado) {
      const org = settings?.ado.org
      return { id: ado[1], source: 'ado', label: '#' + ado[1], url: org ? `https://dev.azure.com/${org}/${encodeURIComponent(settings?.ado.project || '_')}/_workitems/edit/${ado[1]}` : undefined }
    }
    const jira = /([A-Z][A-Z0-9]+-\d+)/.exec(s)
    if (jira) return { id: jira[1], source: 'jira', label: jira[1], url: settings?.jiraBaseUrl ? `${settings.jiraBaseUrl.replace(/\/$/, '')}/browse/${jira[1]}` : undefined }
    return { id: s, source: 'manual', label: s, url: /^https?:/.test(s) ? s : undefined }
  }
  return (
    <div className="col gap12">
      <div className="h2">{t.id ? 'Editar tarefa' : 'Nova tarefa'}</div>
      <Field label="Título">
        <input className="input" autoFocus value={t.title ?? ''} onChange={(e) => setT({ ...t, title: e.target.value })} />
      </Field>
      <Field label="Notas">
        <textarea className="textarea" rows={4} value={t.notes ?? ''} onChange={(e) => setT({ ...t, notes: e.target.value })} />
      </Field>
      <div className="grid3">
        <Field label="Status">
          <select className="select" value={t.status} onChange={(e) => setT({ ...t, status: e.target.value as any })}>
            {COLS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Repo">
          <select className="select" value={t.repo ?? ''} onChange={(e) => setT({ ...t, repo: e.target.value || null })}>
            <option value="">—</option>
            {repos.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </Field>
        <Field label="Vínculo (ADO/Jira)" hint="#12345, AB#12345, PROJ-42 ou URL">
          <input className="input code" value={linkText} onChange={(e) => setLinkText(e.target.value)} placeholder="#12345" />
        </Field>
      </div>
      <div className="row">
        {t.id && (
          <button className="btn danger" onClick={() => onDelete(t.id!)}>
            <Trash2 size={13} /> Excluir
          </button>
        )}
        <span className="grow" />
        <button className="btn ghost" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn primary" disabled={!t.title?.trim()} onClick={() => onSave({ ...t, link: parseLink(linkText) })}>
          Salvar
        </button>
      </div>
    </div>
  )
}

function AdoPanel({ onImport, onAgent, configured, goSettings }: { onImport: (w: AdoWorkItem) => void; onAgent: (w: AdoWorkItem) => void; configured: boolean; goSettings: () => void }) {
  const { toast, settings } = useApp()
  const [scope, setScope] = useState<'mine' | 'sprint' | 'recent'>('mine')
  const [items, setItems] = useState<AdoWorkItem[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newType, setNewType] = useState('Task')

  const load = async () => {
    if (!configured) return
    setLoading(true)
    try {
      setItems(await call<AdoWorkItem[]>('ado:items', { scope }))
      setErr(null)
    } catch (e) {
      setErr(String(e))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, configured])

  const states = useMemo(() => [...new Set([...(items ?? []).map((i) => i.state), ...COMMON_STATES])], [items])

  return (
    <div className="card" style={{ position: 'sticky', top: 0 }} data-tour="tasks-ado">
      <div className="row" style={{ padding: '14px 14px 10px', borderBottom: '1px solid var(--line)' }}>
        <svg width="16" height="16" viewBox="0 0 24 24">
          <path fill="currentColor" d="M22 5.6v12.2l-5 4.1-7.8-2.8v2.8L4.8 16.2l12.7 1V6.3zm-4.2.6L10.6 1.8v2.9L4 6.6 2 9.2v5.9l2.8 1.1V8.7z" />
        </svg>
        <b className="h2" style={{ fontSize: 13 }}>
          Azure DevOps
        </b>
        <span className="muted mono" style={{ fontSize: 11 }}>
          {settings?.ado.org}
          {settings?.ado.project ? '/' + settings.ado.project : ''}
        </span>
        <span className="grow" />
        <button className="btn sm ghost icon" onClick={() => void load()} title="Atualizar">
          <RefreshCw size={12} className={loading ? 'spin' : ''} />
        </button>
        <button className="btn sm ghost icon" onClick={() => setCreating(!creating)} title="Novo work item">
          <Plus size={13} />
        </button>
      </div>
      {!configured ? (
        <div style={{ padding: 16 }}>
          <Empty>
            Configure a organização e um PAT para ver seus work items.
            <div style={{ marginTop: 10 }}>
              <button className="btn" onClick={goSettings}>
                <Settings2 size={12} /> Configurar
              </button>
            </div>
          </Empty>
        </div>
      ) : (
        <>
          <div style={{ padding: '10px 14px' }}>
            <Tabs
              value={scope}
              onChange={setScope}
              items={[
                { id: 'mine', label: 'Meus abertos' },
                { id: 'sprint', label: 'Sprint atual' },
                { id: 'recent', label: 'Recentes' }
              ]}
            />
          </div>
          {creating && (
            <div className="row" style={{ padding: '0 14px 10px' }}>
              <select className="select" style={{ width: 110 }} value={newType} onChange={(e) => setNewType(e.target.value)}>
                {['Task', 'Bug', 'User Story', 'Product Backlog Item'].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <input className="input" placeholder="título" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
              <button
                className="btn primary"
                disabled={!newTitle.trim()}
                onClick={async () => {
                  try {
                    const w = await call<AdoWorkItem>('ado:create', { input: { title: newTitle, type: newType } })
                    toast(`Criado #${w.id}`)
                    setNewTitle('')
                    setCreating(false)
                    void load()
                  } catch (e) {
                    toast(String(e), true)
                  }
                }}
              >
                Criar
              </button>
            </div>
          )}
          {err && <div style={{ padding: '0 14px 14px', color: 'var(--err)', fontSize: 12 }}>{err}</div>}
          <div style={{ maxHeight: '62vh', overflow: 'auto' }}>
            {items?.length === 0 && <div className="muted" style={{ padding: 14 }}>Nada por aqui.</div>}
            {items?.map((w) => (
              <div key={w.id} className="list-row" style={{ alignItems: 'flex-start' }}>
                <span style={{ width: 3, alignSelf: 'stretch', borderRadius: 3, background: TYPE_COLOR[w.type] ?? 'var(--ink-3)' }} />
                <div className="grow">
                  <div className="row mono" style={{ fontSize: 11 }}>
                    <span className="muted">
                      {w.type} #{w.id}
                    </span>
                    <span className="grow" />
                    <select
                      className="ctx-select"
                      value={w.state}
                      onChange={async (e) => {
                        try {
                          const up = await call<AdoWorkItem>('ado:update', { id: w.id, patch: { state: e.target.value } })
                          setItems((xs) => xs?.map((x) => (x.id === w.id ? up : x)) ?? null)
                        } catch (err) {
                          toast(String(err), true)
                        }
                      }}
                    >
                      {states.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div style={{ fontSize: 13, margin: '3px 0 6px' }}>{w.title}</div>
                  <div className="row gap4">
                    <button className="btn sm" onClick={() => void open.url(w.url)}>
                      <ExternalLink size={11} /> abrir
                    </button>
                    <button className="btn sm" onClick={() => onImport(w)}>
                      <ListPlus size={11} /> tarefa
                    </button>
                    <button className="btn sm" onClick={() => onAgent(w)}>
                      <Bot size={11} /> agente
                    </button>
                    <span className="grow" />
                    {w.remaining != null && <span className="muted mono" style={{ fontSize: 10.5 }}>{w.remaining}h rest.</span>}
                    <span className="muted mono" style={{ fontSize: 10.5 }} title={w.iteration ?? ''}>
                      <Link2 size={9} /> {ago(w.changed)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
