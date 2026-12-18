//! Pilothouse — backend Tauri. Um único comando `call(cmd, args)` despacha para os módulos,
//! sempre fora da thread principal (spawn_blocking), para a UI nunca travar.
mod accounts;
mod ado;
mod linkprev;
mod agent;
mod catalog;
mod chat;
mod hud;
mod i18n;
mod llm;
mod memory;
mod remote;
mod routines;
mod sessions;
mod store;
mod studio;
mod sysrule;
mod taskdetect;
mod transcripts;
mod types;
mod update;
mod util;

use serde_json::{json, Value};
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, Manager};
use types::*;

static APP: OnceLock<AppHandle> = OnceLock::new();

/// Eventos vão só para a janela principal (o HUD recebe apenas "activation" e "theme").
fn emit<S: serde::Serialize + Clone>(ev: &str, payload: S) {
    if let Some(a) = APP.get() {
        if ev == "theme" {
            let _ = a.emit(ev, payload);
        } else {
            let _ = a.emit_to("main", ev, payload);
        }
    }
}

fn arg<T: serde::de::DeserializeOwned>(a: &Value, k: &str) -> Result<T, String> {
    serde_json::from_value(a[k].clone()).map_err(|e| format!("argumento '{k}': {e}"))
}
fn s(a: &Value, k: &str) -> String {
    a[k].as_str().unwrap_or("").to_string()
}
fn ok<T: serde::Serialize>(v: T) -> Result<Value, String> {
    serde_json::to_value(v).map_err(|e| e.to_string())
}

fn in_home(p: &str) -> bool {
    p.to_lowercase().starts_with(&util::path_str(&util::home()).to_lowercase())
}

fn dispatch(cmd: &str, a: Value) -> Result<Value, String> {
    match cmd {
        "snapshot:get" => ok(sessions::snapshot()),
        "snapshot:refresh" => ok(sessions::force_refresh()),
        "repos:rescan" => {
            sessions::rescan_roots();
            ok(sessions::force_refresh())
        }
        "catalog:get" => ok(catalog::build()),

        "memory:list" => ok(memory::list()),
        "memory:save" => ok(memory::save(arg(&a, "item")?)?),
        "memory:delete" => ok(memory::delete(&s(&a, "id"), a["path"].as_str().map(String::from))?),
        "memory:exportToClaude" => ok(memory::export_to_claude(&s(&a, "id"), &s(&a, "dir"))?),
        "memory:projects" => ok(memory::project_dirs()),

        "accounts:get" => ok(accounts::detect()),
        "keys:status" => ok(store::key_status()),
        "keys:set" => {
            store::set_secret(&s(&a, "id"), a["value"].as_str().map(String::from));
            ok(store::key_status())
        }

        "settings:get" => {
            // regra pronta aparece no idioma atual
            let mut st = store::settings();
            if sysrule::is_stock(&st.system_rule) {
                st.system_rule = sysrule::default_for(&st).to_string();
            }
            ok(st)
        }
        "settings:set" => {
            let before = store::settings();
            let mut after = store::patch_settings(a["patch"].clone());
            // a regra pronta acompanha o idioma (uma personalizada não é tocada)
            if before.language != after.language && sysrule::is_stock(&after.system_rule) {
                let rule = sysrule::default_for(&after).to_string();
                after = store::patch_settings(json!({ "systemRule": rule }));
            }
            if before.remote_port != after.remote_port || before.remote_bind != after.remote_bind || before.remote_enabled != after.remote_enabled {
                remote::start();
            }
            if a["patch"].get("scanRoots").is_some() {
                sessions::rescan_roots();
            }
            if before.hud_enabled != after.hud_enabled || before.hud_corner != after.hud_corner {
                if let Some(app) = APP.get() {
                    let app = app.clone();
                    let _ = app.clone().run_on_main_thread(move || hud::sync(&app));
                }
            }
            if before.system_rule != after.system_rule || before.system_rule_enabled != after.system_rule_enabled {
                sysrule::apply(&after);
            }
            if before.theme != after.theme {
                emit("theme", after.theme.clone());
            }
            ok(after)
        }

        "tasks:list" => ok(store::tasks()),
        "tasks:save" => {
            let t: InternalTask = arg(&a, "task")?;
            let mut list = store::tasks();
            let now = util::now_iso();
            let out = if let Some(cur) = list.iter_mut().find(|x| !t.id.is_empty() && x.id == t.id) {
                *cur = InternalTask { updated_at: now, created_at: cur.created_at.clone(), ..t };
                cur.clone()
            } else {
                let n = InternalTask { id: util::new_id(), title: if t.title.is_empty() { "Nova tarefa".into() } else { t.title }, status: if t.status.is_empty() { "todo".into() } else { t.status }, created_at: now.clone(), updated_at: now, ..t };
                list.insert(0, n.clone());
                n
            };
            store::set_tasks(list);
            ok(out)
        }
        "tasks:delete" => {
            let id = s(&a, "id");
            store::set_tasks(store::tasks().into_iter().filter(|t| t.id != id).collect());
            ok(true)
        }

        "ado:detect" => {
            let st = store::settings();
            if !st.ado.org.is_empty() {
                return ok(st.ado);
            }
            match accounts::detect_ado_org() {
                Some(org) => {
                    let mut ado = st.ado.clone();
                    ado.org = org;
                    ado.detected_from = Some("MCP azure-devops do Claude Code".into());
                    ok(store::patch_settings(json!({ "ado": ado })).ado)
                }
                None => ok(st.ado),
            }
        }
        "ado:test" => ado::profile(),
        "ado:projects" => ok(ado::projects()?),
        "ado:items" => ok(ado::my_items(a["scope"].as_str().unwrap_or("mine"))?),
        "ado:update" => ok(ado::update(a["id"].as_u64().unwrap_or(0), a["patch"].clone())?),
        "ado:create" => ok(ado::create(a["input"].clone())?),
        "ado:comment" => ado::comment(a["id"].as_u64().unwrap_or(0), &s(&a, "text")),

        "transcripts:list" => ok(store::transcripts().into_iter().take(1500).collect::<Vec<_>>()),
        "transcripts:importWispr" => ok(json!({ "imported": transcripts::import_wispr()? })),
        "transcripts:importFolder" => ok(json!({ "imported": transcripts::import_folder()? })),
        "transcripts:toMemory" => ok(transcripts::to_memory(&s(&a, "id"))?),

        "llm:chat" => {
            let id = s(&a, "streamId");
            let provider = s(&a, "provider");
            let messages: Vec<ChatMessage> = arg(&a, "messages")?;
            let system = s(&a, "system");
            std::thread::spawn(move || {
                let r = llm::chat(&id, &provider, &messages, &system, &|d| emit("stream", StreamChunk { stream_id: id.clone(), delta: Some(d.to_string()), ..Default::default() }));
                emit("stream", StreamChunk { stream_id: id.clone(), done: Some(true), error: r.err(), ..Default::default() });
            });
            ok(true)
        }
        "llm:abort" => {
            llm::abort(&s(&a, "streamId"));
            ok(true)
        }
        "voice:transcribe" => {
            use base64::Engine;
            let audio = base64::engine::general_purpose::STANDARD.decode(s(&a, "audio")).map_err(|e| e.to_string())?;
            let text = llm::transcribe(&audio, &s(&a, "mime"), a["lang"].as_str())?;
            if !text.is_empty() {
                transcripts::add_composer(&text);
            }
            ok(text)
        }
        "agent:available" => ok(agent::find_claude().is_some()),
        "agent:run" => {
            let opt = |k: &str| a[k].as_str().filter(|v| !v.is_empty()).map(String::from);
            let opts = agent::RunOpts { resume: opt("resume"), mode: opt("mode"), profile: opt("profile") };
            agent::run(s(&a, "streamId"), s(&a, "prompt"), s(&a, "cwd"), opts, |c| emit("stream", c));
            ok(true)
        }
        "claude:login" => {
            agent::login(a["profile"].as_str().map(String::from), |ok, msg| emit("login", json!({ "ok": ok, "message": msg })));
            ok(true)
        }
        "session:messages" => ok(chat::messages(&s(&a, "file"))),
        "agent:stop" => {
            agent::stop(&s(&a, "streamId"));
            ok(true)
        }
        "agent:terminal" => {
            let dir = a["profile"].as_str().and_then(|p| util::claude_profiles().into_iter().find(|(n, _)| n == p && n != "principal")).map(|(_, d)| d);
            ok(agent::open_terminal(&s(&a, "cwd"), a["withClaude"].as_bool().unwrap_or(false), dir.as_deref())?)
        }
        "sysrule:status" => ok(sysrule::apply(&store::settings()).into_iter().map(|(who, path, on)| json!({ "agent": who, "path": path, "active": on })).collect::<Vec<_>>()),
        "sysrule:default" => ok(sysrule::DEFAULT),
        "accounts:addClaude" => {
            // novo perfil do Claude Code: ~/.claude-<nome>; o login abre no navegador (claude auth login)
            let name = util::slugify(&s(&a, "name"));
            if name.is_empty() {
                return Err(crate::i18n::tr("dê um nome à conta (ex.: trabalho)"));
            }
            let dir = util::home().join(format!(".claude-{name}"));
            std::fs::create_dir_all(dir.join("projects")).map_err(|e| e.to_string())?;
            sysrule::apply(&store::settings());
            agent::login(Some(name.clone()), |ok, msg| emit("login", json!({ "ok": ok, "message": msg })));
            ok(util::path_str(&dir))
        }

        "studio:saveSkill" => ok(studio::save_skill(&s(&a, "name"), &s(&a, "description"), &s(&a, "body"), &s(&a, "scope"), a["path"].as_str().map(String::from))?),
        "studio:readSkill" => studio::read_skill(&s(&a, "path")),
        "studio:deleteSkill" => ok(studio::delete_skill(&s(&a, "path"))?),
        "studio:rules" => ok(store::rules()),
        "studio:saveRule" => {
            let r = studio::upsert_rule(arg(&a, "rule")?);
            studio::sync_rules()?;
            ok(r)
        }
        "studio:deleteRule" => studio::delete_rule(&s(&a, "id")),
        "studio:syncRules" => studio::sync_rules(),
        "studio:createRuleFile" => ok(studio::create_rule_file(&s(&a, "target"), &s(&a, "name"), &s(&a, "body"))?),
        "studio:ensureClaudeMd" => ok(studio::ensure_claude_md(&s(&a, "target"))?),
        "routines:list" => ok(store::routines()),
        "routines:save" => ok(routines::upsert(arg(&a, "routine")?)),
        "routines:delete" => {
            routines::delete(&s(&a, "id"));
            ok(true)
        }
        "routines:run" => ok(routines::run_now(&s(&a, "id"))),

        "remote:status" => ok(remote::status()),
        "remote:pair" => ok(remote::start_pairing()),
        "remote:revoke" => ok(remote::revoke(&s(&a, "id"))),
        "remote:widgetToken" => ok(remote::create_widget_token()),
        "remote:hooks" => ok(remote::set_hooks(a["install"].as_bool().unwrap_or(true))?),
        "remote:tailscale" => ok(remote::tailscale_serve(a["on"].as_bool().unwrap_or(true))?),

        "link:preview" => linkprev::preview(&s(&a, "url")),
        "path:kind" => {
            // caminho citado no chat: arquivo abre no painel, pasta abre no explorador
            let raw = s(&a, "path");
            let p = match raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
                Some(rest) => crate::util::home().join(rest),
                None => std::path::PathBuf::from(&raw),
            };
            let kind = match std::fs::metadata(&p) {
                Ok(m) if m.is_dir() => "dir",
                Ok(_) => "file",
                Err(_) => "missing",
            };
            ok(json!({ "kind": kind, "path": p.to_string_lossy() }))
        }
        "file:preview" => {
            // painel de arquivos do chat: texto (até 1,5 MB) ou aviso de binário
            let p = std::path::PathBuf::from(s(&a, "path"));
            let meta = std::fs::metadata(&p).map_err(|_| crate::i18n::tr("arquivo não encontrado (pode ter sido movido ou apagado)"))?;
            if !meta.is_file() {
                return Err(crate::i18n::tr("não é um arquivo"));
            }
            let max = 1_500_000usize;
            let mut buf = vec![];
            use std::io::Read;
            std::fs::File::open(&p).and_then(|f| f.take(max as u64).read_to_end(&mut buf)).map_err(|e| e.to_string())?;
            let binary = buf.iter().take(8000).any(|b| *b == 0);
            ok(json!({ "size": meta.len(), "binary": binary, "truncated": meta.len() as usize > max, "text": if binary { Value::Null } else { Value::String(String::from_utf8_lossy(&buf).into_owned()) } }))
        }
        "file:read" => {
            let p = s(&a, "path");
            let lower = p.to_lowercase();
            if !(lower.ends_with(".md") || lower.ends_with(".json") || lower.ends_with(".toml") || lower.ends_with(".txt")) {
                return Err(crate::i18n::tr("tipo não suportado"));
            }
            util::read_text(std::path::Path::new(&p), 2_000_000).map(Value::String).ok_or(crate::i18n::tr("não foi possível ler"))
        }
        "file:write" => {
            let p = s(&a, "path");
            if !p.to_lowercase().ends_with(".md") {
                return Err(crate::i18n::tr("só arquivos .md podem ser editados"));
            }
            std::fs::write(&p, s(&a, "content")).map_err(|e| e.to_string())?;
            ok(true)
        }
        "shell:openPath" => {
            let p = s(&a, "path");
            if !in_home(&p) && !std::path::Path::new(&p).exists() {
                return Err(crate::i18n::tr("caminho inválido"));
            }
            tauri_plugin_opener::open_path(&p, None::<&str>).map_err(|e| e.to_string())?;
            ok(true)
        }
        "shell:showItem" => {
            tauri_plugin_opener::reveal_item_in_dir(s(&a, "path")).map_err(|e| e.to_string())?;
            ok(true)
        }
        "shell:openExternal" => {
            let u = s(&a, "url");
            if !(u.starts_with("https://") || u.starts_with("http://")) {
                return Err(crate::i18n::tr("url inválida"));
            }
            tauri_plugin_opener::open_url(&u, None::<&str>).map_err(|e| e.to_string())?;
            ok(true)
        }
        "dialog:pickFolder" => {
            use tauri_plugin_dialog::DialogExt;
            let app = APP.get().ok_or_else(|| crate::i18n::tr("app indisponível"))?;
            let r = app.dialog().file().blocking_pick_folder();
            ok(r.map(|p| p.to_string()))
        }
        "update:check" => update::check(),
        "update:install" => {
            // um aviso por ponto percentual, não um por pedaço baixado
            let last = std::sync::atomic::AtomicU64::new(u64::MAX);
            update::install(move |got, total| {
                let pct = total.filter(|t| *t > 0).map(|t| got * 100 / t).unwrap_or(0);
                if last.swap(pct, std::sync::atomic::Ordering::Relaxed) != pct {
                    emit("update:progress", json!({ "got": got, "total": total, "pct": pct }));
                }
            })
        }
        "app:info" => ok(json!({ "version": env!("CARGO_PKG_VERSION"), "dataDir": util::path_str(&store::dir()) })),
        other => Err(format!("comando desconhecido: {other}")),
    }
}

#[tauri::command]
async fn call(cmd: String, args: Option<Value>) -> Result<Value, String> {
    let a = args.unwrap_or(Value::Null);
    tauri::async_runtime::spawn_blocking(move || dispatch(&cmd, a)).await.map_err(|e| e.to_string())?
}

fn focus_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn run() {
    util::fix_path_env();
    util::scrub_host_env();
    use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
    // atalho global: Ctrl+Shift+Espaço no Windows, ⌘⇧Espaço no macOS
    let modkey = if cfg!(target_os = "macos") { Modifiers::SUPER } else { Modifiers::CONTROL };
    let hotkey = Shortcut::new(Some(modkey | Modifiers::SHIFT), Code::Space);
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| focus_main(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, sc, ev| {
                    if sc == &hotkey && ev.state() == ShortcutState::Pressed {
                        focus_main(app);
                        let _ = app.emit("composer:focus", ());
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![call])
        .setup(move |app| {
            let handle = app.handle().clone();
            let _ = APP.set(handle.clone());
            store::init(app.path().app_data_dir().unwrap_or_else(|_| util::appdata().join("dev.pilothouse.app")));
            let _ = app.global_shortcut().register(hotkey);

            // restaura tamanho/posição
            if let Some(w) = app.get_webview_window("main") {
                if let Some(b) = store::meta("bounds").as_object() {
                    let g = |k: &str| b.get(k).and_then(|v| v.as_f64());
                    if let (Some(wd), Some(h)) = (g("width"), g("height")) {
                        let _ = w.set_size(tauri::PhysicalSize::new(wd as u32, h as u32));
                    }
                    if let (Some(x), Some(y)) = (g("x"), g("y")) {
                        let _ = w.set_position(tauri::PhysicalPosition::new(x as i32, y as i32));
                    }
                }
                if store::meta("maximized").as_bool() == Some(true) {
                    let _ = w.maximize();
                }
                let w2 = w.clone();
                w.on_window_event(move |e| {
                    if let tauri::WindowEvent::Focused(f) = e {
                        hud::set_main_focused(*f);
                    }
                    if let tauri::WindowEvent::CloseRequested { .. } = e {
                        let max = w2.is_maximized().unwrap_or(false);
                        store::set_meta("maximized", Value::Bool(max));
                        if !max {
                            if let (Ok(p), Ok(sz)) = (w2.outer_position(), w2.inner_size()) {
                                store::set_meta("bounds", json!({ "x": p.x, "y": p.y, "width": sz.width, "height": sz.height }));
                            }
                        }
                        // fechar a janela principal encerra o app (o HUD não segura o processo)
                        w2.app_handle().exit(0);
                    }
                });
            }

            std::thread::spawn(|| {
                sysrule::apply(&store::settings());
            });
            let h3 = handle.clone();
            sessions::start(
                |snap| {
                    emit("snapshot", snap.clone());
                    remote::broadcast();
                },
                move |acts| hud::activation(&h3, acts),
            );
            hud::sync(&handle);
            transcripts::start(|| emit("transcripts:changed", ()));
            let h2 = handle.clone();
            routines::start(
                || emit("routines:changed", ()),
                move |title, body| {
                    use tauri_plugin_notification::NotificationExt;
                    let _ = h2.notification().builder().title(title).body(body).show();
                },
            );
            remote::set_on_change(|| emit("remote:changed", ()));
            remote::start();
            remote::start_pinger();
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Pilothouse");
}

#[cfg(test)]
mod smoke {
    /// Roda contra os dados reais da máquina: `cargo test --lib smoke -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_data() {
        super::store::init(std::env::temp_dir().join("ph-smoke"));
        let t = std::time::Instant::now();
        super::sessions::refresh();
        let snap = super::sessions::snapshot();
        println!("sessions={} repos={} em {:?}", snap.sessions.len(), snap.repos.len(), t.elapsed());
        for s in snap.sessions.iter().take(5) {
            println!("- [{}] {} | {:?} {:?} | task={:?} | tools={} skills={:?} rules={} mcp={:?}", s.status, s.title, s.repo_name, s.branch, s.task.as_ref().map(|t| &t.label), s.tool_calls, s.skills, s.rules.len(), s.mcp);
        }
        let t = std::time::Instant::now();
        super::sessions::refresh();
        println!("refresh incremental: {:?}", t.elapsed());
        for r in snap.repos.iter().take(8) {
            println!("repo {} {:?} task={:?} sessions={}", r.name, r.branch, r.task.as_ref().map(|t| &t.label), r.sessions);
        }
        let c = super::catalog::build();
        println!("skills={} rules={} mcp={} hooks={} plugins={} agents={} commands={}", c.skills.len(), c.rules.len(), c.mcp.len(), c.hooks.len(), c.plugins.len(), c.agents.len(), c.commands.len());
        for s in c.skills.iter().take(6) {
            println!("  skill {} ({}) uses={} :: {}", s.name, s.source, s.uses, s.description.chars().take(60).collect::<String>());
        }
        for m in c.mcp.iter().take(6) {
            println!("  mcp {} [{}] {} uses={}", m.name, m.agent, m.scope, m.uses);
        }
        let mem = super::memory::list();
        println!("memory items={}", mem.len());
        for a in super::accounts::detect() {
            println!("  account {} detected={} id={:?} {}", a.product, a.detected, a.identity, a.detail);
        }
        println!("wispr import: {:?}", super::transcripts::import_wispr());
        println!("transcripts={}", super::store::transcripts().len());
    }
}
