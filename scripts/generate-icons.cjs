/**
 * Generates simple placeholder tray icons (filled circles) into resources/icons.
 * Pure Node + zlib — no dependencies. Run: `node scripts/generate-icons.cjs`.
 *
 * Produces, for each state:
 *   <state>Template.png  — black glyph w/ alpha (macOS template, OS-tinted)
 *   <state>.png          — colored glyph (Windows / non-template fallback)
 */
const zlib = require('node:zlib')
const fs = require('node:fs')
const path = require('node:path')

const SIZE = 22

// CRC32 (PNG chunk checksums)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

/** rgba: (x,y) -> [r,g,b,a]. Returns a PNG buffer. */
function makePng(rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(SIZE, 0)
  ihdr.writeUInt32BE(SIZE, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type RGBA
  // 10,11,12 = compression, filter, interlace = 0

  const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1))
  let o = 0
  for (let y = 0; y < SIZE; y++) {
    raw[o++] = 0 // filter: none
    for (let x = 0; x < SIZE; x++) {
      const [r, g, b, a] = rgba(x, y)
      raw[o++] = r
      raw[o++] = g
      raw[o++] = b
      raw[o++] = a
    }
  }
  const idat = zlib.deflateSync(raw)
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
}

/** Anti-aliased filled circle coverage at pixel (x,y). */
function circleCoverage(x, y) {
  const cx = (SIZE - 1) / 2
  const cy = (SIZE - 1) / 2
  const radius = SIZE / 2 - 2
  const d = Math.hypot(x - cx, y - cy)
  const edge = d - radius
  if (edge <= -0.5) return 1
  if (edge >= 0.5) return 0
  return 0.5 - edge
}

function iconFactory(rgb, template) {
  return (x, y) => {
    const cov = circleCoverage(x, y)
    const a = Math.round(cov * 255)
    if (template) return [0, 0, 0, a]
    return [rgb[0], rgb[1], rgb[2], a]
  }
}

const STATES = {
  idle: [142, 142, 147], // gray
  listening: [52, 199, 89], // green
  transcribing: [10, 132, 255], // blue
  error: [255, 69, 58] // red
}

const outDir = path.join(__dirname, '..', 'resources', 'icons')
fs.mkdirSync(outDir, { recursive: true })

for (const [state, rgb] of Object.entries(STATES)) {
  fs.writeFileSync(path.join(outDir, `${state}Template.png`), makePng(iconFactory(rgb, true)))
  fs.writeFileSync(path.join(outDir, `${state}.png`), makePng(iconFactory(rgb, false)))
}

console.log('Wrote tray icons to', outDir)
