import { useEffect, useState } from 'react'
import { FolderPlus, X, Plus, Trash2, RefreshCw, Check, Info, Keyboard } from 'lucide-react'
import { useApp, useLoad } from '../store'
import { call, open } from '../api'
import { Field, PageHead, Switch } from '../components/ui'
import { uid } from '../util'
import type { Settings, TaskRule } from '@shared/types'
import { IS_MAC, MOD, DICTATE, OS_NAME } from '../os'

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
        <span className="grow">{settings.systemRuleEnabled ? 'ativa nos agentes abaixo' : 'desligada (o bloco é removido dos arquivos)'}</span>
        <button className="btn sm ghost" onClick={async () => setText(await call<string>('sysrule:default'))}>
          restaurar texto padrão
        </button>
        <button
          className="btn sm primary"
          disabled={!dirty}
          onClick={async () => {
            await setSettings({ systemRule: text })
            toast('Regra atualizada nos agentes')
          }}
        >
          salvar
        </button>
      </div>
      <textarea className="textarea code" rows={10} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="col gap4">
        {targets.map((t) => (
          <div key={t.path} className="row mono" style={{ fontSize: 11.5 }}>
            <span className={'dot ' + (t.active ? 'live' : '')} />
            <span style={{ width: 170 }}>{t.agent}</span>
            <span className="muted ellipsis grow click" title="abrir" onClick={() => void open.path(t.path)}>
              {t.path}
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
  if (!settings) return <div className="page muted">carregando…</div>
  const s = settings
  const patch = (p: Partial<Settings>) => void setSettings(p)

  return (
    <div className="page" style={{ maxWidth: 980 }}>
      <PageHead eyebrow="Pilothouse" title="Configurações" sub="Tudo fica salvo localmente na pasta de dados do app.">
        <button className="btn" onClick={() => setTour('main')}>
          <Info size={13} /> rever o tour
        </button>
      </PageHead>

      <Section title="Aparência" sub="Escuro por padrão. Papel é o tema claro.">
        <div className="row gap16 wrap">
          <div className="seg">
            {(
              [
                ['dark', 'escuro'],
                ['light', 'papel'],
                ['system', 'sistema']
              ] as const
            ).map(([id, label]) => (
              <span key={id} className={s.theme === id ? 'on' : ''} onClick={() => patch({ theme: id })}>
                {label}
              </span>
            ))}
          </div>
        </div>
      </Section>

      <div data-tour="st-rule">
        <Section title="Regra do sistema" sub="Uma instrução que o Pilothouse mantém nas instruções globais de cada agente com login (CLAUDE.md, AGENTS.md, GEMINI.md). Com ela, o próprio agente declara em qual tarefa a sessão está, num comentário que não aparece no chat; é isso que organiza a barra lateral em repositório → tarefa → sessão. Sem a declaração, o app usa os padrões de branch e prompt mais abaixo.">
          <SystemRule />
        </Section>
      </div>

      <Section title="Indicador de ativação" sub="Quando um agente chama uma skill, carrega uma regra/CLAUDE.md, usa um MCP ou um subagente, um aviso discreto aparece por alguns segundos. Com o Pilothouse em foco, ele aparece logo acima da caixa de texto; em qualquer outro app, num canto da tela — sem roubar foco nem cliques.">
        <div className="row gap16 wrap">
          <span className="row">
            <Switch on={s.hudEnabled} onChange={(v) => patch({ hudEnabled: v })} /> mostrar fora do app (sobre outras janelas)
          </span>
          {s.hudEnabled && (
            <div className="seg">
              {(
                [
                  ['top-left', '↖'],
                  ['top-right', '↗'],
                  ['bottom-left', '↙'],
                  ['bottom-right', '↘']
                ] as const
              ).map(([id, label]) => (
                <span key={id} className={s.hudCorner === id ? 'on' : ''} onClick={() => patch({ hudCorner: id })} title={id}>
                  {label}
                </span>
              ))}
            </div>
          )}
        </div>
      </Section>

      <Section title="Repositórios" sub="O Pilothouse descobre repos pelas sessões dos agentes e pelo Claude Code. Adicione pastas raiz para encontrar o resto (busca até 3 níveis).">
        <div className="col gap4">
          {s.scanRoots.length === 0 && <div className="muted" style={{ fontSize: 12 }}>Nenhuma pasta raiz extra.</div>}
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
                toast('Pasta adicionada e repos reescaneados')
              }
            }}
          >
            <FolderPlus size={12} /> adicionar pasta
          </button>
          <button
            className="btn sm ghost"
            onClick={async () => {
              await call('repos:rescan')
              toast('Repos reescaneados')
            }}
          >
            <RefreshCw size={12} /> reescanear
          </button>
          <span className="grow" />
          <span className="row muted" style={{ fontSize: 12 }}>
            sessão “ao vivo” se ativa nos últimos
            <input className="input" type="number" min={15} style={{ width: 70 }} value={s.liveWindowSec} onChange={(e) => patch({ liveWindowSec: Math.max(15, Number(e.target.value) || 120) })} />s
          </span>
        </div>
      </Section>

      <Section title="Detecção por padrão (reserva)" sub="Usada só quando o agente não declarou a tarefa. Regex aplicada à branch, depois ao título e ao primeiro prompt de cada sessão. O 1º grupo de captura vira o id (work item do DevOps ou chave do Jira).">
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
          <button className="btn sm" onClick={() => setRules([...rules, { id: uid(), name: 'Nova regra', pattern: '', source: 'ado', enabled: true }])}>
            <Plus size={12} /> regra
          </button>
          <input className="input code grow" value={testText} onChange={(e) => setTestText(e.target.value)} placeholder="teste: nome de branch ou título" />
          <button
            className="btn sm primary"
            disabled={JSON.stringify(rules) === JSON.stringify(s.taskRules)}
            onClick={async () => {
              await setSettings({ taskRules: rules })
              await call('snapshot:refresh')
              toast('Regras salvas; sessões reclassificadas')
            }}
          >
            salvar regras
          </button>
        </div>
      </Section>

      <Section title="Azure DevOps" sub="Organização detectada pelo MCP do Claude Code quando disponível. Use um PAT com escopo Work Items (Read & Write) em Conexões → Conectar manualmente.">
        <div className="grid3">
          <Field label="Organização">
            <input className="input" value={s.ado.org} onChange={(e) => patch({ ado: { ...s.ado, org: e.target.value.trim() } })} placeholder="minha-org" />
          </Field>
          <Field label="Projeto">
            {projects.length ? (
              <select className="select" value={s.ado.project} onChange={(e) => patch({ ado: { ...s.ado, project: e.target.value } })}>
                <option value="">(escolha)</option>
                {projects.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            ) : (
              <input className="input" value={s.ado.project} onChange={(e) => patch({ ado: { ...s.ado, project: e.target.value } })} />
            )}
          </Field>
          <Field label="Time (opcional, para a sprint)">
            <input className="input" value={s.ado.team} onChange={(e) => patch({ ado: { ...s.ado, team: e.target.value } })} />
          </Field>
        </div>
        <div className="row">
          <button
            className="btn sm"
            onClick={async () => {
              await call('ado:detect')
              await setSettings({})
              toast(s.ado.org ? 'Organização já configurada' : 'Detecção concluída')
            }}
          >
            detectar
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
            testar conexão
          </button>
          {adoUser && (
            <span className="chip fin">
              <Check size={11} /> {adoUser}
            </span>
          )}
          {s.ado.detectedFrom && <span className="muted" style={{ fontSize: 11.5 }}>detectado via {s.ado.detectedFrom}</span>}
        </div>
      </Section>

      <Section title="Jira" sub="Para abrir chaves detectadas (ex.: PROJ-123) direto no navegador.">
        <Field label="URL base">
          <input className="input" value={s.jiraBaseUrl} onChange={(e) => patch({ jiraBaseUrl: e.target.value.trim() })} placeholder="https://suaempresa.atlassian.net" />
        </Field>
      </Section>

      <Section title="Barra de digitação e agentes">
        <div className="grid3">
          <Field label="Provedor padrão (perguntar)">
            <select className="select" value={s.composerProvider} onChange={(e) => patch({ composerProvider: e.target.value as Settings['composerProvider'] })}>
              <option value="anthropic">Claude</option>
              <option value="openai">ChatGPT</option>
              <option value="google">Gemini</option>
            </select>
          </Field>
          {(['anthropic', 'openai', 'google'] as const).map((p) => (
            <Field key={p} label={`Modelo ${p === 'anthropic' ? 'Claude' : p === 'openai' ? 'OpenAI' : 'Gemini'}`}>
              <input className="input code" value={s.composerModel[p] ?? ''} onChange={(e) => patch({ composerModel: { ...s.composerModel, [p]: e.target.value.trim() } })} />
            </Field>
          ))}
          <Field label="Permissão das tarefas" hint="Perguntas (texto que termina com ?) sempre rodam só lendo.">
            <select className="select" value={s.agentPermissionMode} onChange={(e) => patch({ agentPermissionMode: e.target.value as Settings['agentPermissionMode'] })}>
              <option value="plan">plan — só planeja, não altera</option>
              <option value="default">default — pede permissão (sem resposta = nega)</option>
              <option value="acceptEdits">acceptEdits — edita arquivos</option>
            </select>
          </Field>
        </div>
      </Section>

      <Section title="Acesso remoto">
        <div className="row">
          <Switch on={s.remoteEnabled} onChange={(v) => patch({ remoteEnabled: v })} />
          <span className="grow">Servidor para celular e widget</span>
          porta
          <input className="input" type="number" style={{ width: 90 }} value={s.remotePort} onChange={(e) => patch({ remotePort: Math.min(65535, Math.max(1024, Number(e.target.value) || 7788)) })} />
        </div>
        <div className="muted" style={{ fontSize: 12 }}>Pareamento, dispositivos, Tailscale e hooks ficam em Conexões.</div>
      </Section>

      <Section title="Atalhos">
        <div className="grid2" style={{ fontSize: 12.5 }}>
          {[
            [IS_MAC ? '⌘⇧Espaço' : 'Ctrl+Shift+Space', 'traz o Pilothouse e foca a barra (global)'],
            [`${MOD}K`, 'foca a barra de digitação'],
            [`${MOD}B`, 'fixa / solta a barra lateral'],
            [`${MOD}1…8`, 'troca de página'],
            ['F11', 'maximiza'],
            [DICTATE, `ditado do ${OS_NAME} (sem chave de transcrição)`]
          ].map(([k, d]) => (
            <div key={k} className="row">
              <Keyboard size={12} />
              <span className="kbd">{k}</span>
              <span className="muted">{d}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Sobre">
        <div className="row">
          <Info size={13} />
          <span className="grow">
            Pilothouse <span className="mono">{info.data?.version}</span> · Tauri + Rust
          </span>
          {info.data && (
            <button className="btn sm" onClick={() => void open.path(info.data!.dataDir)}>
              abrir pasta de dados
            </button>
          )}
        </div>
      </Section>
    </div>
  )
}
