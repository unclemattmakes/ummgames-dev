// @ts-check
/**
 * The pure parts of a places run: the pass order, roots, the table, a page function's source,
 * and the pixel diff with its PNG decoder, on images whose answer is known. The run itself, in
 * Chrome, is places.slow.test.mjs.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'
import { afterAll, describe, expect, it } from 'vitest'
import { decodePng, diffPixels, diffPngs } from '../../src/perf/pixels.mjs'
import {
  assertGpu,
  DECK,
  diffStills,
  igpuWarning,
  median,
  pageSource,
  parseRoots,
  passOrder,
  placesTable,
} from '../../src/perf/places.mjs'
import { encodePng } from '../../src/vite/png.mjs'

const BIN = fileURLToPath(new URL('../../bin/umm-dev.mjs', import.meta.url))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-places-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** @param {...string} args */
const umm = (...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: tmp, encoding: 'utf8' })

describe('a places run, in order', () => {
  it('warms up on the first root, then alternates the roots from two rounds', () => {
    const order = (/** @type {number} */ rounds, warm = true) =>
      passOrder(['a', 'b'], rounds, warm).map((p) => `${p.round}${p.root}`)
    expect(order(1)).toEqual(['-1a', '0a', '0b'])
    expect(order(2)).toEqual(['-1a', '0a', '0b', '1b', '1a'])
    expect(order(3, false)).toEqual(['0a', '0b', '1b', '1a', '2a', '2b'])
  })

  it('reads roots as name=dir from the game root, a bare dir named for its folder', () => {
    const roots = parseRoots('before=captures/base,.', tmp)
    expect(roots).toEqual([
      { name: 'before', dir: path.join(tmp, 'captures', 'base') },
      { name: path.basename(tmp), dir: tmp },
    ])
    expect(() => parseRoots('a=x,a=y', tmp)).toThrow(/two roots are named a/)
    expect(() => parseRoots('a b=x', tmp)).toThrow(/letters, digits/)
  })

  it('gives the most calls, the best and the median, and marks a frame over 16.7 ms', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 3, 2])).toBe(2.5)
    expect(median([])).toBeNaN()
    const lines = placesTable(
      {
        before: { hall: { calls: [210, 212], ms: [9.5, 10, 18, 11] } },
        after: { hall: { calls: [120], ms: [8, 8.5, 9] } },
      },
      ['before', 'after'],
      ['hall', 'cellar'],
    )
    expect(lines).toEqual([
      '| Place | before calls | before ms, best | before ms, median | after calls | after ms, best | after ms, median |',
      '| :-- | --: | --: | --: | --: | --: | --: |',
      '| hall | 212 | 9.50 | 10.50 | 120 | 8.00 | 8.50 |',
      '| cellar | - | - | - | - | - | - |',
    ])
    const slow = placesTable({ a: { hall: { calls: [1], ms: [20] } } }, ['a'], ['hall'])
    expect(slow[2]).toBe('| hall | 1 | 20.00 (over) | 20.00 (over) |')
  })

  it('sends a frame function to the page as an expression, a method as a function', () => {
    const spec = {
      /** @param {number} dt */
      frame(dt) {
        return dt * 2
      },
      arrow: (/** @type {number} */ dt) => dt * 3,
      /** @param {number} dt */
      async later(dt) {
        return dt
      },
    }
    const run = (/** @type {Function} */ f, /** @type {number} */ x) =>
      new Function(`return (${pageSource(f)})`)()(x)
    expect(run(spec.frame, 2)).toBe(4)
    expect(run(spec.arrow, 2)).toBe(6)
    expect(pageSource(spec.later)).toMatch(/^async function later/)
    expect(pageSource(function named() {})).toMatch(/^function named/)
  })

  it('a Deck-class machine is 1280x800, the CPU at half speed, the low-power GPU', () => {
    expect(DECK).toEqual({ width: 1280, height: 800, cpu: 2, igpu: true })
  })
})

/** An RGBA image from a function of x and y. @param {number} w @param {number} h @param {(x: number, y: number) => number[]} f */
function image(w, h, f) {
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(f(x, y), (y * w + x) * 4)
  return { width: w, height: h, data }
}

/**
 * A PNG with each row under its own filter (0 to 4, in turn), as Chrome's encoder picks them.
 * @param {{ width: number, height: number, data: Uint8Array }} img
 * @param {number} channels
 */
function filteredPng(img, channels) {
  const { width, height } = img
  const px = new Uint8Array(width * height * channels)
  for (let i = 0; i < width * height; i++)
    for (let c = 0; c < channels; c++) px[i * channels + c] = img.data[i * 4 + c] ?? 0
  const stride = width * channels
  const raw = Buffer.alloc((stride + 1) * height)
  const at = (/** @type {number} */ y, /** @type {number} */ x) =>
    y < 0 || x < 0 ? 0 : (px[y * stride + x] ?? 0)
  for (let y = 0; y < height; y++) {
    const filter = y % 5
    raw[y * (stride + 1)] = filter
    for (let x = 0; x < stride; x++) {
      const a = at(y, x - channels)
      const b = at(y - 1, x)
      const c = at(y - 1, x - channels)
      const p0 = a + b - c
      const pa = Math.abs(p0 - a)
      const pb = Math.abs(p0 - b)
      const pc = Math.abs(p0 - c)
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      const pred = [0, a, b, (a + b) >> 1, paeth][filter] ?? 0
      raw[y * (stride + 1) + 1 + x] = (at(y, x) - pred) & 0xff
    }
  }
  const plain = encodePng({ width, height, channels: /** @type {3 | 4} */ (channels), data: px })
  // Swap the encoder's IDAT for the filtered rows: the signature and IHDR are the first 33 bytes.
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (/** @type {Buffer} */ b) => {
    let c = 0xffffffff
    for (const x of b) c = (crcTable[(c ^ x) & 0xff] ?? 0) ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const body = zlib.deflateSync(raw)
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length, 0)
  head.write('IDAT', 4, 'ascii')
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), body])), 0)
  const iend = plain.subarray(plain.length - 12)
  return Buffer.concat([plain.subarray(0, 33), head, body, tail, iend])
}

describe('the pixel diff', () => {
  const a = image(7, 6, (x, y) => [x * 30, y * 40, (x * y * 13) % 256, 255])

  it('decodes what the encoder writes, and every row filter', () => {
    expect(decodePng(encodePng({ ...a, channels: 4 }))).toEqual(a)
    expect(decodePng(filteredPng(a, 4))).toEqual(a)
    const rgb = decodePng(filteredPng(a, 3))
    expect(rgb.data).toEqual(a.data)
    expect(() => decodePng(Buffer.from('not a png'))).toThrow(/not a PNG/)
  })

  it('counts pixels that differ, those over the threshold, and the largest', () => {
    const b = image(7, 6, (x, y) => {
      const p = [...a.data.subarray((y * 7 + x) * 4, (y * 7 + x) * 4 + 4)]
      if (x === 1 && y === 1) p[0] = (p[0] ?? 0) + 5
      if (x === 3 && y === 2) p[2] = (p[2] ?? 0) + 40
      if (x === 0 && y === 5) p[3] = 0 // alpha alone: not a difference
      return p
    })
    const d = diffPixels(a, b)
    expect([d.differ, d.over, d.max, d.total]).toEqual([2, 1, 40, 42])
    expect(d.share).toBeCloseTo(2 / 42)
    // The picture: magenta where they differ, grey elsewhere.
    const at = (/** @type {number} */ x, /** @type {number} */ y) => [
      ...d.image.data.subarray((y * 7 + x) * 4, (y * 7 + x) * 4 + 4),
    ]
    expect(at(3, 2)).toEqual([255, 0, 255, 255])
    expect(at(1, 1)).toEqual([255, 0, 116, 255])
    const g = at(0, 0)
    expect(g[0]).toBe(g[1])
    expect(diffPixels(a, a).differ).toBe(0)
    expect(diffPixels(a, b, { threshold: 2 }).over).toBe(2)
    expect(() =>
      diffPixels(
        a,
        image(6, 6, () => [0, 0, 0, 255]),
      ),
    ).toThrow(/7x6 against 6x6/)
  })

  it('diffs two PNG files and writes the picture as a PNG', () => {
    const b = image(7, 6, () => [0, 0, 0, 255])
    const d = diffPngs(encodePng({ ...a, channels: 4 }), encodePng({ ...b, channels: 4 }))
    expect(d.differ).toBeGreaterThan(0)
    expect(decodePng(d.png).width).toBe(7)
  })
})

describe('stills and the GPU, in the report', () => {
  it('records a pair it cannot compare and still compares the rest', () => {
    const out = path.join(tmp, 'stills')
    fs.mkdirSync(out, { recursive: true })
    const png = (/** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ v) =>
      encodePng({ ...image(w, h, () => [v, v, v, 255]), channels: 4 })
    fs.writeFileSync(path.join(out, 'a-r0-hall.png'), png(4, 3, 10))
    fs.writeFileSync(path.join(out, 'b-r0-hall.png'), png(5, 3, 10))
    fs.writeFileSync(path.join(out, 'a-r0-cellar.png'), png(4, 3, 10))
    fs.writeFileSync(path.join(out, 'b-r0-cellar.png'), png(4, 3, 200))
    const diffs = diffStills(out, ['a', 'b'], ['hall', 'cellar'])
    expect(diffs[0]).toMatchObject({
      place: 'hall',
      root: 'b',
      error: expect.stringMatching(/4x3 against 5x3/),
    })
    expect(diffs[1]).toMatchObject({ place: 'cellar', root: 'b', differ: 12, over: 12, max: 190 })
    expect(fs.existsSync(path.join(out, 'diff-a-b-cellar.png'))).toBe(true)
  })

  it('warns when the low-power GPU was asked for and the plain one drew', () => {
    expect(igpuWarning('ANGLE (NVIDIA RTX)', 'ANGLE (NVIDIA RTX)')).toMatch(/macOS only/)
    expect(igpuWarning('ANGLE (NVIDIA RTX)', 'ANGLE (AMD Radeon 760M)')).toBeNull()
    expect(igpuWarning('', 'ANGLE (AMD Radeon 760M)')).toBeNull()
  })
})

describe('umm-dev perf places', () => {
  it('says what is wrong with its arguments before it starts anything', () => {
    expect(umm('perf', 'places').status).toBe(64)
    const size = umm('perf', 'places', 'places.mjs', '--size', '1280')
    expect([size.status, size.stderr]).toEqual([64, expect.stringContaining('--size is WxH')])
    const cpu = umm('perf', 'places', 'places.mjs', '--cpu', '0.5')
    expect([cpu.status, cpu.stderr]).toEqual([64, expect.stringContaining('--cpu cannot be 0.5')])
  })

  it('fails on a missing root or a places file without its parts', () => {
    const missing = umm('perf', 'places', 'places.mjs', '--roots', 'a=nowhere')
    expect([missing.status, missing.stderr]).toEqual([1, expect.stringContaining('not there')])
    fs.writeFileSync(path.join(tmp, 'empty.mjs'), 'export default { trips: [] }\n')
    const empty = umm('perf', 'places', 'empty.mjs')
    expect([empty.status, empty.stderr]).toEqual([
      1,
      expect.stringContaining('needs ready() and frame(dt)'),
    ])
  })
})

describe('a browser with no GPU is refused', () => {
  /** A browser whose page names `renderer`; it counts the pages and itself closing. */
  const fake = (/** @type {string | null | Error} */ renderer) => {
    const seen = { pages: 0, closed: 0 }
    const browser = {
      newPage: async () => ({
        evaluate: async () => {
          if (renderer instanceof Error) throw renderer
          return renderer
        },
        close: async () => {
          seen.pages++
        },
      }),
      close: async () => {
        seen.closed++
      },
    }
    return { browser: /** @type {any} */ (browser), seen }
  }

  it('hands back one that draws on a card, with the page it opened closed', async () => {
    const { browser, seen } = fake(
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 5050 Direct3D11 vs_5_0, D3D11)',
    )
    expect(await assertGpu(browser)).toBe(browser)
    expect(seen).toEqual({ pages: 1, closed: 0 })
  })

  it('closes one that draws in software or not at all, and says what to do', async () => {
    for (const r of [
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)',
      null,
    ]) {
      const { browser, seen } = fake(r)
      await expect(assertGpu(browser)).rejects.toThrow(/has no GPU .*install Chrome.*cpu: true/)
      expect(seen.closed).toBe(1)
    }
  })

  it('closes one whose page cannot open', async () => {
    const { browser, seen } = fake(null)
    browser.newPage = async () => {
      throw new Error('gone')
    }
    await expect(assertGpu(browser)).rejects.toThrow('gone')
    expect(seen.closed).toBe(1)
  })
})
