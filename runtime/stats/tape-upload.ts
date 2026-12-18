// Session tapes in the page: cuts the tape a run is writing into pieces (tape-chunk.ts) and hands
// each to `send`. A piece goes `first` seconds into a run, then every `every` seconds, when the
// run ends, when the page hides, and when another run takes the screen. So a run a player walks
// away from is kept up to the moment they left.
//
// PAGE-SAFE with no DOM: the game adds the page's listeners and calls `hide`, and a unit test
// drives this with a plain clock. Imports only tape-chunk.ts.
//
// It knows a game's tape only through `TapeSource`, an adapter the game writes over its own
// recorder. Nothing here can fail the game: a run whose piece would break a limit is dropped, a
// source or a `markOf` that throws drops its run, and `send` is fire and forget.

import {
  bytesToBase64,
  CHUNK_MAX_BYTES,
  CHUNK_MAX_CMDS,
  CHUNK_MAX_RUN,
  CHUNK_MAX_SEQ,
  CHUNK_MAX_TICK_BYTES,
  CHUNK_MAX_WIDTH,
  CHUNK_VERSION,
  type Chunk,
  type ChunkMark,
  type ChunkWhy,
} from './tape-chunk'

/**
 * The tape one run is writing, as much of it as a piece needs. The game makes one adapter object
 * per run and passes that same object to `frame` every frame: the uploader tells runs apart by
 * the object's identity, so a new object is a new run.
 */
export interface TapeSource<H> {
  /** The stamp of the sim writing the tape. A name: letters, digits, `_`, `.`, `+`, `-`, at most 64. */
  readonly sim: string
  /** The bytes one step takes, a whole number 1 to 64. It must not change during a run. */
  readonly width: number
  /** How the run was set up, for the first piece. */
  head(): H
  /** Steps and choices written so far. */
  steps(): number
  cmds(): number
  /**
   * What was written after those counts: `width` bytes for each step since `fromSteps`, and each
   * choice since `fromCmds`. A copy, since the piece is built from it after the call returns.
   */
  cut(fromSteps: number, fromCmds: number): { ticks: Uint8Array; cmds: number[][] }
}

export interface TapeUploaderOptions<H, W> {
  /** The session id the play stats use, so a tape and its counts can be read together. */
  sid: string
  build: string
  /** Seconds, from any start. */
  now: () => number
  /** Where a piece goes, as its JSON text. Usually `(body) => post(url, body)` from client.ts. */
  send: (body: string) => void
  /**
   * Where a run stands, read from its world. `tick` must be the steps the sim has run, the same
   * count as `source.steps()`, or the Worker refuses the piece.
   */
  markOf: (w: W) => ChunkMark
  /** Seconds into a run before its first piece, and between the ones after. */
  first: number
  every: number
  /**
   * Checked before each cut. True drops the run: nothing more of it is sent. For a run that gained
   * something the game will not send.
   */
  stop?: (source: TapeSource<H>) => boolean
}

export interface TapeUploader<H, W> {
  /**
   * Once a frame, after its steps: the source of the run on screen (null for none), its world,
   * and whether the run is over.
   */
  frame(source: TapeSource<H> | null, world: W, over: boolean): void
  /** The page hid or is closing: what the tape has gained goes now. */
  hide(): void
  /** Pieces sent so far, for a test and a debug readout. */
  readonly sent: number
}

interface Held<H, W> {
  source: TapeSource<H>
  /** The world as of the last frame this run was on screen. */
  world: W
  run: number
  seq: number
  at: { steps: number; cmds: number }
  nextAt: number
  /** The run's end has gone. An endless run plays on and ends again. */
  ended: boolean
  /** Dropped: a piece broke a limit, `stop` said so, or the source threw. Nothing more is sent. */
  dead: boolean
}

export function createTapeUploader<H, W>(o: TapeUploaderOptions<H, W>): TapeUploader<H, W> {
  let held: Held<H, W> | null = null
  let runs = 0
  let sent = 0

  /** The next piece of `h` as its JSON text, null for nothing to send. Marks the run dead on a limit. */
  const pieceOf = (h: Held<H, W>, why: ChunkWhy): string | null => {
    const src = h.source
    if (o.stop?.(src)) {
      h.dead = true
      return null
    }
    const steps = src.steps() - h.at.steps
    const made = src.cmds() - h.at.cmds
    // Nothing new: only a run's end is worth saying, and only once something of the run has gone.
    if (steps === 0 && made === 0 && !(why === 'end' && h.seq > 0)) return null
    const width = src.width
    if (
      !Number.isInteger(width) ||
      width < 1 ||
      width > CHUNK_MAX_WIDTH ||
      steps < 0 ||
      made < 0 ||
      steps * width > CHUNK_MAX_TICK_BYTES ||
      made > CHUNK_MAX_CMDS ||
      h.seq > CHUNK_MAX_SEQ ||
      h.run > CHUNK_MAX_RUN
    ) {
      h.dead = true
      return null
    }
    const piece = src.cut(h.at.steps, h.at.cmds)
    // A source whose counts and bytes disagree would send a tape that cannot be joined.
    if (piece.ticks.length !== steps * width || piece.cmds.length !== made) {
      h.dead = true
      return null
    }
    const chunk: Chunk<H> = {
      v: CHUNK_VERSION,
      sid: o.sid,
      build: o.build,
      sim: src.sim,
      run: h.run,
      seq: h.seq,
      from: h.at.steps,
      steps,
      width,
      ticks: bytesToBase64(piece.ticks),
      cmds: piece.cmds,
      why,
      mark: o.markOf(h.world),
    }
    if (h.seq === 0) chunk.head = src.head()
    const body = JSON.stringify(chunk)
    // The Worker reads no more than this, so a longer piece would leave a hole in the tape.
    if (body.length > CHUNK_MAX_BYTES) {
      h.dead = true
      return null
    }
    h.at = { steps: h.at.steps + steps, cmds: h.at.cmds + made }
    h.seq++
    h.nextAt = o.now() + o.every
    return body
  }

  const cut = (h: Held<H, W>, why: ChunkWhy): void => {
    if (h.dead) return
    let body: string | null
    try {
      body = pieceOf(h, why)
    } catch {
      // The game's own source or `markOf` threw. The player must never notice.
      h.dead = true
      return
    }
    if (body === null) return
    sent++
    try {
      o.send(body)
    } catch {
      // The player must never notice.
    }
  }

  return {
    get sent() {
      return sent
    },
    frame(source, world, over) {
      if (source !== (held?.source ?? null)) {
        // Another run took the screen: the one before it is closed where it stood.
        if (held && !held.ended) cut(held, 'left')
        held = source
          ? {
              source,
              world,
              run: runs++,
              seq: 0,
              at: { steps: 0, cmds: 0 },
              nextAt: o.now() + o.first,
              ended: false,
              dead: false,
            }
          : null
      }
      if (!held) return
      held.world = world
      if (over) {
        if (!held.ended) cut(held, 'end')
        held.ended = true
        return
      }
      held.ended = false
      const now = o.now()
      if (now >= held.nextAt) {
        // Set here too: a piece with nothing new is not cut, and must not be tried again every frame.
        held.nextAt = now + o.every
        cut(held, 'tick')
      }
    },
    hide() {
      if (held && !held.ended) cut(held, 'hide')
    },
  }
}
