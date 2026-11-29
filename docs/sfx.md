# Sfx: generated sound effects and music

A game's generated sound comes in two halves, and the kit has both.

- **The tools** (`@ummgames/dev/sfx`) make ElevenLabs takes of sound effects
  (`/v1/sound-generation`) and music (`/v1/music`) from a game's prompt table, check them, cut
  them into pieces and ship them. They are **linked**: a game's own `tools/sfx.mjs` and
  `tools/music.mjs` keep only the prompts, the SKIP list and the paths. Making takes needs the
  ElevenLabs key ([voice.md](voice.md#the-key)); checking and shipping need `ffmpeg` on `PATH`.
- **The player** (`runtime/audio/samples.ts`) picks a piece of a sound in the page, a different
  one from the last. It is **copied**: `umm-dev copy audio/samples.ts` stamps it into the game.

The two meet in one format: every sound's pieces laid end to end in one **bin**, and a **cues**
file listing each sound's pieces by byte offset and length.

## Quick start

A sound-effects tool is a prompt table and three paths:

```js
// tools/sfx.mjs
import { sfxTool } from '@ummgames/dev/sfx'

const DRY = 'close-miked, dry, isolated sound effect, no music, no voices'

export const SOUNDS = {
  clink: { seconds: 0.5, takes: 6, slice: 0.2, prompt: `One small coin dropping onto a pile of coins, ${DRY}` },
  boom: { seconds: 1.6, prompt: `A cartoon toy explosion, a deep round boom, ${DRY}` },
  chime: { seconds: 1.2, takes: 2, note: true, influence: 0.8, prompt: `One note on a toy glockenspiel, middle C, ${DRY}` },
  hum: { seconds: 8, takes: 2, loop: true, prompt: `A machine's soft steady hum, ${DRY}` },
}

/** Takes looked at and dropped, by file, with why. */
const SKIP = ['audio/sfx/boom-2.mp3'] // the bang is 0.3 s in, after a click

await sfxTool({
  sounds: SOUNDS,
  skip: SKIP,
  dir: 'audio/sfx',
  bin: 'public/audio/sfx.bin',
  cues: 'src/audio/sfx-takes.json',
}).run(process.argv.slice(2))
```

```sh
node tools/sfx.mjs make     # takes of every sound with none yet
node tools/sfx.mjs check    # each take's onset, peak and length; a late or near silent one fails
node tools/sfx.mjs hear     # what Scribe's audio-event tags hear in each take
node tools/sfx.mjs ship     # every take that passed, cut and packed into the bin and the cues
```

The page plays them, falling back to its synth while a sound has no piece decoded:

```ts
import CUES from './sfx-takes.json'
import { Samples } from './audio/samples'

const samples = new Samples(CUES)
// once there is an AudioContext:
void samples.load(ctx, `${import.meta.env.BASE_URL}audio/${CUES.bin}`, {
  onError: (e) => console.warn('[audio] samples', e),
})
// on each event:
const take = samples.pick('clink')
if (take) {
  const src = ctx.createBufferSource()
  src.buffer = take.buffer
  src.connect(sfxBus)
  src.start()
} else synth.clink()
```

A music tool is the same shape:

```js
// tools/music.mjs
import { musicChunk, musicTool } from '@ummgames/dev/sfx'

const BAND = 'a tin toy marching band: glockenspiel, toy snare, tin trumpet'
export const PIECES = {
  march: {
    kind: 'loop',
    bpm: 104,
    chunks: [musicChunk({ text: `A light march for ${BAND}. No intro, no ending.`, seconds: 70, bpm: 104, styles: ['C major', 'march'], negative: ['intro', 'ending'] })],
  },
  victory: {
    kind: 'sting',
    chunks: [musicChunk({ text: `A short victory fanfare by ${BAND}. It ends cleanly.`, seconds: 10, styles: ['C major', 'fanfare'] })],
  },
}

await musicTool({ pieces: PIECES, dir: 'audio/music', out: 'public/audio', list: 'src/audio/music.json' })
  .run(process.argv.slice(2))
```

## `sfxTool(options)`

Returns `{ make, check, hear, ship, run, manifest, usage }`. `run(argv)` is the command line.

| Command | What it does |
|---|---|
| `make [key...]` | Takes of every sound with no takes yet. Named sounds are made again from take 1, overwriting their files. A sound with takes is never made again unasked, so a take someone has heard is never lost to a second run. Requests run four at a time; the manifest is saved after each. |
| `check` | Decodes each take in two channels and records its `peakDb` (the largest sample, dBFS), `onset` (seconds to the first sample over -40 dBFS; 0 for a loop) and `seconds`. `ok` is false when the peak is at or under `quietDb` or the onset at or past `lateOnset`. |
| `hear [key...]` | Has Scribe tag each take's audio events (`tag_audio_events`) into `heard`. For a sound with `hear` or `wrong`, `heardRight` says whether `heard` matches `hear` and not `wrong`. |
| `ship` | Every take with `ok` and `heardRight` not false, not in `skip`, of a sound not in `skip` and not a `trial`, cut into pieces (below), peak-matched, encoded and packed into `bin`, with `cues` written beside. |

How `ship` cuts a take, by the sound's fields:

| Sound | Pieces |
|---|---|
| `loop: true` | The take whole: the API made it seamless. Bitrate `loop`. |
| `slice: s` | Its single hits (`slice()`), each at most `s` seconds. Bitrate `shot`. |
| anything else | One piece, trimmed (`trim()`). Bitrate `shot`, or `stereo` for a `stereo` sound. With `note: true`, the piece's `hz` is its pitch (`pitch()`). |

| Option | Default | |
|---|---|---|
| `sounds` | required | The prompt table: `{ [key]: SoundSpec }`. |
| `dir` | required | The takes and their `manifest.json`, from the root. |
| `bin` | required | The bin shipped, from the root. Its name goes in the cues. |
| `cues` | required | The cues file shipped, from the root. |
| `skip` | `[]` | Take files or sound keys left out of `ship`. |
| `root` | the game's root | |
| `model` | `eleven_text_to_sound_v2` | |
| `takes` | 3 | Takes a sound, unless it says. |
| `influence` | 0.6 | `prompt_influence`, unless the sound says. |
| `format` | `mp3_44100_128` | `output_format` of each take. |
| `peak` | -1 | dBFS every piece is peak-matched to, so the game's mix alone sets each level. `null` ships each take at its own level. |
| `bitrate` | `{ shot: '64k', loop: '48k', stereo: '96k' }` | |
| `pool` | 4 | Requests at once. |
| `quietDb` | -30 | |
| `lateOnset` | 0.25 | Seconds. A one-shot that starts later lands late on its event even trimmed. |
| `cue` | none | `(key, sound) => fields` added to the sound's cue, such as the synth cue it replaces. |
| `log` | `console.log` | |

A `SoundSpec` is `{ prompt, seconds, takes?, influence?, loop?, slice?, note?, stereo?, hear?, wrong?, trial? }`;
other fields are kept in the manifest and passed to `cue`.

## `musicTool(options)`

Returns `{ make, stems, ship, run, manifest, usage }`.

| Command | What it does |
|---|---|
| `make [key...]` | A take of every piece with none yet, or of those named, by `/v1/music` with the piece's `plan`, or `{ chunks }`. Two at a time. |
| `stems <key>` | Splits the take into stems beside it (`/v1/music/stem-separation`), unzipped. |
| `ship` | Each loop baked (`bakeLoop()`), each sting trimmed (`trimSting()`), each levelled to `lufs` under `ceiling` with the kit's `master`, encoded to `out/<key>.mp3`, and listed in `list`. |

| Option | Default | |
|---|---|---|
| `pieces` | required | `{ [key]: { kind: 'loop' \| 'sting', bpm?, chunks? , plan?, model? } }`. A loop needs `bpm`. |
| `dir` | required | The takes and their `manifest.json`. |
| `out` | required | Where the shipped mp3s go. |
| `list` | required | The list shipped. |
| `skip` | `[]` | Piece keys left out of `ship`. |
| `model` | `music_v2_5` | A piece's own `model` wins. |
| `lufs` | -14 | |
| `ceiling` | -1.5 | dBTP. |
| `bitrate` | `80k` | |
| `loop` | `{}` | `bakeLoop` options for every loop: `from`, `tail`, `beats`, `spread`. |
| `pool` | 2 | |

`musicChunk({ text, seconds, bpm?, styles?, negative?, vocals? })` builds one generation chunk:
the text cut to 200 characters (the API's limit), the BPM first among the styles, and `vocals`
and `singing` first among the negative styles unless `vocals` is true.

## Signal exports

Pure functions on float channels (`Float32Array[]`, or one `Float32Array`), at `rate` 44100
unless given. No ffmpeg, no files.

| Export | What it gives |
|---|---|
| `inspect(chans, { onsetDb })` | `{ peakDb, onset, seconds }`. |
| `peakMatch(chans, db = -1)` | Copies scaled together to peak at `db`. |
| `trim(chans, { headDb = 45, tailDb = 55, pre = 0.001 })` | `{ out, from }`: from the first sample within `headDb` of the peak (never under -50 dBFS), less `pre`, to the last within `tailDb`; faded 1 ms in and over the last tenth out. |
| `slice(x, max, { most = 5 })` | `[{ hit, at }]`: single hits. An onset is a 5 ms hop with four times the energy of the three before it, over 1% of the loudest hop, 40 ms after the last. A hit runs to the next onset or `max` seconds; under 30 ms, or under a fifth of the take's peak, it is left out. |
| `pitch(x, { window = 0.4, low = 60, high = 108 })` | Hz of the strongest partial in the first `window` seconds, from MIDI `low` to `high`, under a cent from C4 up. |
| `onsets(chans)` | Onset strength in 10 ms hops (`ONSET_HOPS` = 100 a second). |
| `tempo(o, bpm, { from = 1, spread = 0.08, beats = 4 })` | `{ beat, start, bpm }`: the beat played within `spread` of `bpm`, and the first downbeat after `from` seconds. |
| `bakeLoop(chans, bpm, { from = 1, tail = 4, beats = 4, spread = 0.08 })` | `{ out, seconds, bpm, bars, start }`: a seamless loop of whole bars. |
| `trimSting(chans, { window = 0.05, floor = 0.003, fadeS = 0.08 })` | `{ out, seconds }`. |
| `fade(x, inS, outShare)`, `mono(chans)`, `peakOf(x)`, `dbOf(g)` | Helpers. |
| `nextTake(n, last, rand)` | The player's pick, for a tool to preview. |
| `decode(file, { channels = 1, rate })`, `encode(chans, { bitrate = '64k', out })` | Through ffmpeg. |

## The player: `runtime/audio/samples.ts`

```sh
pnpm exec umm-dev copy audio/samples.ts
```

| Export | |
|---|---|
| `new Samples(cues, { rand?, process?, keys? })` | `process(buffer, key, ctx)` runs over each decoded piece (a bit crush, a gain); `keys` decodes only those sounds, in that order. |
| `samples.load(ctx, url, { fetcher?, onError? })` | Fetches the bin and decodes it. Resolves either way; a bin that will not load leaves every sound unpicked. |
| `samples.decode(ctx, bin)` | Decodes a bin already fetched, a sound at a time, so the first sounds play before the last are ready. A piece that will not decode is left out. |
| `samples.pick(key)` | `{ buffer, hz }`, a piece other than the last one picked, or `undefined` while none is decoded. Counts into `samples.played`. |
| `samples.has(key)`, `samples.loaded` | Whether a sound is ready; how many are. |
| `Samples.rateFor(take, hz)` | The `playbackRate` that moves a tuned take to `hz`; 1 for a take with no note. |
| `nextTake(n, last, rand)` | Pure. |

Imports nothing. It needs a Web Audio context only to decode.

## File formats

**The manifest** (`<dir>/manifest.json`, kept in the repo with the takes) is what the tools
made: `{ model, sounds: { [key]: { ...the spec, takes: [{ file, peakDb?, onset?, seconds?, ok?, heard?, heardRight? }] } } }`
for effects, and `{ model, pieces: { [key]: { ...the spec, file, stems? } } }` for music.

**The cues** (`cues`, imported by the page):

```json
{ "bin": "sfx.bin", "sounds": { "clink": { "takes": [{ "o": 0, "n": 1250 }] }, "chime": { "takes": [{ "o": 1250, "n": 4100, "hz": 523.4 }] }, "hum": { "takes": [{ "o": 5350, "n": 48000 }], "loop": true } } }
```

**The music list** (`list`): `{ [key]: { file, loop, bpm } }` for a loop (`loop` is its length in
seconds, `bpm` the tempo it played), `{ [key]: { file, seconds } }` for a sting.

## How it works

**Peak, not loudness, for effects.** A one-shot's loudness depends on its length, so effects are
matched at their peak and the game's mix table sets each one's level. Music is levelled to an
integrated loudness, because a loop is heard for minutes.

**Slicing.** A take of "one coin dropping" often comes back as a little jingle. A game that plays
twenty clinks a second wants one hit a call, so `slice` cuts the take at each onset and drops the
faint rattles between. Each hit starts 1.5 ms before its onset (found to the 5 ms hop, so up to
8 ms early), so the attack is never clipped.

**Pitch.** A tuned take (a glockenspiel note) comes back near the note asked, not on it. Its
`hz` lets the page play it in key with `Samples.rateFor`. The scan is Hann-windowed in half-bin
steps: probing only the semitones, unwindowed, can land a note a few cents off in a null and
report a sidelobe a semitone away.

**Loops on the beat.** A music model plays near the tempo asked, not at it. `tempo` finds the beat
by autocorrelation near the asked tempo, then fits a line through the onsets nearest the grid,
which pins it to well under a millisecond a beat over a minute of music; a lag counted in whole
10 ms hops can be 1 BPM out. `bakeLoop` keeps a whole number of bars from the first downbeat,
leaving the last seconds (where an ending would be) unused, and lays the bar after the loop's end
over its first bar with an equal-power crossfade. The wrap is the music running on, and because
the loop is whole bars, the two bars in the crossfade play the same beats.

## Troubleshooting

| Symptom | Cause, fix |
|---|---|
| `bakeLoop: ... is too short for a bar` | The take is under `from` + one bar + `tail` + a bar. Make it longer, or lower `loop.tail`. |
| A loop's tempo is far from the asked one | The model played half or double time, outside `spread`. Ask again, or raise `loop.spread`. |
| A sliced sound ships one piece a take | The take is one hit, or its hits are under a fifth of its peak. Raise `takes` instead. |
| Every take fails `check` with a late onset | The model put silence first. A prompt that says "very short" or names one hit helps. |
| `ship` writes no sounds | Nothing passed: read the `BAD` lines from `check`, and the `skip` list. |

## For agents

- Keep the game's tool small: prompts, SKIP with a reason on each line, paths. Never copy these
  functions into a game.
- `make` with no keys is safe: it never remakes a sound with takes. `make <key>` overwrites that
  sound's takes; only do it when the takes were judged bad.
- Run `check` before `ship`, and `hear` when a take might hold a voice or music.
- A take is judged by ear, or by its spectrogram and Scribe's tags, not by `check` alone. Record
  each dropped take in SKIP with why.
