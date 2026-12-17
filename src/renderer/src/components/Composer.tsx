import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, Square, Mic, MessageSquare, Bot, StickyNote, ListPlus, X, KeyRound, TerminalSquare } from 'lucide-react'
import { call, on } from '../api'
import { useApp } from '../store'
import { Md } from './ui'
import { uid, KIND_LABEL } from '../util'
import { KIND_GLYPH } from '../theme'
import { ActStack } from './Hud'
import type { ApiKeyStatus, ChatMessage, StreamChunk, AgentEvent, MemoryItem } from '@shared/types'

type Mode = 'ask' | 'agent' | 'note' | 'task'
type Item = { role: 'user' | 'assistant' | 'agent'; content: string; events?: AgentEvent[]; error?: string }

const MODES: { id: Mode; label: string; icon: any; hint: string }[] = [
  { id: 'ask', label: 'Perguntar', icon: MessageSquare, hint: 'Pergunte à IA com o contexto dos seus agentes e da memória…' },
  { id: 'agent', label: 'Agente', icon: Bot, hint: 'Descreva a tarefa: o Claude Code roda no repo selecionado e aparece no painel…' },
  { id: 'note', label: 'Nota', icon: StickyNote, hint: 'Anote algo para a memória (decisões, contexto, preferências)…' },
  { id: 'task', label: 'Tarefa', icon: ListPlus, hint: 'Nova tarefa interna (ex.: "corrigir login #48213")…' }
]

const PROVIDERS = [
  { id: 'anthropic', label: 'Claude' },
  { id: 'openai', label: 'ChatGPT' },
  { id: 'google', label: 'Gemini' }
] as const

export function Composer() {
  const { snap, settings, setSettings, repoFilter, composerFocusTick, composerPreset, toast, go } = useApp()
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('ph.mode') as Mode) || 'ask')
  const [text, setText] = useState('')
  const [focus, setFocus] = useState(false)
  const [items, setItems] = useState<Item[]>([])
  const [streaming, setStreaming] = useState<string | null>(null)
  const [keys, setKeys] = useState<ApiKeyStatus[]>([])
  const [repo, setRepo] = useState<string>('')
  const [rec, setRec] = useState<MediaRecorder | null>(null)
  const [transcribing, setTranscribing] = useState(false)
  const ta = useRef<HTMLTextAreaElement>(null)
  const threadRef = useRef<HTMLDivElement>(null)
  const provider = settings?.composerProvider ?? 'anthropic'

  useEffect(() => {
    call<ApiKeyStatus[]>('keys:status').then(setKeys)
  }, [focus])

  useEffect(() => {
    localStorage.setItem('ph.mode', mode)
  }, [mode])

  // repo padrão: filtro ativo → repo com agente ao vivo → primeiro
  useEffect(() => {
    if (repoFilter) {
      const r = snap.repos.find((x) => x.name === repoFilter)
      if (r) setRepo(r.path)
    } else if (!repo && snap.repos.length) setRepo((snap.repos.find((r) => r.liveSessions) ?? snap.repos[0]).path)
  }, [repoFilter, snap.repos, repo])

  useEffect(() => {
    if (composerFocusTick) ta.current?.focus()
  }, [composerFocusTick])

  useEffect(() => {
    if (!composerPreset) return
    setText(composerPreset.text)
    if (composerPreset.mode) setMode(composerPreset.mode as Mode)
    if (composerPreset.repo) setRepo(composerPreset.repo)
  }, [composerPreset])

  useLayoutEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 220) + 'px'
  }, [text])

  useEffect(() => {
    threadRef.current?.scrollTo({ top: 1e9 })
  }, [items])

  // stream do backend
  useEffect(
    () =>
      on<StreamChunk>('stream', (c) => {
        if (c.streamId !== streaming) return
        setItems((prev) => {
          const next = [...prev]
          const last = { ...next[next.length - 1] }
          if (c.delta) last.content += c.delta
          if (c.event) last.events = [...(last.events ?? []), c.event]
          if (c.error) last.error = c.error
          next[next.length - 1] = last
          return next
        })
        if (c.done) setStreaming(null)
      }),
    [streaming]
  )

  const hasKey = (id: string) => keys.find((k) => k.id === id)?.set

  async function buildSystem() {
    const live = snap.sessions.filter((s) => s.status !== 'done').slice(0, 12)
    let mem: MemoryItem[] = []
    try {
      mem = (await call<MemoryItem[]>('memory:list')).filter((m) => m.agent === 'pilothouse' || m.type === 'index').slice(0, 8)
    } catch {}
    const repoName = snap.repos.find((r) => r.path === repo)?.name
    return [
      'Você é o assistente do Pilothouse, um harness que observa os agentes de IA de um desenvolvedor. Responda em português do Brasil, de forma direta.',
      repoName ? `Repo em foco: ${repoName}.` : '',
      live.length
        ? 'Agentes ativos agora:\n' + live.map((s) => `- [${s.status}${s.attention ? '/' + s.attention : ''}] ${s.title} — ${s.repoName ?? '?'}${s.branch ? '@' + s.branch : ''}${s.task ? ' ' + s.task.label : ''}; última ação: ${s.lastAction ?? '—'}`).join('\n')
        : '',
      mem.length ? 'Memória relevante:\n' + mem.map((m) => `## ${m.title}\n${m.content.slice(0, 1200)}`).join('\n\n') : ''
    ]
      .filter(Boolean)
      .join('\n\n')
  }

  async function send() {
    const t = text.trim()
    if (!t || streaming) return
    if (mode === 'note') {
      try {
        const repoName = snap.repos.find((r) => r.path === repo)?.name
        await call('memory:save', { item: { content: t, title: '', type: 'note', tags: repoName ? [repoName] : [], description: '', id: '', agent: 'pilothouse', scope: 'global', path: null, modified: '', editable: true } })
        setText('')
        toast('Nota salva na memória')
      } catch (e) {
        toast(String(e), true)
      }
      return
    }
    if (mode === 'task') {
      const m = /(?:AB)?#(\d{3,7})\b/.exec(t)
      const org = settings?.ado.org
      const link = m ? { id: m[1], source: 'ado', label: '#' + m[1], url: org ? `https://dev.azure.com/${org}/${encodeURIComponent(settings?.ado.project || '_')}/_workitems/edit/${m[1]}` : undefined } : null
      try {
        await call('tasks:save', { task: { title: t, status: 'todo', repo: snap.repos.find((r) => r.path === repo)?.name ?? null, link, notes: '', sessionIds: [] } })
        setText('')
        toast('Tarefa criada')
      } catch (e) {
        toast(String(e), true)
      }
      return
    }
    const id = uid()
    if (mode === 'agent') {
      if (!repo) return toast('Escolha um repo para o agente', true)
      setItems((p) => [...p, { role: 'user', content: t }, { role: 'agent', content: '', events: [] }])
      setText('')
      setStreaming(id)
      await call('agent:run', { streamId: id, prompt: t, cwd: repo })
      return
    }
    if (!hasKey(provider)) {
      toast(`Adicione uma chave de ${PROVIDERS.find((p) => p.id === provider)?.label} em Conexões`, true)
      go('connections')
      return
    }
    const history: ChatMessage[] = [...items.filter((i) => i.role !== 'agent').map((i) => ({ role: i.role as 'user' | 'assistant', content: i.content })), { role: 'user', content: t }]
    setItems((p) => [...p, { role: 'user', content: t }, { role: 'assistant', content: '' }])
    setText('')
    setStreaming(id)
    await call('llm:chat', { streamId: id, provider, messages: history, system: await buildSystem() })
  }

  function stop() {
    if (!streaming) return
    void call(mode === 'agent' ? 'agent:stop' : 'llm:abort', { streamId: streaming })
    setStreaming(null)
  }

  async function toggleMic() {
    if (rec) {
      rec.stop()
      return
    }
    if (!hasKey('openai') && !hasKey('groq')) {
      toast('Ditado: adicione chave OpenAI/Groq em Conexões — ou use Win+H (ditado do Windows) direto aqui.', true)
      ta.current?.focus()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'
      const r = new MediaRecorder(stream, { mimeType: mime })
      const chunks: Blob[] = []
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        setRec(null)
        setTranscribing(true)
        try {
          const buf = new Uint8Array(await new Blob(chunks, { type: mime }).arrayBuffer())
          let bin = ''
          for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
          const out = await call<string>('voice:transcribe', { audio: btoa(bin), mime: 'audio/webm', lang: 'pt' })
          setText((t) => (t ? t + ' ' : '') + out)
          ta.current?.focus()
        } catch (e) {
          toast(String(e), true)
        } finally {
          setTranscribing(false)
        }
      }
      r.start()
      setRec(r)
    } catch (e) {
      toast('Microfone indisponível: ' + String(e), true)
    }
  }

  const cur = MODES.find((m) => m.id === mode)!
  return (
    <div className="composer-wrap">
      <ActStack />
      {items.length > 0 && (
        <div className="thread" ref={threadRef}>
          <div className="row" style={{ position: 'sticky', top: -12, marginTop: -4, justifyContent: 'flex-end' }}>
            <button className="btn sm ghost icon" title="Limpar conversa" onClick={() => !streaming && setItems([])}>
              <X size={13} />
            </button>
          </div>
          {items.map((m, i) =>
            m.role === 'user' ? (
              <div key={i} className="msg user">
                {m.content}
              </div>
            ) : (
              <div key={i} className="msg">
                {m.role === 'agent' && (
                  <div className="col gap4" style={{ marginBottom: m.content ? 8 : 0 }}>
                    {(m.events ?? []).map((e, j) => (
                      <div key={j} className="row" style={{ fontSize: 12 }}>
                        <span className="g muted">{KIND_GLYPH[e.kind] ?? '·'}</span>
                        <span className="mono">
                          {KIND_LABEL[e.kind] ?? e.kind} · {e.name}
                        </span>
                        <span className="muted ellipsis grow">{e.detail}</span>
                      </div>
                    ))}
                    {streaming && i === items.length - 1 && !(m.events ?? []).length && <span className="muted mono">iniciando o agente…</span>}
                  </div>
                )}
                <Md text={m.content || (streaming && i === items.length - 1 && m.role === 'assistant' ? '…' : '')} />
                {m.error && <div style={{ color: 'var(--err)', fontSize: 12, marginTop: 6 }}>{m.error}</div>}
              </div>
            )
          )}
        </div>
      )}
      <div className={'composer' + (focus ? ' focus' : '')} data-tour="composer">
        <textarea
          ref={ta}
          rows={1}
          value={text}
          placeholder={transcribing ? 'transcrevendo…' : cur.hint}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              if (streaming && !text.trim()) stop()
              else void send()
            } else if (e.key === 'Escape') ta.current?.blur()
            else if (e.key === 'Tab' && e.shiftKey) {
              e.preventDefault()
              setMode(MODES[(MODES.findIndex((m) => m.id === mode) + 1) % MODES.length].id)
            }
          }}
        />
        <div className="composer-bar">
          <div className="mode-pills" title="Shift+Tab alterna o modo">
            {MODES.map((m) => (
              <div key={m.id} className={'mode-pill' + (m.id === mode ? ' active' : '')} onMouseDown={(e) => e.preventDefault()} onClick={() => setMode(m.id)}>
                <m.icon size={12} /> {m.label}
              </div>
            ))}
          </div>
          {mode === 'ask' && (
            <select className="ctx-select" value={provider} onChange={(e) => void setSettings({ composerProvider: e.target.value as any })} title="Provedor">
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} {hasKey(p.id) ? '' : '(sem chave)'}
                </option>
              ))}
            </select>
          )}
          {(mode === 'agent' || mode === 'task' || mode === 'note' || mode === 'ask') && (
            <select className="ctx-select" value={repo} onChange={(e) => setRepo(e.target.value)} title="Repo / contexto">
              {snap.repos.map((r) => (
                <option key={r.path} value={r.path}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
          {mode === 'agent' && (
            <button className="btn sm ghost" title="Abrir terminal com Claude neste repo" onClick={() => repo && void call('agent:terminal', { cwd: repo, withClaude: true }).catch((e) => toast(String(e), true))}>
              <TerminalSquare size={12} /> terminal
            </button>
          )}
          <span className="grow" />
          {mode === 'ask' && !hasKey(provider) && (
            <button className="btn sm ghost" onClick={() => go('connections')}>
              <KeyRound size={12} /> chave
            </button>
          )}
          <button className={'mic-btn' + (rec ? ' rec' : '')} onMouseDown={(e) => e.preventDefault()} onClick={() => void toggleMic()} title={rec ? 'Parar e transcrever' : 'Ditar (voz → texto)'}>
            <Mic size={15} />
          </button>
          <button className="send-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => (streaming ? stop() : void send())} disabled={!streaming && !text.trim()} title={streaming ? 'Parar' : 'Enviar (Enter)'}>
            {streaming ? <Square size={14} fill="currentColor" /> : <ArrowUp size={18} strokeWidth={2.4} />}
          </button>
        </div>
      </div>
    </div>
  )
}
