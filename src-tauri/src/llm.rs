//! Composer: chat em streaming (Anthropic / OpenAI / Gemini) e transcrição de voz (Groq / OpenAI).
use crate::store;
use crate::types::ChatMessage;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::{BufRead, BufReader};
use std::sync::{Mutex, OnceLock};

static ABORTED: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
fn aborted(id: &str) -> bool {
    ABORTED.get_or_init(Default::default).lock().unwrap().contains(id)
}
pub fn abort(id: &str) {
    ABORTED.get_or_init(Default::default).lock().unwrap().insert(id.to_string());
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder().http_status_as_error(false).timeout_connect(Some(std::time::Duration::from_secs(20))).build().into()
}

pub fn chat(stream_id: &str, provider: &str, messages: &[ChatMessage], system: &str, emit: &dyn Fn(&str)) -> Result<(), String> {
    let key = store::secret(provider).ok_or(crate::i18n::trf("Sem chave para {x}. Adicione em Conexões → Chaves de API.", &[("x", provider)]))?;
    let model = store::settings().composer_model.get(provider).cloned().unwrap_or_default();
    let a = agent();
    let res = match provider {
        "anthropic" => a
            .post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", &key)
            .header("anthropic-version", "2023-06-01")
            .header("content-type", "application/json")
            .send(json!({ "model": model, "max_tokens": 4096, "system": system, "stream": true, "messages": messages }).to_string()),
        "openai" => {
            let mut msgs = vec![json!({ "role": "system", "content": system })];
            msgs.extend(messages.iter().map(|m| json!({ "role": m.role, "content": m.content })));
            a.post("https://api.openai.com/v1/chat/completions").header("Authorization", &format!("Bearer {key}")).header("content-type", "application/json").send(json!({ "model": model, "stream": true, "messages": msgs }).to_string())
        }
        _ => {
            let contents: Vec<Value> = messages.iter().map(|m| json!({ "role": if m.role == "assistant" { "model" } else { "user" }, "parts": [{ "text": m.content }] })).collect();
            a.post(&format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse"))
                .header("x-goog-api-key", &key)
                .header("content-type", "application/json")
                .send(json!({ "systemInstruction": { "parts": [{ "text": system }] }, "contents": contents }).to_string())
        }
    }
    .map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    if !(200..300).contains(&status) {
        let t = res.into_body().read_to_string().unwrap_or_default();
        return Err(format!("{provider} {status}: {}", t.chars().take(300).collect::<String>()));
    }
    let reader = BufReader::new(res.into_body().into_reader());
    for line in reader.lines() {
        if aborted(stream_id) {
            break;
        }
        let Ok(line) = line else { break };
        let Some(d) = line.trim().strip_prefix("data:") else { continue };
        let d = d.trim();
        if d == "[DONE]" {
            break;
        }
        let Ok(j) = serde_json::from_str::<Value>(d) else { continue };
        match provider {
            "anthropic" => {
                if j["type"] == "content_block_delta" && j["delta"]["type"] == "text_delta" {
                    emit(j["delta"]["text"].as_str().unwrap_or(""));
                }
            }
            "openai" => {
                if let Some(t) = j["choices"][0]["delta"]["content"].as_str() {
                    emit(t);
                }
            }
            _ => {
                for p in j["candidates"][0]["content"]["parts"].as_array().into_iter().flatten() {
                    if let Some(t) = p["text"].as_str() {
                        emit(t);
                    }
                }
            }
        }
    }
    Ok(())
}

pub fn transcribe(audio: &[u8], mime: &str, language: Option<&str>) -> Result<String, String> {
    let (url, key, model) = if let Some(k) = store::secret("groq") {
        ("https://api.groq.com/openai/v1/audio/transcriptions", k, "whisper-large-v3-turbo")
    } else if let Some(k) = store::secret("openai") {
        ("https://api.openai.com/v1/audio/transcriptions", k, "gpt-4o-mini-transcribe")
    } else {
        return Err(crate::i18n::tr("Para ditar, adicione uma chave OpenAI ou Groq (ou use Win+H, o ditado do Windows)."));
    };
    let boundary = format!("----ph{}", crate::util::random_hex(12));
    let mut body: Vec<u8> = vec![];
    let mut field = |name: &str, value: &str| body.extend(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n").as_bytes());
    field("model", model);
    if let Some(l) = language {
        field("language", l);
    }
    body.extend(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"audio.webm\"\r\nContent-Type: {mime}\r\n\r\n").as_bytes());
    body.extend_from_slice(audio);
    body.extend(format!("\r\n--{boundary}--\r\n").as_bytes());
    let res = agent().post(url).header("Authorization", &format!("Bearer {key}")).header("Content-Type", &format!("multipart/form-data; boundary={boundary}")).send(&body[..]).map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let text = res.into_body().read_to_string().unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(crate::i18n::trf("Transcrição {x}: {y}", &[("x", &status.to_string()), ("y", &text.chars().take(200).collect::<String>())]));
    }
    let j: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    Ok(j["text"].as_str().unwrap_or("").trim().to_string())
}
