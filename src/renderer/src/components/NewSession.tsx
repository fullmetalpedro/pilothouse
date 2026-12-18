// Sessão nova num repo (o + da barra lateral): conta, permissão e onde rodar já vêm no padrão;
// mudar é opcional e a última escolha fica lembrada.
import { useState } from 'react'
import { X } from 'lucide-react'
import { useApp, useLoad } from '../store'
import { Composer, type Env } from './Composer'
import type { Account } from '@shared/types'
import { t } from '../i18n'

export function NewSession({ repo }: { repo: string }) {
  const { snap, settings, setOpenSession } = useApp()
  const r = snap.repos.find((x) => x.path === repo)
  const profiles = (useLoad<Account[]>('accounts:get').data ?? []).filter((a) => a.profile && a.detected).map((a) => a.profile!)
  const [env, setEnv] = useState<Env>(() => JSON.parse(localStorage.getItem('ph.env') ?? '{}'))
  const set = (p: Env) => {
    const n = { ...env, ...p }
    setEnv(n)
    localStorage.setItem('ph.env', JSON.stringify(n))
  }
  // conta lembrada que não existe mais volta para a principal
  const use: Env = { ...env, profile: env.profile && profiles.includes(env.profile) ? env.profile : undefined }

  const bar = (
    <div className="env-bar">
      {profiles.length > 1 && (
        <select className="ctx-inline" value={use.profile ?? 'principal'} onChange={(e) => set({ profile: e.target.value })} title={t('Conta do Claude')}>
          {profiles.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      )}
      <select className="ctx-inline" value={env.mode ?? settings?.agentPermissionMode ?? 'acceptEdits'} onChange={(e) => set({ mode: e.target.value })} title={t('Permissão')}>
        <option value="plan">plan — {t('só planeja')}</option>
        <option value="default">default — {t('pede permissão')}</option>
        <option value="acceptEdits">acceptEdits — {t('edita arquivos')}</option>
      </select>
      <select className="ctx-inline" value={env.worktree ? 'wt' : 'repo'} onChange={(e) => set({ worktree: e.target.value === 'wt' })} title={t('Onde o agente trabalha')}>
        <option value="repo">{t('no repo ({branch})', { branch: r?.branch ?? '—' })}</option>
        <option value="wt">{t('numa worktree nova')}</option>
      </select>
    </div>
  )

  return (
    <div className="chat">
      <div className="chat-main">
        <header className="chat-head">
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="chat-title ellipsis">{t('Nova sessão')}</div>
            <div className="chat-meta ellipsis">{['Claude', r?.name ?? repo, r?.branch].filter(Boolean).join(' · ')}</div>
          </div>
          <button className="btn sm ghost icon" title={t('Fechar (Esc)')} onClick={() => setOpenSession(null)}>
            <X size={14} />
          </button>
        </header>
        <div className="chat-body" />
        <Composer newIn={repo} env={use} top={bar} />
      </div>
    </div>
  )
}
