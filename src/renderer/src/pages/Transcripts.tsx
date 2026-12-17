import { useMemo, useState } from 'react'
import { AudioLines, Download, FolderOpen, Brain, Search, Check } from 'lucide-react'
import { useApp, useLoad } from '../store'
import { call } from '../api'
import { Empty, PageHead, Switch } from '../components/ui'
import { ago } from '../util'
import type { Transcript } from '@shared/types'

export function TranscriptsPage() {
  const { settings, setSettings, toast } = useApp()
  const list = useLoad<Transcript[]>('transcripts:list', undefined, ['transcripts:changed'])
  const [q, setQ] = useState('')
  const [src, setSrc] = useState<'all' | Transcript['source']>('all')
  const [busy, setBusy] = useState(false)
  const items = useMemo(() => (list.data ?? []).filter((t) => (src === 'all' || t.source === src) && (!q || t.text.toLowerCase().includes(q.toLowerCase()))), [list.data, q, src])
  const words = (list.data ?? []).reduce((a, t) => a + t.words, 0)
  const inMem = (list.data ?? []).filter((t) => t.inMemory).length

  const importer = async (cmd: string, label: string) => {
    setBusy(true)
    try {
      const r = await call<{ imported: number }>(cmd)
      toast(`${label}: ${r.imported} novas transcrições`)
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
    for (const t of items.slice(0, 400)) {
      const d = new Date(t.ts).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })
      m.set(d, [...(m.get(d) ?? []), t])
    }
    return [...m.entries()]
  }, [items])

  return (
    <div className="page">
      <div data-tour="tr-head">
      <PageHead eyebrow="Voz → memória" title="Transcrições" sub="Ditados do Wispr Flow, de uma pasta sua e da barra de digitação, agrupados por dia na memória e ligados ao repo e à task que mencionam.">
        <button className="btn" disabled={busy} onClick={() => void importer('transcripts:importWispr', 'Wispr Flow')}>
          <Download size={13} /> importar Wispr
        </button>
        <button className="btn" disabled={busy || !settings?.transcriptFolder} onClick={() => void importer('transcripts:importFolder', 'Pasta')}>
          <FolderOpen size={13} /> ler pasta
        </button>
      </PageHead>
      </div>

      <div className="stats" style={{ marginBottom: 16 }}>
        <div className="stat">
          <div className="v">{list.data?.length ?? '–'}</div>
          <div className="l">transcrições</div>
        </div>
        <div className="stat">
          <div className="v">{words.toLocaleString('pt-BR')}</div>
          <div className="l">palavras</div>
        </div>
        <div className="stat">
          <div className="v">{inMem}</div>
          <div className="l">na memória</div>
        </div>
      </div>

      <div className="card pad" style={{ marginBottom: 16 }}>
        <div className="grid3">
          <div className="col gap4">
            <div className="row" style={{ fontSize: 12.5 }}>
              <Switch on={!!settings?.wisprAutoImport} onChange={(v) => void setSettings({ wisprAutoImport: v })} /> importar Wispr Flow automaticamente
            </div>
            <span className="muted" style={{ fontSize: 11.5 }}>Lê o banco local do Wispr Flow (somente leitura) a cada minuto.</span>
          </div>
          <div className="col gap4">
            <div className="row" style={{ fontSize: 12.5 }}>
              mínimo de
              <input className="input" type="number" min={1} style={{ width: 70 }} value={settings?.wisprMinWords ?? 12} onChange={(e) => void setSettings({ wisprMinWords: Math.max(1, Number(e.target.value) || 1) })} />
              palavras
            </div>
            <span className="muted" style={{ fontSize: 11.5 }}>Ditados curtos (comandos, respostas rápidas) ficam de fora.</span>
          </div>
          <div className="col gap4">
            <div className="row" style={{ fontSize: 12.5 }}>
              <span className="mono ellipsis grow" title={settings?.transcriptFolder ?? ''}>{settings?.transcriptFolder ?? 'nenhuma pasta'}</span>
              <button
                className="btn sm"
                onClick={async () => {
                  const p = await call<string | null>('dialog:pickFolder')
                  if (p) void setSettings({ transcriptFolder: p })
                }}
              >
                escolher
              </button>
            </div>
            <span className="muted" style={{ fontSize: 11.5 }}>.txt .md .vtt .srt .json de qualquer ferramenta sua; lida a cada 20s.</span>
          </div>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        <div className="row grow" style={{ position: 'relative' }}>
          <Search size={13} style={{ position: 'absolute', left: 10, color: 'var(--ink-3)' }} />
          <input className="input" style={{ paddingLeft: 30 }} placeholder="buscar no que você ditou…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {(['all', 'wispr', 'folder', 'composer'] as const).map((s) => (
          <span key={s} className={'chip click' + (src === s ? ' on' : '')} onClick={() => setSrc(s)}>
            {s === 'all' ? 'todas' : s === 'wispr' ? 'Wispr Flow' : s === 'folder' ? 'pasta' : 'barra'}
          </span>
        ))}
      </div>

      <div data-tour="tr-list">
      {items.length === 0 ? (
        <Empty>
          <AudioLines size={20} />
          <div>Nenhuma transcrição {q ? 'encontrada' : 'ainda'}. Use o Wispr Flow, aponte uma pasta ou dite pela barra (modo nota).</div>
        </Empty>
      ) : (
        days.map(([d, ts]) => (
          <div key={d} style={{ marginBottom: 18 }}>
            <div className="eyebrow" style={{ marginBottom: 8 }}>{d}</div>
            <div className="card">
              {ts.map((t) => (
                <div key={t.id} className="list-row" style={{ alignItems: 'flex-start', cursor: 'default' }}>
                  <span className="mono muted" style={{ fontSize: 11, width: 44, flexShrink: 0, paddingTop: 2 }}>
                    {new Date(t.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, lineHeight: 1.5 }}>{t.text}</div>
                    <div className="row wrap gap4" style={{ marginTop: 6 }}>
                      <span className="chip" style={{ height: 18, fontSize: 10 }}>{t.source === 'wispr' ? 'Wispr' : t.source}</span>
                      {t.app && <span className="chip" style={{ height: 18, fontSize: 10 }}>{t.app}</span>}
                      {t.repo && <span className="chip k-rule" style={{ height: 18, fontSize: 10 }}>{t.repo}</span>}
                      {t.task && <span className="chip task" style={{ height: 18, fontSize: 10 }}>{t.task}</span>}
                      <span className="muted mono" style={{ fontSize: 10.5 }}>{t.words} palavras · {ago(t.ts)}</span>
                    </div>
                  </div>
                  {t.inMemory ? (
                    <span className="chip k-memory" title="já está na memória">
                      <Check size={11} /> memória
                    </span>
                  ) : (
                    <button
                      className="btn sm"
                      onClick={async () => {
                        try {
                          await call('transcripts:toMemory', { id: t.id })
                          toast('Enviado para a memória')
                          await list.reload()
                        } catch (e) {
                          toast(String(e), true)
                        }
                      }}
                    >
                      <Brain size={12} /> memória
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
