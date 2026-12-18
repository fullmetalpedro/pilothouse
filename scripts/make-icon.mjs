// Gera build/icon.png (1024x1024) sem dependências: SDF + zlib. Depois: npx tauri icon build/icon.png
// O ícone: </> em traço monoespaçado, tinta clara sobre um quadrado arredondado quase preto (como um terminal).
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'

const N = 1024
const px = Buffer.alloc(N * N * 4)
const clamp = (v) => Math.max(0, Math.min(1, v))
const rrect = (x, y, cx, cy, hw, hh, r) => {
  const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}
// distância até um segmento (traço com ponta arredondada)
const seg = (x, y, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay
  const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))
  return Math.hypot(x - ax - t * dx, y - ay - t * dy)
}
const blend = (i, c, a) => {
  for (let k = 0; k < 3; k++) px[i + k] = Math.round(px[i + k] * (1 - a) + c[k] * a)
  px[i + 3] = Math.max(px[i + 3], Math.round(a * 255))
}
// grade de ícone do macOS: corpo de 824 px com raio ~185
const HW = 412, R = 185, W = 31 // meia largura do traço
const strokes = [
  [392, 398, 278, 512], [278, 512, 392, 626], // <
  [556, 372, 468, 652], // /
  [632, 398, 746, 512], [746, 512, 632, 626], // >
]
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const i = (y * N + x) * 4
  const X = x + 0.5, Y = y + 0.5
  const body = rrect(X, Y, 512, 512, HW, HW, R)
  if (body < 1) {
    const g = 1 - (Y - 100) / N // um pouco mais claro em cima
    const v = Math.round(16 + 10 * g)
    blend(i, [v, v, v], clamp(0.5 - body))
    blend(i, [46, 46, 46], clamp(0.5 - (Math.abs(body + 3) - 1.5))) // fio da borda
    const d = Math.min(...strokes.map((s) => seg(X, Y, ...s))) - W
    blend(i, [232, 232, 230], clamp(0.5 - d))
  }
}
const raw = Buffer.alloc((N * 4 + 1) * N)
for (let y = 0; y < N; y++) { raw[y * (N * 4 + 1)] = 0; px.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4) }
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c })
const crc = (b) => { let c = -1; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0 }
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]) }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6
mkdirSync('build', { recursive: true })
writeFileSync('build/icon.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]))
console.log('build/icon.png')
