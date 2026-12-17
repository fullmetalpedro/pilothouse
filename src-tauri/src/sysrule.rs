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
pub const DEFAULT: &str = DEFAULT_PT;

pub const DEFAULT_PT: &str = r#"## Organização das sessões (Pilothouse)
Esta máquina organiza as sessões de agentes por repositório e tarefa. Na primeira resposta de cada sessão, e sempre que o trabalho mudar de tarefa, escreva numa linha própria um comentário HTML invisível, sem comentar sobre ele. O comentário abre com os quatro caracteres menor-que, exclamação, hífen, hífen; depois vem pilothouse: tarefa="…"; e fecha com hífen, hífen, maior-que.

- Se houver card (Azure DevOps, Jira…), o valor começa pelo id, p.ex. AB#48213 Ajustar login.
- Sem card, um nome curto do que está sendo feito, p.ex. Refatorar fila de notas.
- Para análise, pergunta ou pesquisa que não é de um repositório ou tarefa específica: geral.
- Não repita o comentário enquanto a tarefa for a mesma.

O Pilothouse mostra suas respostas em markdown completo. Para comparar números, um bloco de código chart com JSON {"type":"bar","labels":[…],"series":[{"name":"…","data":[…]}]} vira gráfico (bar, line, area, pie, donut); blocos mermaid viram diagrama; blocos html ou svg viram visual animado isolado. Use só quando ajudar a entender."#;

/// Versão anterior (sem a linha dos gráficos): conta como regra pronta e é trocada pela atual.
const PREV_PT_1: &str = r#"## Organização das sessões (Pilothouse)
Esta máquina organiza as sessões de agentes por repositório e tarefa. Na primeira resposta de cada sessão, e sempre que o trabalho mudar de tarefa, escreva numa linha própria um comentário HTML invisível, sem comentar sobre ele. O comentário abre com os quatro caracteres menor-que, exclamação, hífen, hífen; depois vem pilothouse: tarefa="…"; e fecha com hífen, hífen, maior-que.

- Se houver card (Azure DevOps, Jira…), o valor começa pelo id, p.ex. AB#48213 Ajustar login.
- Sem card, um nome curto do que está sendo feito, p.ex. Refatorar fila de notas.
- Para análise, pergunta ou pesquisa que não é de um repositório ou tarefa específica: geral.
- Não repita o comentário enquanto a tarefa for a mesma."#;

pub const DEFAULT_EN: &str = r#"## Session tracking (Pilothouse)
This machine groups agent sessions by repository and task. In your first reply of every session, and whenever the work moves to a different task, write an invisible HTML comment on its own line, without mentioning it. The comment opens with the four characters less-than, exclamation mark, hyphen, hyphen; then comes pilothouse: task="…"; and it closes with hyphen, hyphen, greater-than.

- If there is a ticket (Azure DevOps, Jira…), start the value with its id, e.g. AB#48213 Fix login.
- With no ticket, use a short name for the work, e.g. Refactor invoice queue.
- For analysis, questions or research that don't belong to a specific repository or task: general.
- Don't repeat the comment while the task stays the same.

Pilothouse renders your replies as full markdown. To compare numbers, a chart code block containing JSON {"type":"bar","labels":[…],"series":[{"name":"…","data":[…]}]} becomes a chart (bar, line, area, pie, donut); mermaid blocks become diagrams; html or svg code blocks become a sandboxed, animated visual. Use them only when they help."#;

pub const DEFAULT_FR: &str = r#"## Suivi des sessions (Pilothouse)
Cette machine regroupe les sessions d'agents par dépôt et par tâche. Dans votre première réponse de chaque session, et chaque fois que le travail change de tâche, écrivez sur une ligne à part un commentaire HTML invisible, sans le mentionner. Le commentaire s'ouvre avec les quatre caractères inférieur à, point d'exclamation, tiret, tiret ; vient ensuite pilothouse: tâche="…" ; et il se ferme avec tiret, tiret, supérieur à.

- S'il y a un ticket (Azure DevOps, Jira…), la valeur commence par son identifiant, p. ex. AB#48213 Corriger la connexion.
- Sans ticket, un nom court pour le travail en cours, p. ex. Refactoriser la file des factures.
- Pour une analyse, une question ou une recherche qui ne relève d'aucun dépôt ni d'aucune tâche : général.
- Ne répétez pas le commentaire tant que la tâche reste la même.

Pilothouse affiche vos réponses en markdown complet. Pour comparer des chiffres, un bloc de code chart contenant du JSON {"type":"bar","labels":[…],"series":[{"name":"…","data":[…]}]} devient un graphique (bar, line, area, pie, donut) ; les blocs mermaid deviennent des diagrammes ; les blocs html ou svg deviennent un visuel animé isolé. Ne les utilisez que s'ils aident à comprendre."#;

/// Idioma efetivo: o escolhido nas configurações ou o do sistema.
pub fn lang(s: &Settings) -> &'static str {
    match s.language.as_str() {
        "pt" => "pt",
        "en" => "en",
        "fr" => "fr",
        _ => {
            let l = sys_locale::get_locale().unwrap_or_default().to_lowercase();
            if l.starts_with("fr") { "fr" } else if l.starts_with("pt") { "pt" } else if l.starts_with("en") { "en" } else { "en" }
        }
    }
}

pub fn default_for(s: &Settings) -> &'static str {
    match lang(s) {
        "en" => DEFAULT_EN,
        "fr" => DEFAULT_FR,
        _ => DEFAULT_PT,
    }
}

/// A regra guardada é uma das versões prontas (não foi personalizada)?
pub fn is_stock(r: &str) -> bool {
    let r = r.trim();
    r.is_empty() || is_old_rule(r) || [DEFAULT_PT, DEFAULT_EN, DEFAULT_FR, PREV_PT_1].iter().any(|d| d.trim() == r)
}

/// Versões antigas da regra (com o modelo em comentário, que o Claude Code apagava): trocadas pela atual.
fn is_old_rule(r: &str) -> bool {
    r.contains("<!-- pilothouse: tarefa=")
}

/// Texto da regra a gravar: a versão pronta acompanha o idioma; uma regra personalizada fica como está.
pub fn rule_text(s: &Settings) -> String {
    if is_stock(&s.system_rule) { default_for(s).to_string() } else { s.system_rule.trim().to_string() }
}

const BEGIN: &str = "<!-- pilothouse:begin · bloco mantido pelo Pilothouse (edite em Configurações → Regra do sistema) -->";
const END: &str = "<!-- pilothouse:end -->";

fn re() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r#"(?im)<!--\s*pilothouse\s*:?\s*(?:tarefa|task|t[âa]che)\s*[=:]\s*"([^"<>]{1,120})"\s*-->|^[ \t]*(?:pilothouse\s*:\s*)?(?:tarefa|task|t[âa]che)\s*=\s*"([^"<>]{1,120})"[ \t]*\r?$\n?"#).unwrap())
}

fn has_kw(t: &str) -> bool {
    t.contains("tarefa") || t.contains("task") || t.contains("tâche") || t.contains("tache")
}

/// Última tarefa declarada num texto do agente.
pub fn scan_tag(text: &str) -> Option<String> {
    if !has_kw(text) {
        return None;
    }
    re().captures_iter(text).last().and_then(|c| c.get(1).or(c.get(2))).map(|m| m.as_str().trim().to_string()).filter(|t| !t.is_empty() && t != "ID e nome curto")
}

/// Tira a linha `<!-- pilothouse: tarefa="…" -->` do texto mostrado no chat.
pub fn strip_tag(text: &str) -> std::borrow::Cow<'_, str> {
    if !has_kw(text) {
        return std::borrow::Cow::Borrowed(text);
    }
    re().replace_all(text, "")
}

pub fn tag_to_task(tag: &str, s: &Settings) -> TaskRef {
    if ["geral", "general", "général", "generale"].iter().any(|g| tag.to_lowercase() == *g) {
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
        assert_eq!(scan_tag("ok\n<!-- pilothouse: task=\"PAG-7 Fix\" -->").as_deref(), Some("PAG-7 Fix"));
        assert_eq!(scan_tag("pilothouse: tâche=\"Refactoriser\"").as_deref(), Some("Refactoriser"));
        assert_eq!(tag_to_task("General", &Settings::default()).id, "geral");
        assert!(is_stock(DEFAULT_EN) && !is_stock("minha regra"));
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
