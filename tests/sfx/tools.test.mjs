/**
 * `sfxTool` and `musicTool` with the requests, Scribe and ffmpeg faked: what they make, keep,
 * skip and ship, in a scratch game folder.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { musicChunk, musicTool, RATE, sfxTool } from '../../src/sfx/index.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-dev-sfx-tools-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** A fake take: its file holds the name of the signal `decode` hands back for it. */
const SIGNALS = {
  /** One hit 20 ms in. */
  shot: () => {
    const x = new Float32Array(RATE / 2)
    for (let i = 0; i < RATE * 0.1; i++)
      x[Math.round(RATE * 0.02) + i] = 0.5 * Math.exp(-i / 800) * Math.sin(i / 3)
    return x
  },
  /** Three hits. */
  three: () => {
    const x = new Float32Array(RATE)
    for (const at of [0.05, 0.3, 0.6])
      for (let i = 0; i < RATE * 0.1; i++)
        x[Math.round(RATE * at) + i] = 0.6 * Math.exp(-i / 600) * Math.sin(i / 4)
    return x
  },
  /** A hit 400 ms in: late. */
  late: () => {
    const x = new Float32Array(RATE)
    for (let i = 0; i < RATE * 0.1; i++) x[Math.round(RATE * 0.4) + i] = 0.5 * Math.sin(i / 3)
    return x
  },
  /** Near silent. */
  quiet: () => new Float32Array(RATE / 2).fill(0.001),
  /** A sine at C6. */
  note: () =>
    Float32Array.from(
      { length: RATE / 2 },
      (_, i) => 0.5 * Math.sin((2 * Math.PI * 1046.5 * i) / RATE),
    ),
}

/** @param {Record<string, any>} [extra] */
function fakes(extra = {}) {
  /** @type {any[]} */
  const calls = []
  return {
    calls,
    io: {
      call: async (
        /** @type {string} */ method,
        /** @type {string} */ route,
        /** @type {any} */ body,
      ) => {
        calls.push({ method, route, body })
        return Buffer.from(String(body.text ?? 'music'))
      },
      transcribe: async (/** @type {string} */ file) => ({
        heard: fs.readFileSync(file, 'utf8').includes('laugh') ? '(laughing)' : '(clink)',
        speechEnds: 0,
        words: [],
      }),
      decode: (/** @type {string} */ file, /** @type {{ channels?: number }} */ o = {}) => {
        const name = /** @type {keyof typeof SIGNALS} */ (fs.readFileSync(file, 'utf8'))
        const x = (SIGNALS[name] ?? SIGNALS.shot)()
        return Array.from({ length: o.channels ?? 1 }, () => x.slice())
      },
      encode: (/** @type {Float32Array[]} */ chans) =>
        Buffer.alloc((chans[0]?.length ?? 0) % 997 || 1, chans.length),
      ...extra,
    },
  }
}

describe('sfxTool', () => {
  const root = path.join(tmp, 'game')
  const sounds = {
    clink: { prompt: 'shot', seconds: 0.5, takes: 2 },
    coins: { prompt: 'three', seconds: 1, slice: 0.2 },
    bell: { prompt: 'note', seconds: 0.5, takes: 1, note: true },
    late: { prompt: 'late', seconds: 1, takes: 1 },
    hush: { prompt: 'quiet', seconds: 0.5, takes: 1 },
    hum: { prompt: 'shot', seconds: 4, takes: 1, loop: true, hear: /clink/, wrong: /laugh/ },
    maybe: { prompt: 'shot', seconds: 0.5, takes: 1, trial: true },
  }
  const f = fakes()
  const tool = sfxTool({
    sounds,
    root,
    dir: 'audio/sfx',
    bin: 'public/audio/sfx.bin',
    cues: 'src/audio/sfx-takes.json',
    skip: ['audio/sfx/clink-2.mp3'],
    cue: (/** @type {string} */ key) => (key === 'bell' ? { tuned: true } : {}),
    log: () => {},
    io: f.io,
  })

  it('makes the takes of each sound, asking for a loop as one', async () => {
    await tool.make()
    expect(f.calls).toHaveLength(2 + 3 + 1 + 1 + 1 + 1 + 1)
    const loop = f.calls.find((c) => c.body.text === 'shot' && c.body.loop)
    expect(loop?.body).toMatchObject({
      duration_seconds: 4,
      loop: true,
      model_id: 'eleven_text_to_sound_v2',
    })
    expect(f.calls[0].route).toBe('/v1/sound-generation?output_format=mp3_44100_128')
    const m = tool.manifest()
    expect(m.sounds.clink?.takes.map((/** @type {any} */ t) => t.file)).toEqual([
      'audio/sfx/clink-1.mp3',
      'audio/sfx/clink-2.mp3',
    ])
    expect(fs.existsSync(path.join(root, 'audio/sfx/clink-1.mp3'))).toBe(true)
    // A RegExp does not go into the manifest.
    expect(m.sounds.hum).not.toHaveProperty('hear')
  })

  it('never makes a sound with takes again, unless named', async () => {
    const before = f.calls.length
    await tool.make()
    expect(f.calls.length).toBe(before)
    await tool.make(['bell'])
    expect(f.calls.length).toBe(before + 1)
    await expect(tool.make(['nope'])).rejects.toThrow(/No sound nope/)
  })

  it('checks the onset, peak and length of each take', () => {
    const m = tool.check()
    expect(m.sounds.clink?.takes[0]).toMatchObject({ ok: true, seconds: 0.5 })
    expect(m.sounds.clink?.takes[0]?.onset).toBeCloseTo(0.02, 2)
    expect(m.sounds.late?.takes[0]).toMatchObject({ ok: false })
    expect(m.sounds.hush?.takes[0]).toMatchObject({ ok: false })
    // A loop's onset is not held against it.
    expect(m.sounds.hum?.takes[0]?.onset).toBe(0)
  })

  it('marks a take heard wrong', async () => {
    fs.writeFileSync(path.join(root, 'audio/sfx/hum-1.mp3'), 'laugh')
    const m = await tool.hear(['hum'])
    expect(m.sounds.hum?.takes[0]).toMatchObject({ heard: '(laughing)', heardRight: false })
    expect(m.sounds.clink?.takes[0]?.heard).toBeUndefined()
  })

  it('ships what passed into one bin and a cues list', () => {
    const cues = tool.ship()
    expect(cues.bin).toBe('sfx.bin')
    // clink-2 is skipped, late and hush failed check, hum was heard wrong, maybe is a trial.
    expect(Object.keys(cues.sounds).sort()).toEqual(['bell', 'clink', 'coins'])
    expect(cues.sounds.clink?.takes).toHaveLength(1)
    // Three takes (the default) of three hits each.
    expect(cues.sounds.coins?.takes).toHaveLength(9)
    expect(cues.sounds.bell?.tuned).toBe(true)
    expect(cues.sounds.bell?.takes[0]?.hz).toBeCloseTo(1046.5, 0)
    // The pieces lie end to end.
    const all = Object.values(cues.sounds).flatMap((s) => s.takes)
    let o = 0
    for (const p of all) {
      expect(p.o).toBe(o)
      o += p.n
    }
    expect(fs.statSync(path.join(root, 'public/audio/sfx.bin')).size).toBe(o)
    const written = JSON.parse(fs.readFileSync(path.join(root, 'src/audio/sfx-takes.json'), 'utf8'))
    expect(written).toEqual(cues)
  })

  it('peak-matches each piece unless told not to', () => {
    /** @type {number[]} */
    const peaks = []
    const io = fakes({
      encode: (/** @type {Float32Array[]} */ chans) => {
        peaks.push(Math.max(...chans.flatMap((c) => [...c].map(Math.abs))))
        return Buffer.alloc(4)
      },
    }).io
    const opts = {
      sounds,
      root,
      dir: 'audio/sfx',
      bin: 'public/audio/sfx.bin',
      cues: 'src/audio/sfx-takes.json',
      log: () => {},
      io,
    }
    sfxTool(opts).ship()
    for (const p of peaks) expect(20 * Math.log10(p)).toBeCloseTo(-1, 3)
    peaks.length = 0
    sfxTool({ ...opts, peak: null }).ship()
    expect(Math.max(...peaks)).toBeLessThan(0.7)
  })

  it('runs from the command line', async () => {
    /** @type {string[]} */
    const lines = []
    const t = sfxTool({
      sounds,
      root,
      dir: 'audio/sfx',
      bin: 'b.bin',
      cues: 'c.json',
      log: (/** @type {string} */ l) => lines.push(l),
      io: f.io,
    })
    const code = process.exitCode
    await t.run(['nope'])
    expect(process.exitCode).toBe(1)
    process.exitCode = code
    expect(lines[0]).toMatch(/usage: make/)
  })

  it('needs its paths', () => {
    expect(() => sfxTool({ sounds })).toThrow(/needs/)
  })
})

describe('musicChunk', () => {
  it('puts the tempo first and keeps out voices', () => {
    const c = musicChunk({
      text: 'x'.repeat(300),
      seconds: 70,
      bpm: 104,
      styles: ['march'],
      negative: ['synth'],
    })
    expect(c.text).toHaveLength(200)
    expect(c.duration_ms).toBe(70000)
    expect(c.positive_styles).toEqual(['104 BPM', 'march'])
    expect(c.negative_styles).toEqual(['vocals', 'singing', 'synth'])
    expect(musicChunk({ text: 'a', seconds: 1, vocals: true }).negative_styles).toEqual([])
  })
})

describe('musicTool', () => {
  const root = path.join(tmp, 'music-game')
  /** A click track at 112 BPM with an intro and an ending, and a sting that rings 2 s. */
  const click = () => {
    const x = new Float32Array(RATE * 18)
    const beat = 60 / 112
    for (let k = 0; 1.2 + k * beat < 17; k++)
      for (let i = 0; i < RATE * 0.08; i++)
        x[Math.round(RATE * (1.2 + k * beat)) + i] =
          (k % 4 ? 0.3 : 0.6) * Math.exp(-i / 500) * Math.sin(i / 4)
    return x
  }
  const sting = () =>
    Float32Array.from({ length: RATE * 3 }, (_, i) => (i < RATE * 2 ? 0.4 * Math.sin(i / 9) : 0))
  /** @type {any[]} */
  const encoded = []
  const f = fakes({
    decode: (/** @type {string} */ file) => {
      const x = file.includes('march') ? click() : sting()
      return [x, x.slice()]
    },
    encode: (/** @type {Float32Array[]} */ chans, /** @type {{ out?: string }} */ o) => {
      encoded.push({ chans, out: o.out })
      return Buffer.alloc(8)
    },
  })
  const tool = musicTool({
    pieces: {
      march: {
        kind: 'loop',
        bpm: 108,
        chunks: [musicChunk({ text: 'march', seconds: 30, bpm: 108 })],
      },
      win: { kind: 'sting', chunks: [musicChunk({ text: 'win', seconds: 5 })], model: 'music_v1' },
    },
    root,
    dir: 'audio/music',
    out: 'public/audio',
    list: 'src/audio/music.json',
    log: () => {},
    io: f.io,
  })

  it('makes each piece once, with its own model when it names one', async () => {
    await tool.make()
    await tool.make()
    expect(f.calls).toHaveLength(2)
    expect(f.calls.map((c) => c.body.model_id).sort()).toEqual(['music_v1', 'music_v2_5'])
    expect(f.calls[0].body.composition_plan.chunks[0].type).toBe('generation')
  })

  it('bakes a loop on the beat played and trims a sting', { timeout: 20_000 }, () => {
    const list = /** @type {any} */ (tool.ship())
    expect(list.march.bpm).toBeCloseTo(112, 1)
    const bar = (4 * 60) / 112
    expect(list.march.loop / bar).toBeCloseTo(Math.round(list.march.loop / bar), 3)
    expect(list.win.seconds).toBeGreaterThan(2)
    expect(list.win.seconds).toBeLessThan(2.11)
    expect(encoded.map((e) => path.basename(e.out)).sort()).toEqual(['march.mp3', 'win.mp3'])
    expect(JSON.parse(fs.readFileSync(path.join(root, 'src/audio/music.json'), 'utf8'))).toEqual(
      list,
    )
  })
})
