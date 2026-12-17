// Diferenças de plataforma na interface (atalhos, nomes do sistema).
export const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent)
/** prefixo de atalho: "⌘" no macOS, "Ctrl+" no Windows */
export const MOD = IS_MAC ? '⌘' : 'Ctrl+'
export const OS_NAME = IS_MAC ? 'macOS' : 'Windows'
export const TRASH = IS_MAC ? 'Lixo' : 'Lixeira'
export const DICTATE = IS_MAC ? 'Fn Fn' : 'Win+H'
export const isMod = (e: KeyboardEvent) => (IS_MAC ? e.metaKey : e.ctrlKey)
