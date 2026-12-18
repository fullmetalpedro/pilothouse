//! Atualização pelo próprio app: lê o latest.json do último release no GitHub, baixa o instalador,
//! confere a assinatura com a chave pública do tauri.conf.json, instala e reinicia.
//! No Windows o instalador NSIS fecha o app e abre a versão nova sozinho; no macOS o .app é trocado
//! no lugar e o app reinicia aqui.
use crate::i18n::tr;
use serde_json::{json, Value};
use tauri_plugin_updater::UpdaterExt;

fn friendly(e: impl std::fmt::Display) -> String {
    let e = e.to_string();
    // sem latest.json no release (versões antigas) ou sem rede: não é erro do usuário
    if e.contains("404") || e.to_lowercase().contains("could not fetch") || e.to_lowercase().contains("error sending request") {
        tr("Não consegui consultar as atualizações. Confira a conexão e tente de novo.")
    } else if e.to_lowercase().contains("signature") {
        tr("A assinatura da atualização não confere; ela não foi instalada.")
    } else {
        e
    }
}

fn updater() -> Result<tauri_plugin_updater::Updater, String> {
    crate::APP.get().ok_or("app")?.updater().map_err(friendly)
}

/// Versão nova disponível, ou null.
pub fn check() -> Result<Value, String> {
    let up = updater()?;
    tauri::async_runtime::block_on(async move {
        let u = up.check().await.map_err(friendly)?;
        Ok(u.map(|u| json!({ "version": u.version, "notes": u.body, "date": u.date.map(|d| d.to_string()) })).unwrap_or(Value::Null))
    })
}

/// Baixa, instala e reinicia. `progress(baixado, total)` a cada pedaço.
pub fn install(progress: impl Fn(u64, Option<u64>) + Send + 'static) -> Result<Value, String> {
    let up = updater()?;
    tauri::async_runtime::block_on(async move {
        let u = up.check().await.map_err(friendly)?.ok_or_else(|| tr("Você já está na versão mais recente."))?;
        let mut got = 0u64;
        u.download_and_install(
            |n, total| {
                got += n as u64;
                progress(got, total);
            },
            || {},
        )
        .await
        .map_err(friendly)
    })?;
    crate::APP.get().ok_or("app")?.restart()
}
