//! Linha do tempo das tarefas de uma sessão. Cada declaração do agente (`tarefa="…"`) abre um trecho;
//! o trecho acaba na próxima declaração e fica concluído pela marca `concluida="…"`, por um checklist
//! todo marcado ou pela mão do usuário. Assim uma sessão que passou por três tarefas conta nas três,
//! cada uma com seu início, fim e tempo ativo.
use crate::util::parse_iso_ms;

/// Intervalo maior que isso entre duas linhas é pausa: não conta como tempo ativo.
const PAUSE_MS: u64 = 15 * 60_000;

#[derive(Clone, Default, Debug, PartialEq)]
pub struct Seg {
    /// tarefa declarada (None = antes de qualquer declaração)
    pub tag: Option<String>,
    pub start: String,
    pub end: String,
    pub active_ms: u64,
    /// quando foi concluída
    pub done: Option<String>,
    /// último checklist do trecho: (marcados, total)
    pub checks: Option<(u32, u32)>,
}

#[derive(Clone, Default, Debug)]
pub struct Timeline {
    pub segs: Vec<Seg>,
    last_ms: u64,
    /// último pedido do usuário e como o trecho estava antes dele
    prompt: Option<String>,
    end_before_prompt: String,
    /// fim do trecho antes da última linha (a do pedido já foi contada quando ele chega)
    prev_end: String,
    since_prompt: u64,
}

impl Timeline {
    /// Linha com horário: o tempo desde a anterior vai para o trecho atual.
    pub fn tick(&mut self, ts: &str) {
        let Some(ms) = parse_iso_ms(ts) else { return };
        if self.segs.is_empty() {
            self.segs.push(Seg { start: ts.into(), end: ts.into(), ..Default::default() });
        }
        let paused = self.last_ms != 0 && ms > self.last_ms + PAUSE_MS;
        let gap = if self.last_ms == 0 || ms <= self.last_ms || paused { 0 } else { ms - self.last_ms };
        self.last_ms = self.last_ms.max(ms);
        let s = self.segs.last_mut().unwrap();
        s.active_ms += gap;
        self.prev_end = s.end.clone();
        // a primeira linha depois de uma pausa (o pedido seguinte) não estica o fim do trecho
        if !paused && ts > s.end.as_str() {
            s.end = ts.into();
        }
        self.since_prompt += gap;
    }

    /// Pedido do usuário: se ele trouxer tarefa nova, o trecho novo começa aqui.
    /// Chame depois do `tick` da mesma linha. O arquivo nem sempre está em ordem: pedido mais velho que o último é ignorado.
    pub fn prompt(&mut self, ts: &str) {
        if self.prompt.as_deref().is_some_and(|p| ts < p) {
            return;
        }
        self.end_before_prompt = self.prev_end.clone();
        self.prompt = Some(ts.into());
        self.since_prompt = 0;
    }

    /// Texto do agente: declarações, conclusões e checklist (o último da resposta vale).
    pub fn text(&mut self, text: &str, ts: &str) {
        for (done, tag) in crate::sysrule::scan_marks(text) {
            if done {
                self.finish(tag, ts)
            } else {
                self.declare(tag)
            }
        }
        if let Some((n, total)) = checklist(text) {
            let Some(s) = self.segs.last_mut() else { return };
            s.checks = Some((n, total));
            s.done = if n == total { s.done.clone().or_else(|| Some(ts.into())) } else { None };
        }
    }

    fn declare(&mut self, tag: String) {
        let Some(cur) = self.segs.last_mut() else { return };
        if cur.tag.is_none() {
            cur.tag = Some(tag); // o começo sem declaração é desta tarefa
            return;
        }
        // repetir a tarefa aberta não muda nada; repetir uma concluída reabre
        if cur.tag.as_deref() == Some(tag.as_str()) && cur.done.is_none() {
            return;
        }
        // o trecho novo começa no pedido que o trouxe e leva o tempo gasto desde ele
        let moved = self.since_prompt.min(cur.active_ms);
        cur.active_ms -= moved;
        let end = cur.end.clone();
        let start = match &self.prompt {
            Some(p) if p.as_str() >= cur.start.as_str() => {
                if !self.end_before_prompt.is_empty() {
                    cur.end = self.end_before_prompt.clone();
                }
                p.clone()
            }
            _ => end.clone(),
        };
        self.segs.push(Seg { tag: Some(tag), start, end, active_ms: moved, ..Default::default() });
    }

    fn finish(&mut self, tag: String, ts: &str) {
        let Some(cur) = self.segs.last_mut() else { return };
        if cur.tag.is_none() {
            cur.tag = Some(tag.clone());
        }
        // conclui o trecho mais recente dessa tarefa (normalmente o atual)
        if let Some(s) = self.segs.iter_mut().rev().find(|s| s.tag.as_deref() == Some(tag.as_str())) {
            s.done.get_or_insert_with(|| ts.into());
        } else {
            self.segs.last_mut().unwrap().done.get_or_insert_with(|| ts.into());
        }
    }
}

/// Checklist em markdown no texto: (marcados, total), se houver itens.
fn checklist(text: &str) -> Option<(u32, u32)> {
    let (mut n, mut total) = (0, 0);
    for l in text.lines() {
        let l = l.trim_start();
        let rest = l.strip_prefix("- [").or_else(|| l.strip_prefix("* ["));
        match rest.and_then(|r| r.get(..2)) {
            Some(" ]") => total += 1,
            Some("x]") | Some("X]") => {
                total += 1;
                n += 1
            }
            _ => {}
        }
    }
    (total > 0).then_some((n, total))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn segments() {
        let mut t = Timeline::default();
        t.tick("2026-12-18T10:00:00Z");
        t.prompt("2026-12-18T10:00:00Z");
        t.tick("2026-12-18T10:01:00Z");
        t.text("<!-- pilothouse: tarefa=\"A\" -->\n- [ ] um\n- [ ] dois", "2026-12-18T10:01:00Z");
        t.tick("2026-12-18T10:10:00Z");
        t.tick("2026-12-18T10:20:00Z");
        t.text("- [x] um\n- [x] dois", "2026-12-18T10:20:00Z");
        assert_eq!(t.segs.len(), 1);
        assert_eq!(t.segs[0].done.as_deref(), Some("2026-12-18T10:20:00Z"));
        // pausa longa não conta; tarefa nova começa no pedido e leva o tempo desde ele
        t.tick("2026-12-18T13:00:00Z");
        t.prompt("2026-12-18T13:00:00Z");
        t.tick("2026-12-18T13:05:00Z");
        t.text("<!-- pilothouse: tarefa=\"B\" -->", "2026-12-18T13:05:00Z");
        t.tick("2026-12-18T13:10:00Z");
        t.text("pronto\n<!-- pilothouse: concluida=\"B\" -->", "2026-12-18T13:10:00Z");
        assert_eq!(t.segs.len(), 2);
        let (a, b) = (&t.segs[0], &t.segs[1]);
        assert_eq!((a.tag.as_deref(), a.active_ms, a.end.as_str()), (Some("A"), 20 * 60_000, "2026-12-18T10:20:00Z"));
        assert_eq!((b.tag.as_deref(), b.start.as_str(), b.active_ms), (Some("B"), "2026-12-18T13:00:00Z", 10 * 60_000));
        assert_eq!(b.done.as_deref(), Some("2026-12-18T13:10:00Z"));
        // voltar para A reabre num trecho novo
        t.tick("2026-12-18T14:00:00Z");
        t.prompt("2026-12-18T14:00:00Z");
        t.text("<!-- pilothouse: tarefa=\"A\" -->", "2026-12-18T14:00:00Z");
        assert_eq!((t.segs.len(), t.segs[2].done.clone()), (3, None));
    }
}
