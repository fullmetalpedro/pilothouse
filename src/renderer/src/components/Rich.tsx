// Respostas ricas no chat: markdown completo (títulos, listas, tabelas, links, imagens),
// gráficos em ```chart (JSON → SVG nativo) e animações/visuais em ```html e ```svg (iframe isolado).
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Marked, type Tokens } from 'marked'
import { convertFileSrc } from '@tauri-apps/api/core'
import { open } from '../api'
import { t } from '../i18n'
import { PATH_RE, isCodePath, openPath, trimPath, useLinkCtx, LinkCards } from './Links'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const isAbs = (p: string) => /^([a-zA-Z]:[\\/]|\/|\\\\)/.test(p)
/** Caminho local vira URL do protocolo asset (imagens/vídeos do disco); http(s) passa direto. */
export function fileUrl(p: string) {
  if (/^https?:\/\//i.test(p) || p.startsWith('data:')) return p
  try {
    return convertFileSrc(p.replace(/^file:\/\/\/?/, ''))
  } catch {
    return p
  }
}

const md = new Marked({ gfm: true, breaks: true })
const pathAt = new RegExp('^(?:' + PATH_RE.source + ')')
const pathLink = (p: string, inner: string) => `<a data-path="${esc(p)}" class="fpath" title="${esc(p)}">${inner}</a>`
md.use({
  // caminhos de arquivo no texto corrido viram clicáveis (src/app.ts:12, C:\\repo\\x.md, ~/notas)
  extensions: [
    {
      name: 'fpath',
      level: 'inline',
      start(src: string) {
        PATH_RE.lastIndex = 0
        return PATH_RE.exec(src)?.index
      },
      tokenizer(src: string) {
        const m = pathAt.exec(src)
        if (!m) return undefined
        const raw = trimPath(m[0])
        return { type: 'fpath', raw, text: raw }
      },
      renderer(tok) {
        return pathLink(tok.text as string, esc(tok.text as string))
      }
    }
  ],
  renderer: {
    codespan(tok: Tokens.Codespan) {
      // o texto do codespan já vem escapado pelo marked
      const raw = tok.text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      return isCodePath(raw) ? pathLink(raw, `<code>${tok.text}</code>`) : `<code>${tok.text}</code>`
    },
    // HTML cru do agente aparece como texto (nada de script no app)
    html(t: Tokens.HTML | Tokens.Tag) {
      return esc(t.text)
    },
    link(t: Tokens.Link) {
      const href = t.href || ''
      const text = this.parser.parseInline(t.tokens)
      if (isAbs(href) || /^file:/i.test(href)) return pathLink(href, text)
      if (!/^(https?:|mailto:)/i.test(href)) return isCodePath(href) ? pathLink(href, text) : text
      return `<a href="${esc(href)}" data-ext="1" title="${esc(href)}">${text}</a>`
    },
    image(t: Tokens.Image) {
      const src = t.href || ''
      if (!/^https?:/i.test(src) && !isAbs(src) && !src.startsWith('data:image/')) return esc(t.text || '')
      return `<img src="${esc(fileUrl(src))}" alt="${esc(t.text || '')}" loading="lazy" />`
    }
  }
})

type Seg = { kind: 'md'; text: string } | { kind: 'chart' | 'html' | 'svg' | 'mermaid'; text: string }
const SPECIAL = /```(chart|html|svg|mermaid)[ \t]*\n([\s\S]*?)(?:```|$)/g

function split(text: string): Seg[] {
  const out: Seg[] = []
  let last = 0
  for (const m of text.matchAll(SPECIAL)) {
    if (m.index! > last) out.push({ kind: 'md', text: text.slice(last, m.index) })
    out.push({ kind: m[1] as 'chart' | 'html' | 'svg' | 'mermaid', text: m[2] })
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push({ kind: 'md', text: text.slice(last) })
  return out
}

function onLink(e: React.MouseEvent, base?: string) {
  const el = e.target as HTMLElement
  const p = el.closest('a[data-path]')
  if (p) {
    e.preventDefault()
    void openPath(p.getAttribute('data-path') || '', base)
    return
  }
  const a = el.closest('a[data-ext]') as HTMLAnchorElement | null
  if (!a) return
  e.preventDefault()
  void open.url(a.getAttribute('href') || '')
}

export const Rich = memo(function Rich({ text }: { text: string }) {
  const segs = useMemo(() => split(text), [text])
  const { base, previews } = useLinkCtx()
  return (
    <div className="rich" onClick={(e) => onLink(e, base)}>
      {segs.map((s, i) =>
        s.kind === 'md' ? (
          <div key={i} dangerouslySetInnerHTML={{ __html: md.parse(s.text, { async: false }) as string }} />
        ) : s.kind === 'chart' ? (
          <Chart key={i} src={s.text} />
        ) : s.kind === 'mermaid' ? (
          xychart(s.text) ? <Chart key={i} src={xychart(s.text)!} /> : <Mermaid key={i} src={s.text} />
        ) : (
          <Sandbox key={i} kind={s.kind} src={s.text} />
        )
      )}
      {previews && <LinkCards text={text} />}
    </div>
  )
})

// ---------- gráficos ----------
interface Spec {
  type?: 'bar' | 'line' | 'area' | 'pie' | 'donut'
  title?: string
  labels?: (string | number)[]
  series?: { name?: string; data: number[] }[]
  data?: number[]
  unit?: string
}
const COLORS = ['var(--ink)', 'var(--live)', 'var(--ask)', 'var(--ink-3)', 'var(--err)', 'var(--idle)']

function nice(max: number) {
  if (max <= 0) return 1
  const p = Math.pow(10, Math.floor(Math.log10(max)))
  const f = max / p
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p
}
const fmt = (n: number) => (Math.abs(n) >= 1000 ? (n / 1000).toFixed(n % 1000 ? 1 : 0) + 'k' : String(Math.round(n * 100) / 100))

export function Chart({ src }: { src: string }) {
  let spec: Spec
  try {
    spec = JSON.parse(src)
  } catch {
    return <pre>{src}</pre>
  }
  const series = spec.series ?? (spec.data ? [{ name: '', data: spec.data }] : [])
  const labels = spec.labels ?? series[0]?.data.map((_, i) => i + 1) ?? []
  const type = spec.type ?? 'bar'
  const W = 600
  const H = 240
  const pad = { l: 40, r: 12, t: 12, b: 28 }
  const iw = W - pad.l - pad.r
  const ih = H - pad.t - pad.b

  let body: React.ReactNode
  if (type === 'pie' || type === 'donut') {
    const vals = series[0]?.data ?? []
    const total = vals.reduce((a, b) => a + Math.max(0, b), 0) || 1
    const cx = 120
    const cy = H / 2
    const r = 92
    let a0 = -Math.PI / 2
    body = (
      <>
        {vals.map((v, i) => {
          const a1 = a0 + (Math.max(0, v) / total) * Math.PI * 2
          const large = a1 - a0 > Math.PI ? 1 : 0
          const d = `M${cx},${cy} L${cx + r * Math.cos(a0)},${cy + r * Math.sin(a0)} A${r},${r} 0 ${large} 1 ${cx + r * Math.cos(a1)},${cy + r * Math.sin(a1)} Z`
          a0 = a1
          return (
            <path key={i} d={d} fill={COLORS[i % COLORS.length]} stroke="var(--panel)" strokeWidth={2} className="ch-anim">
              <title>{`${labels[i]}: ${v}${spec.unit ?? ''}`}</title>
            </path>
          )
        })}
        {type === 'donut' && <circle cx={cx} cy={cy} r={r * 0.58} fill="var(--panel)" />}
        {vals.map((v, i) => (
          <g key={'l' + i} transform={`translate(260, ${28 + i * 20})`}>
            <rect width={10} height={10} y={-9} fill={COLORS[i % COLORS.length]} />
            <text x={16} className="ch-t">{`${labels[i]} · ${v}${spec.unit ?? ''} (${Math.round((v / total) * 100)}%)`}</text>
          </g>
        ))}
      </>
    )
  } else {
    const all = series.flatMap((s) => s.data)
    const max = nice(Math.max(0, ...all))
    const min = Math.min(0, ...all)
    const span = max - min || 1
    const y = (v: number) => pad.t + ih - ((v - min) / span) * ih
    const n = Math.max(1, labels.length)
    const step = iw / n
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => min + f * span)
    body = (
      <>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="ch-t">
              {fmt(t)}
            </text>
          </g>
        ))}
        {labels.map((l, i) => (
          <text key={i} x={pad.l + step * i + step / 2} y={H - 8} textAnchor="middle" className="ch-t">
            {String(l).slice(0, 10)}
          </text>
        ))}
        {type === 'bar'
          ? series.map((s, si) => {
              const bw = (step * 0.7) / series.length
              return s.data.map((v, i) => (
                <rect key={si + '-' + i} className="ch-anim" x={pad.l + step * i + step * 0.15 + bw * si} y={Math.min(y(v), y(0))} width={bw} height={Math.abs(y(v) - y(0))} fill={COLORS[si % COLORS.length]} rx={1.5}>
                  <title>{`${s.name ? s.name + ' · ' : ''}${labels[i]}: ${v}${spec.unit ?? ''}`}</title>
                </rect>
              ))
            })
          : series.map((s, si) => {
              const pts = s.data.map((v, i) => `${pad.l + step * i + step / 2},${y(v)}`)
              const c = COLORS[si % COLORS.length]
              return (
                <g key={si}>
                  {type === 'area' && <polygon points={`${pad.l + step / 2},${y(0)} ${pts.join(' ')} ${pad.l + step * (s.data.length - 1) + step / 2},${y(0)}`} fill={c} opacity={0.15} />}
                  <polyline points={pts.join(' ')} fill="none" stroke={c} strokeWidth={2} className="ch-line" />
                  {s.data.map((v, i) => (
                    <circle key={i} cx={pad.l + step * i + step / 2} cy={y(v)} r={3} fill={c}>
                      <title>{`${s.name ? s.name + ' · ' : ''}${labels[i]}: ${v}${spec.unit ?? ''}`}</title>
                    </circle>
                  ))}
                </g>
              )
            })}
      </>
    )
  }
  return (
    <figure className="chart">
      {spec.title && <figcaption>{spec.title}</figcaption>}
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={spec.title ?? t('gráfico')}>
        {body}
      </svg>
      {series.length > 1 && type !== 'pie' && type !== 'donut' && (
        <div className="ch-legend">
          {series.map((s, i) => (
            <span key={i}>
              <i style={{ background: COLORS[i % COLORS.length] }} />
              {s.name}
            </span>
          ))}
        </div>
      )}
    </figure>
  )
}

// ---------- HTML/SVG isolado (animações, canvas, visualizações) ----------
/** Sem rede e sem arquivos locais: o visual do agente só desenha (scripts e estilos inline, imagens data:). */
export const SANDBOX_CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:">`
let seq = 0
export function Sandbox({ kind, src }: { kind: 'html' | 'svg'; src: string }) {
  const id = useRef(`sb${++seq}`).current
  const [h, setH] = useState(kind === 'svg' ? 200 : 260)
  const [code, setCode] = useState(false)
  useEffect(() => {
    const f = (e: MessageEvent) => {
      if (e.data && e.data.phSandbox === id && typeof e.data.h === 'number') setH(Math.min(560, Math.max(60, e.data.h)))
    }
    window.addEventListener('message', f)
    return () => window.removeEventListener('message', f)
  }, [id])
  const cs = getComputedStyle(document.documentElement)
  const v = (n: string) => cs.getPropertyValue(n).trim()
  const doc = `<!doctype html><html><head><meta charset="utf-8">${SANDBOX_CSP}<style>
    :root{color-scheme:${document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'}}
    html,body{margin:0;background:${v('--panel-2')};color:${v('--ink')};font:13px/1.5 ${v('--sans') || 'sans-serif'}}
    body{padding:12px;overflow:auto} svg{max-width:100%;height:auto}
  </style></head><body>${src}<script>
    const post=()=>parent.postMessage({phSandbox:${JSON.stringify(id)},h:document.documentElement.scrollHeight},'*');
    addEventListener('load',post); new ResizeObserver(post).observe(document.body); setTimeout(post,50);
  </script></body></html>`
  return (
    <figure className="sandbox">
      <div className="sb-bar">
        <span>{kind === 'svg' ? 'svg' : 'html'} · {t('isolado')}</span>
        <span className="link" onClick={() => setCode(!code)}>
          {code ? t('ver visual') : t('ver código')}
        </span>
      </div>
      {code ? <pre>{src}</pre> : <iframe title="visual" sandbox="allow-scripts" srcDoc={doc} style={{ height: h }} />}
    </figure>
  )
}

// ---------- mermaid ----------
/** `xychart-beta` vira o gráfico nativo (mais leve e no tema do app). */
export function xychart(src: string): string | null {
  if (!/^\s*xychart(-beta)?\b/.test(src)) return null
  const title = src.match(/title\s+"([^"]*)"/)?.[1]
  const xs = src.match(/x-axis\s*\[([^\]]*)\]/)?.[1]
  const labels = xs ? xs.split(',').map((x) => x.trim().replace(/^"|"$/g, '')) : undefined
  const series: { name: string; data: number[] }[] = []
  let type: 'bar' | 'line' = 'bar'
  for (const m of src.matchAll(/^\s*(bar|line)\s*(?:"([^"]*)")?\s*\[([^\]]*)\]/gm)) {
    if (!series.length) type = m[1] as 'bar' | 'line'
    series.push({ name: m[2] ?? '', data: m[3].split(',').map((n) => Number(n.trim()) || 0) })
  }
  if (!series.length) return null
  return JSON.stringify({ type, title, labels, series })
}

let mm: Promise<typeof import('mermaid').default> | null = null
let mmSeq = 0
/** Diagramas mermaid: a biblioteca só carrega quando aparece o primeiro diagrama. */
export function Mermaid({ src }: { src: string }) {
  const [svg, setSvg] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    let off = false
    const dark = document.documentElement.dataset.theme !== 'light'
    mm ??= import('mermaid').then((m) => {
      m.default.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'neutral', fontFamily: 'Inter Tight, sans-serif' })
      return m.default
    })
    mm.then((m) => m.render(`mm${++mmSeq}`, src))
      .then((r) => !off && setSvg(r.svg))
      .catch((e) => !off && setErr(String(e?.message ?? e)))
    return () => {
      off = true
    }
  }, [src])
  if (err) return <pre>{src}</pre>
  return <figure className="chart mermaid" dangerouslySetInnerHTML={{ __html: svg || '<div class="muted" style="font-size:12px">…</div>' }} />
}
