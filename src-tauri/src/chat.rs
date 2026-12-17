//! Conversa de uma sessão (Claude Code ou Codex) lida do JSONL, no formato do chat do app:
//! mensagens do usuário, texto do agente e ações (ferramentas, skills, MCP) em linhas curtas.
use serde::Serialize;
use serde_json::Value;
use std::io::{BufRead, BufReader};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ChatItem {
    /// "user" | "assistant" | "tool"
    pub role: &'static str,
    pub text: String,
    /// tool: skill, mcp, subagent, tool, memory
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub ts: String,
    /// arquivo que a ação tocou (Read/Edit/Write…)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// "read" | "edit" | "write"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub op: Option<&'static str>,
    /// trecho antes/depois de uma edição (cortado), para o painel de arquivos
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub new: Option<String>,
}

const MAX_ITEMS: usize = 600;

fn clip(s: &str, n: usize) -> String {
    let s = s.trim().replace('\n', " ");
    if s.chars().count() > n { s.chars().take(n).collect::<String>() + "…" } else { s }
}

/// Texto que não é do usuário de verdade (comandos locais, lembretes do sistema, caveats).
fn is_noise(t: &str) -> bool {
    let t = t.trim_start();
    t.is_empty()
        || t.starts_with("<command-")
        || t.starts_with("<local-command")
        || t.starts_with("<system-reminder")
        || t.starts_with("Caveat:")
        || t.starts_with("[Request interrupted")
        || t.starts_with("<environment_context")
        || t.starts_with("<user_instructions")
}

fn tool_item(name: &str, input: &Value, ts: &str) -> ChatItem {
    let (kind, label): (&'static str, String) = match name {
        "Skill" => ("skill", input["skill"].as_str().unwrap_or("skill").to_string()),
        "Agent" | "Task" => ("subagent", input["subagent_type"].as_str().or(input["description"].as_str()).unwrap_or("subagente").to_string()),
        n if n.starts_with("mcp__") => ("mcp", n.trim_start_matches("mcp__").replacen("__", " › ", 1)),
        n => ("tool", n.to_string()),
    };
    let detail = ["description", "command", "file_path", "path", "pattern", "url", "query", "prompt", "skill"]
        .iter()
        .find_map(|k| input[*k].as_str())
        .or_else(|| input.as_str())
        .unwrap_or("");
    let detail = if kind == "skill" { String::new() } else { clip(detail, 140) };
    let path = ["file_path", "notebook_path"].iter().find_map(|k| input[*k].as_str()).or_else(|| if name == "Read" || name == "Write" || name == "Edit" { input["path"].as_str() } else { None }).map(String::from);
    let op: Option<&'static str> = match name {
        "Edit" | "MultiEdit" | "NotebookEdit" | "apply_patch" => Some("edit"),
        "Write" => Some("write"),
        "Read" | "NotebookRead" => Some("read"),
        _ => None,
    }
    .filter(|_| path.is_some());
    let cut = |s: &str| if s.len() > 6000 { s.chars().take(6000).collect::<String>() + "\n…" } else { s.to_string() };
    let (old, new) = match name {
        "Edit" => (input["old_string"].as_str().map(cut), input["new_string"].as_str().map(cut)),
        "MultiEdit" => {
            let e = input["edits"].as_array().cloned().unwrap_or_default();
            let j = |k: &str| e.iter().filter_map(|x| x[k].as_str()).collect::<Vec<_>>().join("\n⋯\n");
            (Some(cut(&j("old_string"))), Some(cut(&j("new_string"))))
        }
        "Write" => (None, input["content"].as_str().map(cut)),
        _ => (None, None),
    };
    ChatItem { role: "tool", text: detail, kind: Some(kind), name: Some(label), ts: ts.into(), path, op, old, new }
}

fn push_text(out: &mut Vec<ChatItem>, role: &'static str, text: &str, ts: &str) {
    let t = crate::sysrule::strip_tag(text);
    let t = t.trim();
    if t.is_empty() || (role == "user" && is_noise(t)) {
        return;
    }
    // o stream-json grava o texto do agente em pedaços: junta com a mensagem anterior do mesmo papel
    if role == "assistant" {
        if let Some(last) = out.last_mut() {
            if last.role == "assistant" {
                last.text.push_str("\n\n");
                last.text.push_str(t);
                return;
            }
        }
    }
    out.push(ChatItem { role, text: t.to_string(), kind: None, name: None, ts: ts.into(), path: None, op: None, old: None, new: None });
}

pub fn messages(file: &str) -> Vec<ChatItem> {
    let Ok(f) = std::fs::File::open(file) else { return vec![] };
    let mut out: Vec<ChatItem> = vec![];
    for line in BufReader::new(f).lines().map_while(Result::ok) {
        let Ok(o) = serde_json::from_str::<Value>(&line) else { continue };
        let ts = o["timestamp"].as_str().unwrap_or("").to_string();
        match o["type"].as_str().unwrap_or("") {
            // ---- Claude Code ----
            "user" if o["isMeta"] != true && o["isSidechain"] != true => {
                let c = &o["message"]["content"];
                if let Some(t) = c.as_str() {
                    push_text(&mut out, "user", t, &ts);
                } else {
                    for p in c.as_array().into_iter().flatten() {
                        if p["type"] == "text" {
                            push_text(&mut out, "user", p["text"].as_str().unwrap_or(""), &ts);
                        }
                    }
                }
            }
            "assistant" if o["isSidechain"] != true && o["isApiErrorMessage"] != true => {
                for p in o["message"]["content"].as_array().into_iter().flatten() {
                    match p["type"].as_str() {
                        Some("text") => push_text(&mut out, "assistant", p["text"].as_str().unwrap_or(""), &ts),
                        Some("tool_use") => out.push(tool_item(p["name"].as_str().unwrap_or("tool"), &p["input"], &ts)),
                        _ => {}
                    }
                }
            }
            // ---- Codex ----
            "response_item" => {
                let p = &o["payload"];
                match p["type"].as_str() {
                    Some("message") => {
                        let role = if p["role"] == "user" { "user" } else if p["role"] == "assistant" { "assistant" } else { continue };
                        for c in p["content"].as_array().into_iter().flatten() {
                            if let Some(t) = c["text"].as_str() {
                                push_text(&mut out, role, t, &ts);
                            }
                        }
                    }
                    Some("function_call") | Some("custom_tool_call") => {
                        let args = p["arguments"].as_str().and_then(|a| serde_json::from_str::<Value>(a).ok()).unwrap_or_else(|| p["input"].clone());
                        let input = if let Some(cmd) = args["command"].as_array() {
                            serde_json::json!({ "command": cmd.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(" ") })
                        } else {
                            args
                        };
                        out.push(tool_item(p["name"].as_str().unwrap_or("tool"), &input, &ts));
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    }
    if out.len() > MAX_ITEMS {
        out.drain(..out.len() - MAX_ITEMS);
    }
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn le_conversa_do_claude() {
        let dir = std::env::temp_dir().join(format!("ph-chat-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("s.jsonl");
        let lines = [
            r##"{"type":"user","timestamp":"t1","message":{"role":"user","content":"revise o fila.py"}}"##,
            r##"{"type":"user","isMeta":true,"timestamp":"t1","message":{"role":"user","content":"<command-name>/x</command-name>"}}"##,
            r##"{"type":"assistant","timestamp":"t2","message":{"content":[{"type":"text","text":"<!-- pilothouse: tarefa=\"#4821 Fila\" -->\nVou revisar."},{"type":"tool_use","name":"Skill","input":{"skill":"revisar-codigo"}}]}}"##,
            r##"{"type":"assistant","timestamp":"t3","message":{"content":[{"type":"tool_use","name":"Read","input":{"file_path":"fila.py"}}]}}"##,
            r##"{"type":"user","timestamp":"t3","message":{"role":"user","content":[{"type":"tool_result","content":"..."}]}}"##,
            r##"{"type":"assistant","timestamp":"t4","message":{"content":[{"type":"text","text":"Achei 2 bugs."}]}}"##,
        ];
        std::fs::write(&f, lines.join("\n")).unwrap();
        let m = super::messages(f.to_str().unwrap());
        let roles: Vec<_> = m.iter().map(|i| i.role).collect();
        assert_eq!(roles, ["user", "assistant", "tool", "tool", "assistant"]);
        assert_eq!(m[1].text, "Vou revisar.");
        assert_eq!(m[2].name.as_deref(), Some("revisar-codigo"));
        assert_eq!(m[3].text, "fila.py");
        let _ = std::fs::remove_dir_all(dir);
    }
}
