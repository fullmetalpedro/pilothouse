// Links e caminhos no chat: URLs e caminhos de arquivo viram clicáveis, e links ganham
// um cartão de prévia (miniatura do YouTube, Open Graph dos sites), como no WhatsApp/Discord.
import { createContext, memo, useContext, useEffect, useState, type ReactNode } from 'react'
import { Play } from 'lucide-react'
import { call, open } from '../api'
import { t } from '../i18n'

/** Pasta da sessão (para caminhos relativos) e se o chat mostra prévias. */
export const LinkCtx = createContext<{ base?: string; previews?: boolean }>({})
export const useLinkCtx = () => useContext(LinkCtx)

const EXT = 'md|mdx|txt|ts|tsx|js|jsx|mjs|cjs|json|jsonc|py|rs|go|java|kt|cs|cpp|cc|c|h|hpp|rb|php|swift|sql|sh|ps1|bat|toml|ya?ml|xml|html?|css|scss|svg|png|jpe?g|gif|webp|mp4|mov|webm|mp3|wav|pdf|csv|log|lock|ini|cfg|conf|vue|svelte|dart|lua|ipynb|tf|proto|gradle|env'
const SEG = String.raw`[\w.@+~-]+`
const LINE = String.raw`(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)?`
const WIN = String.raw`[A-Za-z]:[\\/](?:[^\s"'<>|*?\x60\\/:]+[\\/])*[^\s"'<>|*?\x60\\/:]*`
const UNIX = String.raw`(?:~|/(?:Users|home|tmp|var|etc|opt|usr|mnt|Volumes|private|srv|root))(?:/${SEG})+/?`
const REL = String.raw`(?:\.{1,2}[\\/])?(?:${SEG}[\\/])+${SEG}\.(?:${EXT})(?![\w])`
const BARE = String.raw`${SEG}\.(?:${EXT})(?![\w])`
const BEFORE = String.raw`(?<![\w/\\.:@#?&=%~-])`
/** Caminho em texto corrido: absoluto ou relativo com pasta (`src/app.ts:12`). */
export const PATH_RE = new RegExp(`${BEFORE}(?:${WIN}|${UNIX}|${REL})${LINE}`, 'g')
/** Dentro de `código`: aceita também um nome solto (`README.md`). */
const CODE_PATH = new RegExp(`^(?:${WIN}|${UNIX}|${REL}|${BARE})${LINE}$`)
const NOT_FILES = /^(node|next|nuxt|vue|three|express|d3|chart|react|deno|nest|ember|backbone|p5|socket\.io|alpine|solid|preact|htmx|moment|lodash)\.js$/i
export const URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]]+[^\s<>"'`)\].,;:!?]/g

/** Tira pontuação final que costuma colar no caminho ("veja src/a.ts."). */
export const trimPath = (p: string) => p.replace(/[.,;:!?)\]]+$/, '')
export const isCodePath = (s: string) => CODE_PATH.test(s) && !NOT_FILES.test(s)

/** Abre um caminho citado: arquivo vai para o painel lateral; pasta abre no explorador. */
export async function openPath(raw: string, base?: string) {
  const clean = trimPath(raw).replace(/(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)$/, '').replace(/^file:\/\/\/?/, '')
  const abs = /^([a-zA-Z]:[\\/]|\/|\\\\|~)/.test(clean)
  const path = abs || !base ? clean : base.replace(/[\\/]+$/, '') + '/' + clean.replace(/^\.[\\/]/, '')
  try {
    const r = await call<{ kind: 'file' | 'dir' | 'missing'; path: string }>('path:kind', { path })
    if (r.kind === 'file') window.dispatchEvent(new CustomEvent('ph:file', { detail: r.path }))
    else if (r.kind === 'dir') void open.path(r.path)
    else window.dispatchEvent(new CustomEvent('ph:toast', { detail: { msg: t('Não encontrei {caminho}', { caminho: clean }), err: true } }))
  } catch (e) {
    window.dispatchEvent(new CustomEvent('ph:toast', { detail: { msg: String(e), err: true } }))
  }
}

/** Texto simples (mensagem do usuário) com URLs e caminhos clicáveis. */
export function Linkify({ text }: { text: string }) {
  const { base } = useLinkCtx()
  const re = new RegExp(`${URL_RE.source}|${PATH_RE.source}`, 'g')
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(re)) {
    const raw = m[0].startsWith('http') ? m[0] : trimPath(m[0])
    if (m.index! > last) out.push(text.slice(last, m.index))
    out.push(
      raw.startsWith('http') ? (
        <a key={m.index} className="ulink" title={raw} onClick={() => void open.url(raw)}>
          {raw}
        </a>
      ) : (
        <a key={m.index} className="ulink fpath" title={raw} onClick={() => void openPath(raw, base)}>
          {raw}
        </a>
      )
    )
    last = m.index! + raw.length
  }
  if (last < text.length) out.push(text.slice(last))
  return <>{out}</>
}

/** URLs para prévia: fora de blocos de código, sem localhost, no máximo 3. */
export function previewUrls(text: string): string[] {
  const plain = text.replace(/```[\s\S]*?(```|$)/g, '').replace(/`[^`\n]*`/g, '')
  const seen = new Set<string>()
  for (const m of plain.matchAll(URL_RE)) {
    const u = m[0]
    if (/^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(u)) continue
    seen.add(u)
    if (seen.size >= 3) break
  }
  return [...seen]
}

interface Preview {
  url: string
  kind: 'video' | 'page' | 'image'
  site: string
  title: string
  description: string
  image?: string | null
}
const cache = new Map<string, Promise<Preview | null>>()
const fetchPreview = (url: string) => {
  if (!cache.has(url)) cache.set(url, call<Preview>('link:preview', { url }).catch(() => null))
  return cache.get(url)!
}

export function LinkCards({ text }: { text: string }) {
  const urls = previewUrls(text)
  if (!urls.length) return null
  return (
    <div className="lcards">
      {urls.map((u) => (
        <LinkCard key={u} url={u} />
      ))}
    </div>
  )
}

const LinkCard = memo(function LinkCard({ url }: { url: string }) {
  const [p, setP] = useState<Preview | null>(null)
  const [imgOk, setImgOk] = useState(true)
  useEffect(() => {
    let off = false
    // espera o texto parar de mudar: durante o streaming a URL ainda pode estar pela metade
    const h = setTimeout(() => void fetchPreview(url).then((r) => !off && setP(r)), 500)
    return () => {
      off = true
      clearTimeout(h)
    }
  }, [url])
  if (!p) return null
  const img = p.image && imgOk ? p.image : null
  if (p.kind === 'image') {
    return img ? <img className="lc-image" src={img} alt="" loading="lazy" onClick={() => void open.url(url)} onError={() => setImgOk(false)} /> : null
  }
  const video = p.kind === 'video'
  return (
    <a className={'lcard' + (video ? ' video' : '')} title={url} onClick={() => void open.url(url)}>
      {video && img && (
        <span className="lc-thumb">
          <img src={img} alt="" loading="lazy" onError={() => setImgOk(false)} />
          <span className="lc-play">
            <Play size={18} fill="currentColor" />
          </span>
        </span>
      )}
      <span className="lc-body">
        <span className="lc-site">{p.site}</span>
        {p.title && <span className="lc-title">{p.title}</span>}
        {p.description && <span className="lc-desc">{p.description}</span>}
      </span>
      {!video && img && <img className="lc-img" src={img} alt="" loading="lazy" onError={() => setImgOk(false)} />}
    </a>
  )
})
