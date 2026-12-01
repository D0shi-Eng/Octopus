/** يرسم أيقونة بسيطة ويغلّفها كـ PNG وICO. */
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'

function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1)
    raw[row] = 0
    for (let x = 0; x < size; x++) {
      const nx = x / size
      const ny = y / size
      const hx = (nx - 0.5) / 0.27
      const hy = (ny - 0.34) / 0.22
      const head = hx * hx + hy * hy <= 1
      const eye = (cx) => {
        const ex = (nx - cx) / 0.04
        const ey = (ny - 0.33) / 0.05
        return ex * ex + ey * ey <= 1
      }
      let arm = false
      for (let tentacle = 0; tentacle < 8; tentacle++) {
        const origin = 0.16 + tentacle * 0.097
        const sway = origin + Math.sin((ny - 0.5) * 14 + tentacle) * 0.035
        if (ny > 0.5 && ny < 0.93 && Math.abs(nx - sway) < 0.022) arm = true
      }
      const ink = (head || arm) && !eye(0.42) && !eye(0.58)
      const i = row + 1 + x * 4
      if (ink) {
        raw[i] = 239; raw[i + 1] = 109; raw[i + 2] = 74; raw[i + 3] = 255
      } else {
        raw[i] = 16; raw[i + 1] = 22; raw[i + 2] = 20; raw[i + 3] = 255
      }
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const idat = deflateSync(raw)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4)
  data.copy(out, 8)
  out.writeUInt32BE(crc(Buffer.concat([Buffer.from(type), data])), 8 + data.length)
  return out
}

function crc(buf) {
  let c = ~0
  for (const byte of buf) {
    c ^= byte
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}

mkdirSync('build', { recursive: true })
const image = png(256)
writeFileSync('build/icon.png', image)
const ico = Buffer.alloc(6 + 16)
ico.writeUInt16LE(0, 0)
ico.writeUInt16LE(1, 2)
ico.writeUInt16LE(1, 4)
ico[6] = 0
ico[7] = 0
ico.writeUInt16LE(1, 10)
ico.writeUInt16LE(32, 12)
ico.writeUInt32LE(image.length, 14)
ico.writeUInt32LE(22, 18)
writeFileSync('build/icon.ico', Buffer.concat([ico, image]))
