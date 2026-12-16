// Gera build/icon.png (1024x1024) sem dependências: SDF + zlib.
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'

const N = 1024
const px = Buffer.alloc(N * N * 4)
const clamp = (v) => Math.max(0, Math.min(1, v))
const rrect = (x, y, cx, cy, hw, hh, r) => {
  const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}
const blend = (i, c, a) => {
  for (let k = 0; k < 3; k++) px[i + k] = Math.round(px[i + k] * (1 - a) + c[k] * a)
  px[i + 3] = Math.max(px[i + 3], Math.round(a * 255))
}
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const i = (y * N + x) * 4
  const X = x + 0.5, Y = y + 0.5
  // corpo: quadrado arredondado branco-gelo com borda grafite
  const body = rrect(X, Y, 512, 512, 440, 440, 200)
  if (body < 1) {
    const g = 0.94 + 0.06 * (1 - Y / N)
    blend(i, [Math.round(250 * g), Math.round(250 * g), Math.round(247 * g)], clamp(0.5 - body))
  }
  const border = Math.abs(body + 14) - 10
  blend(i, [24, 24, 27], clamp(0.5 - border))
  // anel (leme) + raios
  const d = Math.hypot(X - 512, Y - 512)
  blend(i, [24, 24, 27], clamp(0.5 - (Math.abs(d - 230) - 26)))
  const ang = Math.atan2(Y - 512, X - 512)
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4
    const dx = Math.cos(a), dy = Math.sin(a)
    const t = (X - 512) * dx + (Y - 512) * dy
    const perp = Math.abs(-(X - 512) * dy + (Y - 512) * dx)
    if (t > 0 && t < 330) blend(i, [24, 24, 27], clamp(0.5 - (perp - (t > 256 ? 22 : 12))))
  }
  // núcleo neon
  const core = d - 92
  if (core < 1) {
    const mix = clamp((X - 420) / 184)
    blend(i, [Math.round(40 + 60 * mix), Math.round(90 + 140 * (1 - mix)), 255], clamp(0.5 - core))
  }
  blend(i, [250, 250, 247], clamp(0.5 - (d - 34)))
  void ang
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
