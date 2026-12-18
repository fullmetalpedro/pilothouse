// Tipos compartilhados entre main, preload e renderer.

export type AgentKind = 'claude-code' | 'codex' | 'gemini' | 'pilothouse'

export type EventKind =
  | 'prompt'
  | 'tool'
  | 'skill'
  | 'subagent'
  | 'mcp'
  | 'rule'
  | 'hook'
  | 'memory'
  | 'text'
  | 'error'

export interface AgentEvent {
  ts: string
  kind: EventKind
  name: string
  detail?: string
}

export interface TaskRef {
  id: string
  source: 'ado' | 'jira' | 'branch' | 'manual'
  label: string
  url?: string
}

export interface RuleHit {
  path: string
  type: string // User | Project | Local | AutoMem | Rules | AGENTS ...
  count: number
}

export interface AgentSession {
  id: string
  agent: AgentKind
  title: string
  file: string
  cwd: string
  repo: string | null
  repoName: string | null
  branch: string | null
  task: TaskRef | null
  startedAt: string
  lastActivity: string
  status: 'live' | 'idle' | 'done'
  model: string | null
  turns: number
  toolCalls: number
  tools: Record<string, number>
  skills: Record<string, number>
  subagents: Record<string, number>
  mcp: Record<string, number>
  hooks: number
  rules: RuleHit[]
  memoryWrites: string[]
  lastAction: string | null
  lastPrompt: string | null
  tokens: { input: number; output: number; cacheRead: number }
  events: AgentEvent[]
  attention?: 'asking' | 'finished' | null
  profile?: string
  /** trechos da sessão por tarefa, na ordem */
  tasks: SessionTask[]
}

/** Trecho de uma sessão dedicado a uma tarefa (início, fim, tempo ativo, conclusão). */
export interface SessionTask {
  task: TaskRef | null
  start: string
  end: string
  /** minutos com atividade; pausas de mais de 15 min não contam */
  activeMin: number
  /** quando foi concluída: marca do agente, checklist todo marcado ou o usuário */
  done: string | null
  manual: boolean
  checks: [number, number] | null
}

export interface Repo {
  path: string
  name: string
  branch: string | null
  task: TaskRef | null
  sessions: number
  liveSessions: number
  lastActivity: string | null
  remote: string | null
}

export interface TaskRule {
  id: string
  name: string
  pattern: string // regex aplicada a branch / título / prompt
  source: 'ado' | 'jira'
  enabled: boolean
}

export interface SkillInfo {
  name: string
  description: string
  source: string // user | plugin:<name> | project:<repo> | bundled
  path: string
  uses: number
  lastUsed: string | null
  agent: AgentKind
}

export interface RuleFile {
  path: string
  scope: 'global' | 'project' | 'memory' | 'local'
  agent: AgentKind
  kind: string // CLAUDE.md | AGENTS.md | GEMINI.md | rule | memory-index
  repo: string | null
  size: number
  modified: string
  hits: number
}

export interface McpServer {
  name: string
  agent: AgentKind
  scope: string // user | project:<path>
  transport: string
  command: string
  uses: number
}

export interface HookInfo {
  agent: AgentKind
  event: string
  matcher: string
  command: string
  source: string
}

export interface PluginInfo {
  name: string
  enabled: boolean
  marketplace: string
}

export interface SubagentDef {
  name: string
  description: string
  path: string
  source: string
}

export interface Catalog {
  skills: SkillInfo[]
  rules: RuleFile[]
  mcp: McpServer[]
  hooks: HookInfo[]
  plugins: PluginInfo[]
  agents: SubagentDef[]
  commands: SubagentDef[]
}

export interface MemoryItem {
  id: string
  agent: AgentKind
  scope: string // projeto ou global
  title: string
  description: string
  path: string | null
  content: string
  modified: string
  editable: boolean
  type: string // user | feedback | project | reference | transcript | note | index | rules
  tags: string[]
}

export interface Account {
  provider: string
  product: string
  detected: boolean
  identity: string | null
  detail: string
  source: string
  profile?: string
  loggedIn?: boolean
}

export interface ApiKeyStatus {
  id: string
  label: string
  set: boolean
  hint: string | null
  fromEnv: boolean
}

export interface InternalTask {
  id: string
  title: string
  notes: string
  status: 'todo' | 'doing' | 'done'
  repo: string | null
  link: TaskRef | null
  createdAt: string
  updatedAt: string
  sessionIds: string[]
}

export interface AdoConfig {
  org: string
  project: string
  team: string
  user: string
  detectedFrom: string | null
}

export interface AdoWorkItem {
  id: number
  title: string
  state: string
  type: string
  assignedTo: string | null
  iteration: string | null
  area: string | null
  url: string
  changed: string
  priority: number | null
  remaining: number | null
  completed: number | null
  parent: number | null
}

export interface Transcript {
  id: string
  source: 'wispr' | 'folder' | 'composer'
  text: string
  app: string | null
  ts: string
  words: number
  repo: string | null
  task: string | null
  inMemory: boolean
}

export interface Settings {
  scanRoots: string[]
  taskRules: TaskRule[]
  transcriptFolder: string | null
  wisprAutoImport: boolean
  wisprMinWords: number
  liveWindowSec: number
  sidebarPinned: boolean
  agentPermissionMode: 'default' | 'acceptEdits' | 'plan'
  ado: AdoConfig
  jiraBaseUrl: string
  remoteEnabled: boolean
  remotePort: number
  remoteBind: 'loopback' | 'lan'
  theme: 'dark' | 'light' | 'system'
  hudEnabled: boolean
  hudCorner: 'bottom-right' | 'top-right' | 'bottom-left' | 'top-left'
  tourDone: boolean
  toursSeen: string[]
  systemRule: string
  systemRuleEnabled: boolean
  language: 'auto' | 'pt' | 'en' | 'fr'
}

export interface Snapshot {
  sessions: AgentSession[]
  repos: Repo[]
  generatedAt: string
}

export interface StreamChunk {
  streamId: string
  delta?: string
  event?: AgentEvent
  done?: boolean
  error?: string
  sessionId?: string
  needsLogin?: string
}

export type ComposerMode = 'ask' | 'agent' | 'note' | 'task'

// ---------- Studio: skills, regras e rotinas criadas no app ----------

export interface LibraryRule {
  id: string
  name: string
  description: string
  body: string
  targets: string[] // 'global' | caminho de repo
  alsoAgentsMd: boolean
  enabled: boolean
  updatedAt: string
  syncedAt: string | null
}

export interface Routine {
  id: string
  name: string
  prompt: string
  repo: string | null
  schedule: { kind: 'interval'; minutes: number } | { kind: 'daily'; time: string; weekdays: boolean } | { kind: 'manual' }
  enabled: boolean
  lastRun: string | null
  lastStatus: 'ok' | 'error' | 'running' | null
  lastOutput: string
  runs: number
}

// ---------- Acesso remoto (celular / widget) ----------

export interface RemoteDevice {
  id: string
  name: string
  createdAt: string
  lastSeen: string
  expires: string
  readOnly: boolean
}

export interface RemoteStatus {
  running: boolean
  port: number
  bind: 'loopback' | 'lan'
  urls: string[]
  tailscale: { installed: boolean; dnsName: string | null; serving: boolean }
  devices: RemoteDevice[]
  pairing: { code: string; expires: string; link: string } | null
  hooksInstalled: boolean
  widgetToken: string | null
}

export type Attention = 'asking' | 'finished' | null

export interface Activation {
  sessionId: string
  session: string
  repo: string | null
  agent: string
  kind: string
  name: string
  detail?: string
  ts: string
}
