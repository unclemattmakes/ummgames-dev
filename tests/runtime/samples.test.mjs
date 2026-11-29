/**
 * runtime/audio/samples.ts in node, with a fake audio context that "decodes" a piece into a
 * buffer as long as its bytes. The path is built at run time so this repo's own typecheck leaves
 * the TypeScript to runtime/tsconfig.json.
 */
import { describe, expect, it } from 'vitest'

/** @param {string} rel @returns {Promise<any>} */
const load = (rel) =>
  import(/* @vite-ignore */ new URL(`../../runtime/${rel}`, import.meta.url).href)

const { Samples, nextTake } = await load('audio/samples.ts')
const signal = await import('../../src/sfx/index.mjs')

/** A context whose buffers are their bytes' first value, as a number; a piece starting 255 fails. */
const ctx = {
  /** @param {ArrayBuffer} b */
  decodeAudioData: async (b) => {
    const first = new Uint8Array(b)[0] ?? 0
    if (first === 255) throw new Error('bad piece')
    return { id: first, length: b.byteLength }
  },
}

const bin = new Uint8Array([1, 1, 2, 2, 3, 255, 9, 9]).buffer
const CUES = {
  bin: 'sfx.bin',
  sounds: {
    clink: {
      takes: [
        { o: 0, n: 2 },
        { o: 2, n: 2 },
        { o: 4, n: 1 },
      ],
    },
    bell: { takes: [{ o: 6, n: 2, hz: 523.25 }] },
    broken: { takes: [{ o: 5, n: 1 }] },
    hum: { takes: [{ o: 4, n: 2 }], loop: true },
  },
}

describe('audio/samples', () => {
  it('picks the same as the tools do', () => {
    for (let n = 0; n < 6; n++)
      for (let last = -1; last < n; last++)
        for (const r of [0, 0.3, 0.71, 0.9999])
          expect(nextTake(n, last, () => r)).toBe(signal.nextTake(n, last, () => r))
  })

  it('decodes each sound and never picks the same take twice running', async () => {
    let r = 0
    const s = new Samples(CUES, { rand: () => (r = (r + 0.37) % 1) })
    expect(s.pick('clink')).toBeUndefined()
    await s.decode(ctx, bin)
    expect(s.has('clink')).toBe(true)
    // The broken piece is left out, and its sound with it.
    expect(s.has('broken')).toBe(false)
    expect(s.loaded).toBe(3)
    let last = -1
    for (let k = 0; k < 30; k++) {
      const id = s.pick('clink').buffer.id
      expect(id).not.toBe(last)
      last = id
    }
    expect(s.played.clink).toBe(30)
    expect(s.pick('bell').hz).toBe(523.25)
  })

  it('runs each piece through `process`, and only the keys asked', async () => {
    /** @type {string[]} */
    const seen = []
    const s = new Samples(CUES, {
      keys: ['bell', 'hum'],
      process: (/** @type {any} */ b, /** @type {string} */ key) => {
        seen.push(key)
        return { ...b, id: b.id * 10 }
      },
    })
    await s.decode(ctx, bin)
    expect(seen).toEqual(['bell', 'hum'])
    expect(s.has('clink')).toBe(false)
    expect(s.pick('bell').buffer.id).toBe(90)
  })

  it('loads the bin, and goes on without it when it will not load', async () => {
    const ok = new Samples(CUES)
    await ok.load(ctx, '/sfx.bin', { fetcher: async () => new Response(bin) })
    expect(ok.loaded).toBe(3)
    /** @type {unknown[]} */
    const errors = []
    const missing = new Samples(CUES)
    await missing.load(ctx, '/sfx.bin', {
      fetcher: async () => new Response('', { status: 404, statusText: 'Not Found' }),
      onError: (/** @type {unknown} */ e) => errors.push(e),
    })
    expect(missing.loaded).toBe(0)
    expect(String(errors[0])).toMatch(/404 Not Found/)
  })

  it('tunes a take to a note', () => {
    expect(Samples.rateFor({ hz: 523.25 }, 783.99)).toBeCloseTo(1.498, 3)
    expect(Samples.rateFor({ hz: 0 }, 783.99)).toBe(1)
  })
})
