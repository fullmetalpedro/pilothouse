//! Prévia de links no chat (como WhatsApp/Discord): título, descrição, imagem e site.
//! YouTube usa o oEmbed oficial + a miniatura do vídeo; o resto lê as metatags Open Graph.
use regex::Regex;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Read;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

static CACHE: LazyLock<Mutex<HashMap<String, Value>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn preview(url: &str) -> Result<Value, String> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("url".into());
    }
    if let Some(v) = CACHE.lock().unwrap().get(url) {
        return Ok(v.clone());
    }
    let v = match youtube_id(url) {
        Some(id) => youtube(url, &id),
        None => page(url),
    }?;
    let mut c = CACHE.lock().unwrap();
    if c.len() > 300 {
        c.clear();
    }
    c.insert(url.to_string(), v.clone());
    Ok(v)
}

pub fn youtube_id(url: &str) -> Option<String> {
    static RE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^https?://(?:www\.|m\.|music\.)?(?:youtube\.com/(?:watch\?(?:[^#]*&)?v=|shorts/|embed/|live/)|youtu\.be/)([A-Za-z0-9_-]{11})").unwrap()
    });
    RE.captures(url).map(|c| c[1].to_string())
}

fn agent() -> ureq::Agent {
    crate::util::http(Some(Duration::from_secs(8)), Some(Duration::from_secs(5)))
}

fn get(url: &str, limit: u64) -> Result<(String, String), String> {
    let res = agent()
        .get(url)
        .header("User-Agent", "Mozilla/5.0 (compatible; Pilothouse link preview)")
        .header("Accept", "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5")
        .call()
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status().as_u16()));
    }
    let ctype = res.headers().get("content-type").and_then(|h| h.to_str().ok()).unwrap_or("").to_lowercase();
    let mut buf = vec![];
    res.into_body().into_reader().take(limit).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    Ok((ctype, String::from_utf8_lossy(&buf).into_owned()))
}

fn youtube(url: &str, id: &str) -> Result<Value, String> {
    let thumb = format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg");
    // oEmbed falha em vídeo privado/removido: a miniatura ainda serve
    let o: Value = get(&format!("https://www.youtube.com/oembed?format=json&url={}", enc(url)), 64_000)
        .ok()
        .and_then(|(_, b)| serde_json::from_str(&b).ok())
        .unwrap_or(Value::Null);
    Ok(json!({
        "url": url, "kind": "video", "site": "YouTube",
        "title": o["title"].as_str().unwrap_or(""),
        "description": o["author_name"].as_str().unwrap_or(""),
        "image": thumb,
    }))
}

fn page(url: &str) -> Result<Value, String> {
    let (ctype, body) = get(url, 600_000)?;
    if ctype.starts_with("image/") {
        return Ok(json!({ "url": url, "kind": "image", "site": host(url), "title": "", "description": "", "image": url }));
    }
    if !ctype.contains("html") {
        return Err(crate::i18n::tr("sem prévia"));
    }
    let head = body.split("</head>").next().unwrap_or(&body);
    let title = meta(head, &["og:title", "twitter:title"]).or_else(|| tag_title(head)).unwrap_or_default();
    let description = meta(head, &["og:description", "twitter:description", "description"]).unwrap_or_default();
    let image = meta(head, &["og:image", "og:image:url", "twitter:image", "twitter:image:src"]).map(|i| absolute(url, &i));
    let site = meta(head, &["og:site_name", "application-name"]).unwrap_or_else(|| host(url));
    if title.is_empty() && description.is_empty() && image.is_none() {
        return Err(crate::i18n::tr("sem prévia"));
    }
    let kind = if meta(head, &["og:type"]).is_some_and(|t| t.starts_with("video")) { "video" } else { "page" };
    Ok(json!({ "url": url, "kind": kind, "site": site, "title": clip(&title, 200), "description": clip(&description, 300), "image": image }))
}

/// Lê `<meta property|name="k" content="…">` em qualquer ordem de atributos.
fn meta(html: &str, keys: &[&str]) -> Option<String> {
    static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<meta\s[^>]*>").unwrap());
    static ATTR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?is)([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')"#).unwrap());
    let tags: Vec<HashMap<String, String>> = TAG
        .find_iter(html)
        .map(|m| ATTR.captures_iter(m.as_str()).map(|c| (c[1].to_lowercase(), c.get(2).or(c.get(3)).map_or("", |x| x.as_str()).to_string())).collect())
        .collect();
    for k in keys {
        for t in &tags {
            let name = t.get("property").or_else(|| t.get("name")).map(|s| s.to_lowercase());
            if name.as_deref() == Some(*k) {
                if let Some(c) = t.get("content").map(|c| unescape(c.trim())).filter(|c| !c.is_empty()) {
                    return Some(c);
                }
            }
        }
    }
    None
}

fn tag_title(html: &str) -> Option<String> {
    static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<title[^>]*>(.*?)</title>").unwrap());
    RE.captures(html).map(|c| unescape(c[1].trim())).filter(|s| !s.is_empty())
}

fn unescape(s: &str) -> String {
    s.replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'").replace("&#x27;", "'").replace("&lt;", "<").replace("&gt;", ">").replace("&nbsp;", " ")
}

fn clip(s: &str, n: usize) -> String {
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if s.chars().count() <= n { s } else { s.chars().take(n).collect::<String>() + "…" }
}

fn host(url: &str) -> String {
    url.split("://").nth(1).unwrap_or(url).split(['/', '?', '#']).next().unwrap_or("").trim_start_matches("www.").to_string()
}

fn absolute(base: &str, u: &str) -> String {
    if u.starts_with("http://") || u.starts_with("https://") {
        return u.into();
    }
    let scheme = if base.starts_with("https") { "https:" } else { "http:" };
    if let Some(rest) = u.strip_prefix("//") {
        return format!("{scheme}//{rest}");
    }
    let origin = format!("{scheme}//{}", base.split("://").nth(1).unwrap_or("").split('/').next().unwrap_or(""));
    if u.starts_with('/') { format!("{origin}{u}") } else { format!("{origin}/{u}") }
}

fn enc(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn le_metatags_e_youtube() {
        assert_eq!(youtube_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1").as_deref(), Some("dQw4w9WgXcQ"));
        assert_eq!(youtube_id("https://youtu.be/dQw4w9WgXcQ?si=x").as_deref(), Some("dQw4w9WgXcQ"));
        assert_eq!(youtube_id("https://youtube.com/shorts/dQw4w9WgXcQ").as_deref(), Some("dQw4w9WgXcQ"));
        assert!(youtube_id("https://example.com/watch?v=dQw4w9WgXcQ").is_none());
        let h = r#"<head><title>T</title><meta content="Desc &amp; mais" name="description"><meta property='og:image' content="/img.png"></head>"#;
        assert_eq!(meta(h, &["og:description", "description"]).as_deref(), Some("Desc & mais"));
        assert_eq!(absolute("https://a.com/x/y", &meta(h, &["og:image"]).unwrap()), "https://a.com/img.png");
        assert_eq!(tag_title(h).as_deref(), Some("T"));
    }
}
#[cfg(test)]
mod rede {
    /// Rede de verdade: `cargo test --lib rede -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn sites_reais() {
        for u in ["https://www.youtube.com/watch?v=jNQXAC9IVRw", "https://github.com/tauri-apps/tauri", "https://dev.azure.com/_apis/connectionData"] {
            let r = super::preview(u);
            println!("{u} -> {:?}", r.as_ref().map(|v| v["title"].clone()));
            assert!(!format!("{r:?}").contains("native-tls"), "{r:?}");
        }
    }
}
