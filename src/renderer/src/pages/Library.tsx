import { useEffect, useMemo, useState } from 'react'
import { Sparkles, ScrollText, Library as LibIcon, Plug, Webhook, Users, Plus, Save, Trash2, FolderOpen, RefreshCw, Search, FilePlus2 } from 'lucide-react'
import { useApp, useLoad } from '../store'
import { call, open } from '../api'
import { Empty, Field, Modal, Switch, Tabs } from '../components/ui'
import { ago, short, AGENT_LABEL } from '../util'
import type { Catalog, LibraryRule, SkillInfo, RuleFile } from '@shared/types'
import { TRASH } from '../os'
import { t, tn, locale } from '../i18n'

/** t() com nós React no lugar dos {marcadores}: tx('Fica em {dir}', { dir: <code>…</code> }). */
function tx(pt: string, nodes: Record<string, React.ReactNode>) {
  return t(pt)
    .split(/(\{\w+\})/)
    .map((part, i) => {
      const k = /^\{(\w+)\}$/.exec(part)?.[1]
      return k && k in nodes ? <span key={i}>{nodes[k]}</span> : part
    })
}

type Tab = 'skills' | 'rules' | 'tools'

const EXPLAIN: Record<Tab, string> = {
  skills: 'Habilidades que o agente chama quando a tarefa pede: um nome, quando usar e as instruções.',
  rules: 'Instruções que o agente lê sempre, em todo projeto ou só num repositório (CLAUDE.md, AGENTS.md, regras).',
  tools: 'O que os agentes conseguem acionar: servidores MCP, hooks, subagentes, comandos e plugins.'
}

export function LibraryPage() {
  const cat = useLoad<Catalog>('catalog:get')
  const [tab, setTab] = useState<Tab>(() => {
    const v = localStorage.getItem('ph.libtab')
    return v === 'rules' || v === 'tools' ? v : 'skills'
  })
  const [ruleView, setRuleView] = useState<'files' | 'library'>('files')
  const c = cat.data
  return (
    <div className="page flush" style={{ flexDirection: 'column' }}>
      <div className="row" style={{ padding: '18px 24px 12px', borderBottom: '1px solid var(--line)' }}>
        <div className="grow">
          <h1 className="h1" style={{ fontSize: 22 }}>
            {t('Skills & Regras')}
          </h1>
          <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
            {t(EXPLAIN[tab])}
          </div>
        </div>
        <span data-tour="lib-tabs">
        <Tabs
          value={tab}
          onChange={(v) => {
            setTab(v)
            localStorage.setItem('ph.libtab', v)
          }}
          items={[
            { id: 'skills', label: <><Sparkles size={12} /> Skills {c ? c.skills.length : ''}</> },
            { id: 'rules', label: <><ScrollText size={12} /> {t('Regras')} {c ? c.rules.length : ''}</> },
            { id: 'tools', label: <><Plug size={12} /> {t('Ferramentas')}</> }
          ]}
        />
        </span>
        <button className="btn sm ghost icon" title={t('Recarregar catálogo')} onClick={() => void cat.reload()}>
          <RefreshCw size={12} />
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {!c ? (
          <div className="page">{cat.error ? <Empty>{cat.error}</Empty> : <div className="muted">{t('lendo catálogo…')}</div>}</div>
        ) : tab === 'skills' ? (
          <SkillsTab skills={c.skills} reload={cat.reload} />
        ) : tab === 'rules' ? (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <div className="row" style={{ padding: '10px 24px', borderBottom: '1px solid var(--line)' }}>
              <div className="seg">
                <span className={ruleView === 'files' ? 'on' : ''} onClick={() => setRuleView('files')}>
                  {t('nos agentes e repositórios')}
                </span>
                <span className={ruleView === 'library' ? 'on' : ''} onClick={() => setRuleView('library')}>
                  <LibIcon size={11} style={{ verticalAlign: -1 }} /> {t('biblioteca do app')}
                </span>
              </div>
              <span className="muted" style={{ fontSize: 12 }}>
                {ruleView === 'files' ? t('Os arquivos de instrução que os agentes já leem hoje.') : t('Regras guardadas no app e publicadas nos repositórios que você escolher.')}
              </span>
            </div>
            <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>{ruleView === 'files' ? <RulesTab rules={c.rules} reload={cat.reload} /> : <LibraryTab />}</div>
          </div>
        ) : (
          <div className="page">
            <div className="h2 row" style={{ marginBottom: 10 }}>
              <Plug size={15} /> {t('Servidores MCP')} <span className="muted mono" style={{ fontSize: 12 }}>{c.mcp.length}</span>
            </div>
            <Table
              head={[t('servidor'), t('agente'), t('escopo'), t('transporte'), t('comando / url'), t('usos')]}
              rows={c.mcp.map((m) => [<b className="mono">{m.name}</b>, AGENT_LABEL[m.agent], m.scope, m.transport, <span className="mono ellipsis" title={m.command} style={{ maxWidth: 380, display: 'inline-block' }}>{m.command}</span>, <span className="mono">{m.uses || ''}</span>])}
            />
            <div className="h2 row" style={{ margin: '28px 0 10px' }}>
              <Webhook size={15} /> Hooks <span className="muted mono" style={{ fontSize: 12 }}>{c.hooks.length}</span>
            </div>
            {c.hooks.length === 0 ? <Empty>{t('Nenhum hook configurado. Em Conexões → Celular você pode instalar os hooks de atenção do Pilothouse.')}</Empty> : <Table head={[t('evento'), 'matcher', t('comando'), t('origem')]} rows={c.hooks.map((h) => [<b className="mono">{h.event}</b>, h.matcher, <span className="mono" style={{ fontSize: 11.5 }}>{h.command}</span>, h.source])} />}
            <div className="h2 row" style={{ margin: '28px 0 10px' }}>
              <Users size={15} /> {t('Subagentes')}
            </div>
            {c.agents.length === 0 ? <Empty>{t('Nenhum subagente customizado (~/.claude/agents ou .claude/agents nos repos).')}</Empty> : <Table head={[t('nome'), t('descrição'), t('origem')]} rows={c.agents.map((a) => [<b className="mono click" onClick={() => void open.path(a.path)}>{a.name}</b>, a.description, a.source])} />}
            <div className="h2" style={{ margin: '28px 0 10px' }}>{t('Comandos (slash)')}</div>
            {c.commands.length === 0 ? <Empty>{t('Nenhum comando customizado.')}</Empty> : <Table head={[t('comando'), t('descrição'), t('origem')]} rows={c.commands.map((a) => [<b className="mono" onClick={() => void open.path(a.path)}>/{a.name}</b>, a.description, a.source])} />}
            <div className="h2" style={{ margin: '28px 0 10px' }}>Plugins</div>
            <Table head={['plugin', 'marketplace', t('ativo')]} rows={c.plugins.map((p) => [<b className="mono">{p.name}</b>, p.marketplace, p.enabled ? t('sim') : t('não')])} />
          </div>
        )}
      </div>
    </div>
  )
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="card" style={{ overflow: 'hidden' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} className="eyebrow" style={{ textAlign: 'left', padding: '10px 12px', borderBottom: '1px solid var(--line)', background: 'var(--panel-2)', fontWeight: 400 }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} style={{ padding: '8px 12px', borderBottom: '1px solid var(--line)', verticalAlign: 'top' }}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------- skills ----------------

function SkillsTab({ skills, reload }: { skills: SkillInfo[]; reload: () => Promise<unknown> }) {
  const { snap, toast } = useApp()
  const [q, setQ] = useState('')
  const [src, setSrc] = useState('all')
  const [sel, setSel] = useState<SkillInfo | null>(null)
  const [draft, setDraft] = useState<{ name: string; description: string; body: string; scope: string; path?: string } | null>(null)
  const sources = [...new Set(skills.map((s) => s.source.split(':')[0]))]
  const list = skills.filter((s) => (src === 'all' || s.source.startsWith(src)) && (!q || (s.name + s.description).toLowerCase().includes(q.toLowerCase())))
  const max = Math.max(1, ...skills.map((s) => s.uses))

  useEffect(() => {
    if (!sel) return
    if (!sel.path) {
      setDraft(null)
      return
    }
    call<{ name: string; description: string; body: string }>('studio:readSkill', { path: sel.path }).then((r) => setDraft({ ...r, scope: 'user', path: sel.path }))
  }, [sel])

  const usedIn = useMemo(() => (sel ? snap.sessions.filter((s) => Object.keys(s.skills).some((k) => k === sel.name || k.split(':').pop() === sel.name.split(':').pop())).slice(0, 10) : []), [sel, snap])

  return (
    <div className="split">
      <div className="left">
        <div className="left-head">
          <div className="row">
            <div className="row grow" style={{ position: 'relative' }}>
              <Search size={13} style={{ position: 'absolute', left: 10, color: 'var(--ink-3)' }} />
              <input className="input" style={{ paddingLeft: 30 }} placeholder={t('buscar skills…')} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <button
              className="btn primary"
              data-tour="lib-new"
              onClick={() => {
                setSel(null)
                setDraft({ name: '', description: '', body: t('# Instruções\n\nQuando usar:\n- \n\nPassos:\n1. \n'), scope: 'user' })
              }}
            >
              <Plus size={13} /> {t('nova')}
            </button>
          </div>
          <div className="row wrap gap4">
            <span className={'chip click' + (src === 'all' ? ' on' : '')} onClick={() => setSrc('all')}>
              {t('todas')}
            </span>
            {sources.map((s) => (
              <span key={s} className={'chip click' + (src === s ? ' on' : '')} onClick={() => setSrc(s)}>
                {s}
              </span>
            ))}
          </div>
        </div>
        <div className="left-list" data-tour="lib-list">
          {list.map((s) => (
            <div key={s.name + s.path} className={'list-row' + (sel === s ? ' active' : '')} style={{ alignItems: 'flex-start' }} onClick={() => setSel(s)}>
              <div className="grow">
                <div className="row">
                  <b className="mono ellipsis grow" style={{ fontSize: 12.5 }}>
                    {s.name}
                  </b>
                  <span className="mono muted" style={{ fontSize: 11 }}>
                    {s.uses || ''}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: 12, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                  {s.description}
                </div>
                <div className="row" style={{ marginTop: 5 }}>
                  <span className="chip" style={{ height: 18, fontSize: 10 }}>
                    {s.source}
                  </span>
                  <div className="bar grow">
                    <i style={{ width: `${(s.uses / max) * 100}%` }} />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="right">
        {!draft && !sel && (
          <div className="col gap12" style={{ maxWidth: 640 }}>
            <div className="eyebrow">Studio</div>
            <h2 className="h1" style={{ fontSize: 24 }}>
              {t('Crie skills para seus agentes')}
            </h2>
            <p className="muted">
              {tx('Uma skill é um {arquivo} com nome, descrição (o que faz o agente chamá-la) e instruções. Skills de usuário ficam em {usuario} e valem para todos os projetos; skills de projeto ficam em {projeto} do repo e vão junto no git.', {
                arquivo: <span className="mono">SKILL.md</span>,
                usuario: <span className="mono">~/.claude/skills</span>,
                projeto: <span className="mono">.claude/skills</span>
              })}
            </p>
            <div className="grid2">
              <div className="card pad">
                <div className="mono" style={{ fontSize: 26, fontWeight: 600 }}>{skills.length}</div>
                <div className="muted">{t('skills disponíveis')}</div>
              </div>
              <div className="card pad">
                <div className="mono" style={{ fontSize: 26, fontWeight: 600 }}>{skills.reduce((a, s) => a + s.uses, 0)}</div>
                <div className="muted">{t('chamadas registradas')}</div>
              </div>
            </div>
          </div>
        )}
        {sel && !sel.path && (
          <div className="col gap12">
            <h2 className="h1" style={{ fontSize: 22 }}>{sel.name}</h2>
            <div className="muted">{sel.description}</div>
            <div className="chip">{sel.source} · {tn(sel.uses, '{n} uso', '{n} usos')} · {t('último: {quando}', { quando: ago(sel.lastUsed) })}</div>
            <div className="muted">{t('Esta skill é embutida no Claude Code; não há arquivo para editar.')}</div>
            <UsedIn sessions={usedIn} />
          </div>
        )}
        {draft && (
          <div className="col gap12">
            <div className="row">
              <div className="h2 grow">{draft.path ? t('Editar skill') : t('Nova skill')}</div>
              {draft.path && (
                <>
                  <button className="btn sm" onClick={() => void open.reveal(draft.path!)}>
                    <FolderOpen size={12} /> {t('pasta')}
                  </button>
                  <button
                    className="btn sm danger"
                    onClick={async () => {
                      if (!confirm(t('Mover a pasta desta skill para a {lixeira}?', { lixeira: t(TRASH) }))) return
                      try {
                        await call('studio:deleteSkill', { path: draft.path })
                        toast(t('Skill movida para a {lixeira}', { lixeira: t(TRASH) }))
                        setDraft(null)
                        setSel(null)
                        await reload()
                      } catch (e) {
                        toast(String(e), true)
                      }
                    }}
                  >
                    <Trash2 size={12} /> {t('apagar')}
                  </button>
                </>
              )}
              <button
                className="btn sm primary"
                disabled={!draft.name.trim() || !draft.description.trim()}
                onClick={async () => {
                  try {
                    const p = await call<string>('studio:saveSkill', { ...draft, path: draft.path ?? null })
                    toast(t('Skill salva em {caminho}', { caminho: short(p) }))
                    setDraft({ ...draft, path: p })
                    await reload()
                  } catch (e) {
                    toast(String(e), true)
                  }
                }}
              >
                <Save size={12} /> {t('salvar')}
              </button>
            </div>
            <div className="grid2">
              <Field label={t('Nome')} hint={t('vira o nome da pasta (kebab-case)')}>
                <input className="input code" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder={t('revisar-pr')} />
              </Field>
              {!draft.path && (
                <Field label={t('Escopo')}>
                  <select className="select" value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value })}>
                    <option value="user">{t('Usuário (~/.claude/skills) — todos os projetos')}</option>
                    {snap.repos.map((r) => (
                      <option key={r.path} value={r.path}>
                        {t('Projeto: {nome}', { nome: r.name })}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            <Field label={t('Descrição')} hint={t('Diga O QUE faz e QUANDO usar — é isso que faz o agente escolher a skill.')}>
              <textarea className="textarea" rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            </Field>
            <Field label={t('Instruções (markdown)')}>
              <textarea className="textarea code" style={{ minHeight: '42vh' }} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} spellCheck={false} />
            </Field>
            {sel && <UsedIn sessions={usedIn} />}
          </div>
        )}
      </div>
    </div>
  )
}

function UsedIn({ sessions }: { sessions: { id: string; title: string; repoName: string | null; lastActivity: string }[] }) {
  const { setOpenSession } = useApp()
  if (!sessions.length) return null
  return (
    <div>
      <div className="eyebrow" style={{ margin: '8px 0' }}>{t('Usada recentemente em')}</div>
      <div className="card">
        {sessions.map((s) => (
          <div key={s.id} className="list-row" onClick={() => setOpenSession(s.id)}>
            <span className="grow ellipsis">{s.title}</span>
            <span className="muted mono" style={{ fontSize: 11 }}>
              {s.repoName} · {ago(s.lastActivity)}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------- arquivos de regras ----------------

function RulesTab({ rules, reload }: { rules: RuleFile[]; reload: () => Promise<unknown> }) {
  const { snap, toast } = useApp()
  const [sel, setSel] = useState<RuleFile | null>(null)
  const [content, setContent] = useState('')
  const [dirty, setDirty] = useState(false)
  const [creating, setCreating] = useState(false)
  const groups: [string, RuleFile[]][] = [
    ['global', rules.filter((r) => r.scope === 'global')],
    ['projeto', rules.filter((r) => r.scope === 'project' || r.scope === 'local')],
    ['memória', rules.filter((r) => r.scope === 'memory')]
  ]
  useEffect(() => {
    if (!sel) return
    call<string>('file:read', { path: sel.path }).then((text) => {
      setContent(text)
      setDirty(false)
    })
  }, [sel])

  return (
    <div className="split">
      <div className="left">
        <div className="left-head">
          <div className="row">
            <span className="muted grow" style={{ fontSize: 12 }}>
              {t('CLAUDE.md, AGENTS.md, GEMINI.md, .claude/rules — e quantas sessões carregaram cada um.')}
            </span>
            <button className="btn sm primary" onClick={() => setCreating(true)}>
              <FilePlus2 size={12} /> {t('novo')}
            </button>
          </div>
        </div>
        <div className="left-list">
          {groups.map(([g, list]) =>
            list.length ? (
              <div key={g}>
                <div className="eyebrow" style={{ padding: '12px 12px 6px' }}>{t(g)}</div>
                {list.map((r) => (
                  <div key={r.path} className={'list-row' + (sel?.path === r.path ? ' active' : '')} onClick={() => setSel(r)}>
                    <span className={'agent-badge ' + r.agent}>{AGENT_LABEL[r.agent]}</span>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="mono ellipsis" style={{ fontSize: 12 }}>
                        {r.repo ? r.repo + ' / ' : ''}
                        {r.path.split(/[\\/]/).pop()}
                      </div>
                      <div className="muted mono ellipsis" style={{ fontSize: 10.5 }}>
                        {short(r.path)}
                      </div>
                    </div>
                    {r.hits > 0 && <span className="chip k-rule" title={t('sessões que carregaram')}>{r.hits}×</span>}
                  </div>
                ))}
              </div>
            ) : null
          )}
        </div>
      </div>
      <div className="right">
        {!sel ? (
          <Empty>{t('Selecione um arquivo para ler e editar. As mudanças valem na próxima sessão do agente.')}</Empty>
        ) : (
          <div className="col gap12">
            <div className="row">
              <span className={'agent-badge ' + sel.agent}>{AGENT_LABEL[sel.agent]}</span>
              <span className="mono grow ellipsis">{short(sel.path)}</span>
              <span className="muted mono" style={{ fontSize: 11 }}>
                {t('{n} KB', { n: (sel.size / 1024).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })} · {ago(sel.modified)}
              </span>
              <button className="btn sm" onClick={() => void open.reveal(sel.path)}>
                <FolderOpen size={12} />
              </button>
              <button
                className="btn sm primary"
                disabled={!dirty || !sel.path.toLowerCase().endsWith('.md')}
                onClick={async () => {
                  try {
                    await call('file:write', { path: sel.path, content })
                    setDirty(false)
                    toast(t('Salvo'))
                    await reload()
                  } catch (e) {
                    toast(String(e), true)
                  }
                }}
              >
                <Save size={12} /> {t('salvar')}
              </button>
            </div>
            <textarea
              className="textarea code"
              style={{ minHeight: '64vh' }}
              value={content}
              spellCheck={false}
              onChange={(e) => {
                setContent(e.target.value)
                setDirty(true)
              }}
            />
          </div>
        )}
      </div>
      {creating && (
        <NewRuleFile
          repos={snap.repos.map((r) => ({ name: r.name, path: r.path }))}
          onClose={() => setCreating(false)}
          onDone={async (p) => {
            setCreating(false)
            await reload()
            toast(t('Criado: {caminho}', { caminho: short(p) }))
          }}
        />
      )}
    </div>
  )
}

function NewRuleFile({ repos, onClose, onDone }: { repos: { name: string; path: string }[]; onClose: () => void; onDone: (p: string) => void }) {
  const { toast } = useApp()
  const [kind, setKind] = useState<'rule' | 'claude'>('rule')
  const [target, setTarget] = useState('global')
  const [name, setName] = useState('')
  const [body, setBody] = useState(() => t('# Regra\n\n- '))
  return (
    <Modal onClose={onClose}>
      <div className="col gap12">
        <div className="h2">{t('Novo arquivo de regras')}</div>
        <Tabs value={kind} onChange={setKind} items={[{ id: 'rule', label: '.claude/rules/*.md' }, { id: 'claude', label: 'CLAUDE.md' }]} />
        <Field label={t('Onde')}>
          <select className="select" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="global">{t('Global (~/.claude)')}</option>
            {repos.map((r) => (
              <option key={r.path} value={r.path}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>
        {kind === 'rule' && (
          <>
            <Field label={t('Nome')}>
              <input className="input code" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('padroes-de-commit')} />
            </Field>
            <Field label={t('Conteúdo')}>
              <textarea className="textarea code" rows={8} value={body} onChange={(e) => setBody(e.target.value)} />
            </Field>
          </>
        )}
        <div className="row">
          <span className="grow" />
          <button
            className="btn primary"
            disabled={kind === 'rule' && !name.trim()}
            onClick={async () => {
              try {
                onDone(kind === 'rule' ? await call<string>('studio:createRuleFile', { target, name, body }) : await call<string>('studio:ensureClaudeMd', { target }))
              } catch (e) {
                toast(String(e), true)
              }
            }}
          >
            {t('Criar')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ---------------- biblioteca de regras (fica no app, sincroniza para os alvos) ----------------

function LibraryTab() {
  const { snap, toast } = useApp()
  const rules = useLoad<LibraryRule[]>('studio:rules')
  const [sel, setSel] = useState<LibraryRule | null>(null)
  const blank: LibraryRule = { id: '', name: '', description: '', body: '', targets: ['global'], alsoAgentsMd: false, enabled: true, updatedAt: '', syncedAt: null }
  const targetName = (p: string) => (p === 'global' ? t('global') : snap.repos.find((r) => r.path === p)?.name ?? p.split(/[\\/]/).pop())

  return (
    <div className="split">
      <div className="left">
        <div className="left-head">
          <div className="row">
            <span className="muted grow" style={{ fontSize: 12 }}>
              {tx('Regras guardadas no Pilothouse e publicadas como {arquivo} (e, se quiser, num bloco do AGENTS.md).', { arquivo: <span className="mono">.claude/rules/ph-*.md</span> })}
            </span>
            <button className="btn sm primary" onClick={() => setSel({ ...blank })}>
              <Plus size={12} /> {t('nova')}
            </button>
          </div>
          <button
            className="btn sm"
            onClick={async () => {
              try {
                const r = await call<{ written: string[]; removed: string[] }>('studio:syncRules')
                toast(t('Sincronizado: {escritos} escritos, {removidos} removidos', { escritos: r.written.length, removidos: r.removed.length }))
              } catch (e) {
                toast(String(e), true)
              }
            }}
          >
            <RefreshCw size={12} /> {t('sincronizar agora')}
          </button>
        </div>
        <div className="left-list">
          {(rules.data ?? []).length === 0 && <div className="muted" style={{ padding: 16 }}>{t('Nenhuma regra na biblioteca ainda.')}</div>}
          {(rules.data ?? []).map((r) => (
            <div key={r.id} className={'list-row' + (sel?.id === r.id ? ' active' : '')} onClick={() => setSel(r)} style={{ alignItems: 'flex-start' }}>
              <span className={'dot ' + (r.enabled ? 'live' : '')} style={{ marginTop: 5 }} />
              <div className="grow">
                <b>{r.name}</b>
                <div className="muted ellipsis" style={{ fontSize: 12 }}>
                  {r.description}
                </div>
                <div className="row wrap gap4" style={{ marginTop: 4 }}>
                  {r.targets.map((p) => (
                    <span key={p} className="chip k-rule" style={{ height: 18, fontSize: 10 }}>
                      {targetName(p)}
                    </span>
                  ))}
                  {r.alsoAgentsMd && <span className="chip" style={{ height: 18, fontSize: 10 }}>AGENTS.md</span>}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="right">
        {!sel ? (
          <div className="col gap12" style={{ maxWidth: 640 }}>
            <div className="eyebrow">{t('Biblioteca')}</div>
            <h2 className="h1" style={{ fontSize: 24 }}>{t('Regras que você controla daqui')}</h2>
            <p className="muted">
              {tx('Escreva uma vez, escolha onde vale (global ou repos específicos) e o Pilothouse publica e mantém os arquivos. Desativar ou apagar uma regra remove os arquivos publicados. Os agentes carregam as regras de {pasta} automaticamente.', { pasta: <span className="mono">.claude/rules</span> })}
            </p>
          </div>
        ) : (
          <div className="col gap12">
            <div className="row">
              <div className="h2 grow">{sel.id ? t('Editar regra') : t('Nova regra')}</div>
              <span className="row muted" style={{ fontSize: 12 }}>
                {t('ativa')} <Switch on={sel.enabled} onChange={(v) => setSel({ ...sel, enabled: v })} />
              </span>
              {sel.id && (
                <button
                  className="btn sm danger"
                  onClick={async () => {
                    if (!confirm(t('Apagar a regra e remover os arquivos publicados?'))) return
                    await call('studio:deleteRule', { id: sel.id })
                    setSel(null)
                    await rules.reload()
                    toast(t('Regra removida'))
                  }}
                >
                  <Trash2 size={12} />
                </button>
              )}
              <button
                className="btn sm primary"
                disabled={!sel.name.trim() || !sel.body.trim() || !sel.targets.length}
                onClick={async () => {
                  try {
                    const r = await call<LibraryRule>('studio:saveRule', { rule: sel })
                    setSel(r)
                    await rules.reload()
                    toast(t('Regra salva e publicada'))
                  } catch (e) {
                    toast(String(e), true)
                  }
                }}
              >
                <Save size={12} /> {t('salvar e publicar')}
              </button>
            </div>
            <div className="grid2">
              <Field label={t('Nome')}>
                <input className="input" value={sel.name} onChange={(e) => setSel({ ...sel, name: e.target.value })} placeholder={t('Commits em português')} />
              </Field>
              <Field label={t('Descrição')}>
                <input className="input" value={sel.description} onChange={(e) => setSel({ ...sel, description: e.target.value })} placeholder={t('quando e por que a regra vale')} />
              </Field>
            </div>
            <Field label={t('Onde vale')}>
              <div className="row wrap gap4">
                {[{ path: 'global', name: t('global (~/.claude/rules)') }, ...snap.repos.map((r) => ({ path: r.path, name: r.name }))].map((tg) => {
                  const on = sel.targets.includes(tg.path)
                  return (
                    <span key={tg.path} className={'chip click' + (on ? ' on' : '')} onClick={() => setSel({ ...sel, targets: on ? sel.targets.filter((x) => x !== tg.path) : [...sel.targets, tg.path] })}>
                      {tg.name}
                    </span>
                  )
                })}
              </div>
            </Field>
            <div className="row" style={{ fontSize: 12.5 }}>
              <Switch on={sel.alsoAgentsMd} onChange={(v) => setSel({ ...sel, alsoAgentsMd: v })} /> {t('também escrever num bloco gerenciado do AGENTS.md (Codex)')}
            </div>
            <Field label={t('Regra (markdown)')}>
              <textarea className="textarea code" style={{ minHeight: '40vh' }} value={sel.body} onChange={(e) => setSel({ ...sel, body: e.target.value })} spellCheck={false} />
            </Field>
            {sel.syncedAt && <div className="muted mono" style={{ fontSize: 11 }}>{t('publicada {quando}', { quando: ago(sel.syncedAt) })}</div>}
          </div>
        )}
      </div>
    </div>
  )
}
