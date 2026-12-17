//! Autodetecção de contas/CLIs de IA instalados. Nunca devolve tokens — só identidade e presença.
use crate::types::Account;
use crate::util::*;
use serde_json::Value;

fn acc(provider: &str, product: &str, detected: bool, identity: Option<String>, detail: String, source: &str) -> Account {
    Account { provider: provider.into(), product: product.into(), detected, identity, detail, source: source.into(), profile: None, logged_in: None }
}

pub fn detect() -> Vec<Account> {
    let mut out = vec![];
    for (name, dir) in claude_profiles() {
        let cj = read_json(&profile_json(&name, &dir));
        let oa = cj.as_ref().map(|c| c["oauthAccount"].clone()).unwrap_or(Value::Null);
        let detail = if oa.is_object() {
            [oa["organizationName"].as_str(), oa["billingType"].as_str(), oa["seatTier"].as_str()].iter().flatten().map(|s| s.replace('_', " ")).collect::<Vec<_>>().join(" · ")
        } else if cj.is_some() {
            crate::i18n::tr("instalado, sem login")
        } else {
            crate::i18n::tr("não encontrado")
        };
        let product = if name == "principal" { "Claude Code".to_string() } else { format!("Claude Code · {name}") };
        let src = if name == "principal" { "~/.claude.json".to_string() } else { format!("~/.claude-{name}") };
        let logged = claude_logged_in(&dir);
        let detail = if cj.is_some() && !logged { crate::i18n::tr("login expirado — entre de novo") } else { detail };
        let mut a = acc("anthropic", &product, cj.is_some(), oa["emailAddress"].as_str().map(String::from), detail, &src);
        a.profile = Some(name.clone());
        a.logged_in = Some(logged);
        out.push(a);
    }
    let cd = claude_desktop().exists();
    out.push(acc("anthropic", "Claude Desktop", cd, None, if cd { crate::i18n::tr("app instalado (sessões e conectores do claude.ai)") } else { crate::i18n::tr("não encontrado") }, &format!("{APPDATA_LABEL}/Claude")));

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
            Some(a) if a["OPENAI_API_KEY"].is_string() => crate::i18n::tr("login por API key"),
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
    out.push(acc("openai", "ChatGPT Desktop", chatgpt, None, if chatgpt { crate::i18n::tr("app instalado (a memória do ChatGPT fica na nuvem)") } else { crate::i18n::tr("não encontrado") }, "Microsoft Store"));

    let gd = gemini_dir();
    let gacc = read_json(&gd.join("google_accounts.json"));
    let gset = read_json(&gd.join("settings.json")).unwrap_or(Value::Null);
    let anti = gd.join("antigravity").exists();
    let auth_type = gset["selectedAuthType"].as_str().or(gset["security"]["auth"]["selectedType"].as_str()).unwrap_or("configurado");
    let gdetail = if gd.exists() { if anti { crate::i18n::trf("{x} · Antigravity presente", &[("x", &auth_type)]) } else { auth_type.to_string() } } else { crate::i18n::tr("não encontrado") };
    let gactive = gacc.and_then(|a| a["active"].as_str().filter(|s| !s.is_empty()).map(String::from));
    let g_on = gactive.is_some() || gd.join("oauth_creds.json").exists() || gset["selectedAuthType"].is_string() || gset["security"]["auth"]["selectedType"].is_string();
    out.push(acc("google", if anti { "Gemini CLI / Antigravity" } else { "Gemini CLI" }, g_on, gactive, if g_on { gdetail } else { "sem login".into() }, "~/.gemini"));

    // outras IAs: só aparecem se houver sinal de uso nesta máquina
    let lad = local_appdata();
    let ad = appdata();
    let h = home();
    let copilot = [lad.join("github-copilot"), h.join(".config").join("github-copilot")]
        .iter()
        .flat_map(|d| [d.join("apps.json"), d.join("hosts.json")])
        .find_map(|f| read_json(&f));
    let cp_user = copilot.as_ref().and_then(|v| v.as_object()?.values().find_map(|x| x["user"].as_str().map(String::from)));
    out.push(acc("github", "GitHub Copilot", copilot.is_some(), cp_user, crate::i18n::tr("login do Copilot (VS Code / CLI)"), if cfg!(windows) { "%LOCALAPPDATA%/github-copilot" } else { "~/.config/github-copilot" }));
    let cursor = ad.join("Cursor").join("User").exists();
    out.push(acc("cursor", "Cursor", cursor, None, "editor instalado".into(), &format!("{APPDATA_LABEL}/Cursor")));
    let windsurf = ad.join("Windsurf").join("User").exists() || h.join(".codeium").join("windsurf").exists();
    out.push(acc("codeium", "Windsurf", windsurf, None, "editor instalado".into(), &format!("{APPDATA_LABEL}/Windsurf")));
    let oc = read_json(&h.join(".local").join("share").join("opencode").join("auth.json"));
    out.push(acc("other", "OpenCode", oc.is_some(), None, oc.as_ref().and_then(|v| v.as_object()).map(|o| crate::i18n::trf("provedores: {x}", &[("x", &o.keys().cloned().collect::<Vec<_>>().join(", "))])).unwrap_or_default(), "~/.local/share/opencode"));
    let aider = h.join(".aider.conf.yml").exists() || h.join(".aider.input.history").exists();
    out.push(acc("other", "Aider", aider, None, "configurado".into(), "~/.aider.conf.yml"));
    let ollama_models = ls(&h.join(".ollama").join("models").join("manifests").join("registry.ollama.ai").join("library"));
    let ollama = h.join(".ollama").exists() || lad.join("Programs").join("Ollama").exists() || std::path::Path::new("/Applications/Ollama.app").exists();
    out.push(acc("local", "Ollama", ollama, None, if ollama_models.is_empty() { crate::i18n::tr("instalado") } else { format!("{} modelos locais: {}", ollama_models.len(), ollama_models.iter().take(4).map(|e| e.name.clone()).collect::<Vec<_>>().join(", ")) }, "~/.ollama"));
    let lms = h.join(".lmstudio").exists() || h.join(".cache").join("lm-studio").exists();
    out.push(acc("local", "LM Studio", lms, None, "modelos locais".into(), "~/.lmstudio"));

    // chaves conectadas manualmente no app
    for k in crate::store::key_status().into_iter().filter(|k| k.set) {
        let prov = match k.id.as_str() {
            "anthropic" => "anthropic",
            "openai" => "openai",
            "google" => "google",
            "ado" | "azure" => "microsoft",
            _ => "other",
        };
        let how = crate::i18n::tr(if k.from_env { "chave de API (variável de ambiente)" } else { "chave de API conectada no app (criptografada)" });
        out.push(acc(prov, &k.label, true, k.hint.clone(), how.into(), if k.from_env { "ambiente" } else { "manual" }));
    }

    if let Some(org) = detect_ado_org() {
        out.push(acc("microsoft", "Azure DevOps (MCP)", true, Some(org), crate::i18n::tr("servidor MCP configurado no Claude Code"), "~/.claude.json"));
    }
    out
}

pub fn detect_ado_org() -> Option<String> {
    let cj = read_json(&claude_json())?;
    let args: Vec<String> = cj["mcpServers"]["azure-devops"]["args"].as_array()?.iter().filter_map(|a| a.as_str().map(String::from)).collect();
    let i = args.iter().position(|a| a.contains("@azure-devops/mcp"))?;
    args.get(i + 1).filter(|a| !a.starts_with('-')).cloned()
}
