/** Tema: "dark" (padrão), "light" (papel) ou "system". Guardado também no localStorage para o primeiro quadro. */
const media = window.matchMedia('(prefers-color-scheme: light)')

export function applyTheme(t: string) {
  localStorage.setItem('ph.theme', t)
  const resolved = t === 'system' ? (media.matches ? 'light' : 'dark') : t
  document.documentElement.dataset.theme = resolved === 'light' ? 'light' : 'dark'
}

media.addEventListener('change', () => {
  if (localStorage.getItem('ph.theme') === 'system') applyTheme('system')
})

/** Símbolos tipográficos por tipo de evento: a distinção é de forma, não de cor. */
export const KIND_GLYPH: Record<string, string> = {
  prompt: '›',
  tool: '·',
  skill: '✦',
  subagent: '◇',
  mcp: '⌁',
  rule: '§',
  hook: '↯',
  memory: '¶',
  error: '!',
  text: '…'
}
