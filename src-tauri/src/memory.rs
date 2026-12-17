//! Memória: Claude (auto-memory + CLAUDE.md), Codex (SQLite), Gemini (GEMINI.md) e a do próprio Pilothouse.
use crate::sessions;
use crate::store;
use crate::types::*;
use crate::util::*;
use std::fs;
use std::path::{Path, PathBuf};

fn project_label(dir_name: &str) -> String {
    for s in sessions::snapshot().sessions {
        if s.agent != "claude-code" {
            continue;
        }
        let parent = Path::new(&s.file).parent().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().into_owned());
        if parent.as_deref() == Some(dir_name) {
            return s.repo_name.unwrap_or_else(|| file_name(&s.cwd));
        }
    }
    if dir_name.contains("scratch-workspaces") {
        return format!("scratch {}", &dir_name[dir_name.len().saturating_sub(6)..]);
    }
    let parts: Vec<&str> = dir_name.split('-').filter(|s| !s.is_empty()).collect();
    parts[parts.len().saturating_sub(2)..].join("-")
}

fn claude_memories() -> Vec<MemoryItem> {
    let mut out = vec![];
    for proj in ls(&claude_dir().join("projects")) {
        if !proj.is_dir {
            continue;
        }
        let mem = proj.path.join("memory");
        if !mem.is_dir() {
            continue;
        }
        let label = project_label(&proj.name);
        for f in ls(&mem) {
            if !f.name.ends_with(".md") {
                continue;
            }
            let md = read_text(&f.path, 500_000).unwrap_or_default();
            let (meta, body) = front_matter(&md);
            let is_index = f.name == "MEMORY.md";
            out.push(MemoryItem {
                id: format!("claude:{}", path_str(&f.path)),
                agent: "claude-code".into(),
                scope: label.clone(),
                title: if is_index { crate::i18n::trf("Índice · {x}", &[("x", &label)]) } else { meta.get("name").filter(|s| !s.is_empty()).cloned().unwrap_or_else(|| f.name.trim_end_matches(".md").into()) },
                description: meta.get("description").cloned().unwrap_or_else(|| if is_index { crate::i18n::tr("Índice carregado em toda sessão deste projeto") } else { String::new() }),
                path: Some(path_str(&f.path)),
                content: if is_index { md.clone() } else { body },
                modified: iso(mtime_ms(&f.path).unwrap_or(0)),
                editable: true,
                kind: if is_index { "index".into() } else { meta.get("type").cloned().unwrap_or_else(|| "note".into()) },
                tags: vec![label.clone()],
            });
        }
    }
    let g = claude_dir().join("CLAUDE.md");
    if let Some(md) = read_text(&g, 2_000_000) {
        out.push(MemoryItem { id: format!("claude:{}", path_str(&g)), agent: "claude-code".into(), scope: "global".into(), title: crate::i18n::tr("CLAUDE.md global"), description: crate::i18n::tr("Instruções carregadas em todas as sessões"), path: Some(path_str(&g)), content: md, modified: iso(mtime_ms(&g).unwrap_or(0)), editable: true, kind: "rules".into(), tags: vec!["global".into()] });
    }
    out
}

fn codex_memories() -> Vec<MemoryItem> {
    let mut out = vec![];
    let db = codex_dir().join("memories_1.sqlite");
    if db.exists() {
        if let Ok(conn) = rusqlite::Connection::open_with_flags(&db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX) {
            if let Ok(mut st) = conn.prepare("select thread_id, raw_memory, rollout_summary, coalesce(rollout_slug,''), generated_at from stage1_outputs order by generated_at desc limit 200") {
                let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, i64>(4)?)));
                if let Ok(rows) = rows {
                    for (tid, raw, summary, slug, gen) in rows.flatten() {
                        let ms = if gen < 1_000_000_000_000 { gen * 1000 } else { gen } as u64;
                        out.push(MemoryItem { id: format!("codex:{tid}"), agent: "codex".into(), scope: "global".into(), title: if slug.is_empty() { tid.chars().take(8).collect() } else { slug }, description: clip(&summary, 200), path: None, content: raw, modified: iso(ms), editable: false, kind: "project".into(), tags: vec!["codex".into()] });
                    }
                }
            }
        }
    }
    for f in ls(&codex_dir().join("memories")) {
        if f.name.ends_with(".md") || f.name.ends_with(".txt") {
            out.push(MemoryItem { id: format!("codex:{}", path_str(&f.path)), agent: "codex".into(), scope: "global".into(), title: f.name.clone(), description: String::new(), path: Some(path_str(&f.path)), content: read_text(&f.path, 1_000_000).unwrap_or_default(), modified: iso(mtime_ms(&f.path).unwrap_or(0)), editable: true, kind: "note".into(), tags: vec!["codex".into()] });
        }
    }
    out
}

fn gemini_memories() -> Vec<MemoryItem> {
    let g = gemini_dir().join("GEMINI.md");
    let Some(md) = read_text(&g, 2_000_000) else { return vec![] };
    vec![MemoryItem { id: format!("gemini:{}", path_str(&g)), agent: "gemini".into(), scope: "global".into(), title: "GEMINI.md".into(), description: crate::i18n::tr("Memória/instruções globais do Gemini CLI (inclui \"Gemini Added Memories\")"), path: Some(path_str(&g)), content: md, modified: iso(mtime_ms(&g).unwrap_or(0)), editable: true, kind: "rules".into(), tags: vec!["gemini".into()] }]
}

pub fn list() -> Vec<MemoryItem> {
    let mut all = store::memories();
    all.extend(claude_memories());
    all.extend(codex_memories());
    all.extend(gemini_memories());
    all.sort_by(|a, b| b.modified.cmp(&a.modified));
    all
}

pub fn save(item: MemoryItem) -> Result<MemoryItem, String> {
    if let (Some(p), false) = (&item.path, item.id.starts_with("pilothouse:") || item.id.is_empty()) {
        if !p.to_lowercase().ends_with(".md") && !p.to_lowercase().ends_with(".txt") {
            return Err(crate::i18n::tr("só arquivos .md/.txt"));
        }
        let content = if item.kind != "index" && item.kind != "rules" && item.agent == "claude-code" {
            // preserva o front-matter original e troca só o corpo
            let cur = fs::read_to_string(p).unwrap_or_default();
            if cur.starts_with("---") {
                if let Some(end) = cur[3..].find("\n---") {
                    let head_end = 3 + end + 4;
                    let nl = cur[head_end..].find('\n').map(|i| head_end + i + 1).unwrap_or(cur.len());
                    format!("{}\n{}", &cur[..nl].trim_end(), item.content.trim_start_matches('\n'))
                } else {
                    item.content.clone()
                }
            } else {
                item.content.clone()
            }
        } else {
            item.content.clone()
        };
        fs::write(p, content).map_err(|e| e.to_string())?;
        return Ok(MemoryItem { modified: now_iso(), ..item });
    }
    let mut list = store::memories();
    let now = now_iso();
    if !item.id.is_empty() {
        if let Some(m) = list.iter_mut().find(|m| m.id == item.id) {
            m.title = item.title.clone();
            m.description = item.description.clone();
            m.content = item.content.clone();
            m.tags = item.tags.clone();
            m.kind = item.kind.clone();
            m.modified = now;
            let out = m.clone();
            store::set_memories(list);
            return Ok(out);
        }
    }
    let m = MemoryItem {
        id: if item.id.is_empty() { format!("pilothouse:{}", new_id()) } else { item.id.clone() },
        agent: "pilothouse".into(),
        scope: if item.scope.is_empty() { "global".into() } else { item.scope.clone() },
        title: if item.title.is_empty() { clip(item.content.lines().next().unwrap_or("nota"), 80) } else { item.title.clone() },
        description: item.description.clone(),
        path: None,
        content: item.content.clone(),
        modified: now,
        editable: true,
        kind: if item.kind.is_empty() { "note".into() } else { item.kind.clone() },
        tags: item.tags.clone(),
    };
    list.insert(0, m.clone());
    store::set_memories(list);
    Ok(m)
}

/// Envia para a Lixeira (recuperável).
#[cfg(not(windows))]
pub fn trash(path: &str) -> Result<(), String> {
    let p = std::path::Path::new(path);
    let name = p.file_name().ok_or_else(|| crate::i18n::tr("caminho inválido"))?.to_string_lossy().into_owned();
    let bin = home().join(".Trash");
    std::fs::create_dir_all(&bin).map_err(|e| e.to_string())?;
    let mut dest = bin.join(&name);
    if dest.exists() {
        dest = bin.join(format!("{} {}", now_ms(), name));
    }
    std::fs::rename(p, dest).map_err(|e| e.to_string())
}

#[cfg(windows)]
pub fn trash(path: &str) -> Result<(), String> {
    let p = path.replace('\'', "''");
    let ps = format!("Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('{p}','OnlyErrorDialogs','SendToRecycleBin')");
    let st = command("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", &ps]).status().map_err(|e| e.to_string())?;
    if st.success() { Ok(()) } else { Err(crate::i18n::tr("não foi possível mover para a Lixeira")) }
}

pub fn delete(id: &str, path: Option<String>) -> Result<bool, String> {
    if id.starts_with("pilothouse:") {
        store::set_memories(store::memories().into_iter().filter(|m| m.id != id).collect());
        return Ok(true);
    }
    if let Some(p) = path {
        trash(&p)?;
        return Ok(true);
    }
    Ok(false)
}

pub fn export_to_claude(id: &str, project_dir: &str) -> Result<String, String> {
    let m = store::memories().into_iter().find(|m| m.id == id).ok_or_else(|| crate::i18n::tr("memória não encontrada"))?;
    let mem = PathBuf::from(project_dir).join("memory");
    fs::create_dir_all(&mem).map_err(|e| e.to_string())?;
    let slug: String = slugify(&m.title).chars().take(50).collect();
    let file = mem.join(format!("{slug}.md"));
    let kind = if ["user", "feedback", "project", "reference"].contains(&m.kind.as_str()) { m.kind.as_str() } else { "reference" };
    let desc = if m.description.is_empty() { m.title.clone() } else { m.description.replace('\n', " ") };
    fs::write(&file, format!("---\nname: {slug}\ndescription: {desc}\nmetadata:\n  type: {kind}\n---\n\n{}\n", m.content)).map_err(|e| e.to_string())?;
    let idx = mem.join("MEMORY.md");
    let cur = fs::read_to_string(&idx).unwrap_or_default();
    if !cur.contains(&format!("({slug}.md)")) {
        let line = format!("- [{}]({slug}.md) — {}\n", m.title, if m.description.is_empty() { "importado do Pilothouse" } else { &m.description });
        fs::write(&idx, format!("{}\n{}", cur.trim_end(), line).trim_start()).map_err(|e| e.to_string())?;
    }
    Ok(path_str(&file))
}

pub fn project_dirs() -> Vec<serde_json::Value> {
    ls(&claude_dir().join("projects")).into_iter().filter(|p| p.is_dir).map(|p| serde_json::json!({ "dir": path_str(&p.path), "label": project_label(&p.name) })).collect()
}
