import { useEffect, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { t } from '../i18n'
import { call } from '../api'

// Checklist da sessão: a regra do sistema pede ao agente uma lista "- [ ] …" nas demandas de várias
// etapas, repetida com "- [x]" a cada avanço. Fica presa acima do composer; o dev também marca à mão,
// e a marca dele vale por cima da do agente (guardada por sessão, no próprio app).
export interface CheckItem {
  text: string
  note?: string
  done: boolean
}

const LINE = /^[ \t]*[-*+][ \t]+\[([ xX])\][ \t]+(.+?)[ \t]*$/gm

/** A lista da resposta mais recente que tem uma (pelo menos 2 itens). */
export function lastChecklist(texts: string[]): CheckItem[] | null {
  for (let i = texts.length - 1; i >= 0; i--) {
    const items = [...texts[i].matchAll(LINE)].map((m) => item(m[1] !== ' ', clean(m[2]))).filter((x) => x.text)
    if (items.length >= 2) return items
  }
  return null
}

// o agente às vezes troca negrito/crase entre uma versão e outra: o texto puro é a chave do item
const clean = (s: string) => s.replace(/\*\*|__|`|~~/g, '').replace(/\s+/g, ' ').trim()
// "Rodar os testes — sem permissão": o comentário depois do travessão não faz parte do item
function item(done: boolean, s: string): CheckItem {
  const [text, ...note] = s.split(/\s+(?:—|--)\s+/)
  return { done, text: text.trim(), note: note.join(' — ') || undefined }
}

const load = (key: string): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}')
  } catch {
    return {}
  }
}

export function Checklist({ texts, sid, task }: { texts: string[]; sid: string; task?: string }) {
  const items = useMemo(() => lastChecklist(texts), [texts])
  const key = 'ph.check.' + sid
  const [mine, setMine] = useState(() => load(key))
  const [open, setOpen] = useState(() => localStorage.getItem('ph.checklist') !== '0')
  useEffect(() => setMine(load(key)), [key])
  if (!items) return null

  // marca manual: pelo texto do item, ou pelo começo dele se o agente acrescentou algo depois
  const manual = (it: CheckItem) => (it.text in mine ? it.text : Object.keys(mine).find((k) => it.text.startsWith(k)))
  const done = items.map((it) => {
    const k = manual(it)
    return k ? mine[k] : it.done
  })
  const n = done.filter(Boolean).length
  const next = items.find((_, i) => !done[i])
  const toggle = (it: CheckItem, v: boolean) => {
    const m = { ...mine }
    delete m[manual(it) ?? it.text]
    if (v !== it.done) m[it.text] = v // igual ao agente: não precisa de marca manual
    setMine(m)
    localStorage.setItem(key, JSON.stringify(m))
    // a mão fechou (ou reabriu) o checklist: a tarefa da sessão acompanha
    const all = items.every((x, i) => (x === it ? v : done[i]))
    if (task && all !== (n === items.length)) void call('session:done', { id: sid, taskId: task, done: all })
  }
  const flip = () => {
    setOpen(!open)
    localStorage.setItem('ph.checklist', open ? '0' : '1')
  }

  return (
    <div className={'checklist' + (n === items.length ? ' all' : '')}>
      <div className="cl-head click" onClick={flip}>
        <span className={'chev' + (open ? ' open' : '')}>
          <ChevronRight size={11} />
        </span>
        <span>{t('Checklist')}</span>
        <span className="cl-count">
          {n}/{items.length}
        </span>
        <span className="cl-bar">
          <i style={{ width: (100 * n) / items.length + '%' }} />
        </span>
        {!open && <span className="dt ellipsis">{next ? next.text : t('tudo pronto')}</span>}
      </div>
      <div className={'collapse' + (open ? ' open' : '')}>
        <div>
          <ul className="cl-list">
            {items.map((it, i) => (
              <li key={i} className={done[i] ? 'done' : ''}>
                <label>
                  <input type="checkbox" checked={done[i]} onChange={(e) => toggle(it, e.target.checked)} />
                  <span>
                    {it.text}
                    {it.note && <em className="cl-note"> — {it.note}</em>}
                  </span>
                </label>
                {manual(it) && <span className="cl-by">{t('você')}</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
