# Play stats

A game's own play telemetry: a handful of events from the page, batched and posted to a
Cloudflare Worker of the game's, kept as JSON objects in an R2 bucket, and summed by a report
the game runs. It answers what a portal's dashboard cannot: where players stop, what ends their
runs, which device they use.

The kit owns everything that is the same in every game:
- the batch envelope and its checks;
- the page's queue and when it sends;
- the Worker;
- pulling and grouping the kept days for a report.

The game owns its events and its sums.

The same Worker and bucket can also keep recordings of whole runs, sent in pieces while they are
played: see [tapes.md](tapes.md). The three `tape-*.ts` files in `runtime/stats/` are theirs.

| Part | Where | How a game takes it |
|---|---|---|
| `runtime/stats/batch.ts` | The batch shape, its check, origins, keys | `umm-dev copy stats` |
| `runtime/stats/client.ts` | The page's queue and sender | the same copy |
| `runtime/stats/worker.ts` | The Worker's handler | the same copy |
| `@ummgames/dev/stats` | Days, rclone pulls, sessions, tables | `import` in the game's report tool |

## Quick start

1. Copy the runtime folder: `umm-dev copy stats --to src/stats/`.
2. Write the game's spec beside it, `src/stats/events.ts`: its version, its batch fields and
   its events (see `StatsSpec` below).
3. In the game, make a queue with `createStatsQueue`, start it with `startStats` when the build
   has an endpoint, and `push` events from what the game already hears.
4. Write the Worker, `worker/stats/index.ts`:

   ```ts
   import { CRAZYGAMES } from '../../src/stats/batch'
   import { SPEC } from '../../src/stats/events'
   import { statsWorker } from '../../src/stats/worker'

   export default statsWorker({
     name: 'my-game',
     spec: SPEC,
     sites: [CRAZYGAMES, { site: 'site', hosts: ['example.com'] }],
   })
   ```

   Its `wrangler.toml` binds the bucket as `STATS` and turns request logs off:

   ```toml
   name = "my-game-stats"
   main = "index.ts"
   compatibility_date = "2025-09-01"
   workers_dev = true

   [observability]
   enabled = false

   [[r2_buckets]]
   binding = "STATS"
   bucket_name = "my-game-stats"
   ```

5. Make the bucket with a 12-month expiry, then deploy:

   ```sh
   npx wrangler r2 bucket create my-game-stats
   npx wrangler r2 bucket lifecycle add my-game-stats expire-12-months --expire-days 365
   npx wrangler deploy --config worker/stats/wrangler.toml
   ```

6. Write the report tool with `@ummgames/dev/stats` (below) and an rclone remote that can read
   the bucket.
7. If the game has a portal build, add the Worker's origin to `portal.endpoints` in
   `umm-dev.config.mjs`, so `umm-dev portal check` answers its beacons instead of failing the run
   ([portal.md](portal.md)).

## `runtime/stats/batch.ts`

Server-safe and page-safe: no DOM, no imports.

| Export | What it is |
|---|---|
| `MAX_EVENTS` | 200: the most events in one batch |
| `MAX_BYTES` | 65536: the most bytes the Worker reads |
| `MAX_T` | 604800: the latest an event's `t` may be, in seconds |
| `DEVICES` | `keyboard`, `mouse`, `gamepad`, `touch` |
| `StatsSpec<M, E>` | The game's half: `version`, `meta(raw)` and `event(raw)` |
| `Unstamped<E>` | An event without `t` and `dev`, per member of a union: what `event(raw)` returns and `push` takes |
| `parseBatch(spec, raw)` | The batch rebuilt from known fields only, or a reason string |
| `parseStored(spec, raw)` | A kept object read back, with `at`, `site` and `browser`; or null. A playtest's session has the site `playtest-page` |
| `PLAYTEST_MARK`, `PLAYTEST_SITE`, `isPlaytestSid(sid)` | How a playtest's session id ends, the site it is read back under, and whether an id is one ("Playtests" below) |
| `isObj`, `oneOf`, `num`, `int`, `isSlug`, `isName`, `parsePos` | Checks for the game's parsers |
| `SiteRule`, `siteOf(origin, rules)` | Which site an https origin is, or null |
| `CRAZYGAMES` | A `SiteRule` for CrazyGames' game hosts and regional domains |
| `browserFamily(ua)` | `edge`, `chrome`, `firefox`, `safari` or `other` |
| `batchKey(batch, at)` | `<UTC day>/<sid>/<seq, 4 digits>.json` |
| `ArrivalEvent`, `ARRIVAL_EVENTS`, `arrivalEvent(raw)` | The `boot`, `settle` and `gone` events and their check (see "Before the first input") |

**The spec.** `meta(raw)` returns the game's own batch fields (return `{}` for none), or null to
refuse the batch. `event(raw)` gets each event after `e` is known to be a string and `t` and
`dev` are checked; it returns the event's `e` and its own fields, or null to refuse the whole
batch. Return only the fields you checked: the result is what the Worker keeps.

```ts
export const SPEC: StatsSpec<{ backend: 'webgl2' | 'webgpu' }, MyEvent> = {
  version: 1,
  meta: (r) => (oneOf(r.backend, ['webgl2', 'webgpu']) ? { backend: r.backend } : null),
  event: (r) => {
    if (r.e === 'start' && isSlug(r.level)) return { e: 'start', level: r.level }
    return null
  },
}
```

## `runtime/stats/client.ts`

Page-safe. Imports only `batch.ts`.

| Export | What it does |
|---|---|
| `createStatsQueue(options)` | A queue with no DOM: `push(ev)` stamps `t` (a tenth of a second) and `dev`; `flush()` sends batches of at most 200 with a rising `seq`. Past `MAX_QUEUE` (2000) unsent events, more are dropped. |
| `startStats(options)` | Listens on the page. The first key, pointer press or `used(dev)` arms sending; then it flushes every `flushMs` (default `FLUSH_MS`, 30000) and, after calling `leave()`, when the page hides or closes. `back()` runs when it shows again. With `arrival` it also counts the page before the first input (below). |
| `createArrival(queue, started)` | The arrival events with no DOM, for a unit test: `boot(facts)`, `frame(gapMs)`, `hide(secs)`, `back()`. `startStats` makes one when `arrival` is on. |
| `post(url, body)` | `sendBeacon`, or a keepalive `no-cors` fetch. Never throws. |
| `sessionId()` | 32 random hex characters. |
| `playtestId()` | A session id that ends in `PLAYTEST_MARK`, for a page that hands out games to try ("Playtests" below). |
| `pageSessionId(page?)` | This page load's id: the one in the address's `#playtest=<id>`, else `sessionId()`. Call it once a load. |

| `createStatsQueue` option | Value |
|---|---|
| `version` | The spec's version |
| `meta` | `{ sid, build, ...the game's batch fields }` |
| `now` | Seconds since the page loaded |
| `send` | Gets each batch's JSON text; usually `(body) => post(url, body)` |
| `log` | Optional: sees each event as it is queued |

| `startStats` option | Value |
|---|---|
| `queue` | The queue to flush |
| `leave` | Optional: called as the page hides or closes, before the flush |
| `back` | Optional: called as the page shows again |
| `flushMs` | How often to flush once armed. Default `FLUSH_MS`, 30000 |
| `arrival` | Off by default. `true`, or `{ started?, sendMs? }`: count the page before the first input |

A gamepad has no DOM event: call `page.used('gamepad')` when the game's input takes a pad. So
does any other use the page cannot see, such as a mouse that steers by hovering.

### Before the first input

**Without `arrival`, a visitor who never presses anything sends nothing.** The page arms on the
first key or pointer press, so a visitor who looks and leaves is not counted, and neither is a
player whose only device makes no key or press. A portal's dashboard counts both as visits. With
`arrival` on, each page load says three things, and they are sent armed or not:

| Event | When | Fields |
|---|---|---|
| `boot` | `page.boot({ gl, low })`, once, as soon as the renderer has started or failed | `gl` the renderer started; `seen` the tab was on screen; `focus` the page had the keyboard; `coarse` the main pointer is a finger; `wide` the frame's width in hundreds of pixels, 0 to 99; `low` the game's low quality tier is in force |
| `settle` | After `SETTLE_MS` (3000) of drawn frames, once | `fps` the median frames a second, 0 to 240; `moved` whether the player had started by then |
| `gone` | The page hid before the player started, once per hide | `secs` since `startStats`, whole seconds |

**To turn it on:**

1. Add `ArrivalEvent` to the game's event union, and in its spec's `event` pass the three names
   to `arrivalEvent`:

   ```ts
   export type MyEvent = ArrivalEvent | (EventBase & { e: 'start'; level: string })

   event: (r) => {
     if (oneOf(r.e, ARRIVAL_EVENTS)) return arrivalEvent(r)
     if (r.e === 'start' && isSlug(r.level)) return { e: 'start', level: r.level }
     return null
   },
   ```

2. Deploy the Worker before the game. A Worker with the old spec refuses every batch that
   carries a `boot`.
3. Start the page with `arrival: true`, and call `startStats` before the renderer is made, so a
   page whose renderer cannot start is still counted.
4. Call `page.boot({ gl, low })` once the renderer has started (or in the `catch` when it has
   not), and `page.frame(gapMs)` every drawn frame with the milliseconds since the one before.
5. Say so on the game's privacy page: the three events are in the table above.

**When it sends.** Once `sendMs` after `startStats` (default `ARRIVAL_SEND_MS`, 6000), when
`settle` is pushed, at once when `boot` says `gl` is false, and every time the page hides. The
flush every `flushMs` still waits for the first input.

**A frame.** `frame(gapMs)` leaves out a gap of zero or less and a gap over `FRAME_GAP_MS` (500):
that is a hidden tab or a stall, not a frame. A tab that is never on screen draws nothing and
never sends `settle`.

**Started.** By default the player has started once the page is armed: the first key, pointer
press or `used()`. A game whose first input is not yet play (a click that only focuses the
frame) passes `arrival: { started: () => ... }` with its own rule, such as its first move.

**`leave` still runs on every hide.** A game that pushes its own quit event there holds it back
until the player has started, or a visitor sends a `gone` and a quit.

**`boot` reads the page.** `seen`, `focus`, `coarse` and `width` come from the document and
the window. Pass any of them to `page.boot` to say otherwise, such as a portal's own word on the
device.

### Playtests

A page of your own can hand strangers a game to try and ask them about it afterwards. The game's
stats, its tapes and that page's own records then need to be read together, and kept apart from the
game's other visitors. One session id does both.

1. The page makes the id with `playtestId()` and opens the game, in a frame or a tab, at
   `https://<game>/#playtest=<id>`. It keeps the same id on whatever it records itself.
2. The game calls `pageSessionId()` where it called `sessionId()`, once a page load, and gives the
   answer to its stats and its tapes.
3. A report reads the session back under the site `playtest-page`: `parseStored` does it for the
   game's own report, and `umm-dev tapes list` for its runs. `--site playtest-page` keeps only those.
   A site rule of your own named `playtest`, for a dev server or a preview, is another thing.

**No Worker changes.** The id is 32 hex characters like any other, so a Worker that is already
deployed takes it. The last eight are always `PLAYTEST_MARK`; the first eight stay random, because
the tools name a run by them.

**An id is good for one load.** Batches and pieces are kept under the id and a count from 0, so a
second load with the same id would overwrite the first. `pageSessionId` takes the id off the
address and leaves `#playtest`; a reload finds that and makes an id of its own, which still ends in
the mark. It treats an id it did not make the same way.

**Nothing is stored on the player's device.** The id is random for each game handed out, so the
games one visitor tried are not linked to each other. Say on that page's privacy notice that the
answer and the recording share an id: together they say more than either does.

A game that is shown in a frame has to allow the page's origin: `framedBy` in the kit's `headers()`
([build.md](build.md)).

## `runtime/stats/worker.ts`

Server-safe. `statsWorker({ name, spec, sites, now? })` returns `{ fetch(req, env) }`. The bucket
is `env.STATS`.

| Request | Answer |
|---|---|
| GET `/` | 200 `<name> stats: ok` |
| any other path | 404 |
| an origin no rule matches, or none | 403 |
| OPTIONS | 204 with CORS for that origin |
| a method other than POST | 405 |
| a body over `MAX_BYTES` | 413 |
| not JSON, or refused by the spec | 400 with the reason |
| a good batch | 204, kept at `batchKey` |

It keeps the rebuilt batch plus `at`, `site` and `browser`. It never reads the IP.

## `@ummgames/dev/stats`

For the game's report tool, run in node.

| Export | What it does |
|---|---|
| `parseReportArgs(argv)` | `[day \| from..to] [--days N] [--site S]... [--all] [--no-pull] [--json]`; other `--flags` go to `rest` |
| `daysOf({ range, days, today })` | The UTC days, oldest first; today by default |
| `pullDays({ remote, cache, days })` | `rclone copy <remote>/<day> <cache>/<day>` for each day the bucket has; returns those days |
| `readDays(cache, days)` | Every kept object of those days, parsed |
| `sessionsOf(raw, { parse, sites })` | Objects to sessions by `sid`, events in time order; counts what `parse` refused |
| `median`, `tally`, `table` | Sums and a plain-text table |
| `arrivalRows(sessions, { startedAt })` | The arrivals rows: `all loads`, `desktop`, `phone or tablet`, then one per build. Only sessions with a `boot` count. `startedAt(session)` is the game's rule: the `t` of its first move or run start, or null |
| `formatArrivals(rows)` | The rows as a heading line and a table; `''` for none |
| `hasRemote(remote)` | Whether rclone is on this machine and has the remote, by its name or `<name>:<bucket>`. False with no rclone |
| `wranglerToken(cwd)` | wrangler's login token, from the wrangler in `<cwd>/node_modules`. Throws when there is none or it is not logged in |
| `pullDaysApi({ account, token, bucket, cache, days })` | `pullDays` without rclone: lists each `<day>/` prefix through the Cloudflare API and writes every object the cache lacks to `<cache>/<key>`; returns the days the bucket had. Reads only |

**With no rclone remote, pull through the API.** A report tool that should run on a machine
without the remote checks `hasRemote` first:

```js
if (hasRemote(REMOTE)) pullDays({ remote: REMOTE, cache, days })
else
  await pullDaysApi({
    account: process.env.CLOUDFLARE_ACCOUNT_ID,
    token: wranglerToken(root),
    bucket: 'my-game-stats',
    cache,
    days,
  })
```

The account id comes from the environment, never from a tracked file.

**An arrivals row** counts `loads`, how many started `hidden`, had no renderer (`noGl`), `drew`
three seconds of frames, and of those how many ran under 20 (`slow`), 20 to 39 (`mid`) and 40 or
more (`fast`) frames a second; how many `started` and the median `startedSecs`; and how many
only `looked`, with the median `lookedSecs` from their last `gone`.

**A load that never started is a visitor, not a session.** Before `arrival` it sent nothing, so
leave it out of the game's other sums, or they stop being comparable with earlier weeks:

```js
const played = sessions.filter((s) => !s.events.some((e) => e.e === 'boot') || startedAt(s) !== null)
```

## File formats

One object per batch, at `<UTC day>/<sid>/<seq>.json`:

```json
{ "v": 1, "sid": "…32 hex…", "seq": 0, "build": "abc1234", "backend": "webgl2",
  "events": [{ "e": "start", "level": "one", "t": 3.2, "dev": "keyboard" }],
  "at": "2026-11-19T06:13:00.000Z", "site": "crazygames", "browser": "chrome" }
```

## How it works

The page queues events in memory and sends them as `text/plain` beacons, which need no CORS
preflight. The Worker matches the `Origin` header to a site, rebuilds the batch through the
game's spec, so it keeps nothing a client added, and writes one object. The session id is made
per page load and never stored, so sessions cannot be linked to each other or to a person.

## Troubleshooting

- **Nothing arrives.** The page sends nothing before the first input, unless `arrival` is on.
  Check the build has the endpoint, then look for a 403 (the origin is not in `sites`) or a 400 (the spec refused it)
  in the Worker's tail.
- **Every batch is a 400 after turning `arrival` on.** The deployed Worker has the old spec and
  does not know `boot`. Deploy the Worker, then the game.
- **A 400 `bad event`.** An event's name, `t` or `dev` failed, or the spec's `event` returned
  another `e`. Every event in a batch must pass.

## For agents

- The spec is the privacy promise: a field the spec does not return is never kept. Keep the
  game's privacy page in step with it.
- Bump the spec's `version` when an event changes meaning; the Worker refuses the old version,
  so deploy the Worker with the game.
- Test the spec with `parseBatch` on a batch the game's own queue made.
- Never rename `boot`, `settle`, `gone` or their fields: deployed Workers and kept days know
  them by these names.
