//! Acesso remoto (celular/tablet/widget): servidor HTTP local com pareamento por código,
//! painel mobile, SSE ao vivo, receptor de hooks do Claude Code e integração com Tailscale.
use crate::sessions;
use crate::store;
use crate::types::*;
use crate::util::*;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use tiny_http::{Header, Request, Response, Server};

const MOBILE_HTML: &str = include_str!("mobile.html");

struct State {
    server: Option<Arc<Server>>,
    pairing: Option<(String, u64)>,
    failed: Vec<u64>,
    clients: Vec<Sender<Vec<u8>>>,
    last_push: String,
    on_change: Option<Arc<dyn Fn() + Send + Sync>>,
    ts_cache: Option<(u64, Value)>,
}

static ST: OnceLock<Mutex<State>> = OnceLock::new();
fn st() -> std::sync::MutexGuard<'static, State> {
    ST.get_or_init(|| Mutex::new(State { server: None, pairing: None, failed: vec![], clients: vec![], last_push: String::new(), on_change: None, ts_cache: None })).lock().unwrap()
}
fn changed() {
    let cb = st().on_change.clone();
    if let Some(c) = cb {
        c();
    }
}

fn devices() -> Vec<RemoteDevice> {
    serde_json::from_value(store::meta("devices")).unwrap_or_default()
}
fn save_devices(d: &[RemoteDevice]) {
    store::set_meta("devices", serde_json::to_value(d).unwrap_or(Value::Null));
}

fn header(k: &str, v: &str) -> Header {
    Header::from_bytes(k.as_bytes(), v.as_bytes()).unwrap()
}

fn json_resp(code: u16, body: Value) -> Response<std::io::Cursor<Vec<u8>>> {
    Response::from_data(body.to_string().into_bytes())
        .with_status_code(code)
        .with_header(header("Content-Type", "application/json; charset=utf-8"))
        .with_header(header("Cache-Control", "no-store"))
        .with_header(header("X-Content-Type-Options", "nosniff"))
}

fn compact(s: &AgentSession) -> Value {
    let mut skills: Vec<(&String, &u32)> = s.skills.iter().collect();
    skills.sort_by(|a, b| b.1.cmp(a.1));
    json!({
        "id": s.id, "title": s.title, "agent": s.agent, "repo": s.repo_name, "branch": s.branch,
        "task": s.task.as_ref().map(|t| t.label.clone()), "status": s.status, "attention": s.attention,
        "lastAction": s.last_action, "lastPrompt": s.last_prompt, "lastActivity": s.last_activity, "model": s.model,
        "skills": skills.iter().take(4).map(|(k, _)| k.to_string()).collect::<Vec<_>>(), "toolCalls": s.tool_calls, "turns": s.turns
    })
}

pub fn status_payload() -> Value {
    let snap = sessions::snapshot();
    let day_ago = iso(now_ms().saturating_sub(86_400_000));
    let today: String = now_iso().chars().take(10).collect();
    let recent: Vec<&AgentSession> = snap.sessions.iter().filter(|s| s.last_activity >= day_ago).collect();
    let mut repos: Vec<&str> = recent.iter().filter_map(|s| s.repo_name.as_deref()).collect();
    repos.sort();
    repos.dedup();
    json!({
        "updatedAt": snap.generated_at,
        "counts": {
            "live": recent.iter().filter(|s| s.status == "live").count(),
            "idle": recent.iter().filter(|s| s.status == "idle").count(),
            "asking": recent.iter().filter(|s| s.attention.as_deref() == Some("asking")).count(),
            "finished": recent.iter().filter(|s| s.attention.as_deref() == Some("finished")).count(),
            "today": snap.sessions.iter().filter(|s| s.last_activity.starts_with(&today)).count(),
            "repos": repos.len()
        },
        "agents": recent.iter().take(40).map(|s| compact(s)).collect::<Vec<_>>()
    })
}

fn token_of(req: &Request) -> Option<String> {
    let url = req.url().to_string();
    for h in req.headers() {
        let k = h.field.as_str().as_str().to_ascii_lowercase();
        let v = h.value.as_str();
        if k == "authorization" {
            if let Some(t) = v.strip_prefix("Bearer ") {
                return Some(t.trim().to_string());
            }
        }
        if k == "cookie" {
            for part in v.split(';') {
                if let Some(t) = part.trim().strip_prefix("ph_token=") {
                    return Some(t.to_string());
                }
            }
        }
    }
    url.split_once('?').and_then(|(_, q)| q.split('&').find_map(|kv| kv.strip_prefix("token=").map(String::from)))
}

fn auth(req: &Request) -> Option<RemoteDevice> {
    let tok = token_of(req)?;
    let hash = sha256_hex(&tok);
    let mut list = devices();
    let now = now_ms();
    let i = list.iter().position(|d| d.token_hash.len() == hash.len() && d.token_hash.bytes().zip(hash.bytes()).fold(0u8, |acc, (a, b)| acc | (a ^ b)) == 0)?;
    if parse_iso_ms(&list[i].expires).unwrap_or(0) < now {
        return None;
    }
    if now.saturating_sub(parse_iso_ms(&list[i].last_seen).unwrap_or(0)) > 60_000 {
        list[i].last_seen = iso(now);
        if !list[i].read_only {
            list[i].expires = iso(now + 30 * 86_400_000); // uso estende 30 dias
        }
        let d = list[i].clone();
        save_devices(&list);
        return Some(d);
    }
    Some(list[i].clone())
}

fn is_loopback(req: &Request) -> bool {
    req.remote_addr().map(|a| a.ip().is_loopback()).unwrap_or(false)
}

fn body(req: &mut Request, max: usize) -> String {
    let mut s = String::new();
    let _ = req.as_reader().take(max as u64).read_to_string(&mut s);
    s
}

fn handle(mut req: Request) {
    let url = req.url().to_string();
    let path = url.split('?').next().unwrap_or("/").to_string();
    let method = req.method().as_str().to_string();

    if path.starts_with("/hook/") && method == "POST" {
        if !is_loopback(&req) {
            let _ = req.respond(json_resp(403, json!({ "error": "forbidden" })));
            return;
        }
        let ev = path.trim_start_matches("/hook/").to_string();
        let payload: Value = serde_json::from_str(&body(&mut req, 256_000)).unwrap_or(Value::Null);
        let sid = payload["session_id"].as_str().unwrap_or("");
        match ev.as_str() {
            "Notification" => sessions::set_attention(sid, Some("asking")),
            "Stop" => sessions::set_attention(sid, Some("finished")),
            _ => sessions::set_attention(sid, None),
        }
        let _ = req.respond(Response::empty(204));
        return;
    }
    if path == "/" || path == "/index.html" {
        let r = Response::from_data(MOBILE_HTML.as_bytes().to_vec())
            .with_header(header("Content-Type", "text/html; charset=utf-8"))
            .with_header(header("Cache-Control", "no-store"))
            .with_header(header("Referrer-Policy", "no-referrer"))
            .with_header(header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'"));
        let _ = req.respond(r);
        return;
    }
    if path == "/manifest.webmanifest" {
        let m = json!({ "name": "Pilothouse", "short_name": "Pilothouse", "display": "standalone", "background_color": "#f6f6f3", "theme_color": "#f6f6f3", "start_url": "/" });
        let _ = req.respond(Response::from_data(m.to_string().into_bytes()).with_header(header("Content-Type", "application/manifest+json")));
        return;
    }
    if path == "/api/pair" && method == "POST" {
        let now = now_ms();
        let mut s = st();
        s.failed.retain(|t| now - t < 5 * 60_000);
        if s.failed.len() >= 10 {
            drop(s);
            let _ = req.respond(json_resp(429, json!({ "error": "muitas tentativas; gere um novo código no app" })));
            return;
        }
        drop(s);
        let b: Value = serde_json::from_str(&body(&mut req, 4000)).unwrap_or(Value::Null);
        let code: String = b["code"].as_str().unwrap_or("").to_uppercase().chars().filter(|c| c.is_ascii_alphanumeric()).collect();
        let mut s = st();
        let ok = matches!(&s.pairing, Some((c, exp)) if *exp > now && *c == code);
        if !ok {
            s.failed.push(now);
            drop(s);
            let _ = req.respond(json_resp(401, json!({ "error": "código inválido ou expirado" })));
            return;
        }
        s.pairing = None;
        drop(s);
        let token = random_hex(32);
        let ua = req.headers().iter().find(|h| h.field.equiv("User-Agent")).map(|h| h.value.as_str().to_string()).unwrap_or_default();
        let name = b["name"].as_str().filter(|n| !n.is_empty()).map(|n| n.chars().take(40).collect()).unwrap_or_else(|| {
            if ua.contains("iPhone") { "iPhone" } else if ua.contains("iPad") { "iPad" } else if ua.contains("Android") { "Android" } else { "Navegador" }.to_string()
        });
        let d = RemoteDevice { id: random_hex(4), name: name.clone(), created_at: now_iso(), last_seen: now_iso(), expires: iso(now + 30 * 86_400_000), read_only: false, token_hash: sha256_hex(&token) };
        let mut list = devices();
        list.push(d);
        save_devices(&list);
        changed();
        let r = json_resp(200, json!({ "token": token, "device": name })).with_header(header("Set-Cookie", &format!("ph_token={token}; Path=/; Max-Age={}; HttpOnly; SameSite=Strict", 30 * 86400)));
        let _ = req.respond(r);
        return;
    }
    if !path.starts_with("/api/") {
        let _ = req.respond(json_resp(404, json!({ "error": "not found" })));
        return;
    }
    let Some(dev) = auth(&req) else {
        let _ = req.respond(json_resp(401, json!({ "error": "não pareado" })));
        return;
    };
    let q = |k: &str| url.split_once('?').and_then(|(_, q)| q.split('&').find_map(|kv| kv.strip_prefix(&format!("{k}=")).map(String::from)));
    match path.as_str() {
        "/api/status" => {
            let _ = req.respond(json_resp(200, status_payload()));
        }
        "/api/session" => {
            let id = q("id").unwrap_or_default();
            let snap = sessions::snapshot();
            match snap.sessions.iter().find(|s| s.id == id) {
                Some(s) => {
                    let mut v = compact(s);
                    let n = s.events.len();
                    v["events"] = serde_json::to_value(&s.events[n.saturating_sub(80)..]).unwrap_or(Value::Null);
                    v["rules"] = json!(s.rules.iter().map(|r| r.path.clone()).collect::<Vec<_>>());
                    v["tools"] = json!(s.tools);
                    v["mcp"] = json!(s.mcp);
                    let _ = req.respond(json_resp(200, v));
                }
                None => {
                    let _ = req.respond(json_resp(404, json!({ "error": "sessão não encontrada" })));
                }
            }
        }
        "/api/repos" => {
            let v: Vec<Value> = sessions::snapshot().repos.iter().map(|r| json!({ "name": r.name, "path": r.path, "branch": r.branch, "task": r.task.as_ref().map(|t| t.label.clone()), "live": r.live_sessions })).collect();
            let _ = req.respond(json_resp(200, Value::Array(v)));
        }
        "/api/stream" => {
            // SSE escrito direto no socket: o encoder chunked do tiny_http segura 8 KB antes de enviar.
            let (tx, rx) = channel::<Vec<u8>>();
            let _ = tx.send(format!("retry: 3000
data: {}

", status_payload()).into_bytes());
            st().clients.push(tx);
            let mut w = req.into_writer();
            let head = "HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-store
X-Accel-Buffering: no
Connection: close

";
            if w.write_all(head.as_bytes()).and_then(|_| w.flush()).is_err() {
                return;
            }
            while let Ok(msg) = rx.recv() {
                if w.write_all(&msg).and_then(|_| w.flush()).is_err() {
                    break;
                }
            }
        }
        "/api/agent" if method == "POST" => {
            if dev.read_only {
                let _ = req.respond(json_resp(403, json!({ "error": "token somente leitura" })));
                return;
            }
            let b: Value = serde_json::from_str(&body(&mut req, 20_000)).unwrap_or(Value::Null);
            let prompt = b["prompt"].as_str().unwrap_or("").trim().to_string();
            let repo = sessions::snapshot().repos.into_iter().find(|r| Some(r.path.as_str()) == b["repo"].as_str());
            match (repo, prompt.is_empty()) {
                (Some(r), false) => {
                    crate::agent::run(format!("remote:{}", now_ms()), prompt, r.path, Default::default(), |_| {});
                    let _ = req.respond(json_resp(200, json!({ "ok": true })));
                }
                _ => {
                    let _ = req.respond(json_resp(400, json!({ "error": "repo e prompt obrigatórios" })));
                }
            }
        }
        _ => {
            let _ = req.respond(json_resp(404, json!({ "error": "not found" })));
        }
    }
}

pub fn set_on_change(f: impl Fn() + Send + Sync + 'static) {
    st().on_change = Some(Arc::new(f));
}

pub fn start() {
    stop();
    let s = store::settings();
    if !s.remote_enabled {
        return;
    }
    let host = if s.remote_bind == "lan" { "0.0.0.0" } else { "127.0.0.1" };
    let Ok(server) = Server::http(format!("{host}:{}", s.remote_port)) else {
        changed();
        return;
    };
    let server = Arc::new(server);
    st().server = Some(server.clone());
    std::thread::spawn(move || {
        for req in server.incoming_requests() {
            std::thread::spawn(move || handle(req));
        }
    });
    changed();
}

pub fn stop() {
    let srv = st().server.take();
    if let Some(s) = srv {
        s.unblock();
    }
    st().clients.clear();
}

/// Chamado quando o snapshot muda: empurra o status para os clientes SSE.
pub fn broadcast() {
    let mut s = st();
    if s.clients.is_empty() {
        return;
    }
    let p = status_payload().to_string();
    if p == s.last_push {
        return;
    }
    s.last_push = p.clone();
    let msg = format!("data: {p}\n\n").into_bytes();
    s.clients.retain(|c| c.send(msg.clone()).is_ok());
}

pub fn start_pinger() {
    std::thread::spawn(|| loop {
        std::thread::sleep(std::time::Duration::from_secs(25));
        st().clients.retain(|c| c.send(b": ping\n\n".to_vec()).is_ok());
    });
}

// ---------------- Tailscale ----------------

fn tailscale_exe() -> Option<PathBuf> {
    #[cfg(windows)]
    let cands = vec![PathBuf::from(std::env::var("ProgramFiles").unwrap_or_else(|_| "C:\\Program Files".into())).join("Tailscale").join("tailscale.exe")];
    #[cfg(not(windows))]
    let cands = vec![
        PathBuf::from("/Applications/Tailscale.app/Contents/MacOS/Tailscale"),
        PathBuf::from("/opt/homebrew/bin/tailscale"),
        PathBuf::from("/usr/local/bin/tailscale"),
    ];
    cands.into_iter().find(|p| p.exists())
}

fn run_out(exe: &PathBuf, args: &[&str]) -> String {
    command(exe).args(args).output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default()
}

fn tailscale() -> Value {
    if let Some((at, v)) = &st().ts_cache {
        if now_ms() - at < 30_000 {
            return v.clone();
        }
    }
    let v = match tailscale_exe() {
        None => json!({ "installed": false, "dnsName": null, "serving": false }),
        Some(exe) => {
            let dns = serde_json::from_str::<Value>(&run_out(&exe, &["status", "--json"])).ok().and_then(|j| j["Self"]["DNSName"].as_str().map(|s| s.trim_end_matches('.').to_string())).filter(|s| !s.is_empty());
            let serving = run_out(&exe, &["serve", "status"]).contains(&store::settings().remote_port.to_string());
            json!({ "installed": true, "dnsName": dns, "serving": serving })
        }
    };
    st().ts_cache = Some((now_ms(), v.clone()));
    v
}

pub fn tailscale_serve(on: bool) -> Result<String, String> {
    let exe = tailscale_exe().ok_or_else(|| crate::i18n::tr("Tailscale não está instalado."))?;
    let port = store::settings().remote_port.to_string();
    let args: Vec<&str> = if on { vec!["serve", "--bg", &port] } else { vec!["serve", "--https=443", "off"] };
    let o = command(&exe).args(&args).output().map_err(|e| e.to_string())?;
    st().ts_cache = None;
    if o.status.success() { Ok(String::from_utf8_lossy(&o.stdout).into_owned()) } else { Err(String::from_utf8_lossy(&o.stderr).into_owned()) }
}

// ---------------- hooks do Claude Code ----------------

const HOOK_EVENTS: &[&str] = &["Notification", "Stop", "UserPromptSubmit"];

fn hook_cmd(ev: &str) -> String {
    format!("curl -s -m 2 -o NUL -X POST --data-binary @- http://127.0.0.1:{}/hook/{ev}", store::settings().remote_port)
}
fn is_ours(cmd: &str) -> bool {
    cmd.contains("127.0.0.1:") && cmd.contains("/hook/")
}

pub fn hooks_installed() -> bool {
    let s = read_json(&claude_dir().join("settings.json")).unwrap_or(Value::Null);
    HOOK_EVENTS.iter().all(|ev| s["hooks"][ev].as_array().into_iter().flatten().any(|m| m["hooks"].as_array().into_iter().flatten().any(|h| is_ours(h["command"].as_str().unwrap_or("")))))
}

pub fn set_hooks(install: bool) -> Result<bool, String> {
    let file = claude_dir().join("settings.json");
    let raw = std::fs::read_to_string(&file).unwrap_or_else(|_| "{}".into());
    let mut s: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}')).map_err(|e| crate::i18n::trf("settings.json inválido: {x}", &[("x", &e.to_string())]))?;
    let bak = claude_dir().join("settings.json.pilothouse.bak");
    if !bak.exists() {
        let _ = std::fs::write(&bak, &raw);
    }
    if !s["hooks"].is_object() {
        s["hooks"] = json!({});
    }
    for ev in HOOK_EVENTS {
        let mut arr: Vec<Value> = s["hooks"][ev]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .map(|mut m| {
                let hs: Vec<Value> = m["hooks"].as_array().cloned().unwrap_or_default().into_iter().filter(|h| !is_ours(h["command"].as_str().unwrap_or(""))).collect();
                m["hooks"] = Value::Array(hs);
                m
            })
            .filter(|m| m["hooks"].as_array().map(|a| !a.is_empty()).unwrap_or(false))
            .collect();
        if install {
            arr.push(json!({ "hooks": [{ "type": "command", "command": hook_cmd(ev), "timeout": 5 }] }));
        }
        let obj = s["hooks"].as_object_mut().unwrap();
        if arr.is_empty() {
            obj.remove(*ev);
        } else {
            obj.insert(ev.to_string(), Value::Array(arr));
        }
    }
    if s["hooks"].as_object().map(|o| o.is_empty()).unwrap_or(false) {
        s.as_object_mut().unwrap().remove("hooks");
    }
    std::fs::write(&file, serde_json::to_string_pretty(&s).unwrap()).map_err(|e| e.to_string())?;
    Ok(hooks_installed())
}

// ---------------- status para a UI ----------------

fn lan_ips() -> Vec<String> {
    // descobre o IP de saída sem enviar nada (UDP connect não transmite)
    let mut out = vec![];
    if let Ok(sock) = std::net::UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("10.255.255.255:1").is_ok() {
            if let Ok(a) = sock.local_addr() {
                out.push(a.ip().to_string());
            }
        }
    }
    out
}

pub fn status() -> Value {
    let s = store::settings();
    let mut urls = vec![format!("http://localhost:{}", s.remote_port)];
    if s.remote_bind == "lan" {
        for ip in lan_ips() {
            urls.push(format!("http://{ip}:{}", s.remote_port));
        }
    }
    let ts = tailscale();
    if let (Some(d), true) = (ts["dnsName"].as_str(), ts["serving"].as_bool().unwrap_or(false)) {
        urls.insert(0, format!("https://{d}"));
    }
    let base = urls[0].clone();
    let st_ = st();
    let pairing = st_.pairing.as_ref().filter(|(_, exp)| *exp > now_ms()).map(|(c, exp)| json!({ "code": format!("{}-{}", &c[..5], &c[5..]), "expires": iso(*exp), "link": format!("{base}/#{c}") }));
    let running = st_.server.is_some();
    drop(st_);
    let devs: Vec<RemoteDevice> = devices().into_iter().map(|d| RemoteDevice { token_hash: String::new(), ..d }).collect();
    json!({
        "running": running, "port": s.remote_port, "bind": s.remote_bind, "urls": urls, "tailscale": ts,
        "devices": devs, "pairing": pairing, "hooksInstalled": hooks_installed(), "widgetToken": store::secret("widgetToken")
    })
}

pub fn start_pairing() -> Value {
    const ALPHA: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut b = [0u8; 10];
    getrandom::fill(&mut b).ok();
    let code: String = b.iter().map(|x| ALPHA[*x as usize % ALPHA.len()] as char).collect();
    st().pairing = Some((code, now_ms() + 5 * 60_000));
    status()
}

pub fn revoke(id: &str) -> Value {
    save_devices(&devices().into_iter().filter(|d| d.id != id).collect::<Vec<_>>());
    st().clients.clear();
    status()
}

pub fn create_widget_token() -> Value {
    let mut list: Vec<RemoteDevice> = devices().into_iter().filter(|d| d.id != "widget").collect();
    let token = random_hex(24);
    list.push(RemoteDevice { id: "widget".into(), name: "Widget".into(), created_at: now_iso(), last_seen: now_iso(), expires: iso(now_ms() + 365 * 86_400_000), read_only: true, token_hash: sha256_hex(&token) });
    save_devices(&list);
    store::set_secret("widgetToken", Some(token));
    status()
}
