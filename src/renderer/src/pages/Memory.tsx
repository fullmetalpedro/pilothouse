import { useEffect, useMemo, useState } from 'react'
import { Plus, Save, Trash2, FolderOpen, Send, Brain, Search } from 'lucide-react'
import { useApp, useLoad } from '../store'
import { call, open } from '../api'
import { Empty, Field, Modal } from '../components/ui'
import { ago, short, AGENT_LABEL } from '../util'
import type { MemoryItem } from '@shared/types'
import { TRASH } from '../os'
import { t } from '../i18n'

const SOURCE: Record<string, string> = { pilothouse: 'Suas notas e ditados', 'claude-code': 'Claude Code', codex: 'Codex', gemini: 'Gemini' }
const ORDER = ['pilothouse', 'claude-code', 'codex', 'gemini']

const TYPE_LABEL: Record<string, string> = { user: 'usuário', feedback: 'feedback', project: 'projeto', reference: 'referência', transcript: 'transcrição', note: 'nota', index: 'índice', rules: 'instruções' }

const sourceLabel = (a: string) => (SOURCE[a] ? t(SOURCE[a]) : a)
const typeLabel = (k: string) => (TYPE_LABEL[k] ? t(TYPE_LABEL[k]) : k)

export function MemoryPage() {
  const { snap, toast } = useApp()
  const mem = useLoad<MemoryItem[]>('memory:list', undefined, ['transcripts:changed'])
  const [agent, setAgent] = useState('all')
  const [type, setType] = useState('all')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [draft, setDraft] = useState<MemoryItem | null>(null)
  const [exporting, setExporting] = useState(false)

  const list = useMemo(
    () =>
      (mem.data ?? [])
        .filter((m) => (agent === 'all' || m.agent === agent) && (type === 'all' || m.type === type) && (!q || (m.title + m.description + m.content + m.tags.join(' ')).toLowerCase().includes(q.toLowerCase())))
        .sort((a, b) => ORDER.indexOf(a.agent) - ORDER.indexOf(b.agent) || b.modified.localeCompare(a.modified)),
    [mem.data, agent, type, q]
  )
  const current = (mem.data ?? []).find((m) => m.id === sel) ?? null
  useEffect(() => setDraft(current ? { ...current } : null), [sel, mem.data]) // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const m of mem.data ?? []) c[m.agent] = (c[m.agent] ?? 0) + 1
    return c
  }, [mem.data])

  // quem escreveu memória (conexões agente → memória)
  const writers = useMemo(() => snap.sessions.filter((s) => s.memoryWrites.length).slice(0, 8), [snap])
  const types = [...new Set((mem.data ?? []).map((m) => m.type))]

  async function save() {
    if (!draft) return
    try {
      const out = await call<MemoryItem>('memory:save', { item: draft })
      toast(t('Memória salva'))
      await mem.reload()
      setSel(out.id)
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
              <Brain size={16} />
              <b className="h2">{t('Memória')}</b>
              <span className="grow" />
              <button
                className="btn sm primary"
                data-tour="mem-new"
                onClick={() => {
                  setSel(null)
                  setDraft({ id: '', agent: 'pilothouse', scope: 'global', title: '', description: '', path: null, content: '', modified: '', editable: true, type: 'note', tags: [] })
                }}
              >
                <Plus size={12} /> {t('nova')}
              </button>
            </div>
            <div className="row" style={{ position: 'relative' }} data-tour="mem-filter">
              <Search size={13} style={{ position: 'absolute', left: 10, color: 'var(--ink-3)' }} />
              <input className="input" style={{ paddingLeft: 30 }} placeholder={t('buscar na memória…')} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="row">
              <select className="select" value={agent} onChange={(e) => setAgent(e.target.value)}>
                <option value="all">{t('de todos os lugares ({n})', { n: (mem.data ?? []).length })}</option>
                {(['pilothouse', 'claude-code', 'codex', 'gemini'] as const).filter((a) => counts[a]).map((a) => (
                  <option key={a} value={a}>
                    {sourceLabel(a)} ({counts[a]})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="left-list" data-tour="mem-list">
            {list.map((m, i) => (
              <div key={m.id}>
              {(i === 0 || list[i - 1].agent !== m.agent) && <div className="list-group">{sourceLabel(m.agent)}</div>}
              <div key={m.id} className={'list-row' + (sel === m.id ? ' active' : '')} style={{ alignItems: 'flex-start' }} onClick={() => setSel(m.id)}>
                <div className="grow">
                  <div className="row gap4">
                    <span className="chip k-memory" style={{ height: 18, fontSize: 10 }}>
                      {typeLabel(m.type)}
                    </span>
                    <span className="grow" />
                    <span className="muted mono" style={{ fontSize: 10.5 }}>
                      {ago(m.modified)}
                    </span>
                  </div>
                  <div className="ellipsis" style={{ fontWeight: 600, marginTop: 4 }}>
                    {m.title}
                  </div>
                  <div className="muted ellipsis" style={{ fontSize: 12 }}>
                    {m.description || m.content.slice(0, 120)}
                  </div>
                  <div className="muted mono ellipsis" style={{ fontSize: 10.5, marginTop: 2 }}>
                    {m.scope}
                  </div>
                </div>
              </div>
              </div>
            ))}
            {list.length === 0 && <div className="muted" style={{ padding: 16 }}>{mem.loading ? t('lendo memórias…') : t('Nada encontrado.')}</div>}
          </div>
        </div>

        <div className="right">
          {!draft ? (
            <div className="col gap16">
              <div>
                <div className="eyebrow">{t('memória')}</div>
                <h1 className="h1" style={{ marginTop: 6 }}>
                  {t('O que suas IAs lembram')}
                </h1>
                <p className="muted" style={{ maxWidth: 620 }}>
                  {t('Agentes guardam o que aprendem com você em arquivos de texto. Aqui você lê, corrige e apaga o que eles lembram.')}
                </p>
              </div>
              <div className="grid3">
                <div className="card pad col gap4">
                  <span className="mono muted">01</span>
                  <b>{t('Memória dos agentes')}</b>
                  <span className="muted" style={{ fontSize: 13 }}>{t('Preferências, decisões e contexto que cada agente salvou sozinho, por projeto.')}</span>
                </div>
                <div className="card pad col gap4">
                  <span className="mono muted">02</span>
                  <b>{t('Instruções globais')}</b>
                  <span className="muted" style={{ fontSize: 13 }}>{t('O que o agente lê em toda sessão (CLAUDE.md, AGENTS.md, GEMINI.md).')}</span>
                </div>
                <div className="card pad col gap4">
                  <span className="mono muted">03</span>
                  <b>{t('Suas notas e ditados')}</b>
                  <span className="muted" style={{ fontSize: 13 }}>{t('Notas da caixa de texto e transcrições de voz. Dá para exportar para um projeto.')}</span>
                </div>
              </div>
              <div className="section">
                <div className="h2" style={{ marginBottom: 10 }}>
                  {t('Conexões recentes agente → memória')}
                </div>
                {writers.length === 0 ? (
                  <Empty>{t('Nenhuma sessão recente escreveu memória.')}</Empty>
                ) : (
                  <div className="card">
                    {writers.map((s) =>
                      s.memoryWrites.map((p) => (
                        <div key={s.id + p} className="list-row" onClick={() => void open.path(p)}>
                          <span className={'agent-badge ' + s.agent}>{AGENT_LABEL[s.agent]}</span>
                          <span className="ellipsis" style={{ width: 260 }}>
                            {s.title}
                          </span>
                          <span className="muted">→</span>
                          <span className="mono ellipsis grow" style={{ fontSize: 12 }}>
                            {short(p)}
                          </span>
                          <span className="muted mono" style={{ fontSize: 10.5 }}>
                            {ago(s.lastActivity)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="col gap12">
              <div className="row">
                <span className={'agent-badge ' + draft.agent}>{AGENT_LABEL[draft.agent]}</span>
                <span className="muted mono" style={{ fontSize: 11 }}>
                  {draft.path ? short(draft.path) : draft.id ? t('memória do Pilothouse') : t('nova memória do Pilothouse')}
                </span>
                <span className="grow" />
                {draft.path && (
                  <button className="btn sm" onClick={() => void open.reveal(draft.path!)}>
                    <FolderOpen size={12} /> {t('mostrar')}
                  </button>
                )}
                {draft.agent === 'pilothouse' && draft.id && (
                  <button className="btn sm" onClick={() => setExporting(true)} title={t('Grava como memória automática do Claude Code em um projeto')}>
                    <Send size={12} /> {t('enviar ao Claude')}
                  </button>
                )}
                {draft.id && draft.editable && (
                  <button
                    className="btn sm danger"
                    onClick={async () => {
                      if (!confirm(draft.path ? t('Mover este arquivo para a {lixeira}?', { lixeira: t(TRASH) }) : t('Apagar esta memória?'))) return
                      try {
                        await call('memory:delete', { id: draft.id, path: draft.path })
                        toast(draft.path ? t('Movido para a {lixeira}', { lixeira: t(TRASH) }) : t('Apagada'))
                        setSel(null)
                        await mem.reload()
                      } catch (e) {
                        toast(String(e), true)
                      }
                    }}
                  >
                    <Trash2 size={12} /> {t('apagar')}
                  </button>
                )}
                {draft.editable && (
                  <button className="btn sm primary" onClick={() => void save()}>
                    <Save size={12} /> {t('salvar')}
                  </button>
                )}
              </div>
              {draft.agent === 'pilothouse' ? (
                <div className="grid2">
                  <Field label={t('Título')}>
                    <input className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
                  </Field>
                  <Field label={t('Tipo')}>
                    <select className="select" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
                      {['note', 'user', 'feedback', 'project', 'reference', 'transcript'].map((k) => (
                        <option key={k} value={k}>
                          {typeLabel(k)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('Descrição (uma linha)')}>
                    <input className="input" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
                  </Field>
                  <Field label={t('Tags (vírgula)')}>
                    <input className="input" value={draft.tags.join(', ')} onChange={(e) => setDraft({ ...draft, tags: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
                  </Field>
                </div>
              ) : (
                <div>
                  <h2 className="h2" style={{ fontSize: 18 }}>
                    {draft.title}
                  </h2>
                  {draft.description && <div className="muted">{draft.description}</div>}
                </div>
              )}
              <textarea className="textarea code" style={{ minHeight: '52vh' }} readOnly={!draft.editable} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} spellCheck={false} />
            </div>
          )}
        </div>
      </div>
      {exporting && draft && (
        <ExportModal
          onClose={() => setExporting(false)}
          onPick={async (dir) => {
            try {
              const f = await call<string>('memory:exportToClaude', { id: draft.id, dir })
              toast(t('Gravado em {caminho}', { caminho: short(f) }))
              setExporting(false)
              await mem.reload()
            } catch (e) {
              toast(String(e), true)
            }
          }}
        />
      )}
    </div>
  )
}

function ExportModal({ onClose, onPick }: { onClose: () => void; onPick: (dir: string) => void }) {
  const dirs = useLoad<{ dir: string; label: string }[]>('memory:projects')
  const [q, setQ] = useState('')
  return (
    <Modal onClose={onClose}>
      <div className="col gap12">
        <div className="h2">{t('Enviar para a memória do Claude Code')}</div>
        <div className="muted">{t('Escolha o projeto. Vira um arquivo .md com front-matter e uma linha no MEMORY.md — carregado nas próximas sessões daquele projeto.')}</div>
        <input className="input" placeholder={t('filtrar projetos…')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <div className="card" style={{ maxHeight: 360, overflow: 'auto' }}>
          {(dirs.data ?? [])
            .filter((d) => !q || d.label.toLowerCase().includes(q.toLowerCase()))
            .map((d) => (
              <div key={d.dir} className="list-row" onClick={() => onPick(d.dir)}>
                <span className="grow">{d.label}</span>
                <span className="muted mono ellipsis" style={{ fontSize: 10.5, maxWidth: 280 }}>
                  {d.dir.split(/[\\/]/).pop()}
                </span>
              </div>
            ))}
        </div>
      </div>
    </Modal>
  )
}
