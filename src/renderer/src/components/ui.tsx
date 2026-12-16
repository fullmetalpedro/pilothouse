import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { AgentSession } from '@shared/types'

export function Dot({ s }: { s: Pick<AgentSession, 'status' | 'attention'> }) {
  const cls = s.attention === 'asking' ? 'ask' : s.status
  return <span className={'dot ' + cls} title={s.attention === 'asking' ? 'aguardando você' : s.status} />
}

export function Switch({ on, onChange, title }: { on: boolean; onChange: (v: boolean) => void; title?: string }) {
  return <span className={'switch' + (on ? ' on' : '')} title={title} onClick={() => onChange(!on)} role="switch" aria-checked={on} />
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: ReactNode }[] }) {
  return (
    <div className="tabs">
      {items.map((i) => (
        <div key={i.id} className={'tab' + (i.id === value ? ' active' : '')} onClick={() => onChange(i.id)}>
          {i.label}
        </div>
      ))}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

export function PageHead({ eyebrow, title, sub, children }: { eyebrow?: string; title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="grow">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="h1" style={{ marginTop: eyebrow ? 6 : 0 }}>
          {title}
        </h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {children}
    </div>
  )
}

export function Drawer({ onClose, children, head }: { onClose: () => void; children: ReactNode; head: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drawer">
        <div className="drawer-head row" style={{ alignItems: 'flex-start' }}>
          <div className="grow">{head}</div>
          <button className="btn ghost icon" onClick={onClose} title="Fechar (Esc)">
            <X size={16} />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
      </div>
    </>
  )
}

export function Modal({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="modal">{children}</div>
    </>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      {label}
      {children}
      {hint && <span className="muted" style={{ fontSize: 11.5, fontFamily: 'var(--sans)' }}>{hint}</span>}
    </label>
  )
}

/** Markdown leve: blocos de código, `inline`, **negrito**. Sem HTML cru. */
export function Md({ text }: { text: string }) {
  const parts = text.split(/```[\w-]*\n?/)
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <pre key={i}>{p.replace(/\n$/, '')}</pre>
        ) : (
          <span key={i}>
            {p.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((t, j) =>
              t.startsWith('`') && t.endsWith('`') && t.length > 2 ? <code key={j}>{t.slice(1, -1)}</code> : t.startsWith('**') && t.endsWith('**') && t.length > 4 ? <b key={j}>{t.slice(2, -2)}</b> : t
            )}
          </span>
        )
      )}
    </>
  )
}
