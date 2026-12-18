import { useEffect, useState } from 'react'
import { FolderPlus, X, Plus, Trash2, RefreshCw, Check, Info, Keyboard, Download } from 'lucide-react'
import { useApp, useLoad } from '../store'
import { call, on, open } from '../api'
import { Field, PageHead, Switch } from '../components/ui'
import { uid } from '../util'
import type { Settings, TaskRule } from '@shared/types'
import { IS_MAC, MOD, DICTATE, OS_NAME } from '../os'
import { t } from '../i18n'

/** Testa regras no navegador. Regex do Rust → JS: (?i) vira flag. */
function testRule(pattern: string, text: string): string | null {
  try {
    let flags = ''
    let p = pattern
    if (p.startsWith('(?i)')) {
      flags = 'i'
      p = p.slice(4)
    }
    const m = new RegExp(p, flags).exec(text)
    return m ? m[1] ?? m[0] : null
  } catch {
    return null
  }
}

function Section({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="card pad col gap12" style={{ marginBottom: 16 }}>
      <div>
        <div className="h2">{title}</div>
        {sub && <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{sub}</div>}
      </div>
      {children}
    </div>
  )
}

/** Um clique: procura a versão nova no GitHub e, se houver, já baixa, instala e reinicia. */
function Updater() {
  const { toast } = useApp()
  const [st, setSt] = useState<'idle' | 'checking' | 'latest' | 'down'>('idle')
  const [next, setNext] = useState('')
  const [pct, setPct] = useState(0)
  useEffect(() => on<{ pct: number }>('update:progress', (p) => setPct(p.pct)), [])
  const go = async () => {
    setSt('checking')
    try {
      const u = await call<{ version: string } | null>('update:check')
      if (!u) return setSt('latest')
      setNext(u.version)
      setPct(0)
      setSt('down')
      await call('update:install') // o app fecha e volta na versão nova
    } catch (e) {
      setSt('idle')
      toast(String(e), true)
    }
  }
  return (
    <div className="row">
      <Download size={13} />
      <span className="grow muted">
        {st === 'latest'
          ? t('Você já está na versão mais recente.')
          : st === 'down'
            ? pct < 100
              ? t('Baixando a versão {v}… {p}%', { v: next, p: String(pct) })
              : t('Instalando a versão {v}; o Pilothouse reinicia sozinho.', { v: next })
            : t('Atualizações vêm direto do GitHub, assinadas.')}
      </span>
      <button className="btn sm" disabled={st === 'checking' || st === 'down'} onClick={() => void go()}>
        {st === 'checking' ? t('procurando…') : t('Procurar atualização')}
      </button>
    </div>
  )
}

function SystemRule() {
  const { settings, setSettings, toast } = useApp()
  const [text, setText] = useState(settings?.systemRule ?? '')
  const [targets, setTargets] = useState<{ agent: string; path: string; active: boolean }[]>([])
  const reload = () => void call<typeof targets>('sysrule:status').then(setTargets).catch(() => {})
  useEffect(reload, [settings?.systemRuleEnabled, settings?.systemRule])
  if (!settings) return null
  const dirty = text !== settings.systemRule
  return (
    <>
      <div className="row">
        <Switch on={settings.systemRuleEnabled} onChange={(v) => void setSettings({ systemRuleEnabled: v })} />
        <span className="grow">{settings.systemRuleEnabled ? t('ativa nos agentes abaixo') : t('desligada (o bloco é removido dos arquivos)')}</span>
        <button className="btn sm ghost" onClick={async () => setText(await call<string>('sysrule:default'))}>
          {t('restaurar texto padrão')}
        </button>
        <button
          className="btn sm primary"
          disabled={!dirty}
          onClick={async () => {
            await setSettings({ systemRule: text })
            toast(t('Regra atualizada nos agentes'))
          }}
        >
          {t('salvar')}
        </button>
      </div>
      <textarea className="textarea code" rows={10} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="col gap4">
        {targets.map((tg) => (
          <div key={tg.path} className="row mono" style={{ fontSize: 11.5 }}>
            <span className={'dot ' + (tg.active ? 'live' : '')} />
            <span style={{ width: 170 }}>{tg.agent}</span>
            <span className="muted ellipsis grow click" title={t('abrir')} onClick={() => void open.path(tg.path)}>
              {tg.path}
            </span>
          </div>
        ))}
      </div>
    </>
  )
}

export function SettingsPage() {
  const { settings, setSettings, toast, setTour } = useApp()
  const info = useLoad<{ version: string; dataDir: string }>('app:info')
  const [projects, setProjects] = useState<string[]>([])
  const [testText, setTestText] = useState('feature/AB#48213-ajuste-login')
  const [adoUser, setAdoUser] = useState<string | null>(null)
  const [rules, setRules] = useState<TaskRule[]>([])
  useEffect(() => {
    if (settings) setRules(settings.taskRules)
  }, [settings?.taskRules])
  if (!settings) return <div className="page muted">{t('carregando…')}</div>
  const s = settings
  const patch = (p: Partial<Settings>) => void setSettings(p)
  const liveLabel = t('sessão “ao vivo” se ativa nos últimos {campo}s').split('{campo}')

  return (
    <div className="page" style={{ maxWidth: 980 }}>
      <PageHead eyebrow="Pilothouse" title={t('Configurações')} sub={t('Tudo fica salvo localmente na pasta de dados do app.')}>
        <button className="btn" onClick={() => setTour('main')}>
          <Info size={13} /> {t('rever o tour')}
        </button>
      </PageHead>

      <Section title={t('Aparência')} sub={t('Escuro por padrão. Papel é o tema claro.')}>
        <div className="row gap16 wrap" style={{ alignItems: 'flex-start' }}>
          <Field label={t('Tema')}>
            <div className="seg">
              {(
                [
                  ['dark', 'escuro'],
                  ['light', 'papel'],
                  ['system', 'sistema']
                ] as const
              ).map(([id, label]) => (
                <span key={id} className={s.theme === id ? 'on' : ''} onClick={() => patch({ theme: id })}>
                  {t(label)}
                </span>
              ))}
            </div>
          </Field>
          <Field label={t('Idioma')}>
            <select className="select" style={{ width: 200 }} value={s.language ?? 'auto'} onChange={(e) => patch({ language: e.target.value as Settings['language'] })}>
              <option value="auto">{t('Automático (sistema)')}</option>
              <option value="pt">Português</option>
              <option value="en">English</option>
              <option value="fr">Français</option>
            </select>
          </Field>
        </div>
      </Section>

      <div data-tour="st-rule">
        <Section title={t('Regra do sistema')} sub={t('Uma instrução que o Pilothouse mantém nas instruções globais de cada agente com login (CLAUDE.md, AGENTS.md, GEMINI.md). Com ela, o próprio agente declara em qual tarefa a sessão está, num comentário que não aparece no chat; é isso que organiza a barra lateral em repositório → tarefa → sessão. Sem a declaração, o app usa os padrões de branch e prompt mais abaixo.')}>
          <SystemRule />
        </Section>
      </div>

      <Section title={t('Indicador de ativação')} sub={t('Quando um agente chama uma skill, carrega uma regra/CLAUDE.md, usa um MCP ou um subagente, um aviso discreto aparece por alguns segundos. Com o Pilothouse em foco, ele aparece logo acima da caixa de texto; em qualquer outro app, num canto da tela — sem roubar foco nem cliques.')}>
        <div className="row gap16 wrap">
          <span className="row">
            <Switch on={s.hudEnabled} onChange={(v) => patch({ hudEnabled: v })} /> {t('mostrar fora do app (sobre outras janelas)')}
          </span>
          {s.hudEnabled && (
            <div className="seg">
              {(
                [
                  ['top-left', '↖', 'canto superior esquerdo'],
                  ['top-right', '↗', 'canto superior direito'],
                  ['bottom-left', '↙', 'canto inferior esquerdo'],
                  ['bottom-right', '↘', 'canto inferior direito']
                ] as const
              ).map(([id, label, tip]) => (
                <span key={id} className={s.hudCorner === id ? 'on' : ''} onClick={() => patch({ hudCorner: id })} title={t(tip)}>
                  {label}
                </span>
              ))}
            </div>
          )}
        </div>
      </Section>

      <Section title={t('Repositórios')} sub={t('O Pilothouse descobre repos pelas sessões dos agentes e pelo Claude Code. Adicione pastas raiz para encontrar o resto (busca até 3 níveis).')}>
        <div className="col gap4">
          {s.scanRoots.length === 0 && <div className="muted" style={{ fontSize: 12 }}>{t('Nenhuma pasta raiz extra.')}</div>}
          {s.scanRoots.map((r) => (
            <div key={r} className="row">
              <span className="mono grow">{r}</span>
              <button className="btn sm ghost icon" onClick={() => patch({ scanRoots: s.scanRoots.filter((x) => x !== r) })}>
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
        <div className="row">
          <button
            className="btn sm"
            onClick={async () => {
              const p = await call<string | null>('dialog:pickFolder')
              if (p && !s.scanRoots.includes(p)) {
                await setSettings({ scanRoots: [...s.scanRoots, p] })
                await call('repos:rescan')
                toast(t('Pasta adicionada e repos reescaneados'))
              }
            }}
          >
            <FolderPlus size={12} /> {t('adicionar pasta')}
          </button>
          <button
            className="btn sm ghost"
            onClick={async () => {
              await call('repos:rescan')
              toast(t('Repos reescaneados'))
            }}
          >
            <RefreshCw size={12} /> {t('reescanear')}
          </button>
          <span className="grow" />
          <span className="row muted" style={{ fontSize: 12 }}>
            {liveLabel[0]}
            <input className="input" type="number" min={15} style={{ width: 70 }} value={s.liveWindowSec} onChange={(e) => patch({ liveWindowSec: Math.max(15, Number(e.target.value) || 120) })} />
            {liveLabel[1]}
          </span>
        </div>
      </Section>

      <Section title={t('Detecção por padrão (reserva)')} sub={t('Usada só quando o agente não declarou a tarefa. Regex aplicada à branch, depois ao título e ao primeiro prompt de cada sessão. O 1º grupo de captura vira o id (work item do DevOps ou chave do Jira).')}>
        <div className="col gap8">
          {rules.map((r, i) => {
            const hit = testRule(r.pattern, testText)
            return (
              <div key={r.id} className="row">
                <Switch on={r.enabled} onChange={(v) => setRules(rules.map((x, j) => (j === i ? { ...x, enabled: v } : x)))} />
                <input className="input" style={{ width: 170 }} value={r.name} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <select className="select" style={{ width: 110 }} value={r.source} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, source: e.target.value as TaskRule['source'] } : x)))}>
                  <option value="ado">DevOps</option>
                  <option value="jira">Jira</option>
                </select>
                <input className="input code grow" value={r.pattern} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, pattern: e.target.value } : x)))} spellCheck={false} />
                <span className={'chip ' + (hit ? 'task' : '')} style={{ minWidth: 80, justifyContent: 'center' }}>
                  {hit ?? '—'}
                </span>
                <button className="btn sm ghost icon" onClick={() => setRules(rules.filter((_, j) => j !== i))}>
                  <Trash2 size={12} />
                </button>
              </div>
            )
          })}
        </div>
        <div className="row">
          <button className="btn sm" onClick={() => setRules([...rules, { id: uid(), name: t('Nova regra'), pattern: '', source: 'ado', enabled: true }])}>
            <Plus size={12} /> {t('regra')}
          </button>
          <input className="input code grow" value={testText} onChange={(e) => setTestText(e.target.value)} placeholder={t('teste: nome de branch ou título')} />
          <button
            className="btn sm primary"
            disabled={JSON.stringify(rules) === JSON.stringify(s.taskRules)}
            onClick={async () => {
              await setSettings({ taskRules: rules })
              await call('snapshot:refresh')
              toast(t('Regras salvas; sessões reclassificadas'))
            }}
          >
            {t('salvar regras')}
          </button>
        </div>
      </Section>

      <Section title="Azure DevOps" sub={t('Organização detectada pelo MCP do Claude Code quando disponível. Use um PAT com escopo Work Items (Read & Write) em Conexões → Conectar manualmente.')}>
        <div className="grid3">
          <Field label={t('Organização')}>
            <input className="input" value={s.ado.org} onChange={(e) => patch({ ado: { ...s.ado, org: e.target.value.trim() } })} placeholder={t('minha-org')} />
          </Field>
          <Field label={t('Projeto')}>
            {projects.length ? (
              <select className="select" value={s.ado.project} onChange={(e) => patch({ ado: { ...s.ado, project: e.target.value } })}>
                <option value="">{t('(escolha)')}</option>
                {projects.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            ) : (
              <input className="input" value={s.ado.project} onChange={(e) => patch({ ado: { ...s.ado, project: e.target.value } })} />
            )}
          </Field>
          <Field label={t('Time (opcional, para a sprint)')}>
            <input className="input" value={s.ado.team} onChange={(e) => patch({ ado: { ...s.ado, team: e.target.value } })} />
          </Field>
        </div>
        <div className="row">
          <button
            className="btn sm"
            onClick={async () => {
              await call('ado:detect')
              await setSettings({})
              toast(s.ado.org ? t('Organização já configurada') : t('Detecção concluída'))
            }}
          >
            {t('detectar')}
          </button>
          <button
            className="btn sm"
            onClick={async () => {
              try {
                const p = await call<{ name: string }>('ado:test')
                setAdoUser(p.name)
                setProjects(await call<string[]>('ado:projects'))
              } catch (e) {
                setAdoUser(null)
                toast(String(e), true)
              }
            }}
          >
            {t('testar conexão')}
          </button>
          {adoUser && (
            <span className="chip fin">
              <Check size={11} /> {adoUser}
            </span>
          )}
          {s.ado.detectedFrom && <span className="muted" style={{ fontSize: 11.5 }}>{t('detectado via {fonte}', { fonte: s.ado.detectedFrom })}</span>}
        </div>
      </Section>

      <Section title="Jira" sub={t('Para abrir chaves detectadas (ex.: PROJ-123) direto no navegador.')}>
        <Field label={t('URL base')}>
          <input className="input" value={s.jiraBaseUrl} onChange={(e) => patch({ jiraBaseUrl: e.target.value.trim() })} placeholder={t('https://suaempresa.atlassian.net')} />
        </Field>
      </Section>

      <Section title={t('Barra de digitação e agentes')}>
        <div className="grid3">
          <Field label={t('Provedor padrão (perguntar)')}>
            <select className="select" value={s.composerProvider} onChange={(e) => patch({ composerProvider: e.target.value as Settings['composerProvider'] })}>
              <option value="anthropic">Claude</option>
              <option value="openai">ChatGPT</option>
              <option value="google">Gemini</option>
            </select>
          </Field>
          {(['anthropic', 'openai', 'google'] as const).map((p) => (
            <Field key={p} label={t('Modelo {nome}', { nome: p === 'anthropic' ? 'Claude' : p === 'openai' ? 'OpenAI' : 'Gemini' })}>
              <input className="input code" value={s.composerModel[p] ?? ''} onChange={(e) => patch({ composerModel: { ...s.composerModel, [p]: e.target.value.trim() } })} />
            </Field>
          ))}
          <Field label={t('Permissão das tarefas')} hint={t('Perguntas (texto que termina com ?) sempre rodam só lendo.')}>
            <select className="select" value={s.agentPermissionMode} onChange={(e) => patch({ agentPermissionMode: e.target.value as Settings['agentPermissionMode'] })}>
              <option value="plan">plan — {t('só planeja, não altera')}</option>
              <option value="default">default — {t('pede permissão (sem resposta = nega)')}</option>
              <option value="acceptEdits">acceptEdits — {t('edita arquivos')}</option>
            </select>
          </Field>
        </div>
      </Section>

      <Section title={t('Acesso remoto')}>
        <div className="row">
          <Switch on={s.remoteEnabled} onChange={(v) => patch({ remoteEnabled: v })} />
          <span className="grow">{t('Servidor para celular e widget')}</span>
          {t('porta')}
          <input className="input" type="number" style={{ width: 90 }} value={s.remotePort} onChange={(e) => patch({ remotePort: Math.min(65535, Math.max(1024, Number(e.target.value) || 7788)) })} />
        </div>
        <div className="muted" style={{ fontSize: 12 }}>{t('Pareamento, dispositivos, Tailscale e hooks ficam em Conexões.')}</div>
      </Section>

      <Section title={t('Atalhos')}>
        <div className="grid2" style={{ fontSize: 12.5 }}>
          {[
            [IS_MAC ? t('⌘⇧Espaço') : 'Ctrl+Shift+Space', t('traz o Pilothouse e foca a barra (global)')],
            [`${MOD}K`, t('foca a barra de digitação')],
            [`${MOD}B`, t('fixa / solta a barra lateral')],
            [`${MOD}1…8`, t('troca de página')],
            ['F11', t('maximiza')],
            [DICTATE, t('ditado do {os} (sem chave de transcrição)', { os: OS_NAME })]
          ].map(([k, d]) => (
            <div key={k} className="row">
              <Keyboard size={12} />
              <span className="kbd">{k}</span>
              <span className="muted">{d}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title={t('Sobre')}>
        <div className="row">
          <Info size={13} />
          <span className="grow">
            Pilothouse <span className="mono">{info.data?.version}</span> · Tauri + Rust
          </span>
          {info.data && (
            <button className="btn sm" onClick={() => void open.path(info.data!.dataDir)}>
              {t('abrir pasta de dados')}
            </button>
          )}
        </div>
        <Updater />
      </Section>
    </div>
  )
}
