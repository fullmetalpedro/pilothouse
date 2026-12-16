export function ago(iso: string | null | undefined): string {
  if (!iso) return '—'
  const s = (Date.now() - Date.parse(iso)) / 1000
  if (!Number.isFinite(s)) return '—'
  if (s < 45) return 'agora'
  if (s < 3600) return `${Math.round(s / 60)} min`
  if (s < 86400) return `${Math.round(s / 3600)} h`
  if (s < 86400 * 7) return `${Math.round(s / 86400)} d`
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })
}

export function hhmm(iso: string) {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''
}

export function fmtTokens(n: number) {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M'
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'k'
  return String(n)
}

export function top(map: Record<string, number>, n = 5): [string, number][] {
  return Object.entries(map ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
}

export function short(path: string) {
  return path.replace(/^C:\Users\[^\]+/i, '~')
}

export const KIND_COLOR: Record<string, string> = {
  prompt: 'var(--k-prompt)',
  tool: 'var(--k-tool)',
  skill: 'var(--k-skill)',
  subagent: 'var(--k-subagent)',
  mcp: 'var(--k-mcp)',
  rule: 'var(--k-rule)',
  hook: 'var(--k-hook)',
  memory: 'var(--k-memory)',
  error: 'var(--k-error)',
  text: 'var(--k-text)'
}

export const KIND_LABEL: Record<string, string> = {
  prompt: 'prompt',
  tool: 'ferramenta',
  skill: 'skill',
  subagent: 'subagente',
  mcp: 'MCP',
  rule: 'regra',
  hook: 'hook',
  memory: 'memória',
  error: 'erro',
  text: 'resultado'
}

export const AGENT_LABEL: Record<string, string> = { 'claude-code': 'Claude', codex: 'Codex', gemini: 'Gemini', pilothouse: 'Pilothouse' }

export function uid() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}
