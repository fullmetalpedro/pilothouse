import { useEffect, useRef, useState } from 'react'
import { on } from '../api'
import { useApp } from '../store'
import { applyTheme, KIND_GLYPH } from '../theme'
import type { Activation } from '@shared/types'
import { t } from '../i18n'

type Item = Activation & { key: string; bye?: boolean }

const LIFE = 4500
const MAX = 3

/** Ativações recentes (skill, regra, MCP…): cada uma vive alguns segundos e some. */
export function useActivations() {
  const [items, setItems] = useState<Item[]>([])
  const recent = useRef(new Map<string, number>())

  useEffect(
    () =>
      on<Activation[]>('activation', (acts) => {
        const now = Date.now()
        const fresh = acts.filter((a) => {
          // a mesma coisa na mesma sessão aparece uma vez a cada 30 s; MCP, uma vez por servidor a cada minuto
          const k = a.kind === 'mcp' ? `${a.sessionId}|mcp|${a.name.split(/›|__/)[0].trim()}` : `${a.sessionId}|${a.kind}|${a.name}`
          const last = recent.current.get(k) ?? 0
          if (now - last < (a.kind === 'mcp' ? 60_000 : 30_000)) return false
          recent.current.set(k, now)
          return true
        })
        if (!fresh.length) return
        const add = fresh.map((a, i) => ({ ...a, key: `${now}-${i}-${a.name}` }))
        setItems((cur) => [...cur, ...add].slice(-MAX))
        for (const it of add) {
          setTimeout(() => setItems((cur) => cur.map((x) => (x.key === it.key ? { ...x, bye: true } : x))), LIFE)
          setTimeout(() => setItems((cur) => cur.filter((x) => x.key !== it.key)), LIFE + 500)
        }
      }),
    []
  )
  return items
}

// verbos curtos em português (chaves de tradução); t() na hora de mostrar
const VERB: Record<string, string> = {
  skill: 'usou',
  rule: 'seguiu',
  memory: 'lembrou',
  mcp: 'chamou',
  subagent: 'delegou a',
  hook: 'hook'
}

function short(a: Activation) {
  const n = a.kind === 'rule' ? a.name.split(/[\\/]/).pop()! : a.kind === 'mcp' ? a.name.replace(/^mcp__/, '').replace('__', ' › ') : a.name.split(':').pop()!
  return n
}

export function Notice({ a, demo }: { a: Item; demo?: boolean }) {
  return (
    <div className={'notice' + (a.bye ? ' bye' : '') + (demo ? ' demo' : '')} title={[a.repo, a.detail].filter(Boolean).join(' · ')}>
      {KIND_GLYPH[a.kind] ?? '·'} {VERB[a.kind] ? t(VERB[a.kind]) : a.kind} {short(a)}
    </div>
  )
}

/** Avisos dentro do app: texto mono pequeno no canto inferior direito. */
export function Notices() {
  const items = useActivations()
  const { tour } = useApp()
  return (
    <div className="notices" data-tour="acts">
      {tour === 'main' && items.length === 0 && <Notice demo a={{ key: 'demo', sessionId: '', session: '', repo: '', agent: '', kind: 'skill', name: 'code-review', ts: '' }} />}
      {items.map((a) => (
        <Notice key={a.key} a={a} />
      ))}
    </div>
  )
}

/** Janela HUD (fora do app): transparente, sempre no topo, sem cliques. */
export function Hud({ corner }: { corner: string }) {
  const [c, setC] = useState(corner)
  const items = useActivations()
  useEffect(() => {
    const offs = [on<string>('theme', (t) => applyTheme(t)), on<string>('hud:corner', setC)]
    return () => offs.forEach((f) => f())
  }, [])
  const cls = ['hud-wrap', c.startsWith('bottom') ? 'bottom' : 'top', c.endsWith('left') ? 'left' : 'right'].join(' ')
  const list = c.startsWith('bottom') ? items : [...items].reverse()
  return (
    <div className={cls}>
      {list.map((a) => (
        <Notice key={a.key} a={a} />
      ))}
    </div>
  )
}
