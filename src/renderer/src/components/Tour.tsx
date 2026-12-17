import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useApp, type Page } from '../store'
import { MOD, trash, OS_NAME } from '../os'
import { t } from '../i18n'

interface Step {
  target?: string // [data-tour=…]; sem alvo = cartão no centro
  page?: Page
  eyebrow: string
  title: string
  body: string
}
// Textos em português (chaves de tradução), traduzidos na hora de mostrar.
// Marcadores: {mod} = prefixo de atalho, {lixeira} = lixeira do sistema, {sistema} = macOS/Windows.

/** Tour geral: o dia a dia, em um minuto. */
const MAIN: Step[] = [
  {
    eyebrow: 'bem-vindo',
    title: 'Um painel para todos os seus agentes de IA',
    body: 'O Pilothouse encontra sozinho as IAs que você usa nesta máquina e mostra, ao vivo, o que cada agente está fazendo: em qual repositório, em qual tarefa e com quais skills e regras. Um minuto de tour, ou pule e comece a trabalhar.'
  },
  {
    target: 'side-tree',
    page: 'agents',
    eyebrow: '1 · organização',
    title: 'Repositório → tarefa → sessão',
    body: 'Cada repositório guarda as tarefas, e cada tarefa as sessões que trabalharam nela. O que não pertence a um repositório nem a uma tarefa vai para Geral. Quem diz a tarefa é o próprio agente, seguindo a regra do sistema.'
  },
  {
    target: 'overview',
    page: 'agents',
    eyebrow: '2 · visão geral',
    title: 'Tudo o que está rodando',
    body: 'Uma linha por sessão. Ponto verde: o agente está trabalhando agora. Âmbar: ele está esperando você.'
  },
  {
    target: 'agent-card',
    page: 'agents',
    eyebrow: '3 · uma sessão',
    title: 'Clique para abrir a conversa',
    body: 'A sessão abre como um chat: as mensagens, cada ação do agente e uma caixa para continuar a conversa dali mesmo.'
  },
  {
    target: 'acts',
    page: 'agents',
    eyebrow: '4 · indicador ao vivo',
    title: 'Saiba na hora o que foi ativado',
    body: 'Quando um agente usa uma skill (✦), segue uma regra (§), lembra algo da memória (¶) ou chama um MCP (⌁), uma linha curta aparece neste canto. Fora do app, ela aparece no canto da tela.'
  },
  {
    target: 'composer',
    page: 'agents',
    eyebrow: '5 · caixa de texto',
    title: 'Só escreva',
    body: 'Uma tarefa vira uma sessão do agente no repositório escolhido. Terminou com “?”, é uma pergunta: o agente só lê. Começou com “nota:”, vai para a memória. {mod}K de qualquer lugar.'
  },
  {
    target: 'nav-tasks',
    eyebrow: '6 · o dia a dia',
    title: 'Pegue um card e comece',
    body: 'Em Tarefas ficam seus cards (Azure DevOps, Jira ou internos). Um clique manda o card para um agente, e a sessão já nasce dentro da tarefa.'
  },
  {
    target: 'nav-library',
    eyebrow: '7 · contexto',
    title: 'Ensine seus agentes',
    body: 'Skills, regras, memória e rotinas ficam aqui. Cada seção tem um tour curto na primeira vez que você entra nela.'
  },
  {
    eyebrow: 'pronto',
    title: 'É isso.',
    body: '{mod}B esconde a barra lateral (ela volta com o mouse na borda). Encoste no topo da janela para minimizar ou fechar. Este tour fica em Configurações, se quiser rever.'
  }
]

/** Tours curtos por página, na primeira visita. */
const PAGES: Partial<Record<Page, Step[]>> = {
  tasks: [
    { target: 'tasks-board', eyebrow: 'tarefas', title: 'Seu quadro', body: 'A fazer, fazendo, feito. Arraste os cards entre as colunas. Cada card mostra as sessões de agente que trabalharam nele.' },
    { target: 'tasks-new', eyebrow: 'tarefas', title: 'Crie ou importe', body: 'Crie um card interno, ou vincule a um item do Azure DevOps ou do Jira colando o id ou o link.' },
    { target: 'tasks-ado', eyebrow: 'tarefas', title: 'Seus itens do Azure DevOps', body: 'Seus itens abertos e a sprint atual. Daqui dá para mudar o estado, importar para o quadro ou mandar direto para um agente.' }
  ],
  library: [
    { target: 'lib-tabs', eyebrow: 'skills & regras', title: 'Três coisas, três abas', body: 'Skills são habilidades que o agente chama quando precisa. Regras são instruções que ele lê sempre. Ferramentas são MCPs, hooks, subagentes e comandos.' },
    { target: 'lib-new', eyebrow: 'skills & regras', title: 'Crie aqui mesmo', body: 'Escreva o nome, quando usar e as instruções. Escolha se vale para todos os projetos ou só para um repositório.' },
    { target: 'lib-list', eyebrow: 'skills & regras', title: 'O que já existe', body: 'Tudo o que os seus agentes têm instalado, com quantas vezes cada skill foi usada. Clique para ler ou editar.' }
  ],
  memory: [
    { target: 'mem-list', eyebrow: 'memória', title: 'O que suas IAs lembram', body: 'Cada agente guarda memórias em arquivos: preferências, decisões, contexto de projeto. Aqui elas ficam juntas, agrupadas por onde vivem.' },
    { target: 'mem-filter', eyebrow: 'memória', title: 'Busque e filtre', body: 'Procure por palavra ou escolha de onde ver: suas notas, um agente específico ou as instruções globais.' },
    { target: 'mem-new', eyebrow: 'memória', title: 'Anote algo', body: 'Notas e ditados viram memória do Pilothouse, que você pode exportar para um projeto. Apagar manda o arquivo para a {lixeira}.' }
  ],
  routines: [
    { target: 'rt-new', eyebrow: 'rotinas', title: 'Agentes que trabalham sozinhos', body: 'Uma rotina é um prompt que roda num repositório, de tempos em tempos ou quando você mandar. Comece por um modelo.' },
    { target: 'rt-list', eyebrow: 'rotinas', title: 'Acompanhe', body: 'Aqui ficam as rotinas, quando rodaram e se deu erro. Você recebe uma notificação do {sistema} quando cada execução termina.' }
  ],
  transcripts: [
    { target: 'tr-head', eyebrow: 'transcrições', title: 'Sua voz vira memória', body: 'Ditados do Wispr Flow, de uma pasta sua e do microfone da caixa de texto entram aqui, agrupados por dia e ligados ao repositório e à tarefa que você mencionou.' },
    { target: 'tr-list', eyebrow: 'transcrições', title: 'Mande o que importa', body: 'Busque, filtre por origem e envie um ditado para a memória com um clique.' }
  ],
  connections: [
    { target: 'cx-accounts', eyebrow: 'conexões', title: 'Contas encontradas', body: 'As IAs com login nesta máquina aparecem sozinhas. As que não foram encontradas ficam numa linha discreta.' },
    { target: 'cx-manual', eyebrow: 'conexões', title: 'Conecte o que faltar', body: 'Adicione outra conta de um agente ou conecte qualquer serviço por chave de API. As chaves ficam criptografadas.' },
    { target: 'cx-remote', eyebrow: 'conexões', title: 'Seus agentes no celular', body: 'Ligue o servidor, leia o QR code e acompanhe as sessões pelo telefone.' }
  ],
  settings: [{ target: 'st-rule', eyebrow: 'configurações', title: 'Regra do sistema', body: 'É assim que os agentes dizem em qual tarefa estão. O texto vai para as instruções globais de cada agente; edite à vontade ou desligue.' }]
}

export function Tour() {
  const { tour, setTour, setSettings, settings, go, page } = useApp()
  const [i, setI] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const steps = tour === 'main' ? MAIN : tour ? PAGES[tour as Page] ?? [] : []
  const step = steps[Math.min(i, steps.length - 1)]
  const last = useRef('')

  // primeira visita a uma página com tour próprio (depois do tour geral)
  useEffect(() => {
    if (!settings?.tourDone || tour || !PAGES[page] || settings.toursSeen?.includes(page)) return
    const tm = setTimeout(() => setTour(page), 450)
    return () => clearTimeout(tm)
  }, [page, settings?.tourDone, settings?.toursSeen, tour]) // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    const which = tour
    setTour(null)
    setI(0)
    setRect(null)
    last.current = ''
    document.body.dataset.tourStep = ''
    if (which === 'main') void setSettings({ tourDone: true })
    else if (which) void setSettings({ toursSeen: [...new Set([...(settings?.toursSeen ?? []), which])] })
  }

  useEffect(() => {
    if (!tour || !step) return
    if (step.page) go(step.page)
    document.body.dataset.tourStep = step.target ?? ''
    // traz o alvo para a tela depois da troca de página
    const tm = setTimeout(() => document.querySelector(`[data-tour="${step.target}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 240)
    return () => clearTimeout(tm)
  }, [tour, i]) // eslint-disable-line react-hooks/exhaustive-deps

  // mede o alvo a cada quadro enquanto o tour está aberto: acompanha fades, rolagem e redimensionamento
  useEffect(() => {
    if (!tour || !step) return
    let raf = 0
    const tick = () => {
      const el = step.target ? document.querySelector(`[data-tour="${step.target}"]`) : null
      const r = el?.getBoundingClientRect()
      const ok = !!r && r.width > 2 && r.height > 2 && r.right > 0 && r.left < window.innerWidth
      const key = ok ? `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}` : 'none'
      if (key !== last.current) {
        last.current = key
        setRect(ok ? r : null)
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [tour, i, step?.target]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!tour) return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      else if (e.key === 'ArrowRight' || e.key === 'Enter') setI((x) => Math.min(steps.length - 1, x + 1))
      else if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1))
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  if (!tour || !step) return null
  const pad = 6
  const W = window.innerWidth
  const H = window.innerHeight
  const hole = rect ? { left: Math.max(4, rect.left - pad), top: Math.max(4, rect.top - pad), width: Math.min(rect.width + pad * 2, W - 8), height: Math.min(rect.height + pad * 2, H - 8) } : null
  const PW = 340
  const PH = 240
  const clampX = (x: number) => Math.min(Math.max(12, x), W - PW - 12)
  const clampY = (y: number) => Math.min(Math.max(12, y), H - PH - 12)
  let pos: { left: number; top: number }
  if (!hole) pos = { left: W / 2 - PW / 2, top: H / 2 - PH / 2 }
  else if (hole.left + hole.width + PW + 28 < W) pos = { left: hole.left + hole.width + 14, top: clampY(hole.top) }
  else if (hole.top > PH + 28) pos = { left: clampX(hole.left + hole.width / 2 - PW / 2), top: hole.top - PH - 14 }
  else if (hole.left - PW - 28 > 0) pos = { left: hole.left - PW - 14, top: clampY(hole.top) }
  else pos = { left: clampX(hole.left + hole.width / 2 - PW / 2), top: clampY(hole.top + hole.height + 14) }
  const isLast = i === steps.length - 1
  const solo = steps.length === 1
  const vars = { mod: MOD, lixeira: trash(), sistema: OS_NAME }

  return (
    <>
      <div className="tour-block" onClick={(e) => e.stopPropagation()} />
      <div className="tour-hole" style={hole ?? { left: W / 2, top: H / 2, width: 0, height: 0 }} />
      <div className="tour-pop" style={pos}>
        <div className="row">
          <span className="eyebrow grow">{t(step.eyebrow)}</span>
          <button className="btn sm ghost icon" onClick={close} title={t('Fechar tour (Esc)')}>
            <X size={13} />
          </button>
        </div>
        <div className="h2">{t(step.title)}</div>
        <p>{t(step.body, vars)}</p>
        <div className="row">
          <div className="tour-dots grow">
            {!solo &&
              steps.map((_, j) => (
                <i key={j} className={j === i ? 'on' : ''} />
              ))}
          </div>
          {i === 0 ? (
            !solo && (
              <button className="btn sm ghost" onClick={close}>
                {t('pular')}
              </button>
            )
          ) : (
            <button className="btn sm ghost" onClick={() => setI(i - 1)}>
              {t('voltar')}
            </button>
          )}
          <button className="btn sm primary" onClick={() => (isLast ? close() : setI(i + 1))}>
            {isLast ? (tour === 'main' ? t('começar a trabalhar') : t('entendi')) : i === 0 && tour === 'main' ? t('começar') : t('próximo')}
          </button>
        </div>
      </div>
    </>
  )
}
