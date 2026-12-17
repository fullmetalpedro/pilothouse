import { useEffect, useMemo, useState } from 'react'
import qrcode from 'qrcode-generator'
import { Smartphone, KeyRound, UserCheck, Copy, ShieldCheck, Trash2, Webhook, Globe, Wifi, RefreshCw, Check, X, Plug, Plus } from 'lucide-react'
import { useApp, useLoad } from '../store'
import { call, on, open } from '../api'
import { PageHead, Switch } from '../components/ui'
import { ago, AGENT_LABEL } from '../util'
import type { Account, ApiKeyStatus, RemoteStatus, Catalog } from '@shared/types'
import { IS_MAC } from '../os'

const PROVIDER: Record<string, string> = { anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', microsoft: 'Microsoft', github: 'GitHub', cursor: 'Cursor', codeium: 'Codeium', local: 'local', other: '' }

function Qr({ text }: { text: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(text)
    q.make()
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true })
  }, [text])
  return <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} />
}

function copy(t: string, toast: (m: string) => void) {
  void navigator.clipboard.writeText(t).then(() => toast('Copiado'))
}

export function ConnectionsPage() {
  const { toast, settings, setSettings } = useApp()
  const accounts = useLoad<Account[]>('accounts:get')
  const keys = useLoad<ApiKeyStatus[]>('keys:status')
  const remote = useLoad<RemoteStatus>('remote:status', undefined, ['remote:changed'])
  const cat = useLoad<Catalog>('catalog:get')
  const [editKey, setEditKey] = useState<string | null>(null)
  const [keyVal, setKeyVal] = useState('')
  const [busy, setBusy] = useState('')
  const r = remote.data
  const [addName, setAddName] = useState<string | null>(null)
  const found = (accounts.data ?? []).filter((a) => a.detected)
  const missing = (accounts.data ?? []).filter((a) => !a.detected)
  const addClaude = async () => {
    try {
      await call('accounts:addClaude', { name: addName })
      toast('O navegador abriu: confirme o login lá.')
      setAddName(null)
    } catch (e) {
      toast(String(e), true)
    }
  }

  const [loggingIn, setLoggingIn] = useState<string | null>(null)
  useEffect(
    () =>
      on<{ ok: boolean; message: string }>('login', (res) => {
        setLoggingIn(null)
        toast(res.ok ? 'Conta conectada' : res.message || 'Login não concluído', !res.ok)
        void accounts.reload()
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  // contagem regressiva do código de pareamento
  const [, tick] = useState(0)
  useEffect(() => {
    if (!r?.pairing) return
    const t = setInterval(() => tick((x) => x + 1), 1000)
    return () => clearInterval(t)
  }, [r?.pairing])
  const left = r?.pairing ? Math.max(0, Math.round((new Date(r.pairing.expires).getTime() - Date.now()) / 1000)) : 0

  const act = async (id: string, fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(id)
    try {
      const v = await fn()
      if (v && typeof v === 'object' && 'running' in (v as any)) remote.setData(v as RemoteStatus)
      else await remote.reload()
      if (okMsg) toast(okMsg)
    } catch (e) {
      toast(String(e), true)
    } finally {
      setBusy('')
    }
  }

  const base = r?.urls[0] ?? ''
  const widgetUrl = r?.widgetToken ? `${base}/api/status?token=${r.widgetToken}` : ''
  const devices = (r?.devices ?? []).filter((d) => d.id !== 'widget')

  return (
    <div className="page">
      <PageHead eyebrow="Contas, chaves e acesso remoto" title="Conexões" sub="O que o Pilothouse detectou sozinho nesta máquina, as chaves que a barra de digitação usa e o acesso pelo celular.">
        <button
          className="btn"
          onClick={() => {
            void accounts.reload()
            void keys.reload()
            void remote.reload()
            void cat.reload()
          }}
        >
          <RefreshCw size={13} /> redetectar
        </button>
      </PageHead>

      {/* contas: só o que foi achado; o resto vira uma linha */}
      <div className="h2 row" style={{ marginBottom: 4 }}>
        <UserCheck size={16} /> <span className="grow">Contas</span>
      </div>
      <div className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
        Encontradas sozinhas: logins de agentes e editores de IA, modelos locais e chaves no ambiente.
      </div>
      <div className="grid3" style={{ marginBottom: 8 }} data-tour="cx-accounts">
        {found.map((a) => (
          <div key={a.provider + a.product} className="card pad col gap4">
            <div className="row">
              <span className={'dot ' + (a.loggedIn === false ? 'ask' : a.identity ? 'live' : 'idle')} />
              <b className="grow">{a.product}</b>
              <span className="muted mono" style={{ fontSize: 10.5 }}>{PROVIDER[a.provider]}</span>
            </div>
            {a.identity && <div className="mono ellipsis" style={{ fontSize: 12 }}>{a.identity}</div>}
            <div className="muted" style={{ fontSize: 12.5 }}>{a.detail}</div>
            {a.loggedIn === false && (
              <button
                className="btn sm primary"
                style={{ alignSelf: 'flex-start' }}
                disabled={loggingIn === a.profile}
                onClick={() => {
                  setLoggingIn(a.profile ?? 'principal')
                  void call('claude:login', { profile: a.profile })
                }}
              >
                {loggingIn === a.profile ? 'esperando o navegador…' : 'Entrar'}
              </button>
            )}
            <div className="muted mono ellipsis" style={{ fontSize: 10.5 }} title={a.source}>
              {a.source}
            </div>
          </div>
        ))}
      </div>
      {missing.length > 0 && (
        <div className="muted mono" style={{ fontSize: 11, marginBottom: 26 }}>
          não encontrados nesta máquina: {missing.map((a) => a.product).join(' · ')}
        </div>
      )}
      {missing.length === 0 && <div style={{ marginBottom: 26 }} />}

      {/* conectar manualmente */}
      <div data-tour="cx-manual">
      <div className="h2 row" style={{ marginBottom: 4 }}>
        <KeyRound size={16} /> <span className="grow">Conectar manualmente</span>
        {addName === null ? (
          <button className="btn sm" onClick={() => setAddName('')} title="Cria um perfil separado do Claude Code e abre o login no navegador">
            <Plus size={12} /> conta Claude Code
          </button>
        ) : (
          <span className="row gap4">
            <input className="input" autoFocus style={{ width: 160, height: 26 }} placeholder="nome (ex.: trabalho)" value={addName} onChange={(e) => setAddName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addClaude()} />
            <button className="btn sm primary" disabled={!addName.trim()} onClick={addClaude}>
              criar e entrar
            </button>
            <button className="btn sm ghost icon" onClick={() => setAddName(null)}>
              <X size={12} />
            </button>
          </span>
        )}
      </div>
      <div className="muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
        Para o que não foi encontrado sozinho: outra conta do Claude Code, ou qualquer serviço por chave de API. {IS_MAC ? 'As chaves ficam no Keychain do macOS.' : 'As chaves ficam criptografadas com o DPAPI do Windows (só o seu usuário lê).'}
      </div>
      <div className="card" style={{ marginBottom: 26 }}>
        {(keys.data ?? []).map((k) => (
          <div key={k.id} className="list-row" style={{ cursor: 'default' }}>
            {k.set ? <Check size={14} color="var(--ok)" /> : <X size={14} color="var(--ink-3)" />}
            <b style={{ width: 230 }}>{k.label}</b>
            {editKey === k.id ? (
              <>
                <input className="input code grow" type="password" autoFocus placeholder="cole a chave aqui" value={keyVal} onChange={(e) => setKeyVal(e.target.value)} />
                <button
                  className="btn sm primary"
                  onClick={async () => {
                    keys.setData(await call<ApiKeyStatus[]>('keys:set', { id: k.id, value: keyVal }))
                    setEditKey(null)
                    setKeyVal('')
                    toast('Conectado')
                    void accounts.reload()
                  }}
                >
                  salvar
                </button>
                <button className="btn sm ghost" onClick={() => setEditKey(null)}>
                  cancelar
                </button>
              </>
            ) : (
              <>
                <span className="mono muted grow" style={{ fontSize: 12 }}>
                  {k.set ? (k.hint ?? '••••') + (k.fromEnv ? '  (variável de ambiente)' : '') : '—'}
                </span>
                <button className="btn sm" onClick={() => {
                  // ao conectar, recarrega as contas para a chave aparecer lá em cima
                  setEditKey(k.id)
                }}>
                  {k.set ? 'trocar' : 'adicionar'}
                </button>
                {k.set && !k.fromEnv && (
                  <button className="btn sm ghost" title="remover" onClick={async () => keys.setData(await call<ApiKeyStatus[]>('keys:set', { id: k.id, value: null }))}>
                    <Trash2 size={12} />
                  </button>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      </div>

      {/* celular */}
      <div className="h2 row" style={{ marginBottom: 4 }} data-tour="cx-remote">
        <Smartphone size={16} /> Celular e widget
      </div>
      <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
        Um servidor local mostra seus agentes numa página para celular (instale como app na tela inicial). Para acessar fora de casa sem abrir portas, use o Tailscale.
      </div>
      <div className="grid2" style={{ marginBottom: 14, alignItems: 'start' }}>
        <div className="card pad col gap12">
          <div className="row">
            <span className={'dot ' + (r?.running ? 'live' : '')} />
            <b className="grow">Servidor remoto {r?.running ? 'ativo' : 'desligado'}</b>
            <Switch on={!!settings?.remoteEnabled} onChange={(v) => void setSettings({ remoteEnabled: v }).then(() => remote.reload())} />
          </div>
          <div className="col gap4">
            {(r?.urls ?? []).map((u) => (
              <div key={u} className="row">
                <Globe size={12} />
                <span className="mono grow ellipsis" style={{ fontSize: 12 }}>{u}</span>
                <button className="btn sm ghost icon" onClick={() => copy(u, toast)}>
                  <Copy size={11} />
                </button>
              </div>
            ))}
          </div>
          <div className="row" style={{ fontSize: 12.5 }}>
            <Wifi size={13} />
            <span className="grow">Aceitar conexões da rede local (Wi-Fi)</span>
            <Switch on={settings?.remoteBind === 'lan'} onChange={(v) => void setSettings({ remoteBind: v ? 'lan' : 'loopback' }).then(() => remote.reload())} />
          </div>
          <div className="row" style={{ fontSize: 12.5 }}>
            <ShieldCheck size={13} />
            <span className="grow">
              Tailscale {r?.tailscale.installed ? (r.tailscale.dnsName ? <span className="mono muted">{r.tailscale.dnsName}</span> : '(desconectado)') : <span className="muted">não instalado</span>}
            </span>
            {r?.tailscale.installed ? (
              <Switch on={r.tailscale.serving} onChange={(v) => void act('ts', () => call('remote:tailscale', { on: v }), v ? 'Publicado na sua tailnet (HTTPS)' : 'Tailscale serve desligado')} />
            ) : (
              <button className="btn sm" onClick={() => void open.url('https://tailscale.com/download/windows')}>
                instalar
              </button>
            )}
          </div>
          <div className="row" style={{ fontSize: 12.5 }}>
            <Webhook size={13} />
            <span className="grow">
              Hooks de atenção no Claude Code
              <div className="muted" style={{ fontSize: 11 }}>avisa quando um agente pede permissão ou termina (com backup do settings.json)</div>
            </span>
            <Switch on={!!r?.hooksInstalled} onChange={(v) => void act('hooks', () => call('remote:hooks', { install: v }), v ? 'Hooks instalados' : 'Hooks removidos')} />
          </div>
        </div>

        <div className="card pad col gap12">
          <b>Parear um celular</b>
          {r?.pairing && left > 0 ? (
            <div className="row gap12" style={{ alignItems: 'flex-start' }}>
              <Qr text={r.pairing.link} />
              <div className="col gap8 grow">
                <div className="muted" style={{ fontSize: 12 }}>Aponte a câmera do iPhone para o QR, ou abra o endereço e digite o código:</div>
                <div className="pair-code">{r.pairing.code}</div>
                <div className="muted mono" style={{ fontSize: 11 }}>
                  expira em {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} · uso único
                </div>
                <button className="btn sm" onClick={() => copy(r.pairing!.link, toast)}>
                  <Copy size={11} /> copiar link
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="muted" style={{ fontSize: 12.5 }}>
                Gere um código de uso único (vale 5 minutos). O celular recebe um token próprio, válido por 30 dias e renovado a cada uso, que você pode revogar aqui.
              </div>
              {!r?.running && <div className="chip ask">ligue o servidor remoto primeiro</div>}
              {r?.running && r.bind === 'loopback' && !r.tailscale.serving && (
                <div className="muted" style={{ fontSize: 11.5 }}>Dica: ative a rede local ou o Tailscale para o celular alcançar este PC.</div>
              )}
              <button className="btn primary" disabled={!r?.running || busy === 'pair'} onClick={() => void act('pair', () => call('remote:pair'))}>
                <Smartphone size={13} /> gerar código de pareamento
              </button>
            </>
          )}
          {devices.length > 0 && (
            <div>
              <div className="eyebrow" style={{ margin: '6px 0' }}>Dispositivos pareados</div>
              {devices.map((d) => (
                <div key={d.id} className="row" style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}>
                  <Smartphone size={13} />
                  <span className="grow ellipsis">{d.name}</span>
                  <span className="muted mono" style={{ fontSize: 11 }}>visto {ago(d.lastSeen)}</span>
                  <button className="btn sm ghost" title="revogar" onClick={() => void act('rv' + d.id, () => call('remote:revoke', { id: d.id }), 'Acesso revogado')}>
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card pad col gap8" style={{ marginBottom: 26 }}>
        <div className="row">
          <b className="grow">Widget do iPhone (somente leitura)</b>
          <button className="btn sm" onClick={() => void act('wt', () => call('remote:widgetToken'), 'Novo token do widget gerado')}>
            {r?.widgetToken ? 'gerar outro token' : 'gerar token'}
          </button>
        </div>
        <div className="muted" style={{ fontSize: 12 }}>
          O widget lê <span className="mono">/api/status</span> com um token que só permite leitura (vale 1 ano). Ele mostra quantos agentes estão rodando, quais pedem sua atenção e no que cada um trabalha. Precisa de um endereço que o iPhone alcance — o HTTPS do Tailscale é o caminho recomendado.
        </div>
        {widgetUrl && (
          <div className="row">
            <span className="mono grow ellipsis" style={{ fontSize: 11.5 }}>{widgetUrl}</span>
            <button className="btn sm" onClick={() => copy(widgetUrl, toast)}>
              <Copy size={11} /> copiar URL
            </button>
          </div>
        )}
      </div>

      {/* MCP */}
      <div className="h2 row" style={{ marginBottom: 10 }}>
        <Plug size={16} /> Conexões dos agentes (MCP)
      </div>
      <div className="grid3">
        {(cat.data?.mcp ?? []).slice(0, 30).map((m) => (
          <div key={m.agent + m.name + m.scope} className="card pad col gap4">
            <div className="row">
              <span className={'agent-badge ' + m.agent}>{AGENT_LABEL[m.agent]}</span>
              <b className="mono grow ellipsis">{m.name}</b>
              {m.uses > 0 && <span className="chip k-mcp">{m.uses}</span>}
            </div>
            <div className="muted mono ellipsis" style={{ fontSize: 11 }} title={m.command}>
              {m.transport} · {m.command}
            </div>
            <div className="muted" style={{ fontSize: 11 }}>{m.scope}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
