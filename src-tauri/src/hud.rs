//! HUD: janelinha transparente, sempre no topo e que não recebe cliques, num canto da tela.
//! Mostra por alguns segundos cada skill/regra/MCP/subagente ativado enquanto você está em outro app.
use crate::store;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

static MAIN_FOCUSED: AtomicBool = AtomicBool::new(true);

const W: f64 = 360.0;
const H: f64 = 300.0;

pub fn set_main_focused(f: bool) {
    MAIN_FOCUSED.store(f, Ordering::Relaxed);
}

/// Cria, reposiciona ou fecha o HUD conforme as configurações.
pub fn sync(app: &AppHandle) {
    let s = store::settings();
    let existing = app.get_webview_window("hud");
    if !s.hud_enabled {
        if let Some(w) = existing {
            let _ = w.close();
        }
        return;
    }
    let (x, y) = position(app, &s.hud_corner);
    if let Some(w) = existing {
        let _ = w.set_position(tauri::LogicalPosition::new(x, y));
        let _ = w.emit("hud:corner", &s.hud_corner);
        return;
    }
    let corner = serde_json::to_string(&s.hud_corner).unwrap_or_else(|_| "\"bottom-right\"".into());
    let built = WebviewWindowBuilder::new(app, "hud", WebviewUrl::App("index.html".into()))
        .title("Pilothouse HUD")
        .initialization_script(format!("window.__PH_HUD__ = {corner};"))
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .inner_size(W, H)
        .position(x, y)
        .build();
    if let Ok(w) = built {
        let _ = w.set_ignore_cursor_events(true);
    }
}

fn position(app: &AppHandle, corner: &str) -> (f64, f64) {
    let Some(m) = app.primary_monitor().ok().flatten() else { return (40.0, 40.0) };
    let sf = m.scale_factor();
    let wa = m.work_area();
    let (ax, ay) = (wa.position.x as f64 / sf, wa.position.y as f64 / sf);
    let (aw, ah) = (wa.size.width as f64 / sf, wa.size.height as f64 / sf);
    let pad = 12.0;
    let x = if corner.ends_with("left") { ax + pad } else { ax + aw - W - pad };
    let y = if corner.starts_with("top") { ay + pad } else { ay + ah - H - pad };
    (x, y)
}

/// Envia ativações: para o app se ele está em foco, senão para o HUD.
pub fn activation(app: &AppHandle, acts: Vec<serde_json::Value>) {
    if MAIN_FOCUSED.load(Ordering::Relaxed) || app.get_webview_window("hud").is_none() {
        let _ = app.emit_to("main", "activation", &acts);
    } else {
        let _ = app.emit_to("hud", "activation", &acts);
    }
}
