// Painel de arquivos do chat: o que o agente leu, editou e criou nesta sessão, com as alterações
// (antes → depois) e a prévia do arquivo: markdown, código/texto, imagem, vídeo, áudio, PDF, HTML, CSV.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, FolderOpen, X } from 'lucide-react'
import { call, open } from '../api'
import { Rich, fileUrl, SANDBOX_CSP } from './Rich'
import { useT, tn, locale } from '../i18n'
import type { ChatItem } from './Chat'

export interface TouchedFile {
  path: string
  name: string
  dir: string
  op: 'edit' | 'write' | 'read'
  edits: { old?: string; new?: string; ts: string; op: string }[]
  last: string
}

const RANK = { read: 0, edit: 1, write: 2 } as const

/** Arquivos tocados, do mais recente para o mais antigo. Criar > editar > ler. */
export function touchedFiles(items: ChatItem[], root?: string): TouchedFile[] {
  const m = new Map<string, TouchedFile>()
  for (const it of items) {
    if (!it.path || !it.op) continue
    const key = it.path.replace(/\\/g, '/').toLowerCase()
    const f =
      m.get(key) ??
      ({ path: it.path, name: it.path.split(/[\\/]/).pop() ?? it.path, dir: rel(it.path, root), op: it.op, edits: [], last: it.ts } as TouchedFile)
    if (RANK[it.op] > RANK[f.op]) f.op = it.op
    if (it.op !== 'read') f.edits.push({ old: it.old, new: it.new, ts: it.ts, op: it.op })
    f.last = it.ts
    m.set(key, f)
  }
  return [...m.values()].sort((a, b) => (a.op === 'read') !== (b.op === 'read') ? (a.op === 'read' ? 1 : -1) : b.last.localeCompare(a.last))
}

function rel(p: string, root?: string) {
  const dir = p.split(/[\\/]/).slice(0, -1).join('/')
  if (!root) return dir
  const r = root.replace(/\\/g, '/').replace(/\/$/, '')
  const d = dir.replace(/\\/g, '/')
  return d.toLowerCase().startsWith(r.toLowerCase()) ? d.slice(r.length).replace(/^\//, '') || '.' : d
}

const ext = (p: string) => (p.split('.').pop() ?? '').toLowerCase()
const IMG = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif']
const VID = ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'ogv']
const AUD = ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac']
type Kind = 'image' | 'video' | 'audio' | 'pdf' | 'md' | 'html' | 'csv' | 'json' | 'text'
export function previewKind(p: string): Kind {
  const e = ext(p)
  if (IMG.includes(e)) return 'image'
  if (VID.includes(e)) return 'video'
  if (AUD.includes(e)) return 'audio'
  if (e === 'pdf') return 'pdf'
  if (e === 'md' || e === 'markdown' || e === 'mdx') return 'md'
  if (e === 'html' || e === 'htm') return 'html'
  if (e === 'csv' || e === 'tsv') return 'csv'
  if (e === 'json') return 'json'
  return 'text'
}

export function FilePanel({ files, selected, onSelect, onClose, live }: { files: TouchedFile[]; selected: string | null; onSelect: (p: string | null) => void; onClose: () => void; live: boolean }) {
  const t = useT()
  const cur = files.find((f) => f.path === selected) ?? null
  const changed = files.filter((f) => f.op !== 'read')
  const read = files.filter((f) => f.op === 'read')
  return (
    <aside className="files-panel">
      <div className="fp-head">
        {cur ? (
          <>
            <span className="link" onClick={() => onSelect(null)}>
              ← {t('todos')}
            </span>
            <span className="fp-name ellipsis" title={cur.path}>
              {cur.name}
            </span>
            <button className="btn sm ghost icon" title={t('Mostrar na pasta')} onClick={() => void open.reveal(cur.path)}>
              <FolderOpen size={12} />
            </button>
            <button className="btn sm ghost icon" title={t('Abrir fora do app')} onClick={() => void open.path(cur.path)}>
              <ExternalLink size={12} />
            </button>
          </>
        ) : (
          <>
            <span className="fp-title">{t('Arquivos')}</span>
            <span className="muted mono-s">{live ? t('acompanhando') : `${changed.length} · ${read.length}`}</span>
            <span className="grow" />
          </>
        )}
        <button className="btn sm ghost icon" title={t('Esconder painel')} onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      {cur ? (
        <FileView f={cur} live={live} />
      ) : files.length === 0 ? (
        <div className="fp-empty muted">{t('Nada lido ou editado ainda. Quando o agente mexer em arquivos, eles aparecem aqui.')}</div>
      ) : (
        <div className="fp-list">
          {changed.length > 0 && <div className="fp-sec">{t('alterados')}</div>}
          {changed.map((f) => (
            <FileRow key={f.path} f={f} onClick={() => onSelect(f.path)} />
          ))}
          {read.length > 0 && <div className="fp-sec">{t('lidos')}</div>}
          {read.map((f) => (
            <FileRow key={f.path} f={f} onClick={() => onSelect(f.path)} />
          ))}
        </div>
      )}
    </aside>
  )
}

function FileRow({ f, onClick }: { f: TouchedFile; onClick: () => void }) {
  const t = useT()
  const badge = f.op === 'write' ? '+' : f.op === 'edit' ? '±' : '·'
  return (
    <div className="fp-row click" onClick={onClick} title={f.path}>
      <span className={'fp-op ' + f.op}>{badge}</span>
      <span className="fp-n ellipsis">{f.name}</span>
      <span className="fp-d ellipsis">{f.dir}</span>
      {f.edits.length > 1 && <span className="fp-c">{tn(f.edits.length, '{n} edição', '{n} edições')}</span>}
    </div>
  )
}

function FileView({ f, live }: { f: TouchedFile; live: boolean }) {
  const t = useT()
  const hasDiff = f.edits.some((e) => e.op === 'edit')
  const [tab, setTab] = useState<'diff' | 'file'>(hasDiff ? 'diff' : 'file')
  useEffect(() => setTab(f.edits.some((e) => e.op === 'edit') ? 'diff' : 'file'), [f.path]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="fp-tabs text-tabs">
        {hasDiff && (
          <span className={tab === 'diff' ? 'on' : ''} onClick={() => setTab('diff')}>
            {t('alterações')}
          </span>
        )}
        <span className={tab === 'file' ? 'on' : ''} onClick={() => setTab('file')}>
          {t('arquivo')}
        </span>
        <span className="grow" />
        <span className="fp-path ellipsis" title={f.path}>
          {f.dir}
        </span>
      </div>
      <div className="fp-body">{tab === 'diff' ? <Diffs f={f} /> : <Preview path={f.path} stamp={live ? f.last : ''} />}</div>
    </>
  )
}

function Diffs({ f }: { f: TouchedFile }) {
  const t = useT()
  return (
    <div className="diffs">
      {[...f.edits].reverse().map((e, i) => (
        <div key={i} className="diff">
          <div className="diff-h mono-s muted">{e.op === 'write' ? t('criado') : t('edição')} · {new Date(e.ts).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}</div>
          <DiffLines a={e.old ?? ''} b={e.new ?? ''} />
        </div>
      ))}
    </div>
  )
}

/** Diff de linhas (LCS); para trechos grandes mostra antes/depois inteiros. */
function DiffLines({ a, b }: { a: string; b: string }) {
  const rows = useMemo(() => lineDiff(a, b), [a, b])
  return (
    <pre className="diff-body">
      {rows.map((r, i) => (
        <div key={i} className={'dl ' + r[0]}>
          <span className="dm">{r[0] === 'add' ? '+' : r[0] === 'del' ? '−' : ' '}</span>
          {r[1] || ' '}
        </div>
      ))}
    </pre>
  )
}

export function lineDiff(a: string, b: string): ['add' | 'del' | 'eq', string][] {
  const A = a ? a.split('\n') : []
  const B = b ? b.split('\n') : []
  if (A.length * B.length > 250_000) return [...A.map((l) => ['del', l] as ['del', string]), ...B.map((l) => ['add', l] as ['add', string])]
  const n = A.length
  const m = B.length
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out: ['add' | 'del' | 'eq', string][] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      out.push(['eq', A[i]])
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push(['del', A[i++]])
    else out.push(['add', B[j++]])
  }
  while (i < n) out.push(['del', A[i++]])
  while (j < m) out.push(['add', B[j++]])
  return out
}

interface Prev {
  size: number
  binary: boolean
  truncated: boolean
  text: string | null
}

/** Prévia pelo tipo do arquivo. `stamp` muda a cada edição → relê. */
export function Preview({ path, stamp }: { path: string; stamp?: string }) {
  const t = useT()
  const kind = previewKind(path)
  const [p, setP] = useState<Prev | null>(null)
  const [err, setErr] = useState('')
  const [code, setCode] = useState(false)
  const bust = useRef(0)
  useEffect(() => {
    bust.current++
    setErr('')
    if (kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'pdf') return
    let off = false
    call<Prev>('file:preview', { path })
      .then((r) => !off && setP(r))
      .catch((e) => !off && setErr(String(e)))
    return () => {
      off = true
    }
  }, [path, stamp, kind])
  const url = fileUrl(path) + (stamp ? `?v=${bust.current}` : '')
  if (err) return <div className="fp-empty muted">{err}</div>
  if (kind === 'image') return <div className="pv-media"><img src={url} alt="" /></div>
  if (kind === 'video') return <div className="pv-media"><video src={url} controls preload="metadata" /></div>
  if (kind === 'audio') return <div className="pv-media"><audio src={url} controls /></div>
  if (kind === 'pdf') return <iframe className="pv-frame" title="pdf" src={url} />
  if (!p) return <div className="fp-empty muted">{t('carregando…')}</div>
  if (p.binary || p.text == null) return <div className="fp-empty muted">{t('Arquivo binário ({size}): abra fora do app.', { size: fmtSize(p.size) })}</div>
  const note = p.truncated ? <div className="pv-note muted">{t('Arquivo grande: mostrando o começo.')}</div> : null
  const toggle = (
    <div className="pv-toggle">
      <span className="link" onClick={() => setCode(!code)}>
        {code ? t('ver renderizado') : t('ver código')}
      </span>
    </div>
  )
  if (kind === 'md' && !code)
    return (
      <div className="pv-md">
        {toggle}
        <Rich text={p.text} />
        {note}
      </div>
    )
  if (kind === 'html' && !code)
    return (
      <>
        {toggle}
        <iframe className="pv-frame" title="html" sandbox="allow-scripts" srcDoc={SANDBOX_CSP + p.text} />
      </>
    )
  if (kind === 'csv' && !code)
    return (
      <div className="pv-csv">
        {toggle}
        <CsvTable text={p.text} tab={ext(path) === 'tsv'} />
        {note}
      </div>
    )
  let text = p.text
  if (kind === 'json') {
    try {
      text = JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      /* mostra como está */
    }
  }
  return (
    <>
      {(kind === 'md' || kind === 'html' || kind === 'csv') && toggle}
      <Code text={text} />
      {note}
    </>
  )
}

function Code({ text }: { text: string }) {
  const lines = text.split('\n')
  const w = String(lines.length).length
  return (
    <pre className="pv-code">
      {lines.map((l, i) => (
        <div key={i}>
          <span className="ln" style={{ width: `${w + 1}ch` }}>
            {i + 1}
          </span>
          {l || ' '}
        </div>
      ))}
    </pre>
  )
}

function CsvTable({ text, tab }: { text: string; tab: boolean }) {
  const rows = text
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(0, 300)
    .map((l) => splitCsv(l, tab ? '\t' : l.includes(';') && !l.includes(',') ? ';' : ','))
  const [h, ...body] = rows
  return (
    <div className="rich">
      <table>
        <thead>
          <tr>{h?.map((c, i) => <th key={i}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {body.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function splitCsv(line: string, sep: string) {
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"'
        i++
      } else q = !q
    } else if (c === sep && !q) {
      out.push(cur)
      cur = ''
    } else cur += c
  }
  out.push(cur)
  return out
}
const fmtSize = (n: number) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : n > 1e3 ? Math.round(n / 1e3) + ' KB' : n + ' B')
