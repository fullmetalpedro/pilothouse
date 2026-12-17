//! Cliente REST do Azure DevOps (api-version 7.1) autenticado por PAT.
use crate::store;
use crate::types::AdoWorkItem;
use base64::Engine;
use serde_json::{json, Value};

fn base() -> Result<String, String> {
    let org = store::settings().ado.org;
    if org.is_empty() {
        return Err(crate::i18n::tr("Configure a organização do Azure DevOps em Configurações."));
    }
    Ok(format!("https://dev.azure.com/{}", org))
}

fn auth() -> Result<String, String> {
    if let Some(pat) = store::secret("ado") {
        return Ok(format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(format!(":{pat}"))));
    }
    az_token().map(|t| format!("Bearer {t}")).ok_or_else(|| crate::i18n::tr("Adicione um PAT do Azure DevOps em Conexões → Chaves (ou faça `az login`)."))
}

/// Sem PAT: usa o login do Azure CLI, se houver (token cacheado por 45 min).
fn az_token() -> Option<String> {
    use std::sync::Mutex;
    static CACHE: Mutex<Option<(String, u64)>> = Mutex::new(None);
    let now = crate::util::now_ms();
    if let Some((t, exp)) = CACHE.lock().ok()?.clone() {
        if exp > now {
            return Some(t);
        }
    }
    let out = crate::util::command("cmd")
        .args(["/C", "az", "account", "get-access-token", "--resource", "499b84ac-1321-427f-aa17-267ca6975798", "--query", "accessToken", "-o", "tsv"])
        .output()
        .ok()?;
    let t = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if !out.status.success() || t.len() < 100 {
        return None;
    }
    *CACHE.lock().ok()? = Some((t.clone(), now + 45 * 60_000));
    Some(t)
}

fn agent() -> ureq::Agent {
    crate::util::http(Some(std::time::Duration::from_secs(30)), None)
}

fn req(method: &str, path: &str, body: Option<Value>, ctype: &str) -> Result<Value, String> {
    let url = if path.starts_with("http") { path.to_string() } else { format!("{}{}", base()?, path) };
    let a = agent();
    let auth = auth()?;
    let res = match method {
        "GET" => a.get(&url).header("Authorization", &auth).header("Accept", "application/json").call(),
        m => {
            let r = if m == "PATCH" { a.patch(&url) } else { a.post(&url) };
            r.header("Authorization", &auth).header("Accept", "application/json").header("Content-Type", ctype).send(body.unwrap_or(Value::Null).to_string())
        }
    }
    .map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let text = res.into_body().read_to_string().unwrap_or_default();
    if status == 203 || status == 401 {
        return Err(crate::i18n::trf("PAT inválido ou expirado (HTTP {x}).", &[("x", &status.to_string())]));
    }
    if !(200..300).contains(&status) {
        return Err(format!("Azure DevOps HTTP {status}: {}", text.chars().take(300).collect::<String>()));
    }
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

pub fn profile() -> Result<Value, String> {
    let r = req("GET", "/_apis/connectionData?api-version=7.1-preview", None, "application/json")?;
    Ok(json!({ "name": r["authenticatedUser"]["providerDisplayName"], "id": r["authenticatedUser"]["id"] }))
}

pub fn projects() -> Result<Vec<String>, String> {
    let r = req("GET", "/_apis/projects?api-version=7.1&$top=200", None, "application/json")?;
    let mut v: Vec<String> = r["value"].as_array().into_iter().flatten().filter_map(|p| p["name"].as_str().map(String::from)).collect();
    v.sort();
    Ok(v)
}

const FIELDS: &[&str] = &[
    "System.Id", "System.Title", "System.State", "System.WorkItemType", "System.AssignedTo", "System.IterationPath", "System.AreaPath", "System.ChangedDate",
    "Microsoft.VSTS.Common.Priority", "Microsoft.VSTS.Scheduling.RemainingWork", "Microsoft.VSTS.Scheduling.CompletedWork", "System.Parent", "System.TeamProject",
];

fn map(w: &Value) -> AdoWorkItem {
    let f = &w["fields"];
    let org = store::settings().ado.org;
    let proj = f["System.TeamProject"].as_str().unwrap_or("");
    let id = w["id"].as_u64().unwrap_or(0);
    AdoWorkItem {
        id,
        title: f["System.Title"].as_str().unwrap_or("").into(),
        state: f["System.State"].as_str().unwrap_or("").into(),
        kind: f["System.WorkItemType"].as_str().unwrap_or("").into(),
        assigned_to: f["System.AssignedTo"]["displayName"].as_str().map(String::from),
        iteration: f["System.IterationPath"].as_str().map(String::from),
        area: f["System.AreaPath"].as_str().map(String::from),
        url: format!("https://dev.azure.com/{org}/{}/_workitems/edit/{id}", proj.replace(' ', "%20")),
        changed: f["System.ChangedDate"].as_str().unwrap_or("").into(),
        priority: f["Microsoft.VSTS.Common.Priority"].as_f64(),
        remaining: f["Microsoft.VSTS.Scheduling.RemainingWork"].as_f64(),
        completed: f["Microsoft.VSTS.Scheduling.CompletedWork"].as_f64(),
        parent: f["System.Parent"].as_u64(),
    }
}

pub fn get_items(ids: &[u64]) -> Result<Vec<AdoWorkItem>, String> {
    let mut out = vec![];
    for chunk in ids.chunks(200) {
        let r = req("POST", "/_apis/wit/workitemsbatch?api-version=7.1", Some(json!({ "ids": chunk, "fields": FIELDS, "errorPolicy": "Omit" })), "application/json")?;
        out.extend(r["value"].as_array().into_iter().flatten().filter(|v| !v.is_null()).map(map));
    }
    Ok(out)
}

pub fn my_items(scope: &str) -> Result<Vec<AdoWorkItem>, String> {
    let project = store::settings().ado.project;
    let proj = if project.is_empty() { String::new() } else { format!("AND [System.TeamProject] = '{}'", project.replace('\'', "''")) };
    let where_ = match scope {
        "sprint" => format!("[System.AssignedTo] = @Me AND [System.IterationPath] = @CurrentIteration {proj}"),
        "recent" => format!("[System.ChangedDate] >= @Today - 14 AND ([System.AssignedTo] = @Me OR [System.ChangedBy] = @Me) {proj}"),
        _ => format!("[System.AssignedTo] = @Me AND [System.State] NOT IN ('Closed','Done','Removed','Resolved') {proj}"),
    };
    let wiql = format!("SELECT [System.Id] FROM WorkItems WHERE {where_} ORDER BY [System.ChangedDate] DESC");
    let path = if !project.is_empty() && scope == "sprint" { format!("/{}/_apis/wit/wiql?api-version=7.1&$top=200", project.replace(' ', "%20")) } else { "/_apis/wit/wiql?api-version=7.1&$top=200".into() };
    let r = req("POST", &path, Some(json!({ "query": wiql })), "application/json")?;
    let ids: Vec<u64> = r["workItems"].as_array().into_iter().flatten().filter_map(|w| w["id"].as_u64()).take(200).collect();
    if ids.is_empty() {
        return Ok(vec![]);
    }
    get_items(&ids)
}

pub fn update(id: u64, patch: Value) -> Result<AdoWorkItem, String> {
    let mut ops = vec![];
    let field = |k: &str, f: &str, ops: &mut Vec<Value>| {
        if !patch[k].is_null() {
            ops.push(json!({ "op": "add", "path": format!("/fields/{f}"), "value": patch[k] }));
        }
    };
    field("state", "System.State", &mut ops);
    field("title", "System.Title", &mut ops);
    field("remaining", "Microsoft.VSTS.Scheduling.RemainingWork", &mut ops);
    field("completed", "Microsoft.VSTS.Scheduling.CompletedWork", &mut ops);
    let r = req("PATCH", &format!("/_apis/wit/workitems/{id}?api-version=7.1"), Some(Value::Array(ops)), "application/json-patch+json")?;
    Ok(map(&r))
}

pub fn comment(id: u64, text: &str) -> Result<Value, String> {
    let item = get_items(&[id])?.into_iter().next().ok_or_else(|| crate::i18n::tr("work item não encontrado"))?;
    let proj = item.url.split('/').nth(4).unwrap_or("").to_string();
    req("POST", &format!("/{proj}/_apis/wit/workItems/{id}/comments?api-version=7.1-preview.4"), Some(json!({ "text": text })), "application/json")
}

pub fn create(input: Value) -> Result<AdoWorkItem, String> {
    let project = store::settings().ado.project;
    if project.is_empty() {
        return Err(crate::i18n::tr("Defina o projeto do Azure DevOps em Configurações."));
    }
    let me = profile()?;
    let mut ops = vec![json!({ "op": "add", "path": "/fields/System.Title", "value": input["title"] }), json!({ "op": "add", "path": "/fields/System.AssignedTo", "value": me["name"] })];
    if let Some(d) = input["description"].as_str() {
        ops.push(json!({ "op": "add", "path": "/fields/System.Description", "value": d }));
    }
    if let Some(p) = input["parent"].as_u64() {
        ops.push(json!({ "op": "add", "path": "/relations/-", "value": { "rel": "System.LinkTypes.Hierarchy-Reverse", "url": format!("{}/_apis/wit/workItems/{p}", base()?) } }));
    }
    let t = input["type"].as_str().unwrap_or("Task").replace(' ', "%20");
    let r = req("POST", &format!("/{}/_apis/wit/workitems/${t}?api-version=7.1", project.replace(' ', "%20")), Some(Value::Array(ops)), "application/json-patch+json")?;
    Ok(map(&r))
}

#[cfg(test)]
mod tests {
    #[test]
    fn https_nao_derruba() {
        // regressão: sem o provedor native-tls o ureq entrava em pânico e derrubava o app
        let r = super::agent().get("https://dev.azure.com/_apis/connectionData").call();
        // offline dá Err, o que é ok: o teste só falha se a chamada entrar em pânico
        let _ = r;
    }
}
