import { useMemo, useState } from 'react'
import { AudioLines, Download, FolderOpen, Brain, Search, Check } from 'lucide-react'
import { useApp, useLoad } from '../store'
import { call } from '../api'
import { Empty, PageHead, Switch } from '../components/ui'
import { ago } from '../util'
import { t, tn, locale } from '../i18n'
import type { Transcript } from '@shared/types'

export function TranscriptsPage() {
  const { settings, setSettings, toast } = useApp()
  const list = useLoad<Transcript[]>('transcripts:list', undefined, ['transcripts:changed'])
  const [q, setQ] = useState('')
  const [src, setSrc] = useState<'all' | Transcript['source']>('all')
  const [busy, setBusy] = useState(false)
  const items = useMemo(() => (list.data ?? []).filter((x) => (src === 'all' || x.source === src) && (!q || x.text.toLowerCase().includes(q.toLowerCase()))), [list.data, q, src])
  const words = (list.data ?? []).reduce((a, x) => a + x.words, 0)
  const inMem = (list.data ?? []).filter((x) => x.inMemory).length

  const importer = async (cmd: string, label: string) => {
    setBusy(true)
    try {
      const r = await call<{ imported: number }>(cmd)
      toast(tn(r.imported, '{label}: {n} nova transcrição', '{label}: {n} novas transcrições', { label }))
      await list.reload()
    } catch (e) {
      toast(String(e), true)
    } finally {
      setBusy(false)
    }
  }

  // agrupa por dia
  const days = useMemo(() => {
    const m = new Map<string, Transcript[]>()
    for (const x of items.slice(0, 400)) {
      const d = new Date(x.ts).toLocaleDateString(locale(), { weekday: 'long', day: '2-digit', month: 'long' })
      m.set(d, [...(m.get(d) ?? []), x])
    }
    return [...m.entries()]
  }, [items])

  return (
    <div className="page">
      <div data-tour="tr-head">
      <PageHead eyebrow={t('Voz → memória')} title={t('Transcrições')} sub={t('Ditados do Wispr Flow, de uma pasta sua e da barra de digitação, agrupados por dia na memória e ligados ao repo e à task que mencionam.')}>
        <button className="btn" disabled={busy} onClick={() => void importer('transcripts:importWispr', 'Wispr Flow')}>
          <Download size={13} /> {t('importar Wispr')}
        </button>
        <button className="btn" disabled={busy || !settings?.transcriptFolder} onClick={() => void importer('transcripts:importFolder', t('Pasta'))}>
          <FolderOpen size={13} /> {t('ler pasta')}
        </button>
      </PageHead>
      </div>

      <div className="stats" style={{ marginBottom: 16 }}>
        <div className="stat">
          <div className="v">{list.data?.length ?? '–'}</div>
          <div className="l">{t('transcrições')}</div>
        </div>
        <div className="stat">
          <div className="v">{words.toLocaleString(locale())}</div>
          <div className="l">{t('palavras')}</div>
        </div>
        <div className="stat">
          <div className="v">{inMem}</div>
          <div className="l">{t('na memória')}</div>
        </div>
      </div>

      <div className="card pad" style={{ marginBottom: 16 }}>
        <div className="grid3">
          <div className="col gap4">
            <div className="row" style={{ fontSize: 12.5 }}>
              <Switch on={!!settings?.wisprAutoImport} onChange={(v) => void setSettings({ wisprAutoImport: v })} /> {t('importar Wispr Flow automaticamente')}
            </div>
            <span className="muted" style={{ fontSize: 11.5 }}>{t('Lê o banco local do Wispr Flow (somente leitura) a cada minuto.')}</span>
          </div>
          <div className="col gap4">
            <div className="row" style={{ fontSize: 12.5 }}>
              {t('mínimo de')}
              <input className="input" type="number" min={1} style={{ width: 70 }} value={settings?.wisprMinWords ?? 12} onChange={(e) => void setSettings({ wisprMinWords: Math.max(1, Number(e.target.value) || 1) })} />
              {t('palavras')}
            </div>
            <span className="muted" style={{ fontSize: 11.5 }}>{t('Ditados curtos (comandos, respostas rápidas) ficam de fora.')}</span>
          </div>
          <div className="col gap4">
            <div className="row" style={{ fontSize: 12.5 }}>
              <span className="mono ellipsis grow" title={settings?.transcriptFolder ?? ''}>{settings?.transcriptFolder ?? t('nenhuma pasta')}</span>
              <button
                className="btn sm"
                onClick={async () => {
                  const p = await call<string | null>('dialog:pickFolder')
                  if (p) void setSettings({ transcriptFolder: p })
                }}
              >
                {t('escolher')}
              </button>
            </div>
            <span className="muted" style={{ fontSize: 11.5 }}>{t('.txt .md .vtt .srt .json de qualquer ferramenta sua; lida a cada 20s.')}</span>
          </div>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        <div className="row grow" style={{ position: 'relative' }}>
          <Search size={13} style={{ position: 'absolute', left: 10, color: 'var(--ink-3)' }} />
          <input className="input" style={{ paddingLeft: 30 }} placeholder={t('buscar no que você ditou…')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {(['all', 'wispr', 'folder', 'composer'] as const).map((s) => (
          <span key={s} className={'chip click' + (src === s ? ' on' : '')} onClick={() => setSrc(s)}>
            {s === 'all' ? t('todas') : s === 'wispr' ? 'Wispr Flow' : s === 'folder' ? t('pasta') : t('barra')}
          </span>
        ))}
      </div>

      <div data-tour="tr-list">
      {items.length === 0 ? (
        <Empty>
          <AudioLines size={20} />
          <div>{q ? t('Nenhuma transcrição encontrada.') : t('Nenhuma transcrição ainda.')} {t('Use o Wispr Flow, aponte uma pasta ou dite pela barra (modo nota).')}</div>
        </Empty>
      ) : (
        days.map(([d, ts]) => (
          <div key={d} style={{ marginBottom: 18 }}>
            <div className="eyebrow" style={{ marginBottom: 8 }}>{d}</div>
            <div className="card">
              {ts.map((x) => (
                <div key={x.id} className="list-row" style={{ alignItems: 'flex-start', cursor: 'default' }}>
                  <span className="mono muted" style={{ fontSize: 11, width: 44, flexShrink: 0, paddingTop: 2 }}>
                    {new Date(x.ts).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, lineHeight: 1.5 }}>{x.text}</div>
                    <div className="row wrap gap4" style={{ marginTop: 6 }}>
                      <span className="chip" style={{ height: 18, fontSize: 10 }}>{x.source === 'wispr' ? 'Wispr' : x.source === 'folder' ? t('pasta') : t('barra')}</span>
                      {x.app && <span className="chip" style={{ height: 18, fontSize: 10 }}>{x.app}</span>}
                      {x.repo && <span className="chip k-rule" style={{ height: 18, fontSize: 10 }}>{x.repo}</span>}
                      {x.task && <span className="chip task" style={{ height: 18, fontSize: 10 }}>{x.task === 'geral' ? t('geral') : x.task}</span>}
                      <span className="muted mono" style={{ fontSize: 10.5 }}>{tn(x.words, '{n} palavra', '{n} palavras')} · {ago(x.ts)}</span>
                    </div>
                  </div>
                  {x.inMemory ? (
                    <span className="chip k-memory" title={t('já está na memória')}>
                      <Check size={11} /> {t('memória')}
                    </span>
                  ) : (
                    <button
                      className="btn sm"
                      onClick={async () => {
                        try {
                          await call('transcripts:toMemory', { id: x.id })
                          toast(t('Enviado para a memória'))
                          await list.reload()
                        } catch (e) {
                          toast(String(e), true)
                        }
                      }}
                    >
                      <Brain size={12} /> {t('memória')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))
      )}
      </div>
    </div>
  )
}
