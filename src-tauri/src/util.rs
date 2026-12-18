//! Utilidades: caminhos, leitura de arquivos, front-matter, git, tempo.
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(windows)]
pub fn home() -> PathBuf {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."))
}
#[cfg(not(windows))]
pub fn home() -> PathBuf {
    std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."))
}
/// Dados de apps: %APPDATA% no Windows, ~/Library/Application Support no macOS, ~/.config no Linux.
#[cfg(windows)]
pub fn appdata() -> PathBuf {
    std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| home().join("AppData").join("Roaming"))
}
#[cfg(target_os = "macos")]
pub fn appdata() -> PathBuf {
    home().join("Library").join("Application Support")
}
#[cfg(all(not(windows), not(target_os = "macos")))]
pub fn appdata() -> PathBuf {
    std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| home().join(".config"))
}
/// Dados locais: %LOCALAPPDATA% no Windows; no macOS é a mesma pasta de appdata().
#[cfg(windows)]
pub fn local_appdata() -> PathBuf {
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|| home().join("AppData").join("Local"))
}
#[cfg(not(windows))]
pub fn local_appdata() -> PathBuf {
    appdata()
}
/// Como mostrar appdata() ao usuário.
pub const APPDATA_LABEL: &str = if cfg!(windows) { "%APPDATA%" } else if cfg!(target_os = "macos") { "~/Library/Application Support" } else { "~/.config" };

/// Apps abertos pelo Finder/Dock no macOS recebem um PATH mínimo (sem Homebrew, npm, ~/.local/bin):
/// pega o PATH do shell de login do usuário, para achar `claude`, `node`, `git`…
#[cfg(target_os = "macos")]
pub fn fix_path_env() {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let out = std::process::Command::new(&shell).args(["-ilc", "printf '__PH__%s__PH__' \"$PATH\""]).output();
    if let Ok(o) = out {
        let s = String::from_utf8_lossy(&o.stdout);
        if let Some(p) = s.split("__PH__").nth(1).filter(|p| !p.is_empty()) {
            std::env::set_var("PATH", p);
        }
    }
}
#[cfg(not(target_os = "macos"))]
pub fn fix_path_env() {}
pub fn claude_dir() -> PathBuf {
    std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from).unwrap_or_else(|| home().join(".claude"))
}
/// Perfis do Claude Code: o principal (~/.claude) + cada ~/.claude-<nome> (CLAUDE_CONFIG_DIR) com login ou sessões.
pub fn claude_profiles() -> Vec<(String, PathBuf)> {
    let mut v = vec![("principal".to_string(), claude_dir())];
    for e in ls(&home()) {
        if e.is_dir && e.name.starts_with(".claude-") && (e.path.join("projects").exists() || e.path.join(".claude.json").exists()) {
            v.push((e.name.trim_start_matches(".claude-").to_string(), e.path));
        }
    }
    v
}
/// .claude.json de um perfil (o principal fica na home).
pub fn profile_json(name: &str, dir: &std::path::Path) -> PathBuf {
    if name == "principal" { claude_json() } else { dir.join(".claude.json") }
}
/// Se o Pilothouse foi aberto de dentro de uma sessão do Claude Code (app desktop, SDK), ele herda
/// variáveis do host — p.ex. CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH, que faz o `claude` filho achar que
/// outro processo renova o login e falhar com "OAuth session expired". Limpa só nesse caso.
pub fn scrub_host_env() {
    if std::env::var_os("CLAUDECODE").is_none() && std::env::var_os("CLAUDE_CODE_ENTRYPOINT").is_none() {
        return;
    }
    let keys: Vec<String> = std::env::vars_os().filter_map(|(k, _)| k.into_string().ok()).collect();
    for k in keys {
        let host = k == "CLAUDECODE"
            || k.starts_with("CLAUDE_CODE_")
            || k.starts_with("CLAUDE_AGENT_SDK")
            || k.starts_with("CLAUDE_PREVIEW")
            || matches!(k.as_str(), "CLAUDE_PID" | "CLAUDE_EFFORT" | "AI_AGENT" | "ANTHROPIC_BASE_URL");
        if host {
            std::env::remove_var(&k);
        }
    }
}

/// Login do Claude Code num perfil: token de renovação presente e não vencido, ou API key no ambiente.
pub fn claude_logged_in(dir: &std::path::Path) -> bool {
    if std::env::var("ANTHROPIC_API_KEY").map(|k| !k.is_empty()).unwrap_or(false) {
        return true;
    }
    let Some(v) = read_json(&dir.join(".credentials.json")) else { return false };
    let o = &v["claudeAiOauth"];
    let has = o["refreshToken"].as_str().map(|t| !t.is_empty()).unwrap_or(false);
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    let alive = o["refreshTokenExpiresAt"].as_i64().map(|t| t == 0 || t > now).unwrap_or(true);
    has && alive
}

/// Pasta de um perfil do Claude Code pelo nome ("principal" → ~/.claude).
pub fn profile_dir(name: Option<&str>) -> (String, PathBuf) {
    let n = name.filter(|n| !n.is_empty()).unwrap_or("principal");
    claude_profiles().into_iter().find(|(p, _)| p == n).unwrap_or_else(|| ("principal".into(), claude_dir()))
}

pub fn claude_json() -> PathBuf {
    home().join(".claude.json")
}
pub fn codex_dir() -> PathBuf {
    std::env::var_os("CODEX_HOME").map(PathBuf::from).unwrap_or_else(|| home().join(".codex"))
}
pub fn gemini_dir() -> PathBuf {
    home().join(".gemini")
}
pub fn wispr_db() -> PathBuf {
    appdata().join("Wispr Flow").join("flow.sqlite")
}
pub fn claude_desktop() -> PathBuf {
    appdata().join("Claude")
}

pub fn read_json(p: &Path) -> Option<Value> {
    let s = fs::read_to_string(p).ok()?;
    serde_json::from_str(s.trim_start_matches('\u{feff}')).ok()
}

pub fn read_text(p: &Path, max: usize) -> Option<String> {
    let meta = fs::metadata(p).ok()?;
    if !meta.is_file() {
        return None;
    }
    if meta.len() as usize > max {
        use std::io::Read;
        let mut f = fs::File::open(p).ok()?;
        let mut buf = vec![0u8; max];
        let n = f.read(&mut buf).ok()?;
        buf.truncate(n);
        return Some(String::from_utf8_lossy(&buf).into_owned());
    }
    fs::read(p).ok().map(|b| String::from_utf8_lossy(&b).into_owned())
}

pub struct Entry {
    pub name: String,
    pub path: PathBuf,
    pub is_dir: bool,
}

pub fn ls(dir: &Path) -> Vec<Entry> {
    let Ok(rd) = fs::read_dir(dir) else { return vec![] };
    rd.flatten()
        .map(|e| {
            let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
            Entry { name: e.file_name().to_string_lossy().into_owned(), path: e.path(), is_dir }
        })
        .collect()
}

pub fn mtime_ms(p: &Path) -> Option<u64> {
    let m = fs::metadata(p).ok()?.modified().ok()?;
    Some(m.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

pub fn iso(ms: u64) -> String {
    chrono::DateTime::<chrono::Utc>::from_timestamp_millis(ms as i64)
        .map(|d| d.to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
        .unwrap_or_default()
}

pub fn now_iso() -> String {
    iso(now_ms())
}

pub fn parse_iso_ms(s: &str) -> Option<u64> {
    chrono::DateTime::parse_from_rfc3339(s).ok().map(|d| d.timestamp_millis() as u64)
}

pub fn path_str(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

pub fn file_name(p: &str) -> String {
    Path::new(p).file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| p.to_string())
}

pub fn is_scratch(p: &str) -> bool {
    let l = p.to_lowercase();
    l.contains("scratch-workspaces") || l.contains("\\temp\\") || l.contains("/temp/")
}

/// Front-matter YAML mínimo: chave: valor de uma linha, com suporte a blocos `>`/`|`.
pub fn front_matter(md: &str) -> (std::collections::HashMap<String, String>, String) {
    let mut meta = std::collections::HashMap::new();
    let s = md.trim_start_matches('\u{feff}');
    if !s.starts_with("---") {
        return (meta, s.to_string());
    }
    let rest = &s[3..];
    let Some(end) = rest.find("\n---") else { return (meta, s.to_string()) };
    let head = &rest[..end];
    let mut body = &rest[end + 4..];
    if let Some(i) = body.find('\n') {
        if body[..i].trim().is_empty() {
            body = &body[i + 1..];
        }
    }
    let mut last = String::new();
    for line in head.lines() {
        let indented = line.starts_with(' ') || line.starts_with('\t');
        if !indented {
            if let Some((k, v)) = line.split_once(':') {
                let k = k.trim();
                if !k.is_empty() && k.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-') {
                    let v = v.trim();
                    let v = if matches!(v, ">" | "|" | ">-" | "|-" | ">+" | "|+") { "" } else { v };
                    meta.insert(k.to_string(), v.trim_matches(|c| c == '"' || c == '\'').to_string());
                    last = k.to_string();
                    continue;
                }
            }
        } else if !last.is_empty() {
            let t = line.trim();
            // sub-chaves (metadata:\n  type: x) também viram chaves planas
            if let Some((k, v)) = t.split_once(':') {
                if !k.contains(' ') && meta.get(&last).map(|s| s.is_empty()).unwrap_or(false) && !v.trim().is_empty() && last != "description" {
                    meta.insert(k.trim().to_string(), v.trim().trim_matches(|c| c == '"' || c == '\'').to_string());
                    continue;
                }
            }
            let cur = meta.entry(last.clone()).or_default();
            if !cur.is_empty() {
                cur.push(' ');
            }
            cur.push_str(t);
        }
    }
    (meta, body.to_string())
}

pub fn find_git_root(start: &str) -> Option<PathBuf> {
    if start.is_empty() {
        return None;
    }
    let mut cur = PathBuf::from(start);
    for _ in 0..40 {
        if cur.join(".git").exists() {
            return Some(cur);
        }
        if !cur.pop() {
            return None;
        }
    }
    None
}

pub fn git_branch(root: &Path) -> Option<String> {
    let mut git = root.join(".git");
    if git.is_file() {
        let s = fs::read_to_string(&git).ok()?;
        let p = s.trim().strip_prefix("gitdir:")?.trim().to_string();
        git = PathBuf::from(p);
    }
    let head = fs::read_to_string(git.join("HEAD")).ok()?;
    let head = head.trim();
    Some(match head.strip_prefix("ref: refs/heads/") {
        Some(b) => b.to_string(),
        None => head.chars().take(8).collect(),
    })
}

/// Repo principal de uma worktree (.git é arquivo "gitdir: <repo>/.git/worktrees/<nome>"); senão o próprio.
pub fn main_repo(root: &Path) -> PathBuf {
    let s = fs::read_to_string(root.join(".git")).unwrap_or_default();
    s.trim()
        .strip_prefix("gitdir:")
        .map(|p| PathBuf::from(p.trim()))
        .filter(|p| p.parent().and_then(|w| w.file_name()).is_some_and(|n| n == "worktrees"))
        // o git grava com "/"; refazer pelos componentes deixa no formato do sistema (mesma chave do repo)
        .and_then(|p| p.ancestors().nth(3).map(|r| r.components().collect()))
        .unwrap_or_else(|| root.to_path_buf())
}

pub fn git_remote(root: &Path) -> Option<String> {
    let cfg = fs::read_to_string(root.join(".git").join("config")).ok()?;
    let i = cfg.find("[remote \"origin\"]")?;
    for line in cfg[i..].lines().skip(1) {
        let t = line.trim();
        if t.starts_with('[') {
            break;
        }
        if let Some(u) = t.strip_prefix("url") {
            return Some(u.trim_start_matches([' ', '=']).trim().to_string());
        }
    }
    None
}

pub fn clip(s: &str, n: usize) -> String {
    let t: String = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() > n {
        let mut out: String = t.chars().take(n.saturating_sub(1)).collect();
        out.push('…');
        out
    } else {
        t
    }
}

pub fn slugify(s: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in s.to_lowercase().chars() {
        let c = match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            c => c,
        };
        if c.is_ascii_alphanumeric() {
            out.push(c);
            dash = false;
        } else if !dash && !out.is_empty() {
            out.push('-');
            dash = true;
        }
    }
    let out = out.trim_end_matches('-').chars().take(60).collect::<String>();
    if out.is_empty() { "item".into() } else { out }
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub fn random_hex(bytes: usize) -> String {
    let mut b = vec![0u8; bytes];
    getrandom::fill(&mut b).ok();
    b.iter().map(|x| format!("{:02x}", x)).collect()
}

pub fn sha256_hex(s: &str) -> String {
    use sha2::{Digest, Sha256};
    let d = Sha256::digest(s.as_bytes());
    d.iter().map(|x| format!("{:02x}", x)).collect()
}

/// Cria um Command sem abrir janela de console.
#[allow(unused_mut)]
pub fn command(exe: impl AsRef<std::ffi::OsStr>) -> std::process::Command {
    let mut c = std::process::Command::new(exe);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c
}

/// Cliente HTTP do app. O ureq 3 usa rustls por padrão e só compilamos native-tls (TLS do sistema):
/// sem escolher o provedor aqui, toda chamada https entra em pânico.
pub fn http(timeout: Option<std::time::Duration>, connect: Option<std::time::Duration>) -> ureq::Agent {
    use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
    // e os certificados do sistema: o padrão do ureq é uma lista própria (webpki), que não compilamos
    ureq::Agent::config_builder()
        .tls_config(TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build())
        .http_status_as_error(false)
        .timeout_global(timeout)
        .timeout_connect(connect)
        .build()
        .into()
}
