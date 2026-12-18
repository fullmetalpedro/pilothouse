//! Leitura incremental dos transcripts dos agentes (Claude Code, Codex) e montagem do snapshot.
use crate::store;
use crate::taskdetect;
use crate::types::*;
use crate::util::*;
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

const MAX_AGE_DAYS: u64 = 21;
const MAX_EVENTS: usize = 300;
const FIRST_READ_MAX: u64 = 24 * 1024 * 1024;

#[derive(Default)]
struct ParseState {
    offset: u64,
    carry: Vec<u8>,
    s: AgentSession,
    rule_order: Vec<String>,
    rule_map: HashMap<String, RuleHit>,
    first_prompt: Option<String>,
    custom_title: Option<String>,
    agent_name: Option<String>,
    tool_names: HashMap<String, String>,
    /// mensagens por pasta de trabalho: um `cd` no meio da sessão não muda o repo dela
    cwd_counts: HashMap<String, u32>,
}

struct Inner {
    states: HashMap<String, ParseState>,
    codex: HashMap<String, (u64, Option<AgentSession>)>,
    git_roots: HashMap<String, Option<PathBuf>>,
    snapshot: Snapshot,
    attention: HashMap<String, (String, u64)>,
    extra_repos: Vec<String>,
}

static INNER: OnceLock<Mutex<Inner>> = OnceLock::new();
fn inner() -> std::sync::MutexGuard<'static, Inner> {
    INNER
        .get_or_init(|| Mutex::new(Inner { states: HashMap::new(), codex: HashMap::new(), git_roots: HashMap::new(), snapshot: Snapshot::default(), attention: HashMap::new(), extra_repos: vec![] }))
        .lock()
        .unwrap()
}

pub fn snapshot() -> Snapshot {
    inner().snapshot.clone()
}

// ---------------- atenção (hooks) ----------------

pub fn set_attention(session_id: &str, state: Option<&str>) {
    if session_id.is_empty() {
        return;
    }
    let mut i = inner();
    match state {
        Some(s) => {
            i.attention.insert(session_id.to_string(), (s.to_string(), now_ms()));
        }
        None => {
            i.attention.remove(session_id);
        }
    }
}

// ---------------- listagem ----------------

pub struct FileInfo {
    pub path: PathBuf,
    pub mtime: u64,
    pub size: u64,
}

/// Transcript .jsonl mexido nos últimos MAX_AGE_DAYS.
fn recent(path: PathBuf) -> Option<FileInfo> {
    let mtime = mtime_ms(&path)?;
    let size = fs::metadata(&path).ok()?.len();
    (mtime >= now_ms().saturating_sub(MAX_AGE_DAYS * 86_400_000)).then_some(FileInfo { path, mtime, size })
}

fn list_claude() -> Vec<FileInfo> {
    claude_profiles()
        .into_iter()
        .flat_map(|(_, d)| ls(&d.join("projects")))
        .filter(|p| p.is_dir)
        .flat_map(|p| ls(&p.path))
        .filter(|f| !f.is_dir && f.name.ends_with(".jsonl"))
        .filter_map(|f| recent(f.path))
        .collect()
}

fn list_codex() -> Vec<FileInfo> {
    fn walk(d: &Path, depth: u32, out: &mut Vec<FileInfo>) {
        for e in ls(d) {
            if e.is_dir && depth < 4 {
                walk(&e.path, depth + 1, out);
            } else if e.name.ends_with(".jsonl") {
                out.extend(recent(e.path));
            }
        }
    }
    let mut out = vec![];
    walk(&codex_dir().join("sessions"), 0, &mut out);
    out
}

// ---------------- parser do Claude Code ----------------

fn bump(m: &mut Counts, k: &str) {
    *m.entry(k.to_string()).or_insert(0) += 1;
}

fn text_of(c: &Value) -> String {
    match c {
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().filter(|p| p["type"] == "text").filter_map(|p| p["text"].as_str()).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

fn strip_reminders(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find("<system-reminder>") {
        out.push_str(&rest[..i]);
        match rest[i..].find("</system-reminder>") {
            Some(j) => rest = &rest[i + j + "</system-reminder>".len()..],
            None => {
                rest = "";
                break;
            }
        }
    }
    out.push_str(rest);
    out.trim().to_string()
}

fn is_noise(t: &str) -> bool {
    let t = t.trim_start();
    ["<system-reminder", "<command-", "<local-command", "<task-notification", "<side-sessions-event", "<ci-monitor-event"].iter().any(|p| t.starts_with(p))
}

fn describe(input: &Value) -> String {
    for k in ["command", "file_path", "path", "pattern", "url", "query", "description", "prompt", "skill"] {
        if let Some(s) = input[k].as_str() {
            return clip(s, 140);
        }
    }
    String::new()
}

fn pretty_server(s: &str) -> String {
    if s.len() >= 36 && s.chars().nth(8) == Some('-') && s.chars().take(8).all(|c| c.is_ascii_hexdigit()) {
        format!("connector:{}", &s[..6])
    } else {
        s.to_string()
    }
}

fn push(st: &mut ParseState, e: AgentEvent) {
    st.s.events.push(e);
    if st.s.events.len() > MAX_EVENTS {
        let n = st.s.events.len() - MAX_EVENTS;
        st.s.events.drain(0..n);
    }
}

fn ev(ts: &str, kind: &str, name: impl Into<String>, detail: Option<String>) -> AgentEvent {
    AgentEvent { ts: ts.to_string(), kind: kind.to_string(), name: name.into(), detail: detail.filter(|d| !d.is_empty()) }
}

fn ingest(st: &mut ParseState, o: &Value) {
    let ts = o["timestamp"].as_str().unwrap_or("").to_string();
    if let Some(c) = o["cwd"].as_str() {
        *st.cwd_counts.entry(c.to_string()).or_insert(0) += 1;
    }
    if let Some(b) = o["gitBranch"].as_str() {
        if b != "HEAD" && !b.is_empty() {
            st.s.branch = Some(b.to_string());
        }
    }
    if !ts.is_empty() {
        if st.s.started_at.is_empty() {
            st.s.started_at = ts.clone();
        }
        if ts > st.s.last_activity {
            st.s.last_activity = ts.clone();
        }
        // só a conversa conta tempo: linhas de controle (fila, anexos) chegam junto com o pedido seguinte
        if matches!(o["type"].as_str(), Some("user" | "assistant")) {
            st.s.timeline.tick(&ts);
        }
    }
    match o["type"].as_str().unwrap_or("") {
        "custom-title" => st.custom_title = o["customTitle"].as_str().map(String::from),
        "agent-name" => st.agent_name = o["agentName"].as_str().map(String::from),
        "summary" => {
            if st.custom_title.is_none() {
                st.custom_title = o["summary"].as_str().map(String::from)
            }
        }
        "attachment" => {
            let a = &o["attachment"];
            match a["type"].as_str().unwrap_or("") {
                "instructions" => {
                    for f in a["files"].as_array().into_iter().flatten() {
                        let Some(p) = f["path"].as_str() else { continue };
                        let kind = f["type"].as_str().unwrap_or("rule").to_string();
                        let first = !st.rule_map.contains_key(p);
                        let hit = st.rule_map.entry(p.to_string()).or_insert(RuleHit { path: p.to_string(), kind: kind.clone(), count: 0 });
                        hit.count += 1;
                        if first {
                            st.rule_order.push(p.to_string());
                            push(st, ev(&ts, "rule", file_name(p), Some(format!("{kind} · {p}"))));
                        }
                    }
                }
                "invoked_skills" => {
                    for sk in a["skills"].as_array().into_iter().flatten() {
                        if let Some(n) = sk["name"].as_str() {
                            st.s.skills.entry(n.to_string()).or_insert(1);
                        }
                    }
                }
                t @ ("hook_additional_context" | "hook_success" | "hook_blocking_error") => {
                    st.s.hooks += 1;
                    let content = match &a["content"] {
                        Value::Array(arr) => arr.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(" "),
                        v => text_of(v),
                    };
                    let name = a["hookName"].as_str().map(String::from).unwrap_or_else(|| t.replace('_', " "));
                    push(st, ev(&ts, "hook", name, Some(clip(&content, 140))));
                }
                "model" => {
                    if let Some(m) = a["model"].as_str() {
                        st.s.model = Some(m.to_string())
                    }
                }
                _ => {}
            }
        }
        "user" => {
            let c = &o["message"]["content"];
            if let Some(arr) = c.as_array() {
                for part in arr {
                    if part["type"] == "tool_result" && part["is_error"] == true {
                        let id = part["tool_use_id"].as_str().unwrap_or("");
                        let name = st.tool_names.get(id).cloned().unwrap_or_else(|| "tool".into());
                        let d = match &part["content"] {
                            Value::String(s) => s.clone(),
                            v => text_of(v),
                        };
                        push(st, ev(&ts, "error", name, Some(clip(&d, 140))));
                    }
                }
            }
            let t = text_of(c);
            if !t.is_empty() && !is_noise(&t) && o["isMeta"] != true && o["isSidechain"] != true && o["isCompactSummary"] != true {
                let clean = strip_reminders(&t);
                if !clean.is_empty() {
                    st.s.timeline.prompt(&ts);
                    st.s.turns += 1;
                    st.s.last_prompt = Some(clip(&clean, 280));
                    if st.first_prompt.is_none() {
                        st.first_prompt = Some(clip(&clean, 90));
                    }
                    push(st, ev(&ts, "prompt", "prompt", Some(clip(&clean, 220))));
                }
            }
        }
        "assistant" => {
            let m = &o["message"];
            if let Some(model) = m["model"].as_str() {
                if !model.starts_with('<') {
                    st.s.model = Some(model.to_string());
                }
            }
            let u = &m["usage"];
            if u.is_object() {
                st.s.tokens.input += u["input_tokens"].as_u64().unwrap_or(0) + u["cache_creation_input_tokens"].as_u64().unwrap_or(0);
                st.s.tokens.output += u["output_tokens"].as_u64().unwrap_or(0);
                st.s.tokens.cache_read += u["cache_read_input_tokens"].as_u64().unwrap_or(0);
            }
            for part in m["content"].as_array().into_iter().flatten() {
                if let (Some(t), false) = (part["text"].as_str(), o["isSidechain"] == true) {
                    st.s.timeline.text(t, &ts);
                }
                if part["type"] != "tool_use" {
                    continue;
                }
                let name = part["name"].as_str().unwrap_or("tool").to_string();
                let input = &part["input"];
                if let Some(id) = part["id"].as_str() {
                    st.tool_names.insert(id.to_string(), name.clone());
                }
                if name.starts_with("mcp__ccd_turn__") || name.starts_with("mcp__ccd_view__") || name.starts_with("mcp__ccd_sidebar__") || name.starts_with("mcp__ccd_window__") {
                    continue;
                }
                st.s.tool_calls += 1;
                bump(&mut st.s.tools, &name);
                if name == "Skill" {
                    let sk = input["skill"].as_str().or(input["name"].as_str()).unwrap_or("skill").to_string();
                    bump(&mut st.s.skills, &sk);
                    push(st, ev(&ts, "skill", sk.clone(), input["args"].as_str().map(|a| clip(a, 160))));
                    st.s.last_action = Some(format!("skill · {sk}"));
                } else if name == "Agent" || name == "Task" {
                    let sub = input["subagent_type"].as_str().unwrap_or("general-purpose").to_string();
                    bump(&mut st.s.subagents, &sub);
                    let d = input["description"].as_str().or(input["prompt"].as_str()).unwrap_or("");
                    push(st, ev(&ts, "subagent", sub.clone(), Some(clip(d, 160))));
                    st.s.last_action = Some(format!("subagente · {sub}"));
                } else if let Some(rest) = name.strip_prefix("mcp__") {
                    let mut it = rest.splitn(2, "__");
                    let srv = pretty_server(it.next().unwrap_or(""));
                    let tool = it.next().unwrap_or("").to_string();
                    bump(&mut st.s.mcp, &srv);
                    push(st, ev(&ts, "mcp", format!("{srv} › {tool}"), Some(describe(input))));
                    st.s.last_action = Some(format!("{srv} › {tool}"));
                } else {
                    let d = describe(input);
                    let fp = input["file_path"].as_str().unwrap_or("");
                    let lfp = fp.to_lowercase().replace('/', "\\");
                    let is_mem = (lfp.contains("\\memory\\") && lfp.ends_with(".md")) || lfp.ends_with("claude.md") || lfp.ends_with("claude.local.md");
                    if is_mem && (name == "Write" || name == "Edit") {
                        if !st.s.memory_writes.iter().any(|x| x == fp) {
                            st.s.memory_writes.push(fp.to_string());
                        }
                        push(st, ev(&ts, "memory", format!("{name} memória"), Some(fp.to_string())));
                    } else {
                        push(st, ev(&ts, "tool", name.clone(), Some(d.clone())));
                    }
                    st.s.last_action = Some(if d.is_empty() { name.clone() } else { format!("{name} · {d}") });
                }
            }
        }
        _ => {}
    }
}

fn parse_claude(states: &mut HashMap<String, ParseState>, f: &FileInfo) -> Option<AgentSession> {
    let key = path_str(&f.path);
    let st = states.entry(key.clone()).or_default();
    if f.size < st.offset {
        *st = ParseState::default();
    }
    if st.s.id.is_empty() {
        st.s.id = f.path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        st.s.agent = "claude-code".into();
        st.s.file = key.clone();
        st.s.profile = f.path.ancestors().find_map(|a| a.file_name()?.to_str()?.strip_prefix(".claude-").map(String::from));
        if f.size > FIRST_READ_MAX {
            st.offset = f.size - FIRST_READ_MAX;
        }
    }
    if f.size > st.offset {
        if let Ok(mut fh) = fs::File::open(&f.path) {
            let _ = fh.seek(SeekFrom::Start(st.offset));
            let mut buf = Vec::with_capacity((f.size - st.offset) as usize);
            let _ = (&mut fh).take(f.size - st.offset).read_to_end(&mut buf);
            st.offset += buf.len() as u64;
            let mut data = std::mem::take(&mut st.carry);
            data.extend_from_slice(&buf);
            let mut start = 0;
            for i in 0..data.len() {
                if data[i] == b'\n' {
                    let line = &data[start..i];
                    start = i + 1;
                    if line.len() < 2 {
                        continue;
                    }
                    if let Ok(o) = serde_json::from_slice::<Value>(line) {
                        ingest(st, &o);
                    }
                }
            }
            st.carry = data[start..].to_vec();
        }
    }
    if st.s.started_at.is_empty() && st.s.turns == 0 && st.s.tool_calls == 0 {
        return None;
    }
    let mut s = st.s.clone();
    // o repo da sessão é a pasta onde ela passou mais tempo (empate: a primeira vista fica)
    if let Some((c, _)) = st.cwd_counts.iter().max_by(|a, b| a.1.cmp(b.1).then_with(|| b.0.cmp(a.0))) {
        s.cwd = c.clone();
    }
    s.title = st.custom_title.clone().or(st.agent_name.clone()).or(st.first_prompt.clone()).unwrap_or_else(|| s.id.chars().take(8).collect());
    let mut rules: Vec<RuleHit> = st.rule_order.iter().filter_map(|p| st.rule_map.get(p).cloned()).collect();
    rules.sort_by(|a, b| b.count.cmp(&a.count));
    s.rules = rules;
    s.events.drain(..s.events.len().saturating_sub(120));
    Some(s)
}

// ---------------- parser do Codex ----------------

fn parse_codex(f: &FileInfo) -> Option<AgentSession> {
    let text = fs::read_to_string(&f.path).ok()?;
    let mut s = AgentSession {
        id: f.path.file_stem()?.to_string_lossy().trim_start_matches("rollout-").to_string(),
        agent: "codex".into(),
        file: path_str(&f.path),
        status: "done".into(),
        ..Default::default()
    };
    for line in text.lines() {
        let Ok(o) = serde_json::from_str::<Value>(line) else { continue };
        let ts = o["timestamp"].as_str().unwrap_or("").to_string();
        if !ts.is_empty() {
            if s.started_at.is_empty() {
                s.started_at = ts.clone();
            }
            if ts > s.last_activity {
                s.last_activity = ts.clone();
            }
            s.timeline.tick(&ts);
        }
        let p = &o["payload"];
        match o["type"].as_str().unwrap_or("") {
            "session_meta" => {
                if let Some(c) = p["cwd"].as_str() {
                    s.cwd = c.into()
                }
                if let Some(b) = p["git"]["branch"].as_str() {
                    s.branch = Some(b.into())
                }
            }
            "turn_context" => {
                if let Some(m) = p["model"].as_str() {
                    s.model = Some(m.into())
                }
                if let Some(c) = p["cwd"].as_str() {
                    s.cwd = c.into()
                }
            }
            "response_item" => {
                let t = p["type"].as_str().unwrap_or("");
                if t == "function_call" || t == "custom_tool_call" || t == "local_shell_call" {
                    let name = p["name"].as_str().unwrap_or(t).to_string();
                    s.tool_calls += 1;
                    bump(&mut s.tools, &name);
                    let args: Value = match &p["arguments"] {
                        Value::String(a) => serde_json::from_str(a).unwrap_or(Value::Null),
                        v if !v.is_null() => v.clone(),
                        _ => p["input"].clone(),
                    };
                    let detail = match &args["command"] {
                        Value::Array(a) => a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(" "),
                        Value::String(c) => c.clone(),
                        _ => args["path"].as_str().unwrap_or("").to_string(),
                    };
                    if name.starts_with("mcp__") || name.contains('.') {
                        let srv = if let Some(r) = name.strip_prefix("mcp__") { r.split("__").next().unwrap_or("") } else { name.split('.').next().unwrap_or("") };
                        bump(&mut s.mcp, srv);
                        s.events.push(ev(&ts, "mcp", name.clone(), Some(clip(&detail, 140))));
                    } else {
                        s.events.push(ev(&ts, "tool", name.clone(), Some(clip(&detail, 140))));
                    }
                    s.last_action = Some(if detail.is_empty() { name } else { format!("{name} · {}", clip(&detail, 100)) });
                } else if t == "message" && p["role"] == "assistant" {
                    for c in p["content"].as_array().into_iter().flatten() {
                        if let Some(t) = c["text"].as_str() {
                            s.timeline.text(t, &ts);
                        }
                    }
                } else if t == "message" && p["role"] == "user" {
                    let txt = p["content"].as_array().into_iter().flatten().filter_map(|c| c["text"].as_str()).collect::<Vec<_>>().join(" ");
                    let txt = txt.trim();
                    if !txt.is_empty() && !txt.starts_with('<') && !txt.starts_with('#') {
                        s.timeline.prompt(&ts);
                        s.turns += 1;
                        s.last_prompt = Some(clip(txt, 280));
                        if s.title.is_empty() {
                            s.title = clip(txt, 90);
                        }
                        s.events.push(ev(&ts, "prompt", "prompt", Some(clip(txt, 220))));
                    }
                }
            }
            "event_msg" => {
                if p["type"] == "token_count" {
                    let u = &p["info"]["total_token_usage"];
                    if u.is_object() {
                        s.tokens = Tokens { input: u["input_tokens"].as_u64().unwrap_or(0), output: u["output_tokens"].as_u64().unwrap_or(0), cache_read: u["cached_input_tokens"].as_u64().unwrap_or(0) };
                    }
                }
            }
            _ => {}
        }
    }
    if s.started_at.is_empty() {
        return None;
    }
    if s.title.is_empty() {
        s.title = format!("Codex · {}", s.id.chars().rev().take(8).collect::<Vec<_>>().into_iter().rev().collect::<String>());
    }
    s.events.drain(..s.events.len().saturating_sub(120));
    Some(s)
}

// ---------------- snapshot ----------------

/// Trechos da sessão já com a tarefa resolvida e as marcas manuais aplicadas.
/// A tarefa vem do que o agente declarou; sem declaração, de um card no título ou no pedido. A branch
/// não entra: ela diz onde o repo está, não em que a sessão trabalhou.
fn session_tasks(s: &AgentSession, settings: &Settings, marks: &Value) -> Vec<SessionTask> {
    s.timeline
        .segs
        .iter()
        .map(|g| {
            let task = match g.tag.as_deref() {
                Some(t) => Some(crate::sysrule::tag_to_task(t, settings)),
                None => taskdetect::detect(&[Some(&s.title), s.last_prompt.as_deref()], settings),
            };
            let key = format!("{}|{}", s.id, task.as_ref().map(|t| t.id.as_str()).unwrap_or(""));
            let (done, manual) = match &marks[&key] {
                Value::String(at) => (Some(at.clone()), true),
                Value::Bool(false) => (None, true),
                _ => (g.done.clone(), false),
            };
            SessionTask { task, start: g.start.clone(), end: g.end.clone(), active_min: (g.active_ms / 60_000) as u32, done, manual, checks: g.checks }
        })
        .collect()
}

/// Marca (true), desmarca (false) ou devolve ao automático (None) a conclusão de uma tarefa numa sessão.
pub fn mark_done(session: &str, task: &str, done: Option<bool>) {
    let mut m = store::meta("taskDone");
    if !m.is_object() {
        m = Value::Object(Default::default());
    }
    let key = format!("{session}|{task}");
    match done {
        Some(true) => m[&key] = Value::String(now_iso()),
        Some(false) => m[&key] = Value::Bool(false),
        None => {
            m.as_object_mut().unwrap().remove(&key);
        }
    }
    store::set_meta("taskDone", m);
    refresh();
}

fn known_repo_paths() -> Vec<String> {
    let mut out = vec![];
    if let Some(cj) = read_json(&claude_json()) {
        if let Some(p) = cj["projects"].as_object() {
            for k in p.keys() {
                out.push(if cfg!(windows) { k.replace('/', "\\") } else { k.clone() });
            }
        }
        if let Some(g) = cj["githubRepoPaths"].as_object() {
            for v in g.values() {
                for p in v.as_array().into_iter().flatten() {
                    if let Some(s) = p.as_str() {
                        out.push(s.to_string());
                    }
                }
            }
        }
    }
    out.into_iter().filter(|p| !is_scratch(p)).collect()
}

/// Pastas onde se costuma clonar repositórios (só as que existem).
fn default_roots() -> Vec<PathBuf> {
    let h = home();
    let mut v: Vec<PathBuf> = ["source/repos", "repos", "code", "Code", "dev", "Dev", "projects", "Projects", "Developer", "src", "git", "workspace", "Documents/GitHub", "Documents/Projects", "Desktop/projects"]
        .iter()
        .map(|p| h.join(p))
        .collect();
    v.retain(|p| p.is_dir());
    v
}

/// Procura repositórios: pastas configuradas + pastas usuais + as pastas-mãe dos repos já conhecidos
/// (um clone novo ao lado de um repo existente aparece sozinho). Um nível de profundidade; roda a cada ~10 s.
pub fn rescan_roots() {
    let s = store::settings();
    let h = home();
    let mut roots: Vec<PathBuf> = s.scan_roots.iter().map(PathBuf::from).collect();
    roots.extend(default_roots());
    let known: Vec<String> = { inner().snapshot.repos.iter().map(|r| r.path.clone()).chain(known_repo_paths()).collect() };
    for k in known {
        if let Some(parent) = Path::new(&k).parent() {
            if parent != h && parent.parent().is_some() {
                roots.push(parent.to_path_buf());
            }
        }
    }
    roots.sort();
    roots.dedup();
    let mut out = vec![];
    // só repositórios de verdade (.git é pasta); worktrees (.git é arquivo) aparecem pelas sessões
    for rp in roots {
        if rp.join(".git").is_dir() {
            out.push(path_str(&rp));
        }
        for e in ls(&rp) {
            if e.is_dir && !e.name.starts_with('.') && e.name != "node_modules" && e.path.join(".git").is_dir() {
                out.push(path_str(&e.path));
            }
        }
    }
    out.sort();
    out.dedup();
    inner().extra_repos = out;
}

/// Recalcula o snapshot. Retorna true se algo mudou.
pub fn refresh() -> bool {
    let settings = store::settings();
    let marks = store::meta("taskDone");
    let now = now_ms();
    let mut files: Vec<(FileInfo, bool)> = list_claude().into_iter().map(|f| (f, true)).chain(list_codex().into_iter().map(|f| (f, false))).collect();
    files.sort_by(|a, b| b.0.mtime.cmp(&a.0.mtime));

    let mut guard = inner();
    let i = &mut *guard;
    let mut sessions = Vec::with_capacity(files.len());
    for (f, is_claude) in &files {
        let parsed = if *is_claude {
            parse_claude(&mut i.states, f)
        } else {
            let key = path_str(&f.path);
            match i.codex.get(&key) {
                Some((sz, s)) if *sz == f.size => s.clone(),
                _ => {
                    let s = parse_codex(f);
                    i.codex.insert(key, (f.size, s.clone()));
                    s
                }
            }
        };
        let Some(mut s) = parsed else { continue };
        let age = now.saturating_sub(f.mtime) / 1000;
        s.status = if age < settings.live_window_sec { "live" } else if age < 1800 { "idle" } else { "done" }.into();
        let mt = iso(f.mtime);
        if mt > s.last_activity {
            s.last_activity = mt;
        }
        let root = i.git_roots.entry(s.cwd.clone()).or_insert_with(|| find_git_root(&s.cwd)).clone();
        s.repo = root.as_ref().map(|r| path_str(r));
        s.repo_name = match &root {
            // sessão numa worktree aparece no repo de onde ela saiu
            Some(r) => main_repo(r).file_name().map(|n| n.to_string_lossy().into_owned()),
            None if is_scratch(&s.cwd) => Some("scratch".into()),
            None if !s.cwd.is_empty() => Some(file_name(&s.cwd)),
            None => None,
        };
        if let (Some(r), None, false) = (&root, &s.branch, s.status == "done") {
            s.branch = git_branch(r);
        }
        s.tasks = session_tasks(&s, &settings, &marks);
        s.task = s.tasks.last().and_then(|t| t.task.clone());
        s.attention = i.attention.get(&s.id).and_then(|(st, ts)| if st == "finished" && now - ts > 30 * 60_000 { None } else { Some(st.clone()) });
        sessions.push(s);
    }
    sessions.sort_by(|a, b| b.last_activity.cmp(&a.last_activity));
    let repos = build_repos(&sessions, &settings, &i.extra_repos);
    // libera estado de arquivos que saíram da janela
    let alive: std::collections::HashSet<String> = files.iter().map(|(f, _)| path_str(&f.path)).collect();
    i.states.retain(|k, _| alive.contains(k));
    i.codex.retain(|k, _| alive.contains(k));

    let changed = {
        let old = &i.snapshot;
        old.sessions.len() != sessions.len()
            || old.repos.len() != repos.len()
            || old.sessions.iter().zip(sessions.iter()).any(|(a, b)| a.id != b.id || a.last_activity != b.last_activity || a.status != b.status || a.attention != b.attention || a.tasks != b.tasks)
    };
    i.snapshot = Snapshot { sessions, repos, generated_at: now_iso() };
    changed
}

/// Última mexida no .git (clone, commit, fetch): conta como atividade de um repo sem sessões.
fn git_touched(root: &Path) -> Option<String> {
    let m = std::fs::metadata(root.join(".git")).ok()?.modified().ok()?;
    Some(iso(m.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64))
}

fn build_repos(sessions: &[AgentSession], settings: &Settings, extra: &[String]) -> Vec<Repo> {
    let mut map: HashMap<String, Repo> = HashMap::new();
    let add = |path: &str, map: &mut HashMap<String, Repo>| -> Option<String> {
        let key = path.to_lowercase();
        if map.contains_key(&key) {
            return Some(key);
        }
        let root = find_git_root(path)?;
        if path_str(&root).to_lowercase() != key {
            return None;
        }
        let branch = git_branch(&root);
        let task = taskdetect::detect(&[branch.as_deref()], settings);
        map.insert(
            key.clone(),
            Repo { path: path_str(&root), name: root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), branch, task, sessions: 0, live_sessions: 0, last_activity: git_touched(&root), remote: git_remote(&root) },
        );
        Some(key)
    };
    for s in sessions {
        let Some(r) = &s.repo else { continue };
        if let Some(k) = add(&path_str(&main_repo(Path::new(r))), &mut map) {
            let repo = map.get_mut(&k).unwrap();
            repo.sessions += 1;
            if s.status == "live" {
                repo.live_sessions += 1;
            }
            if repo.last_activity.as_deref().map(|l| s.last_activity.as_str() > l).unwrap_or(true) {
                repo.last_activity = Some(s.last_activity.clone());
            }
        }
    }
    for p in known_repo_paths().iter().chain(extra.iter()) {
        if Path::new(p).exists() {
            add(p, &mut map);
        }
    }
    let mut v: Vec<Repo> = map.into_values().collect();
    v.sort_by(|a, b| b.last_activity.cmp(&a.last_activity).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    v
}

/// Dono do loop de observação: varre a cada ~1,5 s (stat é barato) e emite quando muda.
/// Tipos de evento que contam como "ativação" (skill, regra/CLAUDE.md, MCP, subagente, hook, memória).
const ACT_KINDS: &[&str] = &["skill", "rule", "mcp", "subagent", "hook", "memory"];

pub fn start(on_change: impl Fn(&Snapshot) + Send + 'static, on_activation: impl Fn(Vec<serde_json::Value>) + Send + 'static) {
    std::thread::spawn(move || {
        rescan_roots();
        let mut ticks = 0u32;
        let mut seen: std::collections::HashMap<String, String> = std::collections::HashMap::new();
        let mut first = true;
        loop {
            if ticks > 0 && ticks % 7 == 0 {
                rescan_roots();
            }
            let changed = refresh();
            ticks += 1;
            if changed || ticks % 10 == 0 || first {
                let snap = snapshot();
                // ativações novas desde o último ciclo (só eventos dos últimos 2 min, para nunca inundar)
                let recent = iso(now_ms().saturating_sub(120_000));
                let mut acts = vec![];
                for s in &snap.sessions {
                    let last = seen.get(&s.id).cloned().unwrap_or_default();
                    if !first {
                        for e in s.events.iter().filter(|e| e.ts > last && e.ts >= recent && ACT_KINDS.contains(&e.kind.as_str())) {
                            acts.push(serde_json::json!({ "sessionId": s.id, "session": s.title, "repo": s.repo_name, "agent": s.agent, "kind": e.kind, "name": e.name, "detail": e.detail, "ts": e.ts }));
                        }
                    }
                    if let Some(e) = s.events.last() {
                        seen.insert(s.id.clone(), e.ts.clone());
                    }
                }
                first = false;
                if !acts.is_empty() {
                    acts.truncate(12);
                    on_activation(acts);
                }
                on_change(&snap);
            }
            std::thread::sleep(std::time::Duration::from_millis(1500));
        }
    });
}

pub fn force_refresh() -> Snapshot {
    refresh();
    snapshot()
}
