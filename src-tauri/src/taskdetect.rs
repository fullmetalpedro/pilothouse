use crate::types::{Settings, TaskRef, TaskRule};
use regex::Regex;
use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::OnceLock;

static CACHE: OnceLock<Mutex<HashMap<String, Option<Regex>>>> = OnceLock::new();

fn compile(p: &str) -> Option<Regex> {
    let mut c = CACHE.get_or_init(|| Mutex::new(HashMap::new())).lock().unwrap();
    c.entry(p.to_string()).or_insert_with(|| Regex::new(p).ok()).clone()
}

const JIRA_FALSE: &[&str] = &["UTF-", "ISO-", "SHA-", "HTTP-", "TLS-", "RFC-", "CVE-", "ES-", "GPT-", "PR-", "WIN-", "X-"];

pub fn match_rule(rule: &TaskRule, text: &str) -> Option<String> {
    let re = compile(&rule.pattern)?;
    for c in re.captures_iter(text) {
        let whole = c.get(0)?.as_str();
        let id = c.get(1).map(|m| m.as_str()).unwrap_or(whole);
        if id.is_empty() {
            continue;
        }
        if rule.source == "ado" {
            let Ok(n) = id.parse::<u64>() else { continue };
            if n < 100 {
                continue;
            }
            if (1990..=2099).contains(&n) && id.len() == 4 && !whole.contains('#') {
                continue; // provável ano
            }
        }
        if rule.source == "jira" && JIRA_FALSE.iter().any(|p| id.to_uppercase().starts_with(p)) {
            continue;
        }
        return Some(id.to_string());
    }
    None
}

pub fn detect(texts: &[Option<&str>], s: &Settings) -> Option<TaskRef> {
    for t in texts.iter().flatten() {
        if t.is_empty() {
            continue;
        }
        for r in s.task_rules.iter().filter(|r| r.enabled) {
            if let Some(id) = match_rule(r, t) {
                return Some(to_ref(r, id, s));
            }
        }
    }
    None
}

pub fn to_ref(rule: &TaskRule, id: String, s: &Settings) -> TaskRef {
    if rule.source == "ado" {
        let url = (!s.ado.org.is_empty()).then(|| {
            let proj = if s.ado.project.is_empty() { "_".to_string() } else { s.ado.project.replace(' ', "%20") };
            format!("https://dev.azure.com/{}/{}/_workitems/edit/{}", s.ado.org, proj, id)
        });
        return TaskRef { label: format!("#{id}"), id, source: "ado".into(), url };
    }
    let url = (!s.jira_base_url.is_empty()).then(|| format!("{}/browse/{}", s.jira_base_url.trim_end_matches('/'), id));
    TaskRef { label: id.clone(), id, source: "jira".into(), url }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn detects_common_patterns() {
        let s = Settings::default();
        assert_eq!(detect(&[Some("feature/48213-login-fix")], &s).unwrap().id, "48213");
        assert_eq!(detect(&[Some("corrige AB#7712 no checkout")], &s).unwrap().id, "7712");
        assert_eq!(detect(&[Some("PROJ-42 ajustar fila")], &s).unwrap().id, "PROJ-42");
        assert!(detect(&[Some("release/2026-ajustes")], &s).is_none());
        assert!(detect(&[Some("main")], &s).is_none());
        assert!(detect(&[Some("suporte a UTF-8 no parser")], &s).is_none());
    }
}
