import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: './',
  plugins: [react()],
  resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { outDir: resolve(__dirname, 'dist-web'), emptyOutDir: true, target: 'es2022', cssCodeSplit: false, reportCompressedSize: false }
})
