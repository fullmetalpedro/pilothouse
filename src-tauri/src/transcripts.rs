//! Transcrições: Wispr Flow (SQLite local), pasta observada e ditado do composer → memória.
use crate::sessions;
use crate::store;
use crate::taskdetect;
use crate::types::*;
use crate::util::*;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::PathBuf;

fn words(s: &str) -> u32 {
    s.split_whitespace().count() as u32
}

fn tag(t: &mut Transcript) {
    let snap = sessions::snapshot();
    let low = t.text.to_lowercase();
    t.repo = snap
        .repos
        .iter()
        .find(|r| {
            let n = r.name.to_lowercase();
            n.len() > 3 && regex::Regex::new(&format!(r"\b{}\b", regex::escape(&n))).map(|re| re.is_match(&low)).unwrap_or(false)
        })
        .map(|r| r.name.clone());
    t.task = taskdetect::detect(&[Some(&t.text)], &store::settings()).map(|r| r.label);
}

/// Agrupa por dia num item de memória "Ditados de DD/MM/AAAA".
fn feed_memory(items: &mut [Transcript]) {
    let mut by_day: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for (i, t) in items.iter().enumerate() {
        by_day.entry(t.ts.chars().take(10).collect()).or_default().push(i);
    }
    let mut mems = store::memories();
    for (day, idxs) in by_day {
        let id = format!("pilothouse:transcripts-{day}");
        let mut lines = vec![];
        let mut sorted = idxs.clone();
        sorted.sort_by(|a, b| items[*a].ts.cmp(&items[*b].ts));
        let mut tags: Vec<String> = vec![];
        for i in sorted {
            let t = &mut items[i];
            t.in_memory = true;
            let hm: String = t.ts.chars().skip(11).take(5).collect();
            let mut l = format!("- {hm}");
            if let Some(a) = &t.app {
                l.push_str(&format!(" [{a}]"));
            }
            if let Some(r) = &t.repo {
                l.push_str(&format!(" ({r})"));
                tags.push(r.clone());
            }
            if let Some(k) = &t.task {
                l.push_str(&format!(" {{{k}}}"));
                tags.push(k.clone());
            }
            l.push_str(&format!(": {}", t.text.split_whitespace().collect::<Vec<_>>().join(" ")));
            lines.push(l);
        }
        let parts: Vec<&str> = day.split('-').collect();
        let title = if parts.len() == 3 { crate::i18n::trf("Ditados de {x}", &[("x", &format!("{}/{}/{}", parts[2], parts[1], parts[0]))]) } else { crate::i18n::trf("Ditados de {x}", &[("x", &day)]) };
        match mems.iter_mut().find(|m| m.id == id) {
            Some(m) => {
                m.content = format!("{}\n{}", m.content, lines.join("\n"));
                for t in tags {
                    if !m.tags.contains(&t) {
                        m.tags.push(t);
                    }
                }
                m.modified = now_iso();
            }
            None => {
                let mut all_tags = vec!["transcrição".to_string()];
                for t in tags {
                    if !all_tags.contains(&t) {
                        all_tags.push(t);
                    }
                }
                mems.insert(
                    0,
                    MemoryItem { id, agent: "pilothouse".into(), scope: "global".into(), title, description: crate::i18n::tr("Transcrições de voz do dia (Wispr Flow / pasta), associadas a repos e tarefas mencionados"), path: None, content: lines.join("\n"), modified: now_iso(), editable: true, kind: "transcript".into(), tags: all_tags },
                );
            }
        }
    }
    store::set_memories(mems);
}

fn wispr_ts(s: &str) -> String {
    // "2026-12-15 20:11:03.123 +00:00" → ISO
    let t = s.trim().replacen(' ', "T", 1).replace(" +00:00", "Z").replace("+00:00", "Z");
    if let Some(ms) = parse_iso_ms(&t) {
        return iso(ms);
    }
    chrono::NaiveDateTime::parse_from_str(s.trim().trim_end_matches(" +00:00"), "%Y-%m-%d %H:%M:%S%.f").map(|d| iso(d.and_utc().timestamp_millis() as u64)).unwrap_or_else(|_| now_iso())
}

pub fn import_wispr() -> Result<usize, String> {
    let db = wispr_db();
    if !db.exists() {
        return Err(crate::i18n::tr("Wispr Flow não encontrado"));
    }
    let settings = store::settings();
    let list = store::transcripts();
    let seen: HashSet<String> = list.iter().map(|t| t.id.clone()).collect();
    let conn = rusqlite::Connection::open_with_flags(&db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(|e| e.to_string())?;
    let mut st = conn
        .prepare("SELECT transcriptEntityId, COALESCE(NULLIF(editedText,''), NULLIF(formattedText,''), asrText), CAST(timestamp AS TEXT), app, numWords, status FROM History ORDER BY timestamp DESC LIMIT 1000")
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, Option<String>>(3)?, r.get::<_, Option<i64>>(4)?, r.get::<_, Option<String>>(5)?)))
        .map_err(|e| e.to_string())?;
    let mut fresh = vec![];
    for (id, text, ts, app, nw, status) in rows.flatten() {
        let id = format!("wispr:{id}");
        let Some(text) = text.filter(|t| !t.trim().is_empty()) else { continue };
        if seen.contains(&id) {
            continue;
        }
        let n = nw.map(|n| n as u32).unwrap_or_else(|| words(&text));
        if n < settings.wispr_min_words {
            continue;
        }
        if status.as_deref().map(|s| { let s = s.to_lowercase(); s.contains("error") || s.contains("fail") || s.contains("cancel") }).unwrap_or(false) {
            continue;
        }
        let mut t = Transcript { id, source: "wispr".into(), text, app: app.map(|a| a.trim_end_matches(".exe").trim_end_matches(".EXE").to_string()), ts: wispr_ts(&ts.unwrap_or_default()), words: n, repo: None, task: None, in_memory: false };
        tag(&mut t);
        fresh.push(t);
    }
    drop(st);
    let count = fresh.len();
    if count > 0 {
        let first = store::meta("wisprImportedOnce").as_bool() != Some(true);
        let cutoff = if first { now_ms().saturating_sub(3 * 86_400_000) } else { 0 };
        let mut to_mem: Vec<Transcript> = fresh.iter().filter(|t| parse_iso_ms(&t.ts).unwrap_or(0) >= cutoff).cloned().collect();
        feed_memory(&mut to_mem);
        let in_mem: HashSet<String> = to_mem.iter().map(|t| t.id.clone()).collect();
        for t in &mut fresh {
            t.in_memory = in_mem.contains(&t.id);
        }
        store::set_meta("wisprImportedOnce", serde_json::Value::Bool(true));
        let mut all = fresh;
        all.extend(list);
        all.sort_by(|a, b| b.ts.cmp(&a.ts));
        all.truncate(5000);
        store::set_transcripts(all);
    }
    Ok(count)
}

fn clean_subtitle(s: &str, ext: &str) -> String {
    match ext {
        "vtt" | "srt" => s.lines().filter(|l| { let t = l.trim(); !t.is_empty() && !t.chars().all(|c| c.is_ascii_digit()) && !t.contains("-->") && !t.starts_with("WEBVTT") }).collect::<Vec<_>>().join(" "),
        "json" => {
            let Ok(j) = serde_json::from_str::<serde_json::Value>(s) else { return s.to_string() };
            if let Some(t) = j["text"].as_str() {
                return t.to_string();
            }
            let arr = j["segments"].as_array().or(j.as_array());
            arr.map(|a| a.iter().filter_map(|x| x["text"].as_str()).collect::<Vec<_>>().join(" ")).unwrap_or_default()
        }
        _ => s.to_string(),
    }
}

pub fn import_folder() -> Result<usize, String> {
    let Some(folder) = store::settings().transcript_folder.filter(|f| !f.is_empty()) else { return Ok(0) };
    let dir = PathBuf::from(&folder);
    if !dir.is_dir() {
        return Err(crate::i18n::tr("pasta não existe"));
    }
    let list = store::transcripts();
    let seen: HashSet<String> = list.iter().map(|t| t.id.clone()).collect();
    let mut fresh = vec![];
    for f in ls(&dir) {
        let ext = f.name.rsplit('.').next().unwrap_or("").to_lowercase();
        if f.is_dir || !["txt", "md", "vtt", "srt", "json"].contains(&ext.as_str()) {
            continue;
        }
        let mt = mtime_ms(&f.path).unwrap_or(0);
        let id = format!("folder:{}", &sha256_hex(&format!("{}{}", path_str(&f.path), mt))[..16]);
        if seen.contains(&id) {
            continue;
        }
        let text = clean_subtitle(&fs::read_to_string(&f.path).unwrap_or_default(), &ext).trim().to_string();
        if text.is_empty() {
            continue;
        }
        let mut t = Transcript { id, source: "folder".into(), words: words(&text), text, app: Some(f.name.clone()), ts: iso(mt), repo: None, task: None, in_memory: false };
        tag(&mut t);
        fresh.push(t);
    }
    let n = fresh.len();
    if n > 0 {
        feed_memory(&mut fresh);
        let mut all = fresh;
        all.extend(list);
        all.sort_by(|a, b| b.ts.cmp(&a.ts));
        store::set_transcripts(all);
    }
    Ok(n)
}

pub fn add_composer(text: &str) {
    let mut t = Transcript { id: format!("composer:{}", now_ms()), source: "composer".into(), text: text.to_string(), app: Some("Pilothouse".into()), ts: now_iso(), words: words(text), repo: None, task: None, in_memory: false };
    tag(&mut t);
    let mut all = store::transcripts();
    all.insert(0, t);
    store::set_transcripts(all);
}

pub fn to_memory(id: &str) -> Result<MemoryItem, String> {
    let mut all = store::transcripts();
    let t = all.iter_mut().find(|t| t.id == id).ok_or_else(|| crate::i18n::tr("não encontrada"))?;
    t.in_memory = true;
    let t = t.clone();
    store::set_transcripts(all);
    crate::memory::save(MemoryItem {
        content: t.text.clone(),
        title: clip(&t.text, 70),
        kind: "transcript".into(),
        tags: [t.repo.clone(), t.task.clone(), Some(t.source.clone())].into_iter().flatten().collect(),
        description: crate::i18n::trf("Transcrição {x} de {y}", &[("x", &t.source), ("y", &t.ts.chars().take(16).collect::<String>().replace('T', " "))]),
        ..Default::default()
    })
}

/// Loop: Wispr a cada 60 s, pasta a cada 20 s (mtime).
pub fn start(on_change: impl Fn() + Send + 'static) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(4));
        let mut tick = 0u64;
        loop {
            let s = store::settings();
            let mut n = 0;
            if tick % 3 == 0 && s.wispr_auto_import {
                n += import_wispr().unwrap_or(0);
            }
            n += import_folder().unwrap_or(0);
            if n > 0 {
                on_change();
            }
            tick += 1;
            std::thread::sleep(std::time::Duration::from_secs(20));
        }
    });
}
