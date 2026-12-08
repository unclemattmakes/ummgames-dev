// @ts-check
/**
 * Two stills, pixel by pixel: how many differ at all, how many by more than a threshold, and
 * the largest difference, with a picture of where. For holding one build's frames against
 * another's, so a render change can be shown to look the same. Pure Node: a PNG decoder for what
 * a canvas writes (8-bit, not interlaced), and the kit's own encoder for the diff picture.
 */
import zlib from 'node:zlib'
import { encodePng } from '../vite/png.mjs'

/**
 * @typedef {{ width: number, height: number, data: Uint8Array }} Rgba
 *   An image as RGBA bytes, four a pixel, row by row.
 * @typedef {{
 *   differ: number,
 *   over: number,
 *   max: number,
 *   total: number,
 *   share: number,
 *   image: Rgba,
 * }} PixelDiff
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** Channels for each PNG colour type this reads: grey, RGB, grey and alpha, RGBA. */
const CHANNELS = /** @type {Record<number, number>} */ ({ 0: 1, 2: 3, 4: 2, 6: 4 })

/** @param {number} a @param {number} b @param {number} c */
function paeth(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/**
 * Decode a PNG to RGBA: 8 bits a channel, not interlaced, grey or RGB with or without alpha (what
 * a canvas's `toDataURL('image/png')` and most tools write). Throws on anything else.
 * @param {Uint8Array} bytes
 * @returns {Rgba}
 */
export function decodePng(bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (buf.length < 8 || SIGNATURE.some((b, i) => buf[i] !== b))
    throw new Error('decodePng: not a PNG')
  let width = 0
  let height = 0
  let channels = 0
  /** @type {Buffer[]} */
  const idat = []
  for (let at = 8; at + 8 <= buf.length; ) {
    const len = buf.readUInt32BE(at)
    const type = buf.toString('ascii', at + 4, at + 8)
    const body = buf.subarray(at + 8, at + 8 + len)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      const depth = body[8]
      const colour = body[9] ?? -1
      const interlace = body[12]
      channels = CHANNELS[colour] ?? 0
      if (depth !== 8 || !channels || interlace !== 0)
        throw new Error(
          `decodePng: only 8-bit, non-interlaced grey or RGB(A) (depth ${depth}, colour type ${colour}, interlace ${interlace})`,
        )
    } else if (type === 'IDAT') idat.push(body)
    else if (type === 'IEND') break
    at += 12 + len
  }
  if (!width || !height) throw new Error('decodePng: no IHDR')
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = width * channels
  if (raw.length < (stride + 1) * height) throw new Error('decodePng: image data too short')
  const rows = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    const out = y * stride
    for (let x = 0; x < stride; x++) {
      const v = raw[src + x] ?? 0
      const a = x >= channels ? (rows[out + x - channels] ?? 0) : 0
      const b = y > 0 ? (rows[out - stride + x] ?? 0) : 0
      const c = y > 0 && x >= channels ? (rows[out - stride + x - channels] ?? 0) : 0
      const p =
        filter === 0
          ? 0
          : filter === 1
            ? a
            : filter === 2
              ? b
              : filter === 3
                ? (a + b) >> 1
                : filter === 4
                  ? paeth(a, b, c)
                  : -1
      if (p < 0) throw new Error(`decodePng: bad filter ${filter} on row ${y}`)
      rows[out + x] = (v + p) & 0xff
    }
  }
  if (channels === 4) return { width, height, data: rows }
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const s = i * channels
    const grey = channels < 3
    data[i * 4] = rows[s] ?? 0
    data[i * 4 + 1] = rows[grey ? s : s + 1] ?? 0
    data[i * 4 + 2] = rows[grey ? s : s + 2] ?? 0
    data[i * 4 + 3] = channels === 2 ? (rows[s + 1] ?? 255) : 255
  }
  return { width, height, data }
}

/**
 * Compare two images of one size, colour only (alpha is not read). A pixel's difference is its
 * largest over red, green and blue, 0 to 255. The picture is `a` dimmed to grey, with every pixel
 * that differs in magenta, brighter the bigger the difference.
 * @param {Rgba} a
 * @param {Rgba} b
 * @param {{ threshold?: number }} [options] `over` counts differences above this. Default 16.
 * @returns {PixelDiff}
 */
export function diffPixels(a, b, options = {}) {
  if (a.width !== b.width || a.height !== b.height)
    throw new Error(`diffPixels: ${a.width}x${a.height} against ${b.width}x${b.height}`)
  const threshold = options.threshold ?? 16
  const total = a.width * a.height
  const out = new Uint8Array(total * 4)
  let differ = 0
  let over = 0
  let max = 0
  for (let i = 0; i < total * 4; i += 4) {
    let m = 0
    for (let k = 0; k < 3; k++)
      m = Math.max(m, Math.abs((a.data[i + k] ?? 0) - (b.data[i + k] ?? 0)))
    if (m > 0) differ++
    if (m > threshold) over++
    if (m > max) max = m
    const g = ((a.data[i] ?? 0) + (a.data[i + 1] ?? 0) + (a.data[i + 2] ?? 0)) / 9
    out[i] = m > 0 ? 255 : g
    out[i + 1] = m > 0 ? 0 : g
    out[i + 2] = m > 0 ? Math.min(255, 96 + m * 4) : g
    out[i + 3] = 255
  }
  return {
    differ,
    over,
    max,
    total,
    share: total ? differ / total : 0,
    image: { width: a.width, height: a.height, data: out },
  }
}

/**
 * Two PNG files' bytes compared, and the diff picture as PNG bytes.
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 * @param {{ threshold?: number }} [options]
 * @returns {Omit<PixelDiff, 'image'> & { png: Buffer }}
 */
export function diffPngs(a, b, options = {}) {
  const { image, ...rest } = diffPixels(decodePng(a), decodePng(b), options)
  return { ...rest, png: encodePng({ ...image, channels: 4 }) }
}
