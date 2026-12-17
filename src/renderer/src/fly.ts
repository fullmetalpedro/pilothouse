import { useLayoutEffect, type RefObject } from 'react'

// Mensagem enviada "sai" do composer e pousa no chat (FLIP): o composer guarda onde o texto estava;
// a bolha nova nasce no lugar final e uma cópia dela voa do composer até lá.
let pending: { text: string; rect: DOMRect; at: number } | null = null

export function launch(text: string, from: HTMLElement | null) {
  if (from) pending = { text: text.trim(), rect: from.getBoundingClientRect(), at: performance.now() }
}

export function useLand(ref: RefObject<HTMLElement | null>, text: string) {
  useLayoutEffect(() => {
    const p = pending
    // só a primeira bolha com o mesmo texto, logo depois do envio (abrir a sessão nova leva um instante)
    if (!p || p.text !== text.trim() || performance.now() - p.at > 2500) return
    pending = null
    const el = ref.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // o chat corta o que sai da área dele: quem voa é uma cópia fixa por cima de tudo; a bolha real
    // fica invisível até a cópia pousar. O destino é medido depois que o chat rola até o fim.
    el.style.visibility = 'hidden'
    requestAnimationFrame(() => {
      const to = el.getBoundingClientRect()
      const ghost = el.cloneNode(true) as HTMLElement
      Object.assign(ghost.style, { position: 'fixed', left: to.left + 'px', top: to.top + 'px', width: to.width + 'px', margin: '0', zIndex: '60', visibility: 'visible', pointerEvents: 'none' })
      document.body.appendChild(ghost)
      const a = ghost.animate(
        [
          { transform: `translate(${p.rect.left - to.left}px, ${p.rect.top - to.top}px)`, background: 'transparent', borderColor: 'transparent' },
          { transform: 'none' },
        ],
        { duration: 520, easing: 'cubic-bezier(.2,.85,.25,1)' }
      )
      const done = () => {
        el.style.visibility = ''
        ghost.remove()
      }
      a.onfinish = done
      a.oncancel = done
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}
