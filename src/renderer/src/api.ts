import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'

/** Uma única porta para o backend Rust: call(cmd, args). */
export function call<T = any>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return invoke<T>('call', { cmd, args: args ?? null })
}

export function on<T = any>(event: string, fn: (p: T) => void): () => void {
  let un: (() => void) | null = null
  let dead = false
  listen<T>(event, (e) => fn(e.payload)).then((u) => (dead ? u() : (un = u)))
  return () => {
    dead = true
    un?.()
  }
}

export const win = {
  minimize: () => getCurrentWindow().minimize(),
  toggleMaximize: () => getCurrentWindow().toggleMaximize(),
  close: () => getCurrentWindow().close(),
  isMaximized: () => getCurrentWindow().isMaximized(),
  startDrag: () => getCurrentWindow().startDragging()
}

export const open = {
  url: (url: string) => call('shell:openExternal', { url }),
  path: (path: string) => call('shell:openPath', { path }),
  reveal: (path: string) => call('shell:showItem', { path })
}
