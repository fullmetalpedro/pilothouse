//! PR Watcher: os pull requests abertos da organização do Azure DevOps (o mesmo PAT das Tarefas),
//! separados em colunas pelo que cada um precisa agora, numa janela própria. Um vigia em segundo
//! plano avisa quando aparece PR novo esperando você.
use crate::ado;
use serde_json::{json, Value};
use std::collections::HashSet;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

/// Coluna de um PR. `me` = id do usuário do PAT.
fn column(pr: &Value, me: &str) -> &'static str {
    let revs = pr["reviewers"].as_array().cloned().unwrap_or_default();
    let vote = |r: &Value| r["vote"].as_i64().unwrap_or(0);
    let mine = pr["createdBy"]["id"].as_str() == Some(me);
    if pr["mergeStatus"].as_str() == Some("conflicts") {
        return "conflicts";
    }
    let my_turn = if mine {
        // alguém pediu mudança no seu PR
        revs.iter().any(|r| vote(r) < 0)
    } else {
        // você revisa e ainda não votou (rascunho ainda não pede revisão)
        !pr["isDraft"].as_bool().unwrap_or(false) && revs.iter().any(|r| r["id"].as_str() == Some(me) && vote(r) == 0)
    };
    if my_turn {
        return "mine";
    }
    let approved = revs.iter().any(|r| vote(r) >= 5);
    let blocked = revs.iter().any(|r| vote(r) < 0 || (r["isRequired"].as_bool().unwrap_or(false) && vote(r) < 5));
    if approved && !blocked && !pr["isDraft"].as_bool().unwrap_or(false) {
        "ready"
    } else {
        "review"
    }
}

fn card(pr: &Value, me: &str, base: &str) -> Value {
    let project = pr["repository"]["project"]["name"].as_str().unwrap_or("");
    let repo = pr["repository"]["name"].as_str().unwrap_or("");
    let id = pr["pullRequestId"].as_u64().unwrap_or(0);
    let branch = |k: &str| pr[k].as_str().unwrap_or("").trim_start_matches("refs/heads/").to_string();
    json!({
        "id": id,
        "title": pr["title"],
        "project": project,
        "repo": repo,
        "author": pr["createdBy"]["displayName"],
        "mine": pr["createdBy"]["id"].as_str() == Some(me),
        "created": pr["creationDate"],
        "source": branch("sourceRefName"),
        "target": branch("targetRefName"),
        "draft": pr["isDraft"].as_bool().unwrap_or(false),
        "column": column(pr, me),
        "reviewers": pr["reviewers"].as_array().into_iter().flatten().map(|r| json!({
            "name": r["displayName"], "vote": r["vote"], "required": r["isRequired"].as_bool().unwrap_or(false),
            "me": r["id"].as_str() == Some(me),
        })).collect::<Vec<_>>(),
        "url": format!("{base}/{}/_git/{}/pullrequest/{id}", enc(project), enc(repo)),
    })
}

fn enc(s: &str) -> String {
    s.replace('%', "%25").replace(' ', "%20").replace('#', "%23")
}

/// Todos os PRs ativos de todos os projetos, já com a coluna.
pub fn board() -> Result<Value, String> {
    let me = ado::profile()?["id"].as_str().unwrap_or("").to_string();
    let base = ado::base()?;
    let projects = ado::projects()?;
    // um pedido por projeto, em paralelo
    let lists: Vec<Result<Value, String>> = std::thread::scope(|s| {
        let hs: Vec<_> = projects
            .iter()
            .map(|p| s.spawn(move || ado::get(&format!("/{}/_apis/git/pullrequests?searchCriteria.status=active&$top=300&api-version=7.1", enc(p)))))
            .collect();
        hs.into_iter().map(|h| h.join().unwrap_or_else(|_| Err("thread".into()))).collect()
    });
    // projeto sem acesso ao Git (403) não derruba o quadro; só falha se nenhum respondeu
    if let Some(Err(e)) = lists.first().filter(|_| lists.iter().all(|l| l.is_err())) {
        return Err(e.clone());
    }
    let mut prs: Vec<Value> = lists.iter().flatten().flat_map(|l| l["value"].as_array().into_iter().flatten()).map(|pr| card(pr, &me, &base)).collect();
    prs.sort_by(|a, b| b["created"].as_str().cmp(&a["created"].as_str()));
    Ok(json!({ "org": crate::store::settings().ado.org, "prs": prs }))
}

/// Abre (ou traz para a frente) a janela dos PRs.
pub fn open(app: &AppHandle) -> Result<Value, String> {
    if let Some(w) = app.get_webview_window("prs") {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(Value::Null);
    }
    let b = WebviewWindowBuilder::new(app, "prs", WebviewUrl::App("index.html".into()))
        .title("Pilothouse · PRs")
        .initialization_script("window.__PH_VIEW__ = 'prs';")
        .inner_size(1320.0, 840.0)
        .min_inner_size(860.0, 520.0)
        .background_color(tauri::window::Color(20, 20, 20, 255))
        .center();
    #[cfg(target_os = "macos")]
    let b = b.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
    #[cfg(not(target_os = "macos"))]
    let b = b.decorations(false);
    b.build().map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

/// Vigia: a cada 3 min, avisa dos PRs novos que entraram em "esperando você" e conta quantos são.
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        // a primeira leitura só marca o que já existia: aviso é para PR novo
        let mut seen: Option<HashSet<u64>> = None;
        loop {
            // espera a janela principal assinar o evento antes do primeiro aviso
            std::thread::sleep(std::time::Duration::from_secs(if seen.is_none() { 10 } else { 180 }));
            let b = if crate::store::settings().ado.org.is_empty() { Err(String::new()) } else { board() };
            let Ok(b) = b else {
                let _ = app.emit("prs:mine", 0);
                continue;
            };
            let mine: Vec<&Value> = b["prs"].as_array().into_iter().flatten().filter(|p| p["column"] == "mine").collect();
            if let Some(old) = &seen {
                for p in mine.iter().filter(|p| !old.contains(&p["id"].as_u64().unwrap_or(0))) {
                    use tauri_plugin_notification::NotificationExt;
                    let title = crate::i18n::trf("PR esperando você · {x}", &[("x", p["repo"].as_str().unwrap_or(""))]);
                    let _ = app.notification().builder().title(title).body(p["title"].as_str().unwrap_or("")).show();
                }
            }
            seen = Some(mine.iter().filter_map(|p| p["id"].as_u64()).collect());
            let _ = app.emit("prs:mine", mine.len());
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn columns() {
        let pr = |author: &str, revs: Value, merge: &str| json!({ "createdBy": { "id": author }, "reviewers": revs, "mergeStatus": merge, "isDraft": false });
        let r = |id: &str, vote: i64, req: bool| json!({ "id": id, "vote": vote, "isRequired": req });
        assert_eq!(column(&pr("ana", json!([r("me", 0, false)]), "succeeded"), "me"), "mine");
        assert_eq!(column(&pr("me", json!([r("ana", -5, false)]), "succeeded"), "me"), "mine");
        assert_eq!(column(&pr("ana", json!([r("me", 0, false)]), "conflicts"), "me"), "conflicts");
        assert_eq!(column(&pr("ana", json!([r("me", 10, false), r("bia", 0, true)]), "succeeded"), "me"), "review");
        assert_eq!(column(&pr("ana", json!([r("me", 10, false), r("bia", 5, true)]), "succeeded"), "me"), "ready");
        assert_eq!(column(&pr("me", json!([r("ana", 0, false)]), "succeeded"), "me"), "review");
    }
}
