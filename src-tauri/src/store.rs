//! Persistência local em JSON (dados do app) + segredos protegidos por DPAPI.
use crate::types::*;
use serde::{de::DeserializeOwned, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

static DIR: OnceLock<PathBuf> = OnceLock::new();

pub fn init(dir: PathBuf) {
    let _ = fs::create_dir_all(&dir);
    let _ = DIR.set(dir);
}

pub fn dir() -> PathBuf {
    DIR.get().cloned().unwrap_or_else(|| crate::util::appdata().join("dev.pilothouse.app"))
}

fn load<T: DeserializeOwned + Default>(name: &str) -> T {
    fs::read_to_string(dir().join(name)).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

fn save<T: Serialize>(name: &str, v: &T) {
    if let Ok(s) = serde_json::to_string_pretty(v) {
        let tmp = dir().join(format!("{name}.tmp"));
        if fs::write(&tmp, s).is_ok() {
            let _ = fs::rename(&tmp, dir().join(name));
        }
    }
}

macro_rules! collection {
    ($cell:ident, $get:ident, $set:ident, $ty:ty, $file:expr) => {
        static $cell: OnceLock<Mutex<$ty>> = OnceLock::new();
        pub fn $get() -> $ty {
            $cell.get_or_init(|| Mutex::new(load($file))).lock().unwrap().clone()
        }
        pub fn $set(v: $ty) {
            save($file, &v);
            *$cell.get_or_init(|| Mutex::new(Default::default())).lock().unwrap() = v;
        }
    };
}

collection!(SETTINGS, settings, set_settings_raw, Settings, "settings.json");
collection!(TASKS, tasks, set_tasks, Vec<InternalTask>, "tasks.json");
collection!(TRANSCRIPTS, transcripts, set_transcripts, Vec<Transcript>, "transcripts.json");
collection!(MEMORIES, memories, set_memories, Vec<MemoryItem>, "memory.json");
collection!(RULES, rules, set_rules, Vec<LibraryRule>, "rules.json");
collection!(ROUTINES, routines, set_routines, Vec<Routine>, "routines.json");
collection!(META, meta_all, set_meta_all, Map<String, Value>, "meta.json");

/// Mescla um patch parcial (JSON) nas configurações.
pub fn patch_settings(patch: Value) -> Settings {
    let mut cur = serde_json::to_value(settings()).unwrap_or(Value::Null);
    if let (Some(c), Some(p)) = (cur.as_object_mut(), patch.as_object()) {
        for (k, v) in p {
            c.insert(k.clone(), v.clone());
        }
    }
    let s: Settings = serde_json::from_value(cur).unwrap_or_default();
    set_settings_raw(s.clone());
    s
}

pub fn meta(key: &str) -> Value {
    meta_all().get(key).cloned().unwrap_or(Value::Null)
}

pub fn set_meta(key: &str, v: Value) {
    let mut m = meta_all();
    m.insert(key.to_string(), v);
    set_meta_all(m);
}

// ---------------- segredos ----------------

pub const KEY_DEFS: &[(&str, &str, &str)] = &[
    ("anthropic", "Anthropic (Claude)", "ANTHROPIC_API_KEY"),
    ("openai", "OpenAI (ChatGPT / transcrição)", "OPENAI_API_KEY"),
    ("google", "Google (Gemini)", "GEMINI_API_KEY"),
    ("ado", "Azure DevOps PAT", "AZURE_DEVOPS_EXT_PAT"),
    ("jira", "Jira API token", "JIRA_API_TOKEN"),
    ("groq", "Groq (transcrição rápida)", "GROQ_API_KEY"),
];

#[cfg(windows)]
mod dpapi {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPT_INTEGER_BLOB};

    pub fn protect(data: &[u8]) -> Option<Vec<u8>> {
        unsafe {
            let mut input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
            let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
            if CryptProtectData(&mut input, std::ptr::null(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), 0, &mut out) == 0 {
                return None;
            }
            let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
            LocalFree(out.pbData as _);
            Some(v)
        }
    }
    pub fn unprotect(data: &[u8]) -> Option<Vec<u8>> {
        unsafe {
            let mut input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
            let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
            if CryptUnprotectData(&mut input, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), 0, &mut out) == 0 {
                return None;
            }
            let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
            LocalFree(out.pbData as _);
            Some(v)
        }
    }
}

/// macOS: o segredo vai para o Keychain; no arquivo fica só a referência "kc:<id>".
#[cfg(target_os = "macos")]
mod dpapi {
    use security_framework::passwords::{get_generic_password, set_generic_password};
    const SERVICE: &str = "dev.pilothouse.app";

    pub fn protect(data: &[u8]) -> Option<Vec<u8>> {
        let id = uuid::Uuid::new_v4().to_string();
        set_generic_password(SERVICE, &id, data).ok()?;
        Some(format!("kc:{id}").into_bytes())
    }
    pub fn unprotect(data: &[u8]) -> Option<Vec<u8>> {
        let s = std::str::from_utf8(data).ok()?;
        let id = s.strip_prefix("kc:")?;
        get_generic_password(SERVICE, id).ok()
    }
}

#[cfg(all(not(windows), not(target_os = "macos")))]
mod dpapi {
    pub fn protect(d: &[u8]) -> Option<Vec<u8>> {
        Some(d.to_vec())
    }
    pub fn unprotect(d: &[u8]) -> Option<Vec<u8>> {
        Some(d.to_vec())
    }
}

static SECRETS: OnceLock<Mutex<Map<String, Value>>> = OnceLock::new();

fn secrets_map() -> std::sync::MutexGuard<'static, Map<String, Value>> {
    SECRETS
        .get_or_init(|| {
            use base64::Engine;
            let raw: Map<String, Value> = load("secrets.json");
            let mut out = Map::new();
            for (k, v) in raw {
                if let Some(s) = v.as_str() {
                    if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(s) {
                        if let Some(plain) = dpapi::unprotect(&bytes) {
                            out.insert(k, Value::String(String::from_utf8_lossy(&plain).into_owned()));
                        }
                    }
                }
            }
            Mutex::new(out)
        })
        .lock()
        .unwrap()
}

pub fn secret(id: &str) -> Option<String> {
    if let Some(v) = secrets_map().get(id).and_then(|v| v.as_str()) {
        if !v.is_empty() {
            return Some(v.to_string());
        }
    }
    let env = KEY_DEFS.iter().find(|d| d.0 == id).map(|d| d.2);
    if let Some(e) = env {
        if let Ok(v) = std::env::var(e) {
            if !v.is_empty() {
                return Some(v);
            }
        }
    }
    if id == "google" {
        return std::env::var("GOOGLE_API_KEY").ok().filter(|v| !v.is_empty());
    }
    None
}

pub fn set_secret(id: &str, value: Option<String>) {
    use base64::Engine;
    let mut m = secrets_map();
    match value.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) {
        Some(v) => {
            m.insert(id.into(), Value::String(v));
        }
        None => {
            m.remove(id);
        }
    }
    let mut enc = Map::new();
    for (k, v) in m.iter() {
        if let Some(s) = v.as_str() {
            if let Some(p) = dpapi::protect(s.as_bytes()) {
                enc.insert(k.clone(), Value::String(base64::engine::general_purpose::STANDARD.encode(p)));
            }
        }
    }
    save("secrets.json", &enc);
}

pub fn key_status() -> Vec<ApiKeyStatus> {
    let m = secrets_map().clone();
    KEY_DEFS
        .iter()
        .map(|(id, label, env)| {
            let stored = m.get(*id).and_then(|v| v.as_str()).map(|s| s.to_string());
            let envv = std::env::var(env).ok().filter(|v| !v.is_empty());
            let v = stored.clone().or(envv.clone());
            ApiKeyStatus {
                id: id.to_string(),
                label: crate::i18n::tr(label),
                set: v.is_some(),
                hint: v.map(|s| format!("••••{}", s.chars().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect::<String>())),
                from_env: stored.is_none() && envv.is_some(),
            }
        })
        .collect()
}
