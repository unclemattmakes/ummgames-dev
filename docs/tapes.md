# Session tapes

A recording of a run, sent in pieces while the run is played. The page records how the run was
set up, the input bytes of every step and the choices made between steps. It posts what it has
gained every few seconds to the game's stats Worker, which keeps each piece in the stats bucket.
`umm-dev tapes` reads the pieces back and joins a run into one tape, which the game can play
again. So a run the player abandons can still be replayed and watched: the tape holds everything
up to the last piece sent before they left.

**What a game must have.** A deterministic, seeded sim, where the same setup and the same inputs
give the same run on any machine. And every input must reach the sim through the recorder: a
value the sim reads from anywhere else (a clock, `Math.random`, a setting changed in a menu
mid-run) is not on the tape, and the playback leaves the recording at that step. Each piece
carries a mark, where the run stood when it was cut, so a playback that has left the recording
is caught at the next mark and not only at the end.

**The privacy rule.** A tape holds inputs and settings only: nothing typed, no name, no IP, no
user agent. It carries the play stats' session id, which is random per page load and never
stored, so a tape can be read beside its session's stats and cannot be linked to another session
or to a person. A game must say on its privacy page that it sends recordings of play, before it
sends any.

The kit owns everything that is the same in every game: the piece's envelope and its checks, the
schedule that cuts pieces, the Worker's handler, and the tool that pulls, lists and joins. The
game owns its tape writer, the shape of a run's setup (`head`), the names in a mark, and the
playback.

| Part | Where | How a game takes it |
|---|---|---|
| `runtime/stats/tape-chunk.ts` | The shape of a piece, its check, the key, the join | `umm-dev copy stats/tape-chunk.ts` |
| `runtime/stats/tape-upload.ts` | The page's uploader | `umm-dev copy stats/tape-upload.ts` |
| `runtime/stats/tape-worker.ts` | The Worker's handler for `POST /tape` | `umm-dev copy stats/tape-worker.ts` |
| `umm-dev tapes` | A local sink, pulling the bucket, the list, one run as a tape | linked |

## Quick start

The game already has play stats ([stats.md](stats.md)): the tape files sit in the same folder,
use the same Worker and bucket, and carry the same session id.

1. Copy the three files beside the game's stats files:

   ```sh
   pnpm exec umm-dev copy stats/tape-chunk.ts
   pnpm exec umm-dev copy stats/tape-upload.ts
   pnpm exec umm-dev copy stats/tape-worker.ts
   ```

   They land in `src/stats/`. A game that keeps its stats elsewhere passes `--to`, and sets
   `tapes.chunk` (below).

2. Write a `TapeSource` adapter over the game's own tape writer. Make one per run, where the
   run's recorder is made:

   ```ts
   import type { TapeSource } from './tape-upload'

   export function tapeSource(rec: Recorder, setup: RunSetup): TapeSource<RunSetup> {
     return {
       sim: SIM_STAMP,
       width: 3,
       head: () => setup,
       steps: () => rec.steps,
       cmds: () => rec.choices.length,
       cut: (fromSteps, fromCmds) => ({
         ticks: rec.bytes.slice(fromSteps * 3, rec.steps * 3),
         cmds: rec.choices.slice(fromCmds).map((c) => [c.step, c.kind, c.arg]),
       }),
     }
   }
   ```

3. Make one uploader for the page, with the stats' session id. Call `frame` once a frame, after
   the frame's steps, and `hide` when the page hides or closes:

   ```ts
   const tapes = createTapeUploader<RunSetup, World>({
     sid,
     build: BUILD,
     now: () => performance.now() / 1000,
     send: (body) => post(TAPE_URL, body),
     markOf: (w) => ({ tick: w.tick, score: w.score, phase: w.phase }),
     first: 5,
     every: 20,
   })

   // In the frame loop. `run.source` is the adapter made in step 2, the same object every frame.
   tapes.frame(run ? run.source : null, world, world.phase === 'won' || world.phase === 'lost')

   document.addEventListener('visibilitychange', () => {
     if (document.visibilityState === 'hidden') tapes.hide()
   })
   addEventListener('pagehide', () => tapes.hide())
   ```

   Make no uploader when the build has no tape address, on a debug page, or while the page is
   playing a tape back.

4. Add the route to the game's stats Worker:

   ```ts
   import { TAPE_PATH, tapeWorker } from '../../src/stats/tape-worker'
   import { type StatsEnv, statsWorker } from '../../src/stats/worker'

   const stats = statsWorker({ name: 'my-game', spec: SPEC, sites: SITES })
   const tapes = tapeWorker({ sites: SITES, head: runSetupOf })

   export default {
     fetch: (req: Request, env: StatsEnv) =>
       new URL(req.url).pathname === TAPE_PATH ? tapes.fetch(req, env) : stats.fetch(req, env),
   }
   ```

   `runSetupOf(raw)` is the game's check of a `head`: it returns the fields it will keep, or null.

5. Add the config section to `umm-dev.config.mjs`:

   ```js
   tapes: { bucket: 'my-game-stats', hz: 60 },
   ```

6. Add a paragraph to the game's privacy page. It says that the game sends recordings of play,
   that a recording holds the inputs and the run's settings and nothing else, that it carries a
   random id made per page load and never stored, and how many days it is kept. Ship the
   paragraph in the same build that first sends tapes, or an earlier one.

7. Add a lifecycle rule to the bucket for the `tapes/` prefix, with the days the privacy page
   names:

   ```sh
   npx wrangler r2 bucket lifecycle add my-game-stats expire-tapes tapes/ --expire-days 30
   ```

8. Try it on this machine before deploying anything:

   ```sh
   pnpm exec umm-dev tapes sink          # in one terminal
   # start the dev server with its tape address set to http://localhost:5630/tape, and play
   pnpm exec umm-dev tapes list
   pnpm exec umm-dev tapes get <id>
   ```

9. Deploy the Worker, then the game. Later:

   ```sh
   pnpm exec umm-dev tapes pull
   pnpm exec umm-dev tapes list --left
   ```

## `runtime/stats/tape-chunk.ts`

Server-safe and page-safe: no DOM, no imports. `umm-dev tapes` loads the game's copy as it is.

| Export | What it is |
|---|---|
| `CHUNK_VERSION` | 2. The Worker refuses any other |
| `CHUNK_MAX_BYTES` | 65536: the most bytes the Worker reads |
| `CHUNK_MAX_TICK_BYTES` | 36000: the most step bytes in one piece, `steps * width` |
| `CHUNK_MAX_WIDTH` | 64: the most bytes one step takes |
| `CHUNK_MAX_CMDS` | 400: the most choices in one piece |
| `CHUNK_MAX_CMD_LENGTH`, `CHUNK_MAX_CMD_VALUE` | 8 and 1000000: the most numbers in a choice, and the largest after the first |
| `CHUNK_MAX_MARK_KEYS` | 12: the most keys in a mark, `tick` included |
| `CHUNK_MAX_RUN`, `CHUNK_MAX_SEQ` | 999 and 9999: the last run of a session and the last piece of a run |
| `CHUNK_WHY`, `ChunkWhy` | `tick`, `end`, `hide`, `left` |
| `Chunk<H>` | One piece (see "File formats") |
| `ChunkMark` | `{ tick: number } & Record<string, number \| string>` |
| `StoredChunk<H>` | A piece as the Worker keeps it: with `at` and `site` |
| `parseChunk(raw, head)` | The piece rebuilt from known fields only, or a reason string |
| `chunkKey(piece, at)` | `tapes/<UTC day>/<sid>/<run, 3 digits>-<seq, 4 digits>.json` |
| `joinChunks(pieces)` | One run's pieces as a `Joined<H>`, or `'no first piece'` |
| `Joined<H>` | `{ sid, build, sim, run, head, width, ticks, cmds, marks, why, short }` |
| `bytesToBase64`, `base64ToBytes`, `base64Length` | Base64 in the page, a Worker and node alike |

**`parseChunk(raw, head)`** checks every field and returns a new object holding only the fields
of `Chunk`, so a field a client adds is never kept. `head` is the game's check of how a run was
set up: `(raw: unknown) => H | null`. It is called for the first piece only, and what it returns
is what is kept.

| Reason | What failed |
|---|---|
| `not a piece` | Not a plain object |
| `bad version` | `v` is not `CHUNK_VERSION` |
| `bad sid` | `sid` is not 32 lower-case hex characters |
| `bad build`, `bad sim` | Not 1 to 64 of letters, digits, `_`, `.`, `+`, `-` |
| `bad count` | `run` is not a whole number 0 to 999, or `seq` not 0 to 9999 |
| `bad width` | `width` is not a whole number 1 to 64 |
| `bad steps` | `from` or `steps` is not a whole number 0 or more, or `steps * width` is over 36000 |
| `bad ticks` | `ticks` is not base64 text |
| `bad length` | `ticks` is not as long as the base64 of `steps * width` bytes |
| `bad why` | `why` is not one of the four |
| `bad cmds` | `cmds` is not a list, or has more than 400 |
| `bad cmd` | A choice is not 2 to 8 whole numbers; its first is outside `from` to `from + steps` or less than the one before it; or another is outside 0 to 1000000 |
| `bad mark` | See the mark's rules below |
| `bad head` | The first piece (`seq` 0) has no `head` or does not start at step 0, or a later piece has a `head` |
| `head refused` | The game's `head` check returned null |

**A choice** is what the player decided between two steps: a card picked, a menu closed. Its
first number is the count of steps the run had made before it, counted from the run's start. The
rest are the game's own. A game with no choices between steps sends `[]`.

**A mark** is `tick`, the steps run so far, which must equal `from + steps`, plus up to eleven
values of the game's own. A key is a lower-case letter followed by up to 15 letters and digits. A
value is a finite number, or a string of at most 24 characters from letters, digits, `_`, space,
`.`, `:` and `-`. The key `cmds` is refused: `joinChunks` writes the count of choices there.
Choose values that differ when a playback has gone wrong: a score, a count of kills, the phase.

**`joinChunks(pieces)`** takes one run's pieces in any order. The same piece twice is taken once.
A piece that is missing, or that does not follow the one before it (another `from`, `width` or
`sim`), stops the tape there: what came before still plays, `short` is true and `why` is `left`.
Each entry of `marks` is a piece's mark plus `cmds`, the count of choices made by the time it was
cut. The caller groups pieces by `sid` and `run` first.

## `runtime/stats/tape-upload.ts`

Page-safe with no DOM. Imports only `tape-chunk.ts`.

```ts
interface TapeSource<H> {
  readonly sim: string
  readonly width: number
  head(): H
  steps(): number
  cmds(): number
  cut(fromSteps: number, fromCmds: number): { ticks: Uint8Array; cmds: number[][] }
}
```

| `TapeSource` member | What it is |
|---|---|
| `sim` | The stamp of the sim writing the tape, such as a hash of its source. A tape plays only on that sim |
| `width` | The bytes one step takes, a whole number 1 to 64, the same for the whole run |
| `head()` | How the run was set up: the seed and every option the sim starts from. Called once, for the first piece |
| `steps()`, `cmds()` | Steps and choices written so far |
| `cut(fromSteps, fromCmds)` | A copy of what was written after those counts: `width` bytes for each step, and each choice |

**One adapter object per run, the same object every frame.** The uploader tells runs apart by
the identity of the object passed to `frame`. A new object each frame would start a new run each
frame.

`createTapeUploader<H, W>(options)` returns `{ frame(source, world, over), hide(), sent }`.

| Option | Value |
|---|---|
| `sid` | The play stats' session id (`sessionId()` in `client.ts`), so a tape and its stats can be read together |
| `build` | The build, such as a git short hash |
| `now` | Seconds, from any start |
| `send` | Gets each piece's JSON text; usually `(body) => post(url, body)` with `post` from `client.ts` |
| `markOf` | `(world) => ChunkMark`. Its `tick` must be the steps the sim has run, the same count as `source.steps()` |
| `first` | Seconds into a run before its first piece |
| `every` | Seconds between the pieces after it |
| `stop` | Optional. `(source) => boolean`, asked before each cut. True drops the run: nothing more of it is sent. For a run that gained something the game will not send |

| When | The piece's `why` |
|---|---|
| `first` seconds after the run's first `frame`, then every `every` seconds | `tick` |
| `frame(source, world, true)`: the run is over. Sent once; an endless run that plays on and ends again says so again | `end` |
| `hide()` | `hide` |
| `frame` gets another source, or null, while the run had not ended | `left` |

A cut with nothing new sends nothing, except an `end` after at least one piece has gone. So an
untouched run sends nothing at all.

**A run that breaks a limit is dropped, and the game never hears of it.** Nothing more of that
run is sent when a piece would hold more than 36000 step bytes or 400 choices, when its JSON
would pass 65536 characters, when `stop` returns true, when the source's counts and bytes
disagree, or when the source or `markOf` throws. The pieces already sent stay, and the tape
reads as a run that was left. Keep `every * steps a second * width` well under 36000: at 60 steps
a second and 3 bytes a step, a piece holds up to 200 seconds.

## `runtime/stats/tape-worker.ts`

Server-safe. Imports `batch.ts`, `worker.ts` (types) and `tape-chunk.ts`.
`tapeWorker({ sites, head, now? })` returns `{ fetch(req, env) }`. The bucket is `env.STATS`, the
same one the play stats use. `TAPE_PATH` is `'/tape'`. The handler does not look at the path: the
game's Worker routes to it.

| Request | Answer |
|---|---|
| an origin no rule in `sites` matches, or none | 403 |
| OPTIONS | 204 with CORS for that origin |
| a method other than POST | 405 |
| a body over `CHUNK_MAX_BYTES` | 413 |
| not JSON, or refused by `parseChunk` | 400 with the reason |
| a good piece | 204, kept at `chunkKey` |

It keeps the rebuilt piece plus `at` and `site`, and nothing else: no IP, no user agent, no
browser family.

## `umm-dev tapes`

```
umm-dev tapes sink [--port 5630]
umm-dev tapes pull [--days 7]
umm-dev tapes [list] [--days 7] [--site <name>] [--left] [--min <seconds>]
umm-dev tapes get <id>...
```

| Subcommand | What it does |
|---|---|
| `sink` | A local stand-in for the game's stats Worker. It loads `tapes.worker` under node with the game's own Vite, answers every request with the Worker's `fetch` handler, and gives it a bucket that writes each key starting with `tapes/` into the cache and drops any other. It prints a line for each piece kept and the reason for each one refused. It runs until stopped |
| `pull` | Copies the bucket's `tapes/<day>/` objects into the cache. With rclone when `tapes.remote` is set and rclone has that remote; otherwise through the Cloudflare API, with the game's wrangler login and `CLOUDFLARE_ACCOUNT_ID` (or `CF_ACCOUNT_ID`) from the environment. It writes nothing to the bucket |
| `list` | The runs in the cache, oldest first. The default subcommand |
| `get <id>...` | Joins each run's pieces and writes `<tapes.out>/<id>.json`. Prints each path |

| Option | Subcommand | Default | What it does |
|---|---|---|---|
| `--port <n>` | `sink` | `5630` | The port to listen on |
| `--days <n>` | `pull`, `list` | `7` | The last n UTC days, today included |
| `--site <name>` | `list` | every site | Only runs the Worker kept under this site, or `playtest-page` ([stats.md](stats.md#playtests)) |
| `--left` | `list` | off | Only runs that did not end: the last piece's `why` is not `end` |
| `--min <seconds>` | `list` | `0` | Only runs played at least this long |

**The list's columns:**

| Column | What it is |
|---|---|
| `id` | The first eight characters of the session id, a dash and the run's number |
| `first piece (UTC)` | When the Worker took the run's earliest piece |
| `site` | The site the Worker matched the page's origin to, or `playtest-page` for a run whose id a playtest page made ([stats.md](stats.md#playtests)) |
| `build` | The build that sent it |
| `played` | The steps on the tape as minutes and seconds, at `tapes.hz` steps a second |
| `end` | `end`, or `left (<why>)` with the last piece's `why` |
| `pieces` | How many pieces joined, with `, short` when one was missing |
| `mark` | The last mark as `key=value` pairs, without `tick` |

The last line counts the runs and how many were left. Both counts are taken before `--left`
hides the ones that ended.

**An id** is what `list` prints. When two sessions share their first eight characters, `get`
says so: give the whole session id, a dash and the run's number.

**Old copies are deleted.** A privacy page that says recordings go after 30 days means the copies
on this machine too, and the bucket's rule cannot reach those. So `pull`, `list` and `get` first
delete each day folder in the cache older than `tapes.keepDays`, and in `tapes.out` every file
named after a run that old (`<id>.json`, and a readout or a video a game's tool put beside it).
They say so on stderr when there were any, and `pull` does not fetch such days again. Nothing is
deleted until one of them is run. To keep a run of your own for a test, copy it out of
`tapes.out`.

Exit codes: 0 done; 1 it failed (no such run, pieces that do not join, the bucket could not be
read); 2 usage, or a setting the subcommand needs is missing.

## Config: `tapes`

| Key | Type | Default | What it does |
|---|---|---|---|
| `bucket` | string | `''` | The R2 bucket the stats Worker writes to. `pull` needs it. |
| `remote` | string | `''` | An rclone remote that can read the bucket: its name, or `<name>:<bucket>`. Empty, or a remote rclone does not have: `pull` uses the Cloudflare API. |
| `worker` | string | `'worker/stats/index.ts'` | The game's stats Worker, from the game root: what `sink` runs. |
| `chunk` | string | `'src/stats/tape-chunk.ts'` | The game's copy of `tape-chunk.ts`, from the game root. `list` and `get` load it. |
| `cache` | string | `'dist-tapes'` | Where pieces are kept on this machine, from the game root. Gitignore it. |
| `out` | string | `'captures/tapes'` | Where `get` writes a run's tape, from the game root. |
| `hz` | number | `60` | The steps the sim runs a second, to print steps as time. |
| `keepDays` | number | `30` | The days this machine keeps its copies, today included. Give it the days your privacy page and the bucket's rule name. `0` keeps them all. |

`TAPES_CACHE` in the environment replaces `cache`, so a check can keep its own pieces apart from
real ones. The Cloudflare account id is never in the config: it comes from the environment.

## File formats

**A piece**, as the page sends it:

```json
{ "v": 2, "sid": "…32 hex…", "build": "abc1234", "sim": "sim.4f2a", "run": 0, "seq": 0,
  "from": 0, "steps": 300, "width": 3, "ticks": "…1200 characters of base64…",
  "cmds": [[120, 1, 2], [250, 4]], "why": "tick",
  "mark": { "tick": 300, "score": 1250, "phase": "play" },
  "head": { "seed": 7, "mode": "daily" } }
```

| Field | What it is |
|---|---|
| `v` | `CHUNK_VERSION` |
| `sid` | The play stats' session id |
| `build`, `sim` | The build, and the stamp of the sim that made the steps |
| `run` | This session's recorded runs, counted from 0 |
| `seq` | This run's pieces, counted from 0 |
| `from`, `steps` | The steps the run held before this piece, and the steps in it |
| `width` | The bytes one step takes |
| `ticks` | The steps' bytes in base64, not compressed |
| `cmds` | The choices made in this piece |
| `why` | Why it was cut |
| `mark` | Where the run stood after its last step and choice |
| `head` | In piece 0 only: how the run was set up |

**In the bucket and the cache**, one object per piece at
`tapes/<UTC day>/<sid>/<run, 3 digits>-<seq, 4 digits>.json`: the piece, plus `at` (when the
Worker took it, ISO 8601) and `site`. The day is the day the Worker took the piece, so a run
played over midnight has pieces under two days.

**A tape**, as `get` writes it to `<out>/<id>.json`:

```json
{ "id": "0123abcd-0", "sid": "…32 hex…", "run": 0, "build": "abc1234", "sim": "sim.4f2a",
  "site": "site", "at": "2026-11-19T06:13:00.000Z", "why": "hide", "short": false, "width": 3,
  "head": { "seed": 7, "mode": "daily" }, "cmds": [[120, 1, 2], [250, 4]],
  "marks": [{ "tick": 300, "score": 1250, "phase": "play", "cmds": 2 }],
  "ticks": "…gzip, then base64…" }
```

`at` is the earliest piece's time. `ticks` is every step's bytes, gzipped and then base64.
`marks` has one entry per piece joined.

## How it works

**The page.** The uploader holds the run on screen and two counts: the steps and the choices
already sent. On each cut it asks the source for what was written after those counts, wraps it
with the envelope and the mark, and hands the JSON to `send`. A piece goes as a `text/plain`
beacon, which needs no CORS preflight and still leaves when the page is closing. That is why the
steps are not compressed: a closing page has no time to.

**The Worker.** It matches the `Origin` header to a site, rebuilds the piece through
`parseChunk` and the game's `head` check, and writes one object. A piece is small and arrives
alone, so a lost one costs the rest of that run and nothing else.

**The join.** Pieces are sorted by `seq`. Each must start at the step where the one before it
ended. The first gap stops the tape.

**The playback is the game's.** To play a tape: start a run from `head`. Then for each mark in
turn, until the sim has run `mark.tick` steps: first apply every choice not yet applied whose
first number is at most the steps run so far, then run one step from the next `width` bytes of
`ticks`. At the mark, apply the choices still short of `mark.cmds`, then compare the run with the
mark's values. A difference means the playback left the recording somewhere in that piece.

**The sink** runs the real Worker, so a piece it keeps is a piece the deployed Worker would keep.

## Troubleshooting

- **The sink prints `refused (403): origin not allowed`.** A dev server's origin is
  `http://localhost:<port>`, and `siteOf` takes https origins only. In the game's Worker, hand a
  local origin on under a stand-in host that has its own site rule, so playtests are kept apart
  from players:

  ```ts
  const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/
  // sites: [..., { site: 'playtest', hosts: ['playtest.invalid'] }]
  if (LOCAL.test(req.headers.get('Origin') ?? '')) {
    const headers = new Headers(req.headers)
    headers.set('Origin', 'https://playtest.invalid')
    req = new Request(req, { headers })
  }
  ```

- **`refused (400): bad mark`.** `markOf(world).tick` is not the steps the source has written, a
  key or a value breaks the mark's rules, or the mark uses the key `cmds`.
- **`refused (400): bad version`.** The page and the Worker have different copies of
  `tape-chunk.ts`. Deploy the Worker with the game.
- **`refused (400): head refused`.** The game's `head` check returned null for what the page's
  `head()` gave.
- **A run stops being sent part way.** A piece broke a limit and the run was dropped (see
  "A run that breaks a limit"). The usual cause is `every` too long for the step's width.
- **`list` shows `, short`.** A piece never arrived, or arrived on a day outside `--days` or not
  yet pulled. Pull more days before reading it as a loss.
- **`list` prints no rows though the cache has files.** The pieces fail the game's current
  `parseChunk`, such as pieces of an older `CHUNK_VERSION`, or no first piece is there.
- **The playback leaves the recording.** Something reached the sim without going through the
  recorder, or the tape is played on another sim than `sim` names. Check out the build the tape
  names and play it there.
- **`umm-dev tapes` says it needs Node 22.18.** `list` and `get` load the game's `tape-chunk.ts`
  as TypeScript, which older Node does not do.
- **`pull` says it cannot read the bucket.** Set `tapes.remote` to an rclone remote that can read
  it, or set `CLOUDFLARE_ACCOUNT_ID` and log wrangler in (`pnpm exec wrangler login`).

## For agents

- The privacy page comes first. Do not ship a build that sends tapes before the page that says
  so, and keep the bucket's lifecycle rule and `tapes.keepDays` in step with the days the page
  names.
- Nothing of the player goes in `head` or in a mark: no name, no free text. The Worker's `head`
  check is the promise: return only the fields it checked.
- Make the adapter once per run and pass the same object to `frame` every frame.
- `markOf(world).tick` and `source.steps()` are the same count. Test that with the game's own
  recorder: drive the uploader on a plain clock, parse what it sends with `parseChunk`, join it,
  and play it back to every mark.
- Bump nothing in `tape-chunk.ts`. A change to the fields is a change to `CHUNK_VERSION` in the
  kit, and every game takes it with `umm-dev copy --force`, Worker and page together.
- Change the sim's stamp whenever the sim's behaviour changes, or old tapes will play on a sim
  that did not make them.
- A page that plays a tape back makes no uploader, or it sends a tape of a tape.
- `umm-dev tapes pull` only reads. Deleting from the bucket is the lifecycle rule's job.
