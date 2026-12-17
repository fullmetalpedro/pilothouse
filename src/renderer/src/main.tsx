import { createRoot } from 'react-dom/client'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-600.css'
import '@fontsource/inter-tight/latin-400.css'
import '@fontsource/inter-tight/latin-500.css'
import '@fontsource/inter-tight/latin-600.css'
import './styles.css'
import { App } from './App'
import { Hud } from './components/Hud'
import { applyTheme } from './theme'
import { IS_MAC } from './os'
import { useLang } from './i18n'

// aplica o tema guardado antes do primeiro quadro (sem piscar claro → escuro)
applyTheme(localStorage.getItem('ph.theme') ?? 'dark')
document.documentElement.dataset.os = IS_MAC ? 'mac' : 'win'

const hud = (window as any).__PH_HUD__ as string | undefined
if (hud) document.documentElement.classList.add('hud')
// trocar o idioma remonta a interface: todo texto passa por t() de novo
function Root() {
  const lang = useLang()
  return hud ? <Hud key={lang} corner={hud} /> : <App key={lang} />
}
createRoot(document.getElementById('root')!).render(<Root />)
