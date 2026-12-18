//! Mensagens do backend em pt · en · fr. A chave é a frase em português; `{x}`, `{y}`, `{n}` são trocados por `trf`.
use std::collections::HashMap;
use std::sync::OnceLock;

fn book() -> &'static HashMap<&'static str, (&'static str, &'static str)> {
    static B: OnceLock<HashMap<&'static str, (&'static str, &'static str)>> = OnceLock::new();
    B.get_or_init(|| {
        let rows: &[(&str, &str, &str)] = &[
        ("não encontrado", "not found", "introuvable"),
        ("instalado, sem login", "installed, not signed in", "installé, non connecté"),
        ("login expirado — entre de novo", "session expired — sign in again", "session expirée — reconnectez-vous"),
        ("app instalado (sessões e conectores do claude.ai)", "app installed (claude.ai sessions and connectors)", "app installée (sessions et connecteurs claude.ai)"),
        ("login por API key", "signed in with an API key", "connecté avec une clé d’API"),
        ("app instalado (a memória do ChatGPT fica na nuvem)", "app installed (ChatGPT memory lives in the cloud)", "app installée (la mémoire de ChatGPT reste dans le cloud)"),
        ("{x} · Antigravity presente", "{x} · Antigravity found", "{x} · Antigravity détecté"),
        ("login do Copilot (VS Code / CLI)", "Copilot sign-in (VS Code / CLI)", "connexion Copilot (VS Code / CLI)"),
        ("provedores: {x}", "providers: {x}", "fournisseurs : {x}"),
        ("instalado", "installed", "installé"),
        ("{n} modelos locais: {x}", "{n} local models: {x}", "{n} modèles locaux : {x}"),
        ("chave de API (variável de ambiente)", "API key (environment variable)", "clé d’API (variable d’environnement)"),
        ("chave de API conectada no app (criptografada)", "API key added in the app (encrypted)", "clé d’API ajoutée dans l’app (chiffrée)"),
        ("servidor MCP configurado no Claude Code", "MCP server configured in Claude Code", "serveur MCP configuré dans Claude Code"),
        ("Configure a organização do Azure DevOps em Configurações.", "Set your Azure DevOps organization in Settings.", "Indiquez votre organisation Azure DevOps dans Réglages."),
        ("Adicione um PAT do Azure DevOps em Conexões → Chaves (ou faça `az login`).", "Add an Azure DevOps PAT in Connections → Keys (or run `az login`).", "Ajoutez un PAT Azure DevOps dans Connexions → Clés (ou lancez `az login`)."),
        ("PAT inválido ou expirado (HTTP {x}).", "Invalid or expired PAT (HTTP {x}).", "PAT invalide ou expiré (HTTP {x})."),
        ("work item não encontrado", "work item not found", "work item introuvable"),
        ("Defina o projeto do Azure DevOps em Configurações.", "Set your Azure DevOps project in Settings.", "Indiquez votre projet Azure DevOps dans Réglages."),
        ("Claude Code CLI não encontrado (esperado em ~/.local/bin/claude.exe).", "Claude Code CLI not found (expected at ~/.local/bin/claude).", "CLI Claude Code introuvable (attendu dans ~/.local/bin/claude)."),
        ("Claude Code CLI não encontrado", "Claude Code CLI not found", "CLI Claude Code introuvable"),
        ("o agente terminou com erro (código {x})", "the agent exited with an error (code {x})", "l’agent s’est arrêté sur une erreur (code {x})"),
        ("{n} turnos · {x}", "{n} turns · {x}", "{n} tours · {x}"),
        ("resultado", "result", "résultat"),
        ("usuário", "user", "utilisateur"),
        ("claude.ai (sincronizada)", "claude.ai (synced)", "claude.ai (synchronisée)"),
        ("dê um nome à conta (ex.: trabalho)", "give the account a name (e.g. work)", "donnez un nom au compte (p. ex. travail)"),
        ("arquivo não encontrado (pode ter sido movido ou apagado)", "file not found (it may have been moved or deleted)", "fichier introuvable (il a peut-être été déplacé ou supprimé)"),
        ("sem prévia", "no preview", "pas d'aperçu"),
        ("não é um arquivo", "not a file", "ce n’est pas un fichier"),
        ("tipo não suportado", "unsupported file type", "type de fichier non pris en charge"),
        ("não foi possível ler", "couldn’t read the file", "lecture impossible"),
        ("só arquivos .md podem ser editados", "only .md files can be edited", "seuls les fichiers .md sont modifiables"),
        ("caminho inválido", "invalid path", "chemin invalide"),
        ("url inválida", "invalid URL", "URL invalide"),
        ("app indisponível", "app unavailable", "app indisponible"),
        ("Sem chave para {x}. Adicione em Conexões → Chaves de API.", "No key for {x}. Add one in Connections → API keys.", "Aucune clé pour {x}. Ajoutez-en une dans Connexions → Clés d’API."),
        ("Para ditar, adicione uma chave OpenAI ou Groq (ou use Win+H, o ditado do Windows).", "To dictate, add an OpenAI or Groq key (or use your system dictation).", "Pour dicter, ajoutez une clé OpenAI ou Groq (ou utilisez la dictée du système)."),
        ("Transcrição {x}: {y}", "Transcription {x}: {y}", "Transcription {x} : {y}"),
        ("Índice · {x}", "Index · {x}", "Index · {x}"),
        ("Índice carregado em toda sessão deste projeto", "Index loaded in every session of this project", "Index chargé dans chaque session de ce projet"),
        ("CLAUDE.md global", "Global CLAUDE.md", "CLAUDE.md global"),
        ("Instruções carregadas em todas as sessões", "Instructions loaded in every session", "Instructions chargées dans toutes les sessions"),
        ("Memória/instruções globais do Gemini CLI (inclui \"Gemini Added Memories\")", "Gemini CLI global memory and instructions (includes \"Gemini Added Memories\")", "Mémoire et instructions globales de Gemini CLI (y compris « Gemini Added Memories »)"),
        ("só arquivos .md/.txt", "only .md/.txt files", "seulement des fichiers .md/.txt"),
        ("não foi possível mover para a Lixeira", "couldn’t move it to the trash", "impossible de le placer dans la corbeille"),
        ("memória não encontrada", "memory not found", "mémoire introuvable"),
        ("Tailscale não está instalado.", "Tailscale isn’t installed.", "Tailscale n’est pas installé."),
        ("settings.json inválido: {x}", "invalid settings.json: {x}", "settings.json invalide : {x}"),
        ("Rotina concluída: {x}", "Routine finished: {x}", "Routine terminée : {x}"),
        ("Rotina falhou: {x}", "Routine failed: {x}", "Échec de la routine : {x}"),
        ("OpenAI (ChatGPT / transcrição)", "OpenAI (ChatGPT / transcription)", "OpenAI (ChatGPT / transcription)"),
        ("Groq (transcrição rápida)", "Groq (fast transcription)", "Groq (transcription rapide)"),
        ("Já existe uma skill \"{x}\" nesse escopo.", "A skill named \"{x}\" already exists here.", "Une skill « {x} » existe déjà ici."),
        ("caminho inválido para skill", "invalid skill path", "chemin de skill invalide"),
        ("não encontrada", "not found", "introuvable"),
        ("Já existe uma regra com esse nome.", "A rule with that name already exists.", "Une règle porte déjà ce nom."),
        ("Instruções globais", "Global instructions", "Instructions globales"),
        ("Ditados de {x}", "Dictations · {x}", "Dictées du {x}"),
        ("Transcrições de voz do dia (Wispr Flow / pasta), associadas a repos e tarefas mencionados", "The day’s voice notes (Wispr Flow / folder), linked to the repos and tasks they mention", "Notes vocales du jour (Wispr Flow / dossier), reliées aux dépôts et tâches mentionnés"),
        ("Wispr Flow não encontrado", "Wispr Flow not found", "Wispr Flow introuvable"),
        ("pasta não existe", "folder doesn’t exist", "le dossier n’existe pas"),
        ("Transcrição {x} de {y}", "{x} transcription · {y}", "Transcription {x} du {y}"),
        ("{x} memória", "{x} memory", "{x} mémoire"),
        ("o agente precisa de login", "the agent needs to sign in", "l’agent doit se connecter"),
        ("Não consegui consultar as atualizações. Confira a conexão e tente de novo.", "Couldn’t check for updates. Check your connection and try again.", "Impossible de vérifier les mises à jour. Vérifiez la connexion et réessayez."),
        ("A assinatura da atualização não confere; ela não foi instalada.", "The update’s signature doesn’t match, so it wasn’t installed.", "La signature de la mise à jour ne correspond pas : elle n’a pas été installée."),
        ("Você já está na versão mais recente.", "You’re on the latest version.", "Vous avez déjà la dernière version."),
        ];
        rows.iter().map(|(pt, en, fr)| (*pt, (*en, *fr))).collect()
    })
}

/// Frase no idioma do app.
pub fn tr(pt: &str) -> String {
    let lang = crate::sysrule::lang(&crate::store::settings());
    match (lang, book().get(pt)) {
        ("en", Some((en, _))) => en.to_string(),
        ("fr", Some((_, fr))) => fr.to_string(),
        _ => pt.to_string(),
    }
}

/// Frase com valores: trf("Rotina falhou: {x}", &[("x", nome)]).
pub fn trf(pt: &str, vars: &[(&str, &str)]) -> String {
    let mut s = tr(pt);
    for (k, v) in vars {
        s = s.replace(&format!("{{{k}}}"), v);
    }
    s
}

#[cfg(test)]
mod tests {
    #[test]
    fn chaves_unicas() {
        assert!(super::book().len() > 50);
    }
}
