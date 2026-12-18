// Session tapes: the shape of one piece of a run's tape, shared by the page that sends it
// (tape-upload.ts), the Worker that keeps it (tape-worker.ts) and `umm-dev tapes`, which reads the
// kept pieces back and joins them.
//
// SERVER-SAFE and PAGE-SAFE: no DOM, no imports. A Worker, node 22.18 and a browser all run it.
// `umm-dev tapes` loads the game's copy of this file as it is, so keep it free of imports and of
// syntax node cannot strip (no enum, no namespace, no parameter properties).
//
// A tape is how a run was set up (`head`), the input bytes of every step (`ticks`, `width` bytes a
// step) and the choices made between steps (`cmds`). A game with a deterministic sim plays the
// same run again from those three. The page sends the tape in pieces while the run is played, so
// a run the player walks away from is kept up to the moment they left. Each piece carries a mark:
// where the run stood after its last step, which a playback must match.
//
// The kit owns the envelope and its limits. The game owns `head`, through the check it passes to
// `parseChunk`, and the names in a mark. A piece is rebuilt from the fields named here and nothing
// else, so a field a client adds is never kept.
//
// A piece holds inputs and settings, never anything of the player. The session id is the play
// stats' own: random per page load and never stored.

/** Bump when the fields change; the Worker refuses any other. */
export const CHUNK_VERSION = 2
/** The most bytes the Worker reads. `sendBeacon` allows 64 KiB in flight per page. */
export const CHUNK_MAX_BYTES = 64 * 1024
/**
 * The most step bytes one piece carries: `steps * width`. That is 48,000 characters of base64,
 * which leaves room under `CHUNK_MAX_BYTES` for the choices, the mark and the first piece's head.
 * At 60 steps a second and 3 bytes a step it is 200 seconds of play.
 */
export const CHUNK_MAX_TICK_BYTES = 36_000
/** The most bytes one step takes. */
export const CHUNK_MAX_WIDTH = 64
/** The most choices one piece carries. */
export const CHUNK_MAX_CMDS = 400
/** The most numbers one choice holds, the step count before it included. */
export const CHUNK_MAX_CMD_LENGTH = 8
/** The largest number a choice holds after its step count. */
export const CHUNK_MAX_CMD_VALUE = 1_000_000
/** The most keys a mark holds, `tick` included. */
export const CHUNK_MAX_MARK_KEYS = 12
/** The most a session's runs and a run's pieces are counted to. */
export const CHUNK_MAX_RUN = 999
export const CHUNK_MAX_SEQ = 9999

/**
 * Where the run stood when a piece was cut: a playback must stand in the same place. `tick` is
 * the steps run so far. The rest is the game's: up to eleven more values, each a finite number or
 * a short string, under keys such as `score` or `phase`. The key `cmds` is taken: `joinChunks`
 * writes the count of choices there.
 */
export type ChunkMark = { tick: number } & Record<string, number | string>

/** Why a piece was cut. `tick`: the clock. `end`: the run is over. `hide`: the page hid. `left`: another run began. */
export const CHUNK_WHY = ['tick', 'end', 'hide', 'left'] as const
export type ChunkWhy = (typeof CHUNK_WHY)[number]

/** One piece. `H` is the game's own description of how a run was set up. */
export interface Chunk<H> {
  v: number
  /** The play stats' session id: 32 hex characters, random per page load, never stored. */
  sid: string
  /** The build, such as a git short hash. */
  build: string
  /** The stamp of the sim that made the steps. A tape plays only on that one. */
  sim: string
  /** This session's recorded runs, counted from 0. */
  run: number
  /** This run's pieces, counted from 0. */
  seq: number
  /** The steps the run held before this piece. */
  from: number
  /** The steps in this piece. */
  steps: number
  /** The bytes one step takes, 1 to `CHUNK_MAX_WIDTH`. The same in every piece of a run. */
  width: number
  /** The steps' bytes, in base64. Not compressed: a page that is closing has no time to. */
  ticks: string
  /**
   * The choices made in this piece. Each is 2 to 8 whole numbers: the steps run before it (the
   * run's count, not the piece's), then the game's own numbers, each 0 to 1,000,000.
   */
  cmds: number[][]
  why: ChunkWhy
  /** Where the run stood after the piece's last step and choice. */
  mark: ChunkMark
  /** In piece 0 only: how the run was set up, as the game's check kept it. */
  head?: H
}

/** A piece as the Worker keeps it: what it was sent, plus when and from where. */
export type StoredChunk<H> = Chunk<H> & {
  /** When the Worker took it, ISO 8601. */
  at: string
  /** The site the Worker matched its origin to. */
  site: string
}

/** The length of the base64 of `n` bytes, padded. */
export const base64Length = (n: number): number => Math.ceil(n / 3) * 4

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const within = (v: unknown, lo: number, hi: number): v is number => isInt(v) && v >= lo && v <= hi
const SID = /^[0-9a-f]{32}$/
const NAME = /^[\w.+-]{1,64}$/
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/
const MARK_KEY = /^[a-z][A-Za-z0-9]{0,15}$/
const MARK_TEXT = /^[\w .:-]*$/
const MARK_TEXT_MAX = 24

/** A mark rebuilt from its checked entries, or null. `tick` must be `at`. */
function markOf(o: unknown, at: number): ChunkMark | null {
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return null
  const keys = Object.keys(o)
  if (keys.length > CHUNK_MAX_MARK_KEYS) return null
  const m = o as Record<string, unknown>
  if (m.tick !== at) return null
  const out: ChunkMark = { tick: at }
  for (const k of keys) {
    if (k === 'tick') continue
    if (k === 'cmds' || !MARK_KEY.test(k)) return null
    const v = m[k]
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return null
    } else if (typeof v !== 'string' || v.length > MARK_TEXT_MAX || !MARK_TEXT.test(v)) return null
    out[k] = v
  }
  return out
}

/**
 * A piece rebuilt from plain data, or the reason it is refused. Only the fields named in `Chunk`
 * are kept. `head` is the game's own check of how a run was set up: it gets the first piece's
 * `head` as it was sent and returns what to keep of it, or null to refuse the piece. Return only
 * the fields you checked: the result is what the Worker stores.
 *
 * Reasons: `not a piece`, `bad version`, `bad sid`, `bad build`, `bad sim`, `bad count`,
 * `bad width`, `bad steps`, `bad ticks`, `bad length`, `bad why`, `bad cmds`, `bad cmd`,
 * `bad mark`, `bad head`, `head refused`.
 */
export function parseChunk<H>(o: unknown, head: (raw: unknown) => H | null): Chunk<H> | string {
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return 'not a piece'
  const c = o as Partial<Chunk<unknown>>
  if (c.v !== CHUNK_VERSION) return 'bad version'
  if (typeof c.sid !== 'string' || !SID.test(c.sid)) return 'bad sid'
  if (typeof c.build !== 'string' || !NAME.test(c.build)) return 'bad build'
  if (typeof c.sim !== 'string' || !NAME.test(c.sim)) return 'bad sim'
  if (!within(c.run, 0, CHUNK_MAX_RUN) || !within(c.seq, 0, CHUNK_MAX_SEQ)) return 'bad count'
  if (!within(c.width, 1, CHUNK_MAX_WIDTH)) return 'bad width'
  if (!within(c.from, 0, 1e8) || !within(c.steps, 0, CHUNK_MAX_TICK_BYTES)) return 'bad steps'
  if (c.steps * c.width > CHUNK_MAX_TICK_BYTES) return 'bad steps'
  if (typeof c.ticks !== 'string' || !BASE64.test(c.ticks)) return 'bad ticks'
  if (c.ticks.length !== base64Length(c.steps * c.width)) return 'bad length'
  if (typeof c.why !== 'string' || !(CHUNK_WHY as readonly string[]).includes(c.why))
    return 'bad why'
  if (!Array.isArray(c.cmds) || c.cmds.length > CHUNK_MAX_CMDS) return 'bad cmds'
  const cmds: number[][] = []
  let last = c.from
  for (const k of c.cmds as unknown[]) {
    if (!Array.isArray(k) || k.length < 2 || k.length > CHUNK_MAX_CMD_LENGTH) return 'bad cmd'
    const [at, ...rest] = k as unknown[]
    if (!within(at, last, c.from + c.steps)) return 'bad cmd'
    const kept: number[] = [at]
    for (const v of rest) {
      if (!within(v, 0, CHUNK_MAX_CMD_VALUE)) return 'bad cmd'
      kept.push(v)
    }
    last = at
    cmds.push(kept)
  }
  const mark = markOf(c.mark, c.from + c.steps)
  if (!mark) return 'bad mark'
  const out: Chunk<H> = {
    v: CHUNK_VERSION,
    sid: c.sid,
    build: c.build,
    sim: c.sim,
    run: c.run,
    seq: c.seq,
    from: c.from,
    steps: c.steps,
    width: c.width,
    ticks: c.ticks,
    cmds,
    why: c.why as ChunkWhy,
    mark,
  }
  if (c.seq === 0) {
    if (c.head === undefined || c.from !== 0) return 'bad head'
    const kept = head(c.head)
    if (kept === null) return 'head refused'
    out.head = kept
  } else if (c.head !== undefined) return 'bad head'
  return out
}

/** Where a piece is kept: `tapes/<UTC day>/<sid>/<run, 3 digits>-<seq, 4 digits>.json`. */
export function chunkKey(c: Pick<Chunk<unknown>, 'sid' | 'run' | 'seq'>, at: Date): string {
  const run = String(c.run).padStart(3, '0')
  const seq = String(c.seq).padStart(4, '0')
  return `tapes/${at.toISOString().slice(0, 10)}/${c.sid}/${run}-${seq}.json`
}

/** Bytes as base64, in the page, a Worker and node alike. */
export function bytesToBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192)
    s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(s)
}

/** Base64 back as bytes, or null when it is not base64. */
export function base64ToBytes(text: string): Uint8Array | null {
  try {
    const s = atob(text)
    const out = new Uint8Array(s.length)
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

/** A run put back together from its pieces. */
export interface Joined<H> {
  sid: string
  build: string
  sim: string
  run: number
  /** How the run was set up, from piece 0. */
  head: H
  /** The bytes one step takes. */
  width: number
  /** Every step's bytes, in order: `width` bytes a step. */
  ticks: Uint8Array
  cmds: number[][]
  /**
   * Each piece's mark, in order, with `cmds`: the count of choices made by the time it was cut. A
   * playback checks itself at each. A choice made at the same step, after the cut, belongs to the
   * next piece.
   */
  marks: (ChunkMark & { cmds: number })[]
  /** Why the last piece was cut: `end` is a run played out, anything else a run that was left. */
  why: ChunkWhy
  /** A piece was missing or did not fit: the tape stops before it. */
  short: boolean
}

/**
 * A run's pieces as one tape, or the reason they do not make one (`no first piece`). Pieces may
 * come in any order, and the same piece twice is taken once. A piece missing from the middle
 * stops the tape there: what came before it still plays, `short` is true and `why` is `left`.
 * The pieces must be one run's: the caller groups them by `sid` and `run`.
 */
export function joinChunks<H>(pieces: readonly Chunk<H>[]): Joined<H> | string {
  const sorted = [...pieces].sort((a, b) => a.seq - b.seq)
  const first = sorted[0]
  if (first?.seq !== 0 || first.head === undefined) return 'no first piece'
  const parts: Uint8Array[] = []
  const cmds: number[][] = []
  const marks: (ChunkMark & { cmds: number })[] = []
  let steps = 0
  let why: ChunkWhy = first.why
  let short = false
  let seq = 0
  for (const c of sorted) {
    // The same piece sent twice (a beacon and its retry) is taken once.
    if (c.seq === seq - 1) continue
    if (c.seq !== seq || c.from !== steps || c.width !== first.width || c.sim !== first.sim) {
      short = true
      break
    }
    const bytes = base64ToBytes(c.ticks)
    if (!bytes || bytes.length !== c.steps * c.width) {
      short = true
      break
    }
    parts.push(bytes)
    cmds.push(...c.cmds)
    marks.push({ ...c.mark, cmds: cmds.length })
    steps += c.steps
    why = c.why
    seq++
  }
  const ticks = new Uint8Array(steps * first.width)
  let at = 0
  for (const p of parts) {
    ticks.set(p, at)
    at += p.length
  }
  return {
    sid: first.sid,
    build: first.build,
    sim: first.sim,
    run: first.run,
    head: first.head,
    width: first.width,
    ticks,
    cmds,
    marks,
    why: short ? 'left' : why,
    short,
  }
}
