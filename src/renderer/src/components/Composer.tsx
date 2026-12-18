import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUp, Square, Mic } from 'lucide-react'
import { call } from '../api'
import { useApp } from '../store'
import { startRun, stopRun, useRuns } from '../runs'
import type { AgentSession } from '@shared/types'
import { DICTATE } from '../os'
import { t, getLang } from '../i18n'
import { launch } from '../fly'

// O texto diz o que fazer: "nota: …" ou "# …" vai para a memória, "…?" é pergunta (o agente só lê),
// o resto é tarefa para o agente, no repositório do contexto (ou na própria sessão, dentro do chat).
// Prefixos de nota em português, inglês ("note:", "remember") e francês ("note :", "retiens", "rappelle-toi").
const NOTE =
  /^(#\s*|nota\s*:?\s+|anot[ae]\s*:?\s+|lembr[ae](?:r)?\s*:?\s+|memoriz[ae]\s*:?\s+|note\s*:\s*|remember\s*:?\s+|(?:retiens|retenez)\s*:?\s+|(?:rappelle[- ]toi|rappelez[- ]vous)\s*:?\s+)/i

/** Escolhas de uma sessão nova (o + do repo); vazio = padrão das configurações. */
export interface Env {
  profile?: string
  mode?: string
  worktree?: boolean
}

export function Composer({ session, base, top, newIn, env }: { session?: AgentSession; base?: number; top?: ReactNode; newIn?: string; env?: Env }) {
  const { snap, repoFilter, composerFocusTick, composerPreset, toast, setOpenSession } = useApp()
  const runs = useRuns()
  const [text, setText] = useState('')
  const [focus, setFocus] = useState(false)
  const [repo, setRepo] = useState('')
  const [rec, setRec] = useState<MediaRecorder | null>(null)
  const [transcribing, setTranscribing] = useState(false)
  const ta = useRef<HTMLTextAreaElement>(null)

  // contexto: repo clicado na barra lateral → repo com agente ao vivo → o mais recente
  useEffect(() => {
    if (repoFilter) {
      const r = snap.repos.find((x) => x.name === repoFilter)
      if (r) setRepo(r.path)
    } else if (!repo && snap.repos.length) setRepo((snap.repos.find((r) => r.liveSessions) ?? snap.repos[0]).path)
  }, [repoFilter, snap.repos, repo])

  useEffect(() => {
    if (composerFocusTick || newIn) ta.current?.focus()
  }, [composerFocusTick, newIn])

  useEffect(() => {
    if (!composerPreset) return
    setText(composerPreset.text)
    if (composerPreset.repo) setRepo(composerPreset.repo)
  }, [composerPreset])

  useLayoutEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 220) + 'px'
  }, [text])

  const live = session ? runs.find((r) => r.sessionId === session.id && !r.done) : undefined
  const repoPath = newIn ?? repo
  const repoName = session?.repoName ?? snap.repos.find((r) => r.path === repoPath)?.name

  async function send() {
    const msg = text.trim()
    if (!msg) return
    if (NOTE.test(msg)) {
      const content = msg.replace(NOTE, '').trim()
      try {
        await call('memory:save', { item: { content, title: '', type: 'note', tags: repoName ? [repoName] : [], description: '', id: '', agent: 'pilothouse', scope: 'global', path: null, modified: '', editable: true } })
        setText('')
        toast(t('¶ anotado na memória'))
      } catch (e) {
        toast(String(e), true)
      }
      return
    }
    const mode = msg.endsWith('?') ? 'default' : undefined
    if (session) {
      if (session.agent !== 'claude-code') {
        void call('agent:terminal', { cwd: session.repo ?? session.cwd, withClaude: false }).catch((e) => toast(String(e), true))
        toast(t('Esta sessão continua no terminal do próprio agente'))
        return
      }
      if (live) return
      launch(msg, ta.current)
      startRun({ prompt: msg, cwd: session.cwd || session.repo || '', resume: session.id, mode, profile: session.profile ?? undefined, base })
      setText('')
      return
    }
    if (!repoPath) return toast(t('Nenhum repositório encontrado — adicione uma pasta em Configurações'), true)
    let cwd = repoPath
    if (env?.worktree) {
      try {
        cwd = await call<string>('git:worktree', { repo: repoPath, prompt: msg })
      } catch (e) {
        return toast(t('Não deu para criar a worktree: {erro}', { erro: String(e) }), true)
      }
    }
    launch(msg, ta.current)
    const r = startRun({ prompt: msg, cwd, mode: mode ?? env?.mode, profile: env?.profile })
    setText('')
    setOpenSession('run:' + r.id)
  }

  async function toggleMic() {
    if (rec) {
      rec.stop()
      return
    }
    const keys = await call<{ id: string; set: boolean }[]>('keys:status').catch(() => [])
    if (!keys.some((k) => (k.id === 'openai' || k.id === 'groq') && k.set)) {
      toast(t('Ditado: adicione uma chave OpenAI ou Groq em Conexões, ou use {atalho} aqui.', { atalho: DICTATE }), true)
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
        stream.getTracks().forEach((tr) => tr.stop())
        setRec(null)
        setTranscribing(true)
        try {
          const buf = new Uint8Array(await new Blob(chunks, { type: mime }).arrayBuffer())
          let bin = ''
          for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
          const out = await call<string>('voice:transcribe', { audio: btoa(bin), mime: 'audio/webm', lang: getLang() })
          setText((cur) => (cur ? cur + ' ' : '') + out)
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
      toast(t('Microfone indisponível: {erro}', { erro: String(e) }), true)
    }
  }

  const placeholder = transcribing ? t('transcrevendo…') : session ? t('Responder…') : repoName ? t('O que fazer em {repo}?', { repo: repoName }) : t('O que fazer?')
  return (
    <div className="composer-wrap">
      {top}
      <div className={'composer' + (focus ? ' focus' : '')} data-tour="composer">
        <textarea
          ref={ta}
          rows={1}
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send()
            } else if (e.key === 'Escape') ta.current?.blur()
          }}
        />
        <div className="composer-bar">
          {!session && !newIn && snap.repos.length > 0 && (
            <select className="ctx-inline" value={repo} onChange={(e) => setRepo(e.target.value)} title={t('Repositório onde o agente vai trabalhar')}>
              {snap.repos.map((r) => (
                <option key={r.path} value={r.path}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
          <span className="grow" />
          <button className={'mic-btn' + (rec ? ' rec' : '')} onMouseDown={(e) => e.preventDefault()} onClick={() => void toggleMic()} title={rec ? t('Parar e transcrever') : t('Ditar')}>
            <Mic size={14} />
          </button>
          <button className="send-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => (live ? stopRun(live.id) : void send())} disabled={!live && !text.trim()} title={live ? t('Parar o agente') : t('Enviar (Enter)')}>
            {live ? <Square size={12} fill="currentColor" /> : <ArrowUp size={16} strokeWidth={2.4} />}
          </button>
        </div>
      </div>
    </div>
  )
}
