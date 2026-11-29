/**
 * A player's half of generated sound: the pieces `sfxTool` ships (`@ummgames/dev/sfx`), laid end
 * to end in one bin, and a cues list of each sound's pieces by byte offset and length. Each sound
 * has several pieces, and each pick is one other than the last, so a sound heard twenty times a
 * second still varies. A sound with no piece decoded yet picks nothing, so the game can fall back
 * to a synth and never waits on the bin.
 *
 * `nextTake` is pure. `Samples` needs a Web Audio context only to decode. Imports nothing.
 */

/** One piece of a sound: its bytes in the bin, and the note it sounds for a tuned sound. */
export interface SamplePiece {
  /** Byte offset in the bin. */
  o: number
  /** Byte length. */
  n: number
  /** The note a tuned piece sounds, Hz. */
  hz?: number
}

/** A sound's pieces, whether it is a loop, and any fields the game's tool added. */
export interface SampleCue {
  takes: readonly SamplePiece[]
  loop?: boolean
}

/** The cues file `sfxTool` ships: the bin's name, and each sound. */
export interface SampleCues {
  bin: string
  sounds: Readonly<Record<string, SampleCue>>
}

/** A take of `n` to play, other than `last` when there is a choice. `last` of -1 is none yet. */
export function nextTake(n: number, last: number, rand: () => number = Math.random): number {
  if (n <= 1) return 0
  const i = Math.floor(rand() * (n - 1)) % (n - 1)
  return i >= last && last >= 0 ? i + 1 : i
}

/** A decoded piece, and its note in Hz (0 when it has none). */
export interface SampleTake {
  buffer: AudioBuffer
  hz: number
}

export interface SamplesOptions {
  /** Draws for `pick`; default `Math.random`. */
  rand?: () => number
  /**
   * Runs over each decoded piece before it is kept, such as a bit crush or a trim in dB. Return
   * the buffer to keep.
   */
  process?: (buffer: AudioBuffer, key: string, ctx: BaseAudioContext) => AudioBuffer
  /** Which sounds to decode, in this order; default every sound in the cues. */
  keys?: readonly string[]
}

export class Samples {
  private readonly buffers = new Map<string, SampleTake[]>()
  private readonly last = new Map<string, number>()
  /** Picks by sound, for checks and a debug handle. */
  readonly played: Record<string, number> = {}

  constructor(
    readonly cues: SampleCues,
    private readonly options: SamplesOptions = {},
  ) {}

  /**
   * Decodes the bin's pieces, a sound at a time, so the first sounds can play before the last are
   * ready. A piece that will not decode is left out; its sound plays its other pieces.
   */
  async decode(ctx: BaseAudioContext, bin: ArrayBuffer): Promise<void> {
    const keys = this.options.keys ?? Object.keys(this.cues.sounds)
    for (const key of keys) {
      const cue = this.cues.sounds[key]
      if (!cue) continue
      const list: SampleTake[] = []
      for (const p of cue.takes) {
        try {
          let buffer = await ctx.decodeAudioData(bin.slice(p.o, p.o + p.n))
          if (this.options.process) buffer = this.options.process(buffer, key, ctx)
          list.push({ buffer, hz: p.hz ?? 0 })
        } catch {
          // Left out.
        }
      }
      if (list.length) this.buffers.set(key, list)
    }
  }

  /**
   * Fetches the bin from `url` and decodes it. A bin that will not load leaves every sound
   * unpicked; `onError` hears why. Resolves either way.
   */
  async load(
    ctx: BaseAudioContext,
    url: string,
    {
      fetcher = (u: string) => fetch(u),
      onError,
    }: {
      fetcher?: (url: string) => Promise<Response>
      onError?: (reason: unknown) => void
    } = {},
  ): Promise<void> {
    try {
      const r = await fetcher(url)
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`.trim())
      await this.decode(ctx, await r.arrayBuffer())
    } catch (err) {
      onError?.(err)
    }
  }

  /** Whether the sound has a piece decoded. */
  has(key: string): boolean {
    return this.buffers.has(key)
  }

  /** Sounds with a piece decoded. */
  get loaded(): number {
    return this.buffers.size
  }

  /** A take of the sound, other than the last one picked, or undefined while none is decoded. */
  pick(key: string): SampleTake | undefined {
    const list = this.buffers.get(key)
    if (!list?.length) return undefined
    const i = nextTake(list.length, this.last.get(key) ?? -1, this.options.rand)
    this.last.set(key, i)
    this.played[key] = (this.played[key] ?? 0) + 1
    return list[i]
  }

  /**
   * The playback rate that moves a tuned take to `hz`: 1 for a take with no note. A take at C5
   * asked for G5 plays at about 1.498.
   */
  static rateFor(take: SampleTake, hz: number): number {
    return take.hz > 0 && hz > 0 ? hz / take.hz : 1
  }
}
