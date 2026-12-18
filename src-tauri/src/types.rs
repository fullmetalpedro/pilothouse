//! Tipos espelhados em src/shared/types.ts (serde camelCase).
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub type Counts = BTreeMap<String, u32>;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AgentEvent {
    pub ts: String,
    pub kind: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TaskRef {
    pub id: String,
    pub source: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RuleHit {
    pub path: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub count: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Tokens {
    pub input: u64,
    pub output: u64,
    pub cache_read: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AgentSession {
    pub id: String,
    pub agent: String,
    pub title: String,
    pub file: String,
    pub cwd: String,
    pub repo: Option<String>,
    pub repo_name: Option<String>,
    pub branch: Option<String>,
    pub task: Option<TaskRef>,
    pub started_at: String,
    pub last_activity: String,
    pub status: String,
    pub model: Option<String>,
    pub turns: u32,
    pub tool_calls: u32,
    pub tools: Counts,
    pub skills: Counts,
    pub subagents: Counts,
    pub mcp: Counts,
    pub hooks: u32,
    pub rules: Vec<RuleHit>,
    pub memory_writes: Vec<String>,
    pub last_action: Option<String>,
    pub last_prompt: Option<String>,
    pub tokens: Tokens,
    pub events: Vec<AgentEvent>,
    pub attention: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
    /// trechos da sessão por tarefa, na ordem (ver timeline.rs)
    pub tasks: Vec<SessionTask>,
    #[serde(skip)]
    pub timeline: crate::timeline::Timeline,
}

/// Um trecho de uma sessão dedicado a uma tarefa.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SessionTask {
    pub task: Option<TaskRef>,
    pub start: String,
    pub end: String,
    /// minutos com atividade (pausas de mais de 15 min não contam)
    pub active_min: u32,
    /// quando foi concluída (marca do agente, checklist todo marcado ou o usuário)
    pub done: Option<String>,
    /// o usuário marcou ou desmarcou à mão
    pub manual: bool,
    /// último checklist: [marcados, total]
    pub checks: Option<(u32, u32)>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Repo {
    pub path: String,
    pub name: String,
    pub branch: Option<String>,
    pub task: Option<TaskRef>,
    pub sessions: u32,
    pub live_sessions: u32,
    pub last_activity: Option<String>,
    pub remote: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub sessions: Vec<AgentSession>,
    pub repos: Vec<Repo>,
    pub generated_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TaskRule {
    pub id: String,
    pub name: String,
    pub pattern: String,
    pub source: String,
    pub enabled: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AdoConfig {
    pub org: String,
    pub project: String,
    pub team: String,
    pub user: String,
    pub detected_from: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub scan_roots: Vec<String>,
    pub task_rules: Vec<TaskRule>,
    pub transcript_folder: Option<String>,
    pub wispr_auto_import: bool,
    pub wispr_min_words: u32,
    pub live_window_sec: u64,
    pub sidebar_pinned: bool,
    pub agent_permission_mode: String,
    pub ado: AdoConfig,
    pub jira_base_url: String,
    pub remote_enabled: bool,
    pub remote_port: u16,
    pub remote_bind: String,
    pub theme: String,
    pub hud_enabled: bool,
    pub hud_corner: String,
    pub tour_done: bool,
    pub tours_seen: Vec<String>,
    pub system_rule: String,
    pub system_rule_enabled: bool,
    /// "auto" | "pt" | "en" | "fr". Instalação nova: "auto"; configurações antigas sem o campo eram só em português.
    #[serde(default = "legacy_language")]
    pub language: String,
}

impl Default for Settings {
    fn default() -> Self {
        let rule = |id: &str, name: &str, pattern: &str, source: &str| TaskRule { id: id.into(), name: name.into(), pattern: pattern.into(), source: source.into(), enabled: true };
        Settings {
            scan_roots: vec![],
            task_rules: vec![
                rule("ado-ab", "AB#123 (Azure Boards)", r"AB#(\d+)", "ado"),
                rule("ado-branch", "branch com id numérico (feature/12345-…)", r"(?:^|[/_-])(\d{3,7})(?:[/_-]|$)", "ado"),
                rule("ado-wi", "#12345 / wi12345 / task-12345", r"(?i)(?:#|\bwi|\btask[-_ ]?|\bpbi[-_ ]?|\bbug[-_ ]?)(\d{3,7})\b", "ado"),
                rule("jira", "Chave Jira (PROJ-123)", r"\b([A-Z][A-Z0-9]{1,9}-\d+)\b", "jira"),
            ],
            transcript_folder: None,
            wispr_auto_import: true,
            wispr_min_words: 12,
            live_window_sec: 120,
            sidebar_pinned: true,
            agent_permission_mode: "acceptEdits".into(),
            ado: AdoConfig::default(),
            jira_base_url: String::new(),
            remote_enabled: true,
            remote_port: 7788,
            remote_bind: "loopback".into(),
            theme: "dark".into(),
            hud_enabled: true,
            hud_corner: "bottom-right".into(),
            tour_done: false,
            tours_seen: vec![],
            system_rule: crate::sysrule::DEFAULT.into(),
            system_rule_enabled: true,
            language: "auto".into(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct SkillInfo {
    pub name: String,
    pub description: String,
    pub source: String,
    pub path: String,
    pub uses: u32,
    pub last_used: Option<String>,
    pub agent: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RuleFile {
    pub path: String,
    pub scope: String,
    pub agent: String,
    pub kind: String,
    pub repo: Option<String>,
    pub size: u64,
    pub modified: String,
    pub hits: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct McpServer {
    pub name: String,
    pub agent: String,
    pub scope: String,
    pub transport: String,
    pub command: String,
    pub uses: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HookInfo {
    pub agent: String,
    pub event: String,
    pub matcher: String,
    pub command: String,
    pub source: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PluginInfo {
    pub name: String,
    pub enabled: bool,
    pub marketplace: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SubagentDef {
    pub name: String,
    pub description: String,
    pub path: String,
    pub source: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    pub skills: Vec<SkillInfo>,
    pub rules: Vec<RuleFile>,
    pub mcp: Vec<McpServer>,
    pub hooks: Vec<HookInfo>,
    pub plugins: Vec<PluginInfo>,
    pub agents: Vec<SubagentDef>,
    pub commands: Vec<SubagentDef>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct MemoryItem {
    pub id: String,
    pub agent: String,
    pub scope: String,
    pub title: String,
    pub description: String,
    pub path: Option<String>,
    pub content: String,
    pub modified: String,
    pub editable: bool,
    #[serde(rename = "type")]
    pub kind: String,
    pub tags: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub provider: String,
    pub product: String,
    pub detected: bool,
    pub identity: Option<String>,
    pub detail: String,
    pub source: String,
    /// perfil do Claude Code ("principal" ou o nome) — só nas contas Claude Code
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
    /// login válido no CLI (None quando não se aplica)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logged_in: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ApiKeyStatus {
    pub id: String,
    pub label: String,
    pub set: bool,
    pub hint: Option<String>,
    pub from_env: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct InternalTask {
    pub id: String,
    pub title: String,
    pub notes: String,
    pub status: String,
    pub repo: Option<String>,
    pub link: Option<TaskRef>,
    pub created_at: String,
    pub updated_at: String,
    pub session_ids: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AdoWorkItem {
    pub id: u64,
    pub title: String,
    pub state: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub assigned_to: Option<String>,
    pub iteration: Option<String>,
    pub area: Option<String>,
    pub url: String,
    pub changed: String,
    pub priority: Option<f64>,
    pub remaining: Option<f64>,
    pub completed: Option<f64>,
    pub parent: Option<u64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Transcript {
    pub id: String,
    pub source: String,
    pub text: String,
    pub app: Option<String>,
    pub ts: String,
    pub words: u32,
    pub repo: Option<String>,
    pub task: Option<String>,
    pub in_memory: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct LibraryRule {
    pub id: String,
    pub name: String,
    pub description: String,
    pub body: String,
    pub targets: Vec<String>,
    pub also_agents_md: bool,
    pub enabled: bool,
    pub updated_at: String,
    pub synced_at: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Schedule {
    #[serde(rename = "interval")]
    Interval { minutes: u32 },
    #[serde(rename = "daily")]
    Daily { time: String, weekdays: bool },
    #[serde(rename = "manual")]
    Manual,
}

impl Default for Schedule {
    fn default() -> Self {
        Schedule::Manual
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Routine {
    pub id: String,
    pub name: String,
    pub prompt: String,
    pub repo: Option<String>,
    pub schedule: Schedule,
    pub enabled: bool,
    pub last_run: Option<String>,
    pub last_status: Option<String>,
    pub last_output: String,
    pub runs: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDevice {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub last_seen: String,
    pub expires: String,
    pub read_only: bool,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub token_hash: String,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct StreamChunk {
    pub stream_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub event: Option<AgentEvent>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub done: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// id da sessão do Claude Code (vem no init); o chat usa para abrir a conversa certa
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    /// perfil que precisa entrar na conta (o chat mostra o botão "entrar")
    #[serde(skip_serializing_if = "Option::is_none")]
    pub needs_login: Option<String>,
}

fn legacy_language() -> String {
    "pt".into()
}
