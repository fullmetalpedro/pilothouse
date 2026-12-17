// Diferenças de plataforma na interface (atalhos, nomes do sistema).
import { t } from './i18n'

export const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent)
/** prefixo de atalho: "⌘" no macOS, "Ctrl+" no Windows */
export const MOD = IS_MAC ? '⌘' : 'Ctrl+'
export const OS_NAME = IS_MAC ? 'macOS' : 'Windows'
/** Nome da lixeira do sistema em português (chave de tradução). Na interface, use trash() ou t(TRASH). */
export const TRASH = IS_MAC ? 'Lixo' : 'Lixeira'
/** Nome da lixeira do sistema no idioma atual: Lixeira/Lixo · Recycle Bin/Trash · Corbeille. */
export const trash = () => t(TRASH)
export const DICTATE = IS_MAC ? 'Fn Fn' : 'Win+H'
export const isMod = (e: KeyboardEvent) => (IS_MAC ? e.metaKey : e.ctrlKey)
