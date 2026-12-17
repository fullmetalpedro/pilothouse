//! Regra do sistema: um bloco de instruções que o app mantém nas instruções globais de cada agente
//! (CLAUDE.md de cada perfil do Claude Code, AGENTS.md do Codex, GEMINI.md do Gemini).
//! Com ela o próprio agente declara em qual tarefa a sessão está, num comentário HTML que não aparece
//! no chat. O app lê esse comentário; a detecção por padrão (branch/prompt) fica só como reserva.
use crate::types::{Settings, TaskRef};
use crate::util::*;
use regex::Regex;
use std::path::PathBuf;
use std::sync::OnceLock;

// O Claude Code tira comentários HTML do CLAUDE.md antes de ler: por isso a regra descreve o
// comentário em palavras em vez de mostrar um modelo com <!-- -->.
pub const DEFAULT: &str = r#"## Organização das sessões (Pilothouse)
Esta máquina organiza as sessões de agentes por repositório e tarefa. Na primeira resposta de cada sessão, e sempre que o trabalho mudar de tarefa, escreva numa linha própria um comentário HTML invisível, sem comentar sobre ele. O comentário abre com os quatro caracteres menor-que, exclamação, hífen, hífen; depois vem pilothouse: tarefa="…"; e fecha com hífen, hífen, maior-que.

- Se houver card (Azure DevOps, Jira…), o valor começa pelo id, p.ex. AB#48213 Ajustar login.
- Sem card, um nome curto do que está sendo feito, p.ex. Refatorar fila de notas.
- Para análise, pergunta ou pesquisa que não é de um repositório ou tarefa específica: geral.
- Não repita o comentário enquanto a tarefa for a mesma."#;

/// Versões antigas da regra (com o modelo em comentário, que o Claude Code apagava): trocadas pela atual.
fn is_old_rule(r: &str) -> bool {
    r.contains("<!-- pilothouse: tarefa=")
}

/// Texto da regra a gravar.
pub fn rule_text(s: &Settings) -> String {
    if is_old_rule(&s.system_rule) { DEFAULT.to_string() } else { s.system_rule.trim().to_string() }
}

const BEGIN: &str = "<!-- pilothouse:begin · bloco mantido pelo Pilothouse (edite em Configurações → Regra do sistema) -->";
const END: &str = "<!-- pilothouse:end -->";

fn re() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r#"(?im)<!--\s*pilothouse\s*:?\s*tarefa\s*[=:]\s*"([^"<>]{1,120})"\s*-->|^[ \t]*(?:pilothouse\s*:\s*)?tarefa\s*=\s*"([^"<>]{1,120})"[ \t]*\r?$\n?"#).unwrap())
}

/// Última tarefa declarada num texto do agente.
pub fn scan_tag(text: &str) -> Option<String> {
    if !text.contains("tarefa") {
        return None;
    }
    re().captures_iter(text).last().and_then(|c| c.get(1).or(c.get(2))).map(|m| m.as_str().trim().to_string()).filter(|t| !t.is_empty() && t != "ID e nome curto")
}

/// Tira a linha `<!-- pilothouse: tarefa="…" -->` do texto mostrado no chat.
pub fn strip_tag(text: &str) -> std::borrow::Cow<'_, str> {
    if !text.contains("tarefa") {
        return std::borrow::Cow::Borrowed(text);
    }
    re().replace_all(text, "")
}

pub fn tag_to_task(tag: &str, s: &Settings) -> TaskRef {
    if tag.eq_ignore_ascii_case("geral") {
        return TaskRef { id: "geral".into(), source: "agent".into(), label: "geral".into(), url: None };
    }
    match crate::taskdetect::detect(&[Some(tag)], s) {
        Some(t) => TaskRef { id: t.id, source: "agent".into(), label: tag.to_string(), url: t.url },
        None => {
            // "5102 Estorno parcial" ou "PAG-77 Ajuste": o número/chave do card agrupa as sessões da mesma tarefa
            static LEAD: OnceLock<Regex> = OnceLock::new();
            let lead = LEAD.get_or_init(|| Regex::new(r"^\s*(?:#?(\d{3,7})|([A-Z][A-Z0-9]{1,9}-\d{1,6}))\b").unwrap());
            let id = lead.captures(tag).and_then(|c| c.get(1).or(c.get(2))).map(|m| m.as_str().to_string()).unwrap_or_else(|| slugify(tag));
            TaskRef { id, source: "agent".into(), label: tag.to_string(), url: None }
        }
    }
}

/// Arquivos de instruções globais dos agentes com login nesta máquina.
pub fn targets() -> Vec<(String, PathBuf)> {
    let mut v: Vec<(String, PathBuf)> = claude_profiles()
        .into_iter()
        .map(|(n, d)| (if n == "principal" { "Claude Code".to_string() } else { format!("Claude Code · {n}") }, d.join("CLAUDE.md")))
        .collect();
    let cx = codex_dir();
    if cx.join("auth.json").exists() {
        v.push(("Codex".into(), cx.join("AGENTS.md")));
    }
    let gd = gemini_dir();
    if gd.join("oauth_creds.json").exists() || gd.join("google_accounts.json").exists() {
        v.push(("Gemini".into(), gd.join("GEMINI.md")));
    }
    v
}

fn strip(content: &str) -> String {
    match (content.find(BEGIN), content.find(END)) {
        (Some(a), Some(b)) if b > a => {
            let mut out = content[..a].trim_end().to_string();
            let rest = content[b + END.len()..].trim_start();
            if !rest.is_empty() {
                out.push_str("\n\n");
                out.push_str(rest);
            }
            out
        }
        _ => content.to_string(),
    }
}

/// Grava (ou remove) o bloco em cada arquivo; só escreve quando muda. Devolve [(agente, caminho, ativo)].
pub fn apply(s: &Settings) -> Vec<(String, String, bool)> {
    let mut out = vec![];
    for (who, path) in targets() {
        let cur = std::fs::read_to_string(&path).unwrap_or_default();
        let base = strip(&cur);
        let rule = rule_text(s);
        let next = if s.system_rule_enabled && !rule.is_empty() {
            let sep = if base.trim().is_empty() { "" } else { "\n\n" };
            format!("{}{sep}{BEGIN}\n{}\n{END}\n", base.trim_end(), rule)
        } else {
            base.clone()
        };
        if next != cur && (path.exists() || s.system_rule_enabled) {
            if let Some(p) = path.parent() {
                let _ = std::fs::create_dir_all(p);
            }
            let _ = std::fs::write(&path, &next);
        }
        out.push((who, path_str(&path), s.system_rule_enabled));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scans_and_strips() {
        assert_eq!(scan_tag("ok\n<!-- pilothouse: tarefa=\"AB#12 Login\" -->\nfeito").as_deref(), Some("AB#12 Login"));
        assert_eq!(scan_tag("<!-- pilothouse: tarefa=\"ID e nome curto\" -->"), None);
        // linha solta (quando o agente não viu o modelo em comentário)
        let txt = "tarefa=\"AB#4821 Revisar fila.py\"\n\nVou revisar.";
        assert_eq!(scan_tag(txt).as_deref(), Some("AB#4821 Revisar fila.py"));
        assert_eq!(strip_tag(txt).trim(), "Vou revisar.");
        assert_eq!(scan_tag("a variável tarefa=\"x\" no meio da frase"), None);
        assert!(!DEFAULT.contains("<!--"));
        assert_eq!(tag_to_task("5102 Estorno parcial", &Settings::default()).id, tag_to_task("5102 Planejar testes", &Settings::default()).id);
        assert_eq!(tag_to_task("PAG-77 Ajuste", &Settings::default()).id, "PAG-77");
        assert_eq!(tag_to_task("Refatorar fila", &Settings::default()).id, "refatorar-fila");
        let doc = format!("# meu\n\n{BEGIN}\nx\n{END}\n\nfim");
        assert_eq!(strip(&doc), "# meu\n\nfim");
        let t = tag_to_task("AB#48213 Ajustar login", &Settings::default());
        assert_eq!(t.id, "48213");
        assert_eq!(tag_to_task("Geral", &Settings::default()).id, "geral");
    }
}
