// Idiomas: português (texto-fonte), inglês e francês. A chave é a frase em português;
// cada idioma traz a versão localizada (não literal). Faltou tradução → mostra o português.
import { useSyncExternalStore } from 'react'
import { en, fr } from './dict'

export type Lang = 'pt' | 'en' | 'fr'
export type LangSetting = Lang | 'auto'

export function systemLang(): Lang {
  const l = (navigator.languages?.[0] ?? navigator.language ?? 'pt').toLowerCase()
  return l.startsWith('fr') ? 'fr' : l.startsWith('en') ? 'en' : l.startsWith('pt') ? 'pt' : 'en'
}

const stored = localStorage.getItem('ph.lang') as LangSetting | null
let lang: Lang = !stored || stored === 'auto' ? systemLang() : stored
const subs = new Set<() => void>()

export function setLang(s: LangSetting) {
  localStorage.setItem('ph.lang', s)
  const next = s === 'auto' ? systemLang() : s
  if (next === lang) return
  lang = next
  document.documentElement.lang = LOCALE[lang]
  subs.forEach((f) => f())
}
export const getLang = () => lang
export const LOCALE: Record<Lang, string> = { pt: 'pt-BR', en: 'en-US', fr: 'fr-FR' }
export const locale = () => LOCALE[lang]
document.documentElement.lang = LOCALE[lang]

const DICTS: Record<Lang, Record<string, string> | null> = { pt: null, en, fr }

/** t('Olá, {nome}', { nome }) → frase no idioma atual. */
export function t(pt: string, vars?: Record<string, string | number>): string {
  let s = DICTS[lang]?.[pt] ?? pt
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m))
  return s
}
/** Plural: tn(n, '{n} ação', '{n} ações'). */
export const tn = (n: number, one: string, many: string, vars?: Record<string, string | number>) => t(n === 1 ? one : many, { n, ...vars })

/** Rerenderiza quando o idioma muda. */
export function useLang(): Lang {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => lang
  )
}
export function useT() {
  useLang()
  return t
}

// a janela do HUD acompanha a troca feita na janela principal
window.addEventListener('storage', (e) => {
  if (e.key === 'ph.lang' && e.newValue) setLang(e.newValue as LangSetting)
})
