// Draws the app icon and writes build/icon.ico (Windows) and build/icon.png (macOS,
// window icon). No dependencies. Run: node scripts/generate-icon.cjs
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

// Right half of a top-view fighter on a 256-unit canvas, nose to tail.
const HALF = [
  [128, 26], [135, 50], [140, 84], [144, 108], [216, 164], [216, 180], [150, 170],
  [148, 188], [180, 212], [180, 224], [142, 218], [138, 228], [128, 222],
]
const JET = [...HALF, ...HALF.slice(1, -1).reverse().map(([x, y]) => [256 - x, y])]

function inPolygon(x, y, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** RGBA at a point of the 256-unit canvas. */
function sample(x, y) {
  // Rounded square background.
  const dx = Math.max(Math.abs(x - 128) - 72, 0)
  const dy = Math.max(Math.abs(y - 128) - 72, 0)
  if (Math.hypot(dx, dy) > 52) return [0, 0, 0, 0]
  if (inPolygon(x, y, JET)) {
    // Canopy.
    if (((x - 128) / 7) ** 2 + ((y - 76) / 20) ** 2 <= 1) return [24, 52, 78, 255]
    return [234, 241, 247, 255]
  }
  // HUD-green ring behind the jet.
  if (Math.abs(Math.hypot(x - 128, y - 128) - 100) < 3.5) return [0, 230, 90, 255]
  const t = y / 256
  return [Math.round(28 - 20 * t), Math.round(62 - 44 * t), Math.round(96 - 62 * t), 255]
}

function render(size) {
  const SS = 4
  const px = Buffer.alloc(size * size * 4)
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      let r = 0, g = 0, b = 0, a = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const s = sample(((col + (sx + 0.5) / SS) * 256) / size, ((row + (sy + 0.5) / SS) * 256) / size)
          r += s[0] * s[3]; g += s[1] * s[3]; b += s[2] * s[3]; a += s[3]
        }
      }
      const i = (row * size + col) * 4
      if (a > 0) {
        px[i] = Math.round(r / a)
        px[i + 1] = Math.round(g / a)
        px[i + 2] = Math.round(b / a)
        px[i + 3] = Math.round(a / (SS * SS))
      }
    }
  }
  return px
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}

function png(size) {
  const px = render(size)
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 6 // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1)) // each scanline starts with filter byte 0
  for (let row = 0; row < size; row++) {
    px.copy(raw, row * (size * 4 + 1) + 1, row * size * 4, (row + 1) * size * 4)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function ico(sizes) {
  const images = sizes.map(png)
  const dir = Buffer.alloc(6 + 16 * sizes.length)
  dir.writeUInt16LE(1, 2) // type: icon
  dir.writeUInt16LE(sizes.length, 4)
  let offset = dir.length
  sizes.forEach((size, i) => {
    const e = 6 + 16 * i
    dir[e] = size % 256 // 0 means 256
    dir[e + 1] = size % 256
    dir.writeUInt16LE(1, e + 4)
    dir.writeUInt16LE(32, e + 6)
    dir.writeUInt32LE(images[i].length, e + 8)
    dir.writeUInt32LE(offset, e + 12)
    offset += images[i].length
  })
  return Buffer.concat([dir, ...images])
}

const outDir = path.join(__dirname, '..', 'build')
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'icon.ico'), ico([16, 24, 32, 48, 64, 128, 256]))
fs.writeFileSync(path.join(outDir, 'icon.png'), png(512))
console.log('Wrote build/icon.ico and build/icon.png')
