//! Catálogo: skills, regras (CLAUDE.md/AGENTS.md/GEMINI.md/.claude/rules), MCP, hooks, plugins, subagentes, comandos.
use crate::sessions;
use crate::types::*;
use crate::util::*;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

fn find_skill_files(dir: &Path, depth: u32) -> Vec<PathBuf> {
    if dir.join("SKILL.md").is_file() {
        return vec![dir.join("SKILL.md")];
    }
    if depth == 0 {
        return vec![];
    }
    ls(dir).into_iter().filter(|e| e.is_dir && !e.name.starts_with('.') && e.name != "node_modules").flat_map(|e| find_skill_files(&e.path, depth - 1)).collect()
}

fn skill_from(path: &Path, source: &str, agent: &str, prefix: &str) -> Option<SkillInfo> {
    let md = read_text(path, 200_000)?;
    let (meta, _) = front_matter(&md);
    let dir_name = path.parent().and_then(|p| p.file_name()).map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let base = meta.get("name").filter(|s| !s.is_empty()).cloned().unwrap_or(dir_name);
    let name = if prefix.is_empty() { base } else { format!("{prefix}:{base}") };
    Some(SkillInfo { name, description: meta.get("description").cloned().unwrap_or_default(), source: source.into(), path: path_str(path), uses: 0, last_used: None, agent: agent.into() })
}

fn md_defs(dir: &Path, source: &str) -> Vec<SubagentDef> {
    let mut out = vec![];
    for e in ls(dir) {
        if e.is_dir {
            out.extend(md_defs(&e.path, source));
            continue;
        }
        if !e.name.ends_with(".md") {
            continue;
        }
        let md = read_text(&e.path, 100_000).unwrap_or_default();
        let (meta, body) = front_matter(&md);
        let desc = meta.get("description").filter(|s| !s.is_empty()).cloned().unwrap_or_else(|| clip(body.trim().lines().next().unwrap_or(""), 200));
        out.push(SubagentDef { name: meta.get("name").filter(|s| !s.is_empty()).cloned().unwrap_or_else(|| e.name.trim_end_matches(".md").to_string()), description: desc, path: path_str(&e.path), source: source.into() });
    }
    out
}

fn hooks_from(obj: &Value, agent: &str, source: &str) -> Vec<HookInfo> {
    let mut out = vec![];
    if let Some(h) = obj["hooks"].as_object() {
        for (event, arr) in h {
            for m in arr.as_array().into_iter().flatten() {
                for hk in m["hooks"].as_array().into_iter().flatten() {
                    out.push(HookInfo {
                        agent: agent.into(),
                        event: event.clone(),
                        matcher: m["matcher"].as_str().unwrap_or("*").to_string(),
                        command: hk["command"].as_str().or(hk["url"].as_str()).or(hk["type"].as_str()).unwrap_or("").to_string(),
                        source: source.into(),
                    });
                }
            }
        }
    }
    out
}

fn mcp_from(obj: &Value, agent: &str, scope: &str) -> Vec<McpServer> {
    let Some(m) = obj.as_object() else { return vec![] };
    m.iter()
        .map(|(name, c)| {
            let url = c["url"].as_str();
            let cmd = url.map(String::from).unwrap_or_else(|| {
                let mut parts = vec![c["command"].as_str().unwrap_or("").to_string()];
                parts.extend(c["args"].as_array().into_iter().flatten().filter_map(|a| a.as_str().map(String::from)));
                parts.join(" ").trim().to_string()
            });
            McpServer { name: name.clone(), agent: agent.into(), scope: scope.into(), transport: c["type"].as_str().map(String::from).unwrap_or_else(|| if url.is_some() { "http".into() } else { "stdio".into() }), command: cmd, uses: 0 }
        })
        .collect()
}

fn add_rule(rules: &mut Vec<RuleFile>, path: &Path, scope: &str, agent: &str, kind: &str, repo: Option<String>) {
    let Ok(m) = fs::metadata(path) else { return };
    if !m.is_file() {
        return;
    }
    rules.push(RuleFile { path: path_str(path), scope: scope.into(), agent: agent.into(), kind: kind.into(), repo, size: m.len(), modified: iso(mtime_ms(path).unwrap_or(0)), hits: 0 });
}

pub fn build() -> Catalog {
    let snap = sessions::snapshot();
    let mut c = Catalog::default();
    let cd = claude_dir();

    for f in find_skill_files(&cd.join("skills"), 3) {
        let synced = path_str(&f).replace('/', "\\").contains("\\skills\\synced\\");
        if let Some(s) = skill_from(&f, &crate::i18n::tr(if synced { "claude.ai (sincronizada)" } else { "usuário" }), "claude-code", if synced { "anthropic-skills" } else { "" }) {
            c.skills.push(s);
        }
    }
    c.agents.extend(md_defs(&cd.join("agents"), &crate::i18n::tr("usuário")));
    c.commands.extend(md_defs(&cd.join("commands"), &crate::i18n::tr("usuário")));
    let settings = read_json(&cd.join("settings.json")).unwrap_or(Value::Null);
    c.hooks.extend(hooks_from(&settings, "claude-code", "~/.claude/settings.json"));
    let enabled = settings["enabledPlugins"].as_object().cloned().unwrap_or_default();

    // plugins
    let installed = read_json(&cd.join("plugins").join("installed_plugins.json")).unwrap_or(Value::Null);
    let mut seen = HashSet::new();
    if let Some(pl) = installed["plugins"].as_object() {
        for (id, arr) in pl {
            let inst = arr.as_array().and_then(|a| a.last()).cloned().unwrap_or(arr.clone());
            let (pname, market) = id.split_once('@').unwrap_or((id.as_str(), ""));
            seen.insert(id.clone());
            c.plugins.push(PluginInfo { name: pname.into(), enabled: enabled.get(id).and_then(|v| v.as_bool()).unwrap_or(false), marketplace: market.into() });
            let Some(root) = inst["installPath"].as_str() else { continue };
            let root = PathBuf::from(root);
            for f in find_skill_files(&root, 3) {
                if let Some(s) = skill_from(&f, &format!("plugin:{pname}"), "claude-code", pname) {
                    c.skills.push(s);
                }
            }
            c.agents.extend(md_defs(&root.join("agents"), &format!("plugin:{pname}")));
            c.commands.extend(md_defs(&root.join("commands"), &format!("plugin:{pname}")));
            c.hooks.extend(hooks_from(&read_json(&root.join("hooks").join("hooks.json")).unwrap_or(Value::Null), "claude-code", &format!("plugin:{pname}")));
            let m = read_json(&root.join(".mcp.json")).unwrap_or(Value::Null);
            c.mcp.extend(mcp_from(if m["mcpServers"].is_object() { &m["mcpServers"] } else { &m }, "claude-code", &format!("plugin:{pname}")));
        }
    }
    for (id, on) in &enabled {
        if !seen.contains(id) {
            let (n, m) = id.split_once('@').unwrap_or((id.as_str(), ""));
            c.plugins.push(PluginInfo { name: n.into(), enabled: on.as_bool().unwrap_or(false), marketplace: m.into() });
        }
    }

    // regras globais
    add_rule(&mut c.rules, &cd.join("CLAUDE.md"), "global", "claude-code", "CLAUDE.md", None);
    for e in ls(&cd.join("rules")) {
        if e.name.ends_with(".md") {
            add_rule(&mut c.rules, &e.path, "global", "claude-code", "rule", None);
        }
    }
    add_rule(&mut c.rules, &codex_dir().join("AGENTS.md"), "global", "codex", "AGENTS.md", None);
    add_rule(&mut c.rules, &gemini_dir().join("GEMINI.md"), "global", "gemini", "GEMINI.md", None);

    // por repo
    for r in &snap.repos {
        let repo = PathBuf::from(&r.path);
        let name = Some(r.name.clone());
        add_rule(&mut c.rules, &repo.join("CLAUDE.md"), "project", "claude-code", "CLAUDE.md", name.clone());
        add_rule(&mut c.rules, &repo.join(".claude").join("CLAUDE.md"), "project", "claude-code", "CLAUDE.md", name.clone());
        add_rule(&mut c.rules, &repo.join("CLAUDE.local.md"), "local", "claude-code", "CLAUDE.local.md", name.clone());
        add_rule(&mut c.rules, &repo.join("AGENTS.md"), "project", "codex", "AGENTS.md", name.clone());
        add_rule(&mut c.rules, &repo.join("GEMINI.md"), "project", "gemini", "GEMINI.md", name.clone());
        for e in ls(&repo.join(".claude").join("rules")) {
            if e.name.ends_with(".md") {
                add_rule(&mut c.rules, &e.path, "project", "claude-code", "rule", name.clone());
            }
        }
        for f in find_skill_files(&repo.join(".claude").join("skills"), 2) {
            if let Some(s) = skill_from(&f, &format!("projeto:{}", r.name), "claude-code", "") {
                c.skills.push(s);
            }
        }
        c.agents.extend(md_defs(&repo.join(".claude").join("agents"), &format!("projeto:{}", r.name)));
        c.commands.extend(md_defs(&repo.join(".claude").join("commands"), &format!("projeto:{}", r.name)));
        for f in ["settings.json", "settings.local.json"] {
            c.hooks.extend(hooks_from(&read_json(&repo.join(".claude").join(f)).unwrap_or(Value::Null), "claude-code", &format!("{}/.claude/{f}", r.name)));
        }
        let pm = read_json(&repo.join(".mcp.json")).unwrap_or(Value::Null);
        c.mcp.extend(mcp_from(&pm["mcpServers"], "claude-code", &format!("projeto:{}", r.name)));
    }

    // MCP de cada agente
    let cj = read_json(&claude_json()).unwrap_or(Value::Null);
    c.mcp.extend(mcp_from(&cj["mcpServers"], "claude-code", &crate::i18n::tr("usuário")));
    if let Some(p) = cj["projects"].as_object() {
        for (path, cfg) in p {
            c.mcp.extend(mcp_from(&cfg["mcpServers"], "claude-code", &format!("local:{}", file_name(path))));
        }
    }
    let desk = read_json(&claude_desktop().join("claude_desktop_config.json")).unwrap_or(Value::Null);
    c.mcp.extend(mcp_from(&desk["mcpServers"], "claude-code", "Claude Desktop"));
    if let Some(t) = read_text(&codex_dir().join("config.toml"), 500_000) {
        if let Ok(v) = toml::from_str::<toml::Value>(&t) {
            if let Ok(j) = serde_json::to_value(v) {
                c.mcp.extend(mcp_from(&j["mcp_servers"], "codex", &crate::i18n::tr("usuário")));
            }
        }
    }
    let gs = read_json(&gemini_dir().join("settings.json")).unwrap_or(Value::Null);
    c.mcp.extend(mcp_from(&gs["mcpServers"], "gemini", &crate::i18n::tr("usuário")));
    for f in find_skill_files(&codex_dir().join("skills"), 3) {
        if let Some(s) = skill_from(&f, "codex", "codex", "") {
            c.skills.push(s);
        }
    }

    // uso
    let usage = cj["skillUsage"].as_object().cloned().unwrap_or_default();
    let mut sess_skill: HashMap<String, (u32, String)> = HashMap::new();
    let mut sess_mcp: HashMap<String, u32> = HashMap::new();
    let mut rule_hits: HashMap<String, u32> = HashMap::new();
    for s in &snap.sessions {
        for (k, n) in &s.skills {
            let e = sess_skill.entry(k.clone()).or_insert((0, String::new()));
            e.0 += n;
            if s.last_activity > e.1 {
                e.1 = s.last_activity.clone();
            }
        }
        for (k, n) in &s.mcp {
            *sess_mcp.entry(format!("{}|{}", s.agent, k)).or_insert(0) += n;
        }
        for r in &s.rules {
            *rule_hits.entry(r.path.to_lowercase()).or_insert(0) += 1;
        }
    }
    let short = |n: &str| n.rsplit(':').next().unwrap_or(n).to_string();
    for sk in &mut c.skills {
        let u = usage.get(&sk.name).or_else(|| usage.get(&short(&sk.name)));
        let ss = sess_skill.get(&sk.name).or_else(|| sess_skill.get(&short(&sk.name)));
        sk.uses = u.and_then(|u| u["usageCount"].as_u64()).unwrap_or(0).max(ss.map(|s| s.0 as u64).unwrap_or(0)) as u32;
        let last = u.and_then(|u| u["lastUsedAt"].as_u64()).unwrap_or(0).max(ss.and_then(|s| parse_iso_ms(&s.1)).unwrap_or(0));
        sk.last_used = (last > 0).then(|| iso(last));
    }
    let mut known: HashSet<String> = c.skills.iter().flat_map(|s| [s.name.clone(), short(&s.name)]).collect();
    for (k, (n, last)) in &sess_skill {
        if known.contains(k) || known.contains(&short(k)) {
            continue;
        }
        let uc = usage.get(k).and_then(|u| u["usageCount"].as_u64()).unwrap_or(0) as u32;
        c.skills.push(SkillInfo { name: k.clone(), description: "Skill embutida no Claude Code (bundled)".into(), source: "embutida".into(), path: String::new(), uses: (*n).max(uc), last_used: Some(last.clone()), agent: "claude-code".into() });
        known.insert(k.clone());
    }
    for (k, u) in &usage {
        if known.contains(k) || known.contains(&short(k)) {
            continue;
        }
        c.skills.push(SkillInfo {
            name: k.clone(),
            description: "Skill embutida no Claude Code (bundled)".into(),
            source: "embutida".into(),
            path: String::new(),
            uses: u["usageCount"].as_u64().unwrap_or(0) as u32,
            last_used: u["lastUsedAt"].as_u64().map(iso),
            agent: "claude-code".into(),
        });
    }
    // o uso vai para a primeira entrada (escopo) de cada servidor por agente
    let mut credited = HashSet::new();
    for m in &mut c.mcp {
        let k = format!("{}|{}", m.agent, m.name);
        if credited.insert(k.clone()) {
            m.uses = *sess_mcp.get(&k).unwrap_or(&0);
        }
    }
    for (key, n) in &sess_mcp {
        let (agent, name) = key.split_once('|').unwrap_or(("claude-code", key));
        if !c.mcp.iter().any(|m| m.name == name && m.agent == agent) {
            c.mcp.push(McpServer { name: name.to_string(), agent: agent.into(), scope: if name.starts_with("connector:") { "claude.ai connector".into() } else { "embutido / app".into() }, transport: "remote".into(), command: String::new(), uses: *n });
        }
    }
    let mut paths: HashSet<String> = c.rules.iter().map(|r| r.path.to_lowercase()).collect();
    for s in &snap.sessions {
        for r in &s.rules {
            let k = r.path.to_lowercase();
            if paths.insert(k.clone()) {
                let is_mem = k.replace('/', "\\").contains("\\memory\\");
                let scope = if is_mem { "memory" } else if r.kind == "User" { "global" } else { "project" };
                let kind = if is_mem { "memory-index".to_string() } else { file_name(&r.path) };
                add_rule(&mut c.rules, Path::new(&r.path), scope, "claude-code", &kind, s.repo_name.clone());
            }
        }
    }
    for r in &mut c.rules {
        r.hits = *rule_hits.get(&r.path.to_lowercase()).unwrap_or(&0);
    }
    c.skills.sort_by(|a, b| b.uses.cmp(&a.uses).then(a.name.cmp(&b.name)));
    c.rules.sort_by(|a, b| b.hits.cmp(&a.hits).then(a.path.cmp(&b.path)));
    c.mcp.sort_by(|a, b| b.uses.cmp(&a.uses).then(a.name.cmp(&b.name)));
    c
}
