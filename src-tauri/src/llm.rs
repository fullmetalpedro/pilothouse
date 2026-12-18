//! Transcrição de voz da barra de digitação (Groq ou OpenAI).
use crate::store;
use serde_json::Value;

fn agent() -> ureq::Agent {
    crate::util::http(None, Some(std::time::Duration::from_secs(20)))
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
