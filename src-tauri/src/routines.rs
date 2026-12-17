//! Rotinas (bots): prompts agendados que rodam o Claude Code headless num repo.
use crate::agent;
use crate::store;
use crate::types::*;
use crate::util::*;
use chrono::{Datelike, Local, Timelike};
use std::sync::{Arc, Mutex, OnceLock};

type Notify = Arc<dyn Fn(&str, &str) + Send + Sync>;
static HOOKS: OnceLock<(Arc<dyn Fn() + Send + Sync>, Notify)> = OnceLock::new();
static LOCK: Mutex<()> = Mutex::new(());

fn changed() {
    if let Some((c, _)) = HOOKS.get() {
        c();
    }
}

pub fn upsert(r: Routine) -> Routine {
    let _g = LOCK.lock().unwrap();
    let mut list = store::routines();
    let out = if let Some(cur) = list.iter_mut().find(|x| !r.id.is_empty() && x.id == r.id) {
        cur.name = r.name;
        cur.prompt = r.prompt;
        cur.repo = r.repo;
        cur.schedule = r.schedule;
        cur.enabled = r.enabled;
        cur.clone()
    } else {
        let n = Routine { id: new_id(), name: if r.name.is_empty() { "Nova rotina".into() } else { r.name }, last_run: None, last_status: None, last_output: String::new(), runs: 0, ..r };
        list.insert(0, n.clone());
        n
    };
    store::set_routines(list);
    drop(_g);
    changed();
    out
}

pub fn delete(id: &str) {
    let _g = LOCK.lock().unwrap();
    store::set_routines(store::routines().into_iter().filter(|r| r.id != id).collect());
    drop(_g);
    changed();
}

fn patch(id: &str, f: impl FnOnce(&mut Routine)) {
    let _g = LOCK.lock().unwrap();
    let mut list = store::routines();
    if let Some(r) = list.iter_mut().find(|r| r.id == id) {
        f(r);
    }
    store::set_routines(list);
    drop(_g);
    changed();
}

pub fn run_now(id: &str) -> bool {
    let Some(r) = store::routines().into_iter().find(|x| x.id == id) else { return false };
    if r.last_status.as_deref() == Some("running") {
        return false;
    }
    patch(id, |r| {
        r.last_status = Some("running".into());
        r.last_run = Some(now_iso());
        r.last_output.clear();
    });
    let out = Arc::new(Mutex::new(String::new()));
    let id2 = id.to_string();
    let name = r.name.clone();
    let prompt = format!("[Rotina Pilothouse: {}]\n{}", r.name, r.prompt);
    let cwd = r.repo.clone().unwrap_or_else(|| path_str(&home()));
    agent::run(format!("routine:{id}:{}", now_ms()), prompt, cwd, Default::default(), move |c: StreamChunk| {
        if let Some(d) = &c.delta {
            out.lock().unwrap().push_str(d);
        }
        if c.done == Some(true) {
            let text = out.lock().unwrap().clone();
            let ok = c.error.is_none();
            let err = c.error.clone();
            patch(&id2, |r| {
                r.last_status = Some(if ok { "ok" } else { "error" }.into());
                let mut s = text.clone();
                if let Some(e) = &err {
                    s.push_str(&format!("\n[erro] {e}"));
                }
                let n = s.chars().count();
                r.last_output = s.chars().skip(n.saturating_sub(8000)).collect();
                r.runs += 1;
            });
            if let Some((_, notify)) = HOOKS.get() {
                notify(&crate::i18n::trf(if ok { "Rotina concluída: {x}" } else { "Rotina falhou: {x}" }, &[("x", &name)]), &clip(if text.trim().is_empty() { err.as_deref().unwrap_or("") } else { &text }, 180));
            }
        }
    });
    true
}

fn due(r: &Routine) -> bool {
    if !r.enabled || r.last_status.as_deref() == Some("running") {
        return false;
    }
    let last = r.last_run.as_deref().and_then(parse_iso_ms);
    match &r.schedule {
        Schedule::Interval { minutes } => last.map(|l| now_ms().saturating_sub(l) >= (*minutes).max(5) as u64 * 60_000).unwrap_or(true),
        Schedule::Daily { time, weekdays } => {
            let now = Local::now();
            let wd = now.weekday().num_days_from_monday();
            if *weekdays && wd >= 5 {
                return false;
            }
            let (h, m) = time.split_once(':').map(|(h, m)| (h.parse().unwrap_or(9), m.parse().unwrap_or(0))).unwrap_or((9, 0));
            let mins_now = now.hour() * 60 + now.minute();
            if mins_now < h * 60 + m {
                return false;
            }
            let target = now.with_hour(h).and_then(|d| d.with_minute(m)).and_then(|d| d.with_second(0)).map(|d| d.timestamp_millis() as u64).unwrap_or(0);
            last.map(|l| l < target).unwrap_or(true)
        }
        Schedule::Manual => false,
    }
}

pub fn start(on_change: impl Fn() + Send + Sync + 'static, notify: impl Fn(&str, &str) + Send + Sync + 'static) {
    let _ = HOOKS.set((Arc::new(on_change), Arc::new(notify)));
    // rotinas que ficaram "running" de uma execução anterior
    let list: Vec<Routine> = store::routines()
        .into_iter()
        .map(|mut r| {
            if r.last_status.as_deref() == Some("running") {
                r.last_status = Some("error".into());
                r.last_output.push_str("\n[interrompida: o app foi fechado]");
            }
            r
        })
        .collect();
    store::set_routines(list);
    std::thread::spawn(|| loop {
        std::thread::sleep(std::time::Duration::from_secs(30));
        for r in store::routines() {
            if due(&r) {
                run_now(&r.id);
            }
        }
    });
}
