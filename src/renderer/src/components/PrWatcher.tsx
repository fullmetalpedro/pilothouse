// Janela do PR Watcher: os PRs abertos da organização do Azure DevOps em quatro colunas,
// do que precisa de você agora até o que já pode entrar. Atualiza sozinha a cada 2 min e ao focar.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Minus, Square, X, RefreshCw, Search } from 'lucide-react'
import { open, win } from '../api'
import { t } from '../i18n'
import { useLoad } from '../store'
import { ago } from '../util'

interface Reviewer {
  name: string
  vote: number
  required: boolean
  me: boolean
}
interface Pr {
  id: number
  title: string
  project: string
  repo: string
  author: string
  mine: boolean
  created: string
  source: string
  target: string
  draft: boolean
  column: 'mine' | 'review' | 'conflicts' | 'ready'
  reviewers: Reviewer[]
  url: string
}

const COLS: { id: Pr['column']; label: string; hint: string }[] = [
  { id: 'mine', label: 'Esperando você', hint: 'Você revisa e ainda não votou, ou pediram mudança no seu PR.' },
  { id: 'review', label: 'Em revisão', hint: 'Aguardando outros revisores.' },
  { id: 'conflicts', label: 'Conflitos', hint: 'Não fazem merge limpo com o destino.' },
  { id: 'ready', label: 'Prontos para merge', hint: 'Aprovados, sem pedido de mudança e sem conflito.' }
]

// voto do Azure DevOps → símbolo (sem cor além do estado)
const VOTE: Record<string, [string, string]> = {
  '10': ['✓', 'aprovou'],
  '5': ['✓', 'aprovou com sugestões'],
  '0': ['·', 'ainda não votou'],
  '-5': ['~', 'esperando o autor'],
  '-10': ['✕', 'rejeitou']
}

export function PrWatcher() {
  const { data, error: err, loading: busy, reload } = useLoad<{ org: string; prs: Pr[] }>('prs:board')
  const [q, setQ] = useState('')
  const [repo, setRepo] = useState('')
  // cada carga pede todos os projetos: ao focar, só se a última tiver mais de 30 s
  const last = useRef(Date.now())
  const load = () => {
    last.current = Date.now()
    void reload()
  }
  useEffect(() => {
    const every = setInterval(load, 120_000)
    const focus = () => !busy && Date.now() - last.current > 30_000 && load()
    window.addEventListener('focus', focus)
    return () => {
      clearInterval(every)
      window.removeEventListener('focus', focus)
    }
  }, [busy])

  const repos = useMemo(() => [...new Set((data?.prs ?? []).map((p) => p.repo))].sort(), [data])
  const shown = (data?.prs ?? []).filter((p) => (!repo || p.repo === repo) && (!q || (p.title + ' ' + p.author + ' ' + p.repo + ' ' + p.id).toLowerCase().includes(q.toLowerCase())))

  return (
    <div className="prw">
      <header className="prw-bar" data-tauri-drag-region onDoubleClick={() => void win.toggleMaximize()}>
        <span className="brand-mark">{'</>'}</span>
        <b data-tauri-drag-region>{t('Pull requests')}</b>
        <span className="muted mono" data-tauri-drag-region>
          {data?.org ? `${data.org} · ${t('{n} abertos', { n: String(data.prs.length) })}` : ''}
        </span>
        <span className="grow" data-tauri-drag-region />
        <label className="prw-search">
          <Search size={12} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Buscar título, autor, #id')} />
        </label>
        <select className="ctx-inline" value={repo} onChange={(e) => setRepo(e.target.value)}>
          <option value="">{t('todos os repos')}</option>
          {repos.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <button className="btn sm ghost icon" onClick={load} title={t('Atualizar')} disabled={busy}>
          <RefreshCw size={13} className={busy ? 'spin' : ''} />
        </button>
        <div className="winbtns">
          <button className="winbtn" onClick={() => void win.minimize()} title={t('Minimizar')}>
            <Minus size={14} />
          </button>
          <button className="winbtn" onClick={() => void win.toggleMaximize()} title={t('Maximizar')}>
            <Square size={11} />
          </button>
          <button className="winbtn close" onClick={() => void win.close()} title={t('Fechar')}>
            <X size={15} />
          </button>
        </div>
      </header>

      {err && !data ? (
        <div className="prw-empty">
          <div>{err}</div>
          <div className="muted">{t('O PR Watcher usa a mesma conexão do Azure DevOps das Tarefas (Conexões → Azure DevOps).')}</div>
          <button className="btn sm" onClick={load}>
            {t('Tentar de novo')}
          </button>
        </div>
      ) : !data ? (
        <div className="prw-empty muted">{t('carregando…')}</div>
      ) : (
        <div className="prw-cols">
          {COLS.map((c) => {
            const list = shown.filter((p) => p.column === c.id)
            return (
              <section key={c.id} className={'prw-col ' + c.id}>
                <div className="prw-col-head" title={t(c.hint)}>
                  {t(c.label)} <span className="count">{list.length}</span>
                </div>
                <div className="prw-list">
                  {list.map((p) => (
                    <PrCard key={p.id} p={p} />
                  ))}
                  {!list.length && <div className="prw-none">—</div>}
                </div>
              </section>
            )
          })}
        </div>
      )}
      {err && data && <div className="prw-err">{err}</div>}
    </div>
  )
}

function PrCard({ p }: { p: Pr }) {
  return (
    <div className={'prw-card' + (p.draft ? ' draft' : '')} onClick={() => void open.url(p.url)} title={p.url}>
      <div className="prw-meta">
        <span>{p.repo}</span>
        <span>!{p.id}</span>
        {p.draft && <span>{t('rascunho')}</span>}
        <span className="grow" />
        <span>{ago(p.created)}</span>
      </div>
      <div className="prw-title">{p.title}</div>
      <div className="prw-meta">
        <span>{p.mine ? t('você') : p.author}</span>
        <span className="ellipsis">
          {p.source} → {p.target}
        </span>
      </div>
      {p.reviewers.length > 0 && (
        <div className="prw-revs">
          {p.reviewers.map((r, i) => {
            const [g, what] = VOTE[String(r.vote)] ?? VOTE['0']
            return (
              <span key={i} className={'v' + r.vote + (r.me ? ' me' : '')} title={`${r.name}: ${t(what)}${r.required ? ' · ' + t('obrigatório') : ''}`}>
                {g} {r.me ? t('você') : r.name.split(' ')[0]}
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}
