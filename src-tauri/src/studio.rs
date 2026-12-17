//! Studio: criar/editar skills, biblioteca de regras sincronizada para .claude/rules e AGENTS.md.
use crate::store;
use crate::types::LibraryRule;
use crate::util::*;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;

pub fn skill_template(name: &str, description: &str, body: &str) -> String {
    format!("---\nname: {}\ndescription: {}\n---\n\n{}\n", slugify(name), description.replace(['\r', '\n'], " ").trim(), body.trim())
}

/// scope: "user" ou caminho do repo. path: edição de skill existente.
pub fn save_skill(name: &str, description: &str, body: &str, scope: &str, path: Option<String>) -> Result<String, String> {
    let file = match path.filter(|p| !p.is_empty()) {
        Some(p) => PathBuf::from(p),
        None => {
            let base = if scope == "user" { claude_dir().join("skills") } else { PathBuf::from(scope).join(".claude").join("skills") };
            let dir = base.join(slugify(name));
            if dir.join("SKILL.md").exists() {
                return Err(crate::i18n::trf("Já existe uma skill \"{x}\" nesse escopo.", &[("x", &slugify(name))]));
            }
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            dir.join("SKILL.md")
        }
    };
    if file.file_name().map(|n| n != "SKILL.md").unwrap_or(true) {
        return Err(crate::i18n::tr("caminho inválido para skill"));
    }
    fs::write(&file, skill_template(name, description, body)).map_err(|e| e.to_string())?;
    Ok(path_str(&file))
}

pub fn read_skill(path: &str) -> Result<Value, String> {
    let md = read_text(&PathBuf::from(path), 2_000_000).ok_or_else(|| crate::i18n::tr("não encontrada"))?;
    let (meta, body) = front_matter(&md);
    let dir = PathBuf::from(path).parent().and_then(|p| p.file_name()).map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(json!({ "name": meta.get("name").cloned().unwrap_or(dir), "description": meta.get("description").cloned().unwrap_or_default(), "body": body, "raw": md }))
}

pub fn delete_skill(path: &str) -> Result<(), String> {
    let p = PathBuf::from(path);
    if p.file_name().map(|n| n != "SKILL.md").unwrap_or(true) {
        return Err(crate::i18n::tr("caminho inválido"));
    }
    crate::memory::trash(&path_str(p.parent().ok_or_else(|| crate::i18n::tr("caminho inválido"))?))
}

pub fn upsert_rule(r: LibraryRule) -> LibraryRule {
    let mut list = store::rules();
    let now = now_iso();
    if let Some(cur) = list.iter_mut().find(|x| !r.id.is_empty() && x.id == r.id) {
        *cur = LibraryRule { updated_at: now, synced_at: cur.synced_at.clone(), ..r };
        let out = cur.clone();
        store::set_rules(list);
        return out;
    }
    let out = LibraryRule {
        id: new_id(),
        name: if r.name.is_empty() { "Nova regra".into() } else { r.name },
        targets: if r.targets.is_empty() { vec!["global".into()] } else { r.targets },
        updated_at: now,
        synced_at: None,
        ..r
    };
    list.insert(0, out.clone());
    store::set_rules(list);
    out
}

fn rules_dir(target: &str) -> PathBuf {
    if target == "global" { claude_dir().join("rules") } else { PathBuf::from(target).join(".claude").join("rules") }
}

const BEGIN: &str = "<!-- pilothouse:begin (gerado pelo Pilothouse; edite pelo app) -->";
const END: &str = "<!-- pilothouse:end -->";

fn write_managed_block(file: &PathBuf, rules: &[LibraryRule]) -> Result<(), String> {
    let cur = fs::read_to_string(file).unwrap_or_default();
    let block = if rules.is_empty() { String::new() } else { format!("{BEGIN}\n{}\n{END}", rules.iter().map(|r| format!("## {}\n\n{}", r.name, r.body.trim())).collect::<Vec<_>>().join("\n\n")) };
    let next = match (cur.find(BEGIN), cur.find(END)) {
        (Some(a), Some(b)) if b > a => format!("{}{}{}", &cur[..a], block, &cur[b + END.len()..]),
        _ if block.is_empty() => cur.clone(),
        _ => format!("{}{}{}\n", cur.trim_end(), if cur.trim().is_empty() { "" } else { "\n\n" }, block),
    };
    let next = regex::Regex::new(r"\n{3,}").unwrap().replace_all(&next, "\n\n").into_owned();
    if next != cur {
        fs::write(file, next).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Escreve cada regra ativa como .claude/rules/ph-<nome>.md nos alvos; remove as que saíram.
pub fn sync_rules() -> Result<Value, String> {
    let rules = store::rules();
    let mut written = vec![];
    let mut removed = vec![];
    let mut targets: HashSet<String> = HashSet::from(["global".to_string()]);
    let mut wanted = HashSet::new();
    for r in &rules {
        for t in &r.targets {
            targets.insert(t.clone());
        }
        if !r.enabled {
            continue;
        }
        for t in &r.targets {
            let dir = rules_dir(t);
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let file = dir.join(format!("ph-{}.md", slugify(&r.name)));
            fs::write(&file, format!("---\ndescription: {}\n---\n\n# {}\n\n{}\n", r.description.replace(['\r', '\n'], " "), r.name, r.body.trim())).map_err(|e| e.to_string())?;
            wanted.insert(path_str(&file).to_lowercase());
            written.push(path_str(&file));
        }
    }
    for t in &targets {
        for e in ls(&rules_dir(t)) {
            if e.name.starts_with("ph-") && e.name.ends_with(".md") && !wanted.contains(&path_str(&e.path).to_lowercase()) {
                let _ = fs::remove_file(&e.path);
                removed.push(path_str(&e.path));
            }
        }
    }
    let mut agents: HashMap<String, Vec<LibraryRule>> = targets.iter().map(|t| (t.clone(), vec![])).collect();
    for r in rules.iter().filter(|r| r.enabled && r.also_agents_md) {
        for t in &r.targets {
            agents.entry(t.clone()).or_default().push(r.clone());
        }
    }
    for (t, list) in agents {
        let file = if t == "global" { codex_dir().join("AGENTS.md") } else { PathBuf::from(&t).join("AGENTS.md") };
        if t == "global" && !codex_dir().exists() {
            continue;
        }
        if list.is_empty() && !file.exists() {
            continue;
        }
        write_managed_block(&file, &list)?;
    }
    let now = now_iso();
    store::set_rules(store::rules().into_iter().map(|r| LibraryRule { synced_at: Some(now.clone()), ..r }).collect());
    Ok(json!({ "written": written, "removed": removed }))
}

pub fn delete_rule(id: &str) -> Result<Value, String> {
    store::set_rules(store::rules().into_iter().filter(|r| r.id != id).collect());
    sync_rules()
}

pub fn create_rule_file(target: &str, name: &str, body: &str) -> Result<String, String> {
    let dir = rules_dir(target);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(format!("{}.md", slugify(name)));
    if file.exists() {
        return Err(crate::i18n::tr("Já existe uma regra com esse nome."));
    }
    fs::write(&file, body).map_err(|e| e.to_string())?;
    Ok(path_str(&file))
}

pub fn ensure_claude_md(target: &str) -> Result<String, String> {
    let file = if target == "global" { claude_dir().join("CLAUDE.md") } else { PathBuf::from(target).join("CLAUDE.md") };
    if !file.exists() {
        let title = if target == "global" { crate::i18n::tr("Instruções globais") } else { file_name(target) };
        fs::write(&file, format!("# {title}\n\n")).map_err(|e| e.to_string())?;
    }
    Ok(path_str(&file))
}
