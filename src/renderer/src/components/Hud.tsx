import { useEffect, useRef, useState } from 'react'
import { on } from '../api'
import { useApp } from '../store'
import { applyTheme, KIND_GLYPH } from '../theme'
import { KIND_LABEL } from '../util'
import type { Activation } from '@shared/types'

type Item = Activation & { key: string; bye?: boolean }

const LIFE = 6500
const MAX = 4

/** Ativações recentes (skill, regra, MCP…), cada uma vive alguns segundos e some com fade. */
export function useActivations(onNew?: (a: Activation[]) => void) {
  const [items, setItems] = useState<Item[]>([])
  const recent = useRef(new Map<string, number>())
  const cb = useRef(onNew)
  cb.current = onNew

  useEffect(
    () =>
      on<Activation[]>('activation', (acts) => {
        const now = Date.now()
        // a mesma regra/skill na mesma sessão aparece uma vez a cada 20 s
        const fresh = acts.filter((a) => {
          const k = `${a.sessionId}|${a.kind}|${a.name}`
          const last = recent.current.get(k) ?? 0
          if (now - last < 20_000) return false
          recent.current.set(k, now)
          return true
        })
        if (!fresh.length) return
        cb.current?.(fresh)
        const add = fresh.map((a, i) => ({ ...a, key: `${now}-${i}-${a.name}` }))
        setItems((cur) => [...cur, ...add].slice(-MAX))
        for (const it of add) {
          setTimeout(() => setItems((cur) => cur.map((x) => (x.key === it.key ? { ...x, bye: true } : x))), LIFE)
          setTimeout(() => setItems((cur) => cur.filter((x) => x.key !== it.key)), LIFE + 600)
        }
      }),
    []
  )
  return items
}

export function ActPill({ a, demo }: { a: Item; demo?: boolean }) {
  const what = a.kind === 'rule' ? 'contexto' : KIND_LABEL[a.kind] ?? a.kind
  return (
    <div className={'act' + (a.bye ? ' bye' : '') + (demo ? ' demo' : '')} title={a.detail ?? ''}>
      <span className="g">{KIND_GLYPH[a.kind] ?? '·'}</span>
      <span className="k">{what}</span>
      <span className="ellipsis">{a.name}</span>
      {a.repo && <span className="w ellipsis">· {a.repo}</span>}
    </div>
  )
}

/** Avisos dentro do app: no centro, logo acima da caixa de texto. */
export function ActStack() {
  const items = useActivations()
  const { tour } = useApp()
  return (
    <div className="acts" data-tour="acts">
      {tour === 'main' && items.length === 0 && <ActPill demo a={{ key: 'demo', sessionId: '', session: '', repo: 'meu-repo', agent: '', kind: 'skill', name: 'code-review', ts: '' }} />}
      {items.map((a) => (
        <ActPill key={a.key} a={a} />
      ))}
    </div>
  )
}

/** Janela HUD: transparente, sempre no topo, sem cliques. */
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
        <ActPill key={a.key} a={a} />
      ))}
    </div>
  )
}
