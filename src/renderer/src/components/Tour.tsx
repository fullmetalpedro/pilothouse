import { useEffect, useLayoutEffect, useState } from 'react'
import { X } from 'lucide-react'
import { useApp, type Page } from '../store'

interface Step {
  target?: string // seletor [data-tour=…]; sem alvo = cartão centralizado
  page?: Page
  eyebrow: string
  title: string
  body: string
}

const STEPS: Step[] = [
  {
    eyebrow: 'bem-vindo',
    title: 'Um painel para todos os seus agentes',
    body: 'O Pilothouse lê as sessões do Claude Code e do Codex desta máquina e mostra, ao vivo, o que cada agente está fazendo — em qual repo, em qual tarefa e com quais skills e regras. Um minuto de tour, ou pule e comece a trabalhar.'
  },
  {
    target: 'overview',
    page: 'agents',
    eyebrow: '1 · visão geral',
    title: 'Sessões agrupadas sozinhas',
    body: 'Cada repositório vira um grupo, e a tarefa é detectada pela branch ou pelo prompt (AB#123, feature/12345, PROJ-42). Ponto verde: agente trabalhando agora. Âmbar: ele está esperando você.'
  },
  {
    target: 'agent-card',
    page: 'agents',
    eyebrow: '2 · uma sessão',
    title: 'Abra para ver a linha do tempo',
    body: 'O card mostra a última ação e o que foi carregado: ✦ skill, § regra/CLAUDE.md, ⌁ MCP, ◇ subagente. Clique para ver tudo em ordem, retomar no terminal ou transformar em tarefa.'
  },
  {
    target: 'acts',
    page: 'agents',
    eyebrow: '3 · indicador ao vivo',
    title: 'Saiba na hora o que foi ativado',
    body: 'Quando um agente chama uma skill, carrega uma regra ou usa um MCP, um aviso discreto aparece aqui. Se você estiver em outro app (no Claude Desktop, por exemplo), ele aparece num canto da tela, sem roubar o foco.'
  },
  {
    target: 'nav-tasks',
    eyebrow: '4 · o dia a dia',
    title: 'Pegue um card e comece',
    body: 'Em Tarefas ficam seus itens do Azure DevOps e as tarefas internas. Um clique manda o card para um agente; as sessões entram sozinhas na tarefa certa.'
  },
  {
    target: 'composer',
    eyebrow: '5 · barra de digitação',
    title: 'Pergunte, dispare ou anote',
    body: 'Ctrl+K de qualquer lugar. Modo Agente inicia uma sessão do Claude Code no repo escolhido; Perguntar usa o contexto dos seus agentes; Nota vai para a memória. O microfone transcreve sua voz.'
  },
  {
    target: 'nav-library',
    eyebrow: '6 · skills e regras',
    title: 'Ensine seus agentes',
    body: 'Crie skills e regras aqui mesmo. As regras ficam guardadas no app e são publicadas nos repos que você escolher; dá para ver quantas vezes cada uma foi usada.'
  },
  {
    eyebrow: 'pronto',
    title: 'É isso.',
    body: 'Ctrl+B esconde a barra lateral (ela volta com o mouse na borda). Encoste no topo para minimizar ou fechar. O tour fica em Configurações, se quiser rever.'
  }
]

export function Tour() {
  const { tour, setTour, setSettings, go } = useApp()
  const [i, setI] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const step = STEPS[i]

  const close = () => {
    setTour(false)
    setI(0)
    void setSettings({ tourDone: true })
  }

  useEffect(() => {
    if (tour && step.page) go(step.page)
    document.body.dataset.tourStep = tour ? step.target ?? '' : ''
  }, [tour, i]) // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!tour) return
    const measure = () => {
      const el = step.target ? document.querySelector(`[data-tour="${step.target}"]`) : null
      const r = el?.getBoundingClientRect()
      setRect(r && r.width > 0 && r.left >= 0 && r.right <= window.innerWidth + 1 ? r : null)
    }
    measure()
    const t = setTimeout(measure, 260) // depois da troca de página
    window.addEventListener('resize', measure)
    return () => {
      clearTimeout(t)
      window.removeEventListener('resize', measure)
    }
  }, [tour, i, step.target])

  useEffect(() => {
    if (!tour) return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      else if (e.key === 'ArrowRight' || e.key === 'Enter') setI((x) => Math.min(STEPS.length - 1, x + 1))
      else if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1))
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  if (!tour) return null
  const pad = 6
  const hole = rect ? { left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 } : null
  // cartão: à direita do alvo se couber, senão abaixo/acima; sem alvo, no centro
  let pos: { left: number; top: number }
  if (!hole) pos = { left: window.innerWidth / 2 - 170, top: window.innerHeight / 2 - 120 }
  else if (hole.left + hole.width + 360 < window.innerWidth) pos = { left: hole.left + hole.width + 14, top: Math.min(Math.max(12, hole.top), window.innerHeight - 260) }
  else if (hole.top > 280) pos = { left: Math.min(Math.max(12, hole.left), window.innerWidth - 352), top: hole.top - 250 }
  else pos = { left: Math.min(Math.max(12, hole.left), window.innerWidth - 352), top: Math.min(hole.top + hole.height + 14, window.innerHeight - 260) }
  const last = i === STEPS.length - 1

  return (
    <>
      <div className="tour-block" />
      <div className="tour-hole" style={hole ?? { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0, height: 0 }} />
      <div className="tour-pop" style={pos}>
        <div className="row">
          <span className="eyebrow grow">{step.eyebrow}</span>
          <button className="btn sm ghost icon" onClick={close} title="Fechar tour (Esc)">
            <X size={13} />
          </button>
        </div>
        <div className="h2">{step.title}</div>
        <p>{step.body}</p>
        <div className="row">
          <div className="tour-dots grow">
            {STEPS.map((_, j) => (
              <i key={j} className={j === i ? 'on' : ''} />
            ))}
          </div>
          {i === 0 ? (
            <button className="btn sm ghost" onClick={close}>
              pular
            </button>
          ) : (
            <button className="btn sm ghost" onClick={() => setI(i - 1)}>
              voltar
            </button>
          )}
          <button className="btn sm primary" onClick={() => (last ? close() : setI(i + 1))}>
            {i === 0 ? 'começar' : last ? 'começar a trabalhar' : 'próximo'}
          </button>
        </div>
      </div>
    </>
  )
}
