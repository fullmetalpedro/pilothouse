//! Autodetecção de contas/CLIs de IA instalados. Nunca devolve tokens — só identidade e presença.
use crate::types::Account;
use crate::util::*;
use serde_json::Value;

fn acc(provider: &str, product: &str, detected: bool, identity: Option<String>, detail: String, source: &str) -> Account {
    Account { provider: provider.into(), product: product.into(), detected, identity, detail, source: source.into() }
}

pub fn detect() -> Vec<Account> {
    let mut out = vec![];
    for (name, dir) in claude_profiles() {
        let cj = read_json(&profile_json(&name, &dir));
        let oa = cj.as_ref().map(|c| c["oauthAccount"].clone()).unwrap_or(Value::Null);
        let detail = if oa.is_object() {
            [oa["organizationName"].as_str(), oa["billingType"].as_str(), oa["seatTier"].as_str()].iter().flatten().map(|s| s.replace('_', " ")).collect::<Vec<_>>().join(" · ")
        } else if cj.is_some() {
            "instalado, sem login".into()
        } else {
            "não encontrado".into()
        };
        let product = if name == "principal" { "Claude Code".to_string() } else { format!("Claude Code · {name}") };
        let src = if name == "principal" { "~/.claude.json".to_string() } else { format!("~/.claude-{name}") };
        out.push(acc("anthropic", &product, cj.is_some(), oa["emailAddress"].as_str().map(String::from), detail, &src));
    }
    let cd = claude_desktop().exists();
    out.push(acc("anthropic", "Claude Desktop", cd, None, if cd { "app instalado (sessões e conectores do claude.ai)".into() } else { "não encontrado".into() }, "%APPDATA%/Claude"));

    let cx = codex_dir();
    let auth = read_json(&cx.join("auth.json"));
    let identity = auth.as_ref().and_then(|a| a["tokens"]["id_token"].as_str().map(String::from)).and_then(|t| {
        use base64::Engine;
        let part = t.split('.').nth(1)?;
        let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(part.trim_end_matches('=')).ok()?;
        let v: Value = serde_json::from_slice(&bytes).ok()?;
        v["email"].as_str().map(String::from)
    });
    let model = read_text(&cx.join("config.toml"), 200_000).and_then(|t| toml::from_str::<toml::Value>(&t).ok()).and_then(|v| v.get("model").and_then(|m| m.as_str()).map(String::from));
    let mut parts = vec![];
    if cx.exists() {
        parts.push(match &auth {
            Some(a) if a["OPENAI_API_KEY"].is_string() => "login por API key".to_string(),
            _ => "login ChatGPT".to_string(),
        });
        if let Some(m) = model {
            parts.push(format!("modelo {m}"));
        }
    }
    // só conta como conta conectada se houver login (auth.json); a pasta sozinha pode ter sido criada por outro app
    let cx_on = auth.is_some();
    out.push(acc("openai", "Codex CLI", cx_on, identity, if cx_on { parts.join(" · ") } else { "sem login".into() }, "~/.codex"));
    let chatgpt = ls(&local_appdata().join("Packages")).iter().any(|e| e.name.to_lowercase().contains("openai.chatgpt"));
    out.push(acc("openai", "ChatGPT Desktop", chatgpt, None, if chatgpt { "app instalado (a memória do ChatGPT fica na nuvem)".into() } else { "não encontrado".into() }, "Microsoft Store"));

    let gd = gemini_dir();
    let gacc = read_json(&gd.join("google_accounts.json"));
    let gset = read_json(&gd.join("settings.json")).unwrap_or(Value::Null);
    let anti = gd.join("antigravity").exists();
    let auth_type = gset["selectedAuthType"].as_str().or(gset["security"]["auth"]["selectedType"].as_str()).unwrap_or("configurado");
    let gdetail = if gd.exists() { if anti { format!("{auth_type} · Antigravity presente") } else { auth_type.to_string() } } else { "não encontrado".into() };
    let gactive = gacc.and_then(|a| a["active"].as_str().filter(|s| !s.is_empty()).map(String::from));
    let g_on = gactive.is_some() || gd.join("oauth_creds.json").exists() || gset["selectedAuthType"].is_string() || gset["security"]["auth"]["selectedType"].is_string();
    out.push(acc("google", if anti { "Gemini CLI / Antigravity" } else { "Gemini CLI" }, g_on, gactive, if g_on { gdetail } else { "sem login".into() }, "~/.gemini"));

    if let Some(org) = detect_ado_org() {
        out.push(acc("microsoft", "Azure DevOps (MCP)", true, Some(org), "servidor MCP configurado no Claude Code".into(), "~/.claude.json"));
    }
    out
}

pub fn detect_ado_org() -> Option<String> {
    let cj = read_json(&claude_json())?;
    let args: Vec<String> = cj["mcpServers"]["azure-devops"]["args"].as_array()?.iter().filter_map(|a| a.as_str().map(String::from)).collect();
    let i = args.iter().position(|a| a.contains("@azure-devops/mcp"))?;
    args.get(i + 1).filter(|a| !a.starts_with('-')).cloned()
}
