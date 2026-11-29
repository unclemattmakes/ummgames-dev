/**
 * `@ummgames/dev/sfx`: a game's generated sound effects and music. ElevenLabs takes made from a
 * prompt table and kept in a manifest, checked, heard, cut into pieces, peak-matched, pitched,
 * baked into loops on the beat, and shipped into a bin of pieces with a cues list, the format
 * `runtime/audio/samples.ts` plays. See docs/sfx.md.
 */

import type { call, transcribe } from '../voice/index.js'

/** Rate every signal function assumes unless given one: 44100. */
export declare const RATE: number
/** Onset hops a second in `onsets` and `tempo`: 100. */
export declare const ONSET_HOPS: number
/** `eleven_text_to_sound_v2`. */
export declare const SFX_MODEL: string
/** `music_v2_5`. */
export declare const MUSIC_MODEL: string
/** The most characters `/v1/music` takes in a chunk's text: 200. */
export declare const MUSIC_TEXT_MAX: number

/** The largest absolute sample. */
export declare function peakOf(x: ArrayLike<number>): number
/** dBFS of a linear gain; silence is -180. */
export declare function dbOf(g: number): number
/** The channels mixed to one by their mean; one channel comes back as itself. */
export declare function mono(chans: Float32Array[]): Float32Array

/**
 * A take's peak in dBFS over every channel, its onset (seconds to the first sample over `onsetDb`,
 * default -40) and its length in seconds.
 */
export declare function inspect(
  chans: Float32Array[],
  options?: { rate?: number; onsetDb?: number },
): { peakDb: number; onset: number; seconds: number }

/** Copies scaled together so the loudest sample sits at `db` dBFS (default -1). Silence is unchanged. */
export declare function peakMatch(chans: Float32Array[], db?: number): Float32Array[]

/** A copy faded `inS` seconds in and over its last `outShare` out, on a square curve. */
export declare function fade(
  x: Float32Array,
  inS: number,
  outShare: number,
  options?: { rate?: number },
): Float32Array

/**
 * A one-shot from its first sample within `headDb` (default 45) of its peak, less `pre` seconds
 * (default 0.001), to its last sample within `tailDb` (default 55) of it; faded 1 ms in and over
 * its last tenth out. A head never counts a sample under -50 dBFS. `from` is where the cut starts,
 * seconds. Silence comes back as empty channels.
 */
export declare function trim(
  chans: Float32Array[],
  options?: { rate?: number; headDb?: number; tailDb?: number; pre?: number },
): { out: Float32Array[]; from: number }

/**
 * Single hits cut from a take of several: an onset is a 5 ms hop four times the energy of the
 * three before it, over a hundredth of the loudest, 40 ms after the last. Each hit runs to the
 * next onset or `max` seconds. A hit under 30 ms, or under a fifth of the take's peak, is left
 * out. At most `most` (default 5). `at` is where each starts, seconds.
 */
export declare function slice(
  x: Float32Array,
  max: number,
  options?: { rate?: number; most?: number },
): { hit: Float32Array; at: number }[]

/**
 * The strongest pitch, Hz, in the first `window` seconds (default 0.4): each semitone from MIDI
 * `low` (60) to `high` (108) by Goertzel, then refined to the cent.
 */
export declare function pitch(
  x: Float32Array,
  options?: { rate?: number; window?: number; low?: number; high?: number },
): number

/** Onset strength in 10 ms hops: the rise in log energy from hop to hop. */
export declare function onsets(chans: Float32Array[], options?: { rate?: number }): Float32Array

/**
 * The beat played, within `spread` (default 0.08) of `bpm`, by autocorrelation of `o`; and the
 * grid's start, the best-aligned hop in the first beat after `from` seconds (default 1).
 */
export declare function tempo(
  o: Float32Array,
  bpm: number,
  options?: { from?: number; spread?: number },
): { beat: number; start: number; bpm: number }

/**
 * A seamless loop from a long music take: from the grid's start, a whole number of bars of
 * `beats` (default 4) leaving `tail` seconds (default 4) unused, the next bar crossfaded over the
 * first at equal power. Throws when there is not room for one bar.
 */
export declare function bakeLoop(
  chans: Float32Array[],
  bpm: number,
  options?: { rate?: number; from?: number; tail?: number; beats?: number; spread?: number },
): { out: Float32Array[]; seconds: number; bpm: number; bars: number; start: number }

/**
 * A sting cut two `window`s (default 0.05 s) past the last window with a sample over `floor`
 * (default 0.003), faded out over `fadeS` (default 0.08 s).
 */
export declare function trimSting(
  chans: Float32Array[],
  options?: { rate?: number; window?: number; floor?: number; fadeS?: number },
): { out: Float32Array[]; seconds: number }

/** A take of `n` to play, other than `last` when there is a choice. The runtime player's rule. */
export declare function nextTake(n: number, last: number, rand?: () => number): number

/** A file as `channels` (default 1) channels of floats at `rate` (default 44100), by ffmpeg. */
export declare function decode(
  file: string,
  options?: { channels?: number; rate?: number; ffmpeg?: string },
): Float32Array[]

/** Channels encoded as an mp3 at `bitrate` (default `64k`); with `out`, also written there. */
export declare function encode(
  chans: Float32Array[],
  options?: { rate?: number; bitrate?: string; out?: string; ffmpeg?: string },
): Buffer

/** What the tools call out to; a test passes fakes. */
export interface SfxIo {
  call?: typeof call
  transcribe?: typeof transcribe
  decode?: typeof decode
  encode?: typeof encode
}

/** One sound in a game's prompt table. */
export interface SoundSpec {
  prompt: string
  /** The take's length asked for. */
  seconds: number
  /** Takes to make; default the tool's `takes`. */
  takes?: number
  /** How closely the take follows the prompt, 0 to 1; default the tool's `influence`. */
  influence?: number
  /** A seamless loop: asked of the API as one, shipped whole. */
  loop?: boolean
  /** Cut each take into its single hits, each at most this many seconds. */
  slice?: number
  /** Measure the pitch of each piece into its cue's `hz`. */
  note?: boolean
  /** Ship in two channels (default one). */
  stereo?: boolean
  /** `hear` marks a take right only if Scribe's tags match this. */
  hear?: RegExp
  /** `hear` marks a take wrong if Scribe's tags match this. */
  wrong?: RegExp
  /** Made and checked, never shipped. */
  trial?: boolean
  [extra: string]: unknown
}

/** One take in the manifest. `check` fills the numbers and `ok`; `hear` fills `heard`. */
export interface TakeRecord {
  file: string
  peakDb?: number
  onset?: number
  seconds?: number
  ok?: boolean
  heard?: string
  heardRight?: boolean
}

/** A shipped piece: byte offset and length in the bin, and the pitch of a `note` sound. */
export interface PieceCue {
  o: number
  n: number
  hz?: number
}

/** The cues file `ship` writes and `runtime/audio/samples.ts` reads. */
export interface SampleCues {
  bin: string
  sounds: Record<string, { takes: PieceCue[]; loop?: boolean; [extra: string]: unknown }>
}

export interface SfxToolOptions {
  sounds: Record<string, SoundSpec>
  /** The takes and their manifest.json, from the root: `audio/sfx`. */
  dir: string
  /** The bin shipped, from the root: `public/audio/sfx.bin`. */
  bin: string
  /** The cues file shipped, from the root: `src/audio/sfx-takes.json`. */
  cues: string
  /** Take files (`audio/sfx/x-2.mp3`) or sound keys left out of `ship`. */
  skip?: Iterable<string>
  /** Default the game's root. */
  root?: string
  /** Default SFX_MODEL. */
  model?: string
  /** Takes a sound, default 3. */
  takes?: number
  /** Default 0.6. */
  influence?: number
  /** Default `mp3_44100_128`. */
  format?: string
  /** dBFS every piece is peak-matched to, default -1; `null` ships each take at its own level. */
  peak?: number | null
  /** Default `{ shot: '64k', loop: '48k', stereo: '96k' }`. */
  bitrate?: { shot?: string; loop?: string; stereo?: string }
  /** Requests at once, default 4. */
  pool?: number
  /** `check` fails a take whose peak is at or under this, dBFS. Default -30. */
  quietDb?: number
  /** `check` fails a one-shot whose onset is at or past this, seconds. Default 0.25. */
  lateOnset?: number
  /** More fields for a sound's cue, such as the synth cue it replaces. */
  cue?: (key: string, sound: SoundSpec) => Record<string, unknown>
  /** Default `console.log`. */
  log?: (line: string) => void
  io?: SfxIo
}

export interface SfxManifest {
  model: string
  sounds: Record<string, Omit<SoundSpec, 'takes'> & { takes: TakeRecord[] }>
}

/**
 * The sound-effects tool. `make(keys)` makes the takes of every sound with none yet, or of the
 * sounds named, remade from take 1. `check` reads each take's peak, onset and length and marks it
 * `ok`. `hear(keys)` has Scribe tag each take's audio events. `ship` trims, slices, pitches and
 * peak-matches every take that passed and is not skipped, into `bin` and `cues`.
 * `run(argv)` is the command line: `make [key...] | check | hear [key...] | ship`.
 */
export declare function sfxTool(options: SfxToolOptions): {
  make(keys?: string[]): Promise<SfxManifest>
  check(): SfxManifest
  hear(keys?: string[]): Promise<SfxManifest>
  ship(): SampleCues
  run(argv: string[]): Promise<unknown>
  manifest(): SfxManifest
  usage: string
}

/** One generation chunk of a `/v1/music` composition plan. */
export interface MusicChunk {
  type: 'generation'
  text: string
  duration_ms: number
  positive_styles: string[]
  negative_styles: string[]
}

/**
 * A chunk: `text` cut to MUSIC_TEXT_MAX, `bpm` first among the styles, and `vocals` and
 * `singing` first among the negative ones unless `vocals` is true.
 */
export declare function musicChunk(c: {
  text: string
  seconds: number
  bpm?: number
  styles?: string[]
  negative?: string[]
  vocals?: boolean
}): MusicChunk

/** One piece in a game's music table. */
export interface MusicSpec {
  /** A loop is baked on the beat; a sting is cut where its sound ends. */
  kind: 'loop' | 'sting'
  /** The tempo asked for; a loop needs it. */
  bpm?: number
  chunks?: MusicChunk[]
  /** A whole composition plan, in place of `chunks`. */
  plan?: unknown
  /** Default the tool's `model`. */
  model?: string
  [extra: string]: unknown
}

export interface MusicToolOptions {
  pieces: Record<string, MusicSpec>
  /** The takes and their manifest.json, from the root: `audio/music`. */
  dir: string
  /** Where the shipped mp3s go, from the root: `public/audio`. */
  out: string
  /** The list shipped, from the root: `src/audio/music.json`. */
  list: string
  /** Piece keys left out of `ship`. */
  skip?: Iterable<string>
  root?: string
  /** Default MUSIC_MODEL. */
  model?: string
  format?: string
  /** Integrated loudness every piece ships at, default -14 LUFS. */
  lufs?: number
  /** True-peak ceiling, default -1.5 dBTP. */
  ceiling?: number
  /** Default `80k`. */
  bitrate?: string
  /** `bakeLoop`'s options for every loop. */
  loop?: { from?: number; tail?: number; beats?: number; spread?: number }
  /** Requests at once, default 2. */
  pool?: number
  log?: (line: string) => void
  io?: SfxIo
}

export interface MusicManifest {
  model: string
  pieces: Record<string, MusicSpec & { file: string; stems?: string[] }>
}

/** What `ship` lists: a loop's file, length and the tempo it played; a sting's file and length. */
export type MusicList = Record<
  string,
  { file: string; loop: number; bpm: number } | { file: string; seconds: number }
>

/**
 * The music tool. `make(keys)` makes every piece with no take yet, or those named. `stems(key)`
 * splits a take into stems beside it. `ship` bakes loops, trims stings, levels each to `lufs`
 * under `ceiling`, and writes them to `out` and `list`. `run(argv)`: `make [key...] | stems <key> | ship`.
 */
export declare function musicTool(options: MusicToolOptions): {
  make(keys?: string[]): Promise<MusicManifest>
  stems(key: string): Promise<string[]>
  ship(): MusicList
  run(argv: string[]): Promise<unknown>
  manifest(): MusicManifest
  usage: string
}
