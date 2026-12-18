//! Dispara o Claude Code em modo headless (stream-json) e abre terminais no repo.
use crate::store;
use crate::types::*;
use crate::util::*;
use serde_json::Value;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::{Mutex, OnceLock};

static PROCS: OnceLock<Mutex<HashMap<String, u32>>> = OnceLock::new();
fn procs() -> std::sync::MutexGuard<'static, HashMap<String, u32>> {
    PROCS.get_or_init(Default::default).lock().unwrap()
}

pub fn find_claude() -> Option<PathBuf> {
    let h = home();
    #[cfg(windows)]
    let (known, names): (Vec<PathBuf>, &[&str]) = (vec![h.join(".local").join("bin").join("claude.exe"), appdata().join("npm").join("claude.cmd")], &["claude.exe", "claude.cmd"]);
    #[cfg(not(windows))]
    let (known, names): (Vec<PathBuf>, &[&str]) = (
        vec![
            h.join(".local").join("bin").join("claude"),
            h.join(".claude").join("local").join("claude"),
            PathBuf::from("/opt/homebrew/bin/claude"),
            PathBuf::from("/usr/local/bin/claude"),
            h.join(".npm-global").join("bin").join("claude"),
        ],
        &["claude"],
    );
    if let Some(c) = known.into_iter().find(|c| c.exists()) {
        return Some(c);
    }
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path).flat_map(|d| names.iter().map(move |n| d.join(n))).find(|p| p.exists())
}

/// `claude` pronto para receber argumentos; o .cmd do npm passa pelo cmd.exe.
fn claude_cmd(exe: &PathBuf) -> std::process::Command {
    if exe.extension().map(|e| e == "cmd").unwrap_or(false) {
        let mut c = command("cmd.exe");
        c.arg("/d").arg("/s").arg("/c").arg(exe);
        c
    } else {
        command(exe)
    }
}

fn ev(kind: &str, name: impl Into<String>, detail: impl Into<String>) -> AgentEvent {
    AgentEvent { ts: now_iso(), kind: kind.into(), name: name.into(), detail: Some(detail.into()) }
}

/// Roda o agente numa thread; `emit` recebe deltas de texto, eventos e o fim.
#[derive(Default)]
pub struct RunOpts {
    /// continuar esta sessão (`--resume`)
    pub resume: Option<String>,
    /// "default" (só lê), "acceptEdits", "plan"… — None usa o das configurações
    pub mode: Option<String>,
    /// perfil do Claude Code (None = principal)
    pub profile: Option<String>,
}

pub fn run(stream_id: String, prompt: String, cwd: String, opts: RunOpts, emit: impl Fn(StreamChunk) + Send + 'static) {
    std::thread::spawn(move || {
        let chunk = |c: StreamChunk| emit(StreamChunk { stream_id: stream_id.clone(), ..c });
        let Some(exe) = find_claude() else {
            chunk(StreamChunk { error: Some(crate::i18n::tr("Claude Code CLI não encontrado (esperado em ~/.local/bin/claude.exe).")), done: Some(true), ..Default::default() });
            return;
        };
        let (profile, dir) = profile_dir(opts.profile.as_deref());
        if !claude_logged_in(&dir) {
            chunk(StreamChunk { needs_login: Some(profile), done: Some(true), ..Default::default() });
            return;
        }
        let mode = opts.mode.unwrap_or_else(|| store::settings().agent_permission_mode);
        // o prompt vai pela entrada padrão: na linha de comando o cmd.exe reinterpretaria aspas e &,
        // e o Windows corta em 32 mil caracteres
        let mut cmd = claude_cmd(&exe);
        cmd.args(["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", &mode]);
        if let Some(r) = opts.resume.as_deref() {
            cmd.args(["--resume", r]);
        }
        if profile != "principal" {
            cmd.env("CLAUDE_CONFIG_DIR", &dir);
        }
        let child = cmd.current_dir(&cwd).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn();
        let mut child = match child {
            Ok(c) => c,
            Err(e) => {
                chunk(StreamChunk { error: Some(e.to_string()), done: Some(true), ..Default::default() });
                return;
            }
        };
        procs().insert(stream_id.clone(), child.id());
        if let Some(mut si) = child.stdin.take() {
            std::thread::spawn(move || {
                let _ = si.write_all(prompt.as_bytes());
            });
        }
        let mut stderr = child.stderr.take();
        let err_handle = std::thread::spawn(move || {
            let mut s = String::new();
            if let Some(e) = stderr.as_mut() {
                let _ = e.read_to_string(&mut s);
            }
            s
        });
        let mut auth_fail = false;
        if let Some(out) = child.stdout.take() {
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                let line = line.trim();
                if line.is_empty() {
                    continue;
                }
                if line.contains("Failed to authenticate") || line.contains("OAuth session expired") {
                    auth_fail = true;
                }
                let Ok(o) = serde_json::from_str::<Value>(line) else {
                    chunk(StreamChunk { delta: Some(format!("{line}\n")), ..Default::default() });
                    continue;
                };
                match o["type"].as_str().unwrap_or("") {
                    "assistant" => {
                        for p in o["message"]["content"].as_array().into_iter().flatten() {
                            if p["type"] == "text" {
                                chunk(StreamChunk { delta: Some(format!("{}\n", p["text"].as_str().unwrap_or(""))), ..Default::default() });
                            } else if p["type"] == "tool_use" {
                                let n = p["name"].as_str().unwrap_or("tool");
                                let input = &p["input"];
                                let (kind, name) = match n {
                                    "Skill" => ("skill", input["skill"].as_str().unwrap_or("skill").to_string()),
                                    "Agent" | "Task" => ("subagent", input["subagent_type"].as_str().unwrap_or("agent").to_string()),
                                    m if m.starts_with("mcp__") => ("mcp", m.to_string()),
                                    m => ("tool", m.to_string()),
                                };
                                let d = ["command", "file_path", "pattern", "description"].iter().find_map(|k| input[*k].as_str()).unwrap_or("");
                                // caminho de arquivo vai inteiro: o chat abre o arquivo no painel
                                let d = if input["file_path"].is_string() { d.to_string() } else { clip(d, 160) };
                                chunk(StreamChunk { event: Some(ev(kind, name, d)), ..Default::default() });
                            }
                        }
                    }
                    "result" => {
                        let secs = o["duration_ms"].as_f64().unwrap_or(0.0) / 1000.0;
                        let cost = o["total_cost_usd"].as_f64().map(|c| format!(" · US$ {c:.3}")).unwrap_or_default();
                        let kind = if o["is_error"] == true { "error" } else { "text" };
                        chunk(StreamChunk { event: Some(ev(kind, &crate::i18n::tr("resultado"), crate::i18n::trf("{n} turnos · {x}", &[("n", &o["num_turns"].as_u64().unwrap_or(0).to_string()), ("x", &format!("{secs:.0}s{cost}"))]))), ..Default::default() });
                    }
                    "system" if o["subtype"] == "init" => {
                        chunk(StreamChunk { session_id: o["session_id"].as_str().map(String::from), ..Default::default() });
                    }
                    _ => {}
                }
            }
        }
        let status = child.wait();
        let err = err_handle.join().unwrap_or_default();
        procs().remove(&stream_id);
        let error = match status {
            Ok(s) if s.success() => None,
            Ok(_) if auth_fail => {
                chunk(StreamChunk { needs_login: Some(profile.clone()), done: Some(true), ..Default::default() });
                return;
            }
            Ok(s) => Some(if err.trim().is_empty() { crate::i18n::trf("o agente terminou com erro (código {x})", &[("x", &s.code().map(|c| c.to_string()).unwrap_or_else(|| "?".into()))]) } else { err.chars().rev().take(400).collect::<Vec<_>>().into_iter().rev().collect() }),
            Err(e) => Some(e.to_string()),
        };
        chunk(StreamChunk { done: Some(true), error, ..Default::default() });
    });
}

/// Entra numa conta do Claude Code sem terminal: `claude auth login` abre o navegador e espera a
/// volta do OAuth. `done(ok)` é chamado quando o processo termina.
pub fn login(profile: Option<String>, done: impl Fn(bool, String) + Send + 'static) {
    std::thread::spawn(move || {
        let Some(exe) = find_claude() else {
            done(false, crate::i18n::tr("Claude Code CLI não encontrado"));
            return;
        };
        let (name, dir) = profile_dir(profile.as_deref());
        let mut c = claude_cmd(&exe);
        c.args(["auth", "login", "--claudeai"]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        if name != "principal" {
            c.env("CLAUDE_CONFIG_DIR", &dir);
        }
        match c.output() {
            Ok(o) => {
                let ok = claude_logged_in(&dir);
                let msg = String::from_utf8_lossy(if ok { &o.stdout } else { &o.stderr }).trim().chars().take(300).collect::<String>();
                done(ok, msg)
            }
            Err(e) => done(false, e.to_string()),
        }
    });
}

pub fn stop(stream_id: &str) {
    if let Some(pid) = procs().remove(stream_id) {
        #[cfg(windows)]
        let _ = command("taskkill").args(["/pid", &pid.to_string(), "/T", "/F"]).status();
        #[cfg(not(windows))]
        let _ = command("kill").args(["-TERM", &pid.to_string()]).status();
    }
}

/// Worktree nova ao lado do repo (`<repo>.worktrees/<nome>`, branch `ph/<nome>`); devolve a pasta.
/// O nome sai das primeiras palavras do pedido, com um sufixo para não colidir.
pub fn worktree(repo: &str, prompt: &str) -> Result<String, String> {
    let words: Vec<String> = prompt
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .take(4)
        .map(|w| w.to_ascii_lowercase())
        .collect();
    let name = format!("{}-{}", if words.is_empty() { "sessao".into() } else { words.join("-") }, random_hex(2));
    let root = PathBuf::from(repo);
    let dir = root.with_file_name(format!("{}.worktrees", file_name(repo))).join(&name);
    let out = command("git").arg("-C").arg(&root).args(["worktree", "add", "-b", &format!("ph/{name}")]).arg(&dir).output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(path_str(&dir))
}

/// Abre um terminal no repo (Windows Terminal se houver), opcionalmente já com o Claude.
#[cfg(windows)]
pub fn open_terminal(cwd: &str, with_claude: bool, config_dir: Option<&std::path::Path>) -> Result<(), String> {
    let exe = if with_claude { find_claude() } else { None };
    // Perfil extra do Claude Code: abre um console com CLAUDE_CONFIG_DIR definido só nele.
    if let Some(dir) = config_dir {
        use std::os::windows::process::CommandExt;
        let run = exe.as_ref().map(|e| format!("&& \"{}\"", e.display())).unwrap_or_default();
        return std::process::Command::new("cmd.exe")
            .raw_arg(format!("/c start \"Claude Code\" cmd.exe /k \"set CLAUDE_CONFIG_DIR={}{}\"", dir.display(), run))
            .current_dir(cwd)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string());
    }
    let wt = local_appdata().join("Microsoft").join("WindowsApps").join("wt.exe");
    let r = if wt.exists() {
        let mut c = std::process::Command::new(wt);
        c.arg("-d").arg(cwd);
        if let Some(e) = &exe {
            c.arg(e);
        }
        c.spawn()
    } else {
        let mut c = std::process::Command::new("cmd.exe");
        c.args(["/c", "start", "", "cmd.exe", "/k"]);
        if let Some(e) = &exe {
            c.arg(e);
        }
        c.current_dir(cwd).spawn()
    };
    r.map(|_| ()).map_err(|e| e.to_string())
}

/// macOS: abre o Terminal na pasta (com o Claude, se pedido) via AppleScript.
#[cfg(not(windows))]
pub fn open_terminal(cwd: &str, with_claude: bool, config_dir: Option<&std::path::Path>) -> Result<(), String> {
    let q = |s: &str| format!("'{}'", s.replace('\'', "'\\''"));
    let mut line = format!("cd {}", q(cwd));
    if let Some(dir) = config_dir {
        line.push_str(&format!(" && export CLAUDE_CONFIG_DIR={}", q(&dir.to_string_lossy())));
    }
    if with_claude {
        let exe = find_claude().map(|e| e.to_string_lossy().into_owned()).unwrap_or_else(|| "claude".into());
        line.push_str(&format!(" && {}", q(&exe)));
    }
    let script = format!("tell application \"Terminal\"\n activate\n do script \"{}\"\nend tell", line.replace('\\', "\\\\").replace('"', "\\\""));
    std::process::Command::new("osascript").arg("-e").arg(script).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use crate::util::*;

    /// worktree criada pelo + volta a ser agrupada no repo de origem
    #[test]
    fn worktree_maps_to_repo() {
        let base = std::env::temp_dir().join(format!("ph-wt-{}", random_hex(4)));
        let repo = base.join("meu-repo");
        std::fs::create_dir_all(&repo).unwrap();
        let git = |args: &[&str]| assert!(command("git").arg("-C").arg(&repo).args(["-c", "user.name=t", "-c", "user.email=t@t"]).args(args).status().unwrap().success());
        git(&["init", "-q"]);
        git(&["commit", "-q", "--allow-empty", "-m", "x"]);
        let wt = super::worktree(&path_str(&repo), "Ajustar o login!").unwrap();
        assert!(wt.contains("meu-repo.worktrees") && wt.contains("ajustar-o-login-"));
        let root = find_git_root(&wt).unwrap();
        assert_eq!(main_repo(&root).canonicalize().unwrap(), repo.canonicalize().unwrap());
        #[cfg(windows)]
        assert!(!path_str(&main_repo(&root)).contains('/'));
        assert_eq!(main_repo(&repo), repo);
        let _ = std::fs::remove_dir_all(&base);
    }
}
