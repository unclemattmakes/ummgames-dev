// @ts-check
/**
 * The two tools a game runs to make and ship its generated sound: `sfxTool` for sound effects
 * (`/v1/sound-generation`) and `musicTool` for music (`/v1/music`). Each keeps a manifest of the
 * takes it made beside them, so a heard take is never lost to a second run, and each ships what
 * passed into the files the page plays. A game's own script keeps its prompts, its SKIP list and
 * its paths, and calls `run(process.argv.slice(2))`.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { measure as meter } from '../audio/meter.mjs'
import { master } from '../audio/mix.mjs'
import { findGameRoot } from '../config.mjs'
import { call as elevenCall, transcribe as elevenTranscribe } from '../voice/eleven.mjs'
import { packBins, writeBins } from '../voice/takes.mjs'
import { inPool } from '../voice/words.mjs'
import { decode as ffDecode, encode as ffEncode } from './codec.mjs'
import {
  bakeLoop,
  inspect,
  mono,
  peakMatch,
  pitch,
  RATE,
  slice,
  trim,
  trimSting,
} from './signal.mjs'

/** The sound-effects model: `eleven_text_to_sound_v2`. */
export const SFX_MODEL = 'eleven_text_to_sound_v2'
/** The music model: `music_v2_5`. */
export const MUSIC_MODEL = 'music_v2_5'
/** The most characters `/v1/music` takes in a chunk's text: 200. */
export const MUSIC_TEXT_MAX = 200

/**
 * @typedef {{
 *   call?: typeof elevenCall,
 *   transcribe?: typeof elevenTranscribe,
 *   decode?: typeof ffDecode,
 *   encode?: typeof ffEncode,
 * }} Io
 */

/** @param {string} file @param {any} fallback */
function readJson(file, fallback) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback
}
/** @param {string} file @param {unknown} v @param {number} [indent] */
function writeJson(file, v, indent = 2) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(v, null, indent)}\n`)
}
/** A path relative to the root, with forward slashes, as the manifest keeps it. @param {string} p */
const posix = (p) => p.replaceAll('\\', '/')

/**
 * @param {Record<string, any>} options
 */
export function sfxTool(options) {
  const {
    sounds,
    dir,
    bin,
    cues,
    skip = [],
    root = findGameRoot(),
    model = SFX_MODEL,
    takes: takesEach = 3,
    influence = 0.6,
    format = 'mp3_44100_128',
    peak = -1,
    bitrate = {},
    pool = 4,
    quietDb = -30,
    lateOnset = 0.25,
    cue = () => ({}),
    log = console.log,
    io = {},
  } = options
  if (!sounds || !dir || !bin || !cues) throw new Error('sfxTool needs sounds, dir, bin and cues')
  const rates = { shot: '64k', loop: '48k', stereo: '96k', ...bitrate }
  /** @type {Required<Io>} */
  const x = {
    call: elevenCall,
    transcribe: elevenTranscribe,
    decode: ffDecode,
    encode: ffEncode,
    ...io,
  }
  const skipped = new Set(skip)
  const manifestFile = path.join(root, dir, 'manifest.json')
  const at = (/** @type {string} */ f) => path.join(root, f)

  const manifest = () => readJson(manifestFile, { model, sounds: {} })
  const save = (/** @type {any} */ m) => writeJson(manifestFile, m)

  /** @param {string[]} [keys] */
  async function make(keys = []) {
    const m = manifest()
    /** @type {(() => Promise<void>)[]} */
    const jobs = []
    const todo = keys.length ? keys : Object.keys(sounds).filter((k) => !m.sounds[k]?.takes?.length)
    for (const key of todo) {
      const s = sounds[key]
      if (!s) throw new Error(`No sound ${key}`)
      const { hear: _h, wrong: _w, ...kept } = s
      const count = s.takes ?? takesEach
      m.sounds[key] = { ...kept, takes: [] }
      for (let n = 1; n <= count; n++)
        jobs.push(async () => {
          const bytes = await x.call(
            'POST',
            `/v1/sound-generation?output_format=${format}`,
            {
              text: s.prompt,
              model_id: model,
              duration_seconds: s.seconds,
              prompt_influence: s.influence ?? influence,
              ...(s.loop ? { loop: true } : {}),
            },
            { root },
          )
          const file = posix(path.join(dir, `${key}-${n}.mp3`))
          fs.mkdirSync(path.dirname(at(file)), { recursive: true })
          fs.writeFileSync(at(file), bytes)
          m.sounds[key].takes[n - 1] = { file }
          log(`${key} ${n}: ${file}`)
        })
    }
    await inPool(jobs, pool, async (job) => {
      await job()
      save(m)
    })
    save(m)
    return m
  }

  function check() {
    const m = manifest()
    for (const [key, s] of Object.entries(m.sounds))
      for (const t of /** @type {any[]} */ (s.takes)) {
        const r = inspect(x.decode(at(t.file), { channels: 2 }))
        t.peakDb = Number(r.peakDb.toFixed(1))
        t.onset = sounds[key]?.loop ? 0 : Number(r.onset.toFixed(3))
        t.seconds = Number(r.seconds.toFixed(3))
        t.ok = t.peakDb > quietDb && t.onset < lateOnset
        log(
          `${t.ok ? 'ok  ' : 'BAD '} ${t.file}: peak ${t.peakDb} dB, onset ${t.onset.toFixed(3)} s, ${t.seconds.toFixed(2)} s`,
        )
      }
    save(m)
    return m
  }

  /** @param {string[]} [keys] */
  async function hear(keys = []) {
    const m = manifest()
    const list = Object.entries(m.sounds)
      .filter(([k]) => !keys.length || keys.includes(k))
      .flatMap(([key, s]) => /** @type {any[]} */ (s.takes).map((t) => ({ key, t })))
    await inPool(list, pool, async ({ key, t }) => {
      t.heard = (
        await x.transcribe(at(t.file), { root, fields: { tag_audio_events: 'true' } })
      ).heard
      const s = sounds[key] ?? {}
      if (s.hear || s.wrong) {
        t.heardRight = (!s.hear || s.hear.test(t.heard)) && !s.wrong?.test(t.heard)
        log(`${t.heardRight ? 'ok  ' : 'ODD '} ${t.file}: ${t.heard}`)
      } else log(`${t.file}: ${t.heard}`)
    })
    save(m)
    return m
  }

  function ship() {
    const m = manifest()
    const binName = path.basename(bin)
    /** @type {{ bin: string, key: string, bytes: Uint8Array, hz?: number }[]} */
    const pieces = []
    /** @type {Record<string, { count: number, extra: object }>} */
    const order = {}
    for (const [key, s] of Object.entries(m.sounds)) {
      const want = sounds[key]
      if (!want || want.trial || skipped.has(key)) continue
      const kept = /** @type {any[]} */ (s.takes).filter(
        (t) => t && t.ok !== false && t.heardRight !== false && !skipped.has(t.file),
      )
      if (!kept.length) continue
      let count = 0
      const add = (/** @type {Float32Array[]} */ chans, /** @type {string} */ rate, hz = 0) => {
        const out = peak === null ? chans : peakMatch(chans, peak)
        const bytes = x.encode(out, { bitrate: rate })
        pieces.push({ bin: binName, key: `${key}#${count++}`, bytes, ...(hz ? { hz } : {}) })
      }
      const channels = want.stereo ? 2 : 1
      const shotRate = want.stereo ? rates.stereo : rates.shot
      for (const t of kept) {
        const chans = x.decode(at(t.file), { channels })
        if (want.loop) add(chans, rates.loop)
        else if (want.slice)
          for (const { hit } of slice(mono(chans), want.slice)) add([hit], rates.shot)
        else {
          const { out } = trim(chans)
          if (!out[0]?.length) continue
          add(out, shotRate, want.note ? Number(pitch(mono(out)).toFixed(2)) : 0)
        }
      }
      order[key] = { count, extra: { ...(want.loop ? { loop: true } : {}), ...cue(key, want) } }
      const hz = pieces.slice(-count).flatMap((p) => (p.hz ? [p.hz] : []))
      log(
        `${key}: ${count} pieces from ${kept.length} takes${hz.length ? `, at ${hz.join(', ')} Hz` : ''}`,
      )
    }
    const packed = packBins(pieces, { bin: false })
    /** @type {Record<string, any>} */
    const out = {}
    for (const [key, { count, extra }] of Object.entries(order))
      out[key] = {
        takes: Array.from({ length: count }, (_, i) => packed.cues[`${key}#${i}`]),
        ...extra,
      }
    writeBins(path.dirname(at(bin)), { [binName]: packed.bins[binName] ?? new Uint8Array(0) })
    const list = { bin: binName, sounds: out }
    writeJson(at(cues), list, 1)
    const size = packed.bins[binName]?.length ?? 0
    log(
      `${Object.keys(out).length} sounds in ${binName}, ${(size / 1024).toFixed(0)} KB${peak === null ? '' : ` (peaks at ${peak} dBFS)`}`,
    )
    return list
  }

  const usage = 'usage: make [key...] | check | hear [key...] | ship'
  /** @param {string[]} argv */
  async function run(argv) {
    const [cmd, ...args] = argv
    if (cmd === 'make') return make(args)
    if (cmd === 'check') return check()
    if (cmd === 'hear') return hear(args)
    if (cmd === 'ship') return ship()
    log(usage)
    process.exitCode = 1
  }

  return { make, check, hear, ship, run, manifest, usage }
}

/**
 * One generation chunk of a composition plan: the text cut to MUSIC_TEXT_MAX, `seconds` long, the
 * BPM first among the positive styles and `vocals` and `singing` first among the negative ones.
 * @param {{ text: string, seconds: number, bpm?: number, styles?: string[], negative?: string[], vocals?: boolean }} c
 */
export function musicChunk({ text, seconds, bpm, styles = [], negative = [], vocals = false }) {
  return {
    type: 'generation',
    text: text.slice(0, MUSIC_TEXT_MAX),
    duration_ms: Math.round(seconds * 1000),
    positive_styles: [...(bpm ? [`${bpm} BPM`] : []), ...styles],
    negative_styles: [...(vocals ? [] : ['vocals', 'singing']), ...negative],
  }
}

/**
 * @param {Record<string, any>} options
 */
export function musicTool(options) {
  const {
    pieces,
    dir,
    out: outDir,
    list: listFile,
    skip = [],
    root = findGameRoot(),
    model = MUSIC_MODEL,
    format = 'mp3_44100_128',
    lufs = -14,
    ceiling = -1.5,
    bitrate = '80k',
    loop: loopOptions = {},
    pool = 2,
    log = console.log,
    io = {},
  } = options
  if (!pieces || !dir || !outDir || !listFile)
    throw new Error('musicTool needs pieces, dir, out and list')
  /** @type {Required<Io>} */
  const x = {
    call: elevenCall,
    transcribe: elevenTranscribe,
    decode: ffDecode,
    encode: ffEncode,
    ...io,
  }
  const skipped = new Set(skip)
  const manifestFile = path.join(root, dir, 'manifest.json')
  const at = (/** @type {string} */ f) => path.join(root, f)
  const manifest = () => readJson(manifestFile, { model, pieces: {} })
  const save = (/** @type {any} */ m) => writeJson(manifestFile, m)

  /** @param {string[]} [keys] */
  async function make(keys = []) {
    const m = manifest()
    const todo = keys.length ? keys : Object.keys(pieces).filter((k) => !m.pieces[k]?.file)
    await inPool(todo, pool, async (key) => {
      const p = pieces[key]
      if (!p) throw new Error(`No piece ${key}`)
      const bytes = await x.call(
        'POST',
        `/v1/music?output_format=${format}`,
        {
          composition_plan: p.plan ?? { chunks: p.chunks },
          model_id: p.model ?? model,
        },
        { root },
      )
      const file = posix(path.join(dir, `${key}.mp3`))
      fs.mkdirSync(path.dirname(at(file)), { recursive: true })
      fs.writeFileSync(at(file), bytes)
      m.pieces[key] = { model: p.model ?? model, ...p, file }
      save(m)
      log(`${key}: ${file}`)
    })
    return m
  }

  /** @param {string} key */
  async function stems(key) {
    const m = manifest()
    const piece = m.pieces[key]
    if (!piece) throw new Error(`No piece ${key}; run make ${key}`)
    const form = new FormData()
    form.append(
      'file',
      new Blob([fs.readFileSync(at(piece.file))], { type: 'audio/mpeg' }),
      `${key}.mp3`,
    )
    const zip = await x.call('POST', `/v1/music/stem-separation?output_format=${format}`, form, {
      root,
    })
    const rel = posix(path.join(dir, `${key}-stems`))
    const out = at(rel)
    fs.mkdirSync(out, { recursive: true })
    const zipFile = path.join(out, 'stems.zip')
    fs.writeFileSync(zipFile, zip)
    // Windows' own tar reads zips; Git Bash's tar, often first on the path, does not.
    if (process.platform === 'win32')
      execFileSync(path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tar.exe'), [
        '-xf',
        zipFile,
        '-C',
        out,
      ])
    else execFileSync('unzip', ['-o', zipFile, '-d', out])
    const files = fs
      .readdirSync(out, { recursive: true })
      .map(String)
      .filter((f) => f.endsWith('.mp3'))
    piece.stems = files.map((f) => `${rel}/${posix(f)}`)
    save(m)
    log(`${key}: ${piece.stems.length} stems: ${files.join(', ')}`)
    return piece.stems
  }

  /** @param {Float32Array[]} chans */
  function level(chans) {
    const { out, cut } = master(chans, { target: lufs, ceiling, sampleRate: RATE })
    const r = meter(out, RATE)
    log(
      `  levelled to ${r.integrated.toFixed(1)} LUFS, peak ${r.truePeak.toFixed(1)} dBTP, limiter ${cut.toFixed(1)} dB`,
    )
    return out
  }

  function ship() {
    const m = manifest()
    /** @type {Record<string, any>} */
    const list = {}
    for (const [key, p] of Object.entries(m.pieces)) {
      const want = pieces[key]
      if (!want || skipped.has(key)) continue
      const chans = x.decode(at(p.file), { channels: 2 })
      const file = `${key}.mp3`
      const dest = path.join(at(outDir), file)
      if ((want.kind ?? p.kind) === 'loop') {
        const b = bakeLoop(chans, want.bpm, loopOptions)
        x.encode(level(b.out), { bitrate, out: dest })
        list[key] = { file, loop: Number(b.seconds.toFixed(5)), bpm: Number(b.bpm.toFixed(2)) }
        log(
          `${key}: ${b.bars} bars at ${b.bpm.toFixed(1)} BPM (asked ${want.bpm}) from ${b.start.toFixed(2)} s, a ${b.seconds.toFixed(2)} s loop`,
        )
      } else {
        const t = trimSting(chans)
        x.encode(level(t.out), { bitrate, out: dest })
        list[key] = { file, seconds: Number(t.seconds.toFixed(3)) }
        log(`${key}: a ${t.seconds.toFixed(2)} s sting`)
      }
    }
    writeJson(at(listFile), list, 1)
    return list
  }

  const usage = 'usage: make [key...] | stems <key> | ship'
  /** @param {string[]} argv */
  async function run(argv) {
    const [cmd, ...args] = argv
    if (cmd === 'make') return make(args)
    if (cmd === 'stems' && args[0]) return stems(args[0])
    if (cmd === 'ship') return ship()
    log(usage)
    process.exitCode = 1
  }

  return { make, stems, ship, run, manifest, usage }
}
