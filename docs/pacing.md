# Pacing: a host that reads the room

A small engine that watches how a run feels to the player and says when the game should bring a change,
a surge or some help, and how hard to press in between. After Valve's AI Director in Left 4 Dead. It
owns no content: it makes a call, and the game answers with something of its own.

| Piece | Kind | What it does |
|---|---|---|
| `runtime/sim/pacing.ts` | copied | The engine: gauges, beats, calls, and what is kept of a player between runs |
| `runtime/dev/pace-hud.ts` | copied | A dev readout: the beat, a minute of heat and staleness, and a button for each call |

Neither imports anything. The engine uses no DOM, clock, random number or trig, its state is plain
data, and a step allocates nothing, so it can run inside a deterministic sim and be hashed with it.

It is not [director.md](director.md), which is a camera.

## Quick start

1. Copy both files:

   ```sh
   pnpm exec umm-dev copy sim/pacing.ts
   pnpm exec umm-dev copy dev/pace-hud.ts
   ```

2. Write the game's numbers as a `PaceConfig` (see "Config" below).
3. Write the game's half as one system that runs last in the step, after everything that makes an
   event:

   ```ts
   import { answer, beat, feel, newPace, type PaceSense, pickMove, refuse, stepPace } from './pacing'

   const sense: PaceSense = { health: 1, strain: 0, idle: 0, landmark: false }

   export function host(w: World, dt: number): void {
     const p = w.pace
     if (!p) return
     for (const e of w.events) {
       if (e.kind === 'hit') feel(p, 0.2, e.share) // heat, and the share of health it took
       if (e.kind === 'newRoom') beat(p, 1) // something new happened
     }
     sense.health = w.player.hp / w.player.maxHp
     sense.strain = Math.min(1, enemiesNear(w) * 0.14)
     sense.idle = w.player.idleFor
     sense.landmark = w.boss !== null
     stepPace(p, PACE, sense, dt)
     if (p.call === '') return
     const id = pickMove(p, PACE, options(w, p.call)) // only what can come now
     if (id !== '' && bring(w, id)) answer(p, PACE, id)
     else refuse(p, PACE)
   }
   ```

4. Read `p.press` wherever the game decides how much comes next, such as a spawn rate.
5. Show the readout behind a flag, in a dev or preview build:

   ```ts
   if (flags.pace === 'hud') {
     const { PaceHud } = await import('./dev/pace-hud')
     hud = new PaceHud(document.body, (call) => forceCall(world, call))
   }
   // once a frame in play
   hud?.update(world.pace, dt)
   ```

## The calls

| `p.call` | When | What a game might bring |
|---|---|---|
| `lift` | Nothing new for as long as `patience` | Any change: a pickup on the way, an event, a new kind of thing |
| `surge` | The player is coasting | A fight, a crowd, a rival closing. `p.bold` is how big |
| `relief` | Health under `reliefAt` | Help within reach, or less pressure coming |
| `boost` | No growth for `boostAfter` | A way to grow stronger, or where to find one |
| `''` | Nothing is wanted | |

Answer or refuse each call on the step it is read. A refused call comes again after `retry` seconds.

## The beats

| `p.phase` | What it is |
|---|---|
| `coldOpen` | The first seconds. Ends on the clock. |
| `buildUp` | The run as it is. Surges and boosts are called only here. |
| `crescendo` | A peak, called or made by the run itself. No surge or boost is called. |
| `peakFade` | The peak drains, for `fadeMax` at most. |
| `breather` | A rest, longer the more the peak cost. A peak that cost nothing gets none. |
| `landmark` | The game's own set piece (`sense.landmark`). Nothing is called and `press` is 1. |
| `interval` | The game's own rest (`sense.interval`). Nothing is called, goes stale or is learned. |

## `runtime/sim/pacing.ts`

| Export | What it does |
|---|---|
| `newPace(cfg, ease?, memory?)` | A fresh pace. `ease` is where an unknown player is thought to stand, `0.5` by default; a `memory` wins over it. |
| `stepPace(p, cfg, sense, dt)` | One step. Then read `p.press` and `p.call`. |
| `feel(p, heat, cost?)` | Something pressed the player. `cost` is the share of their health it took. |
| `beat(p, weight)` | Something new happened. 1 clears the staleness, less clears a part. |
| `grew(p)` | The player grew stronger. |
| `pickMove(p, cfg, options)` | Which to bring: the one answered longest ago, leaned by taste. `''` for an empty list. |
| `answer(p, cfg, id, weight?)` | The game brought `id`. A `weight` under 1 is an offer, so the next change comes sooner. |
| `refuse(p, cfg)` | The game has nothing to bring now. |
| `outcome(p, cfg, id, taken)` | A thing offered was taken up, or let go. Moves the player's taste. |
| `remember(p, cfg, lost)` | What to keep once the run is over, a `PaceMemory`. |
| `readMemory(raw)` | A memory read back from a save, or `undefined` for anything that is not one. |
| `standing(p, cfg)` | How easily the player is doing, 0 to 1, leaned by their past runs. |

Types: `Pace`, `PaceConfig`, `PaceSense`, `PaceMemory`, `PaceCall`, `PacePhase`.

## `runtime/dev/pace-hud.ts`

`new PaceHud(root, force)` adds the panel to `root` and calls `force(kind)` from its buttons.
`update(pace, dt)` once a frame redraws it four times a second; with no pace it says so. Red is heat
and amber is staleness, the last minute across. `PaceReadout` is the part of a `Pace` it reads.

For `force`, set `p.call` to the kind, then answer it as any call.

## Config

There are no defaults: the numbers are the game's. These are from a game with two minute runs, as a
place to start.

| Field | Start | What it is |
|---|---|---|
| `coldOpen` | 12 | Seconds the cold open lasts. |
| `peak`, `fade` | 0.8, 0.45 | Heat that makes a peak, and under which one has drained. |
| `cool` | 0.08 | Heat lost a second. |
| `patience`, `coldPatience` | 4, 4 | Seconds with nothing new until a change is called, and the same in the cold open. |
| `crescendo`, `fadeMax` | 7, 10 | Seconds a peak holds, and the longest its fade waits. |
| `breatherMin`, `breatherMax` | 5, 9 | The shortest and longest rest, seconds. |
| `tollFree` | 0.08 | Share of health a peak may cost with no rest after it. |
| `pressMin`, `pressMax` | 0.8, 1.2 | The bounds of `press`. |
| `easeTime` | 15 | Seconds for `ease` to follow the player. Shorter for shorter runs. |
| `surgeEase` | 0.72 | How easily they must be doing for a surge. |
| `liftEvery`, `surgeEvery`, `surgeFirst`, `reliefEvery`, `boostEvery` | 8, 35, 30, 25, 60 | Least seconds between two of a kind, and before the first surge. |
| `reliefAt`, `reliefHold` | 0.35, 10 | Health that calls help, and the seconds `press` then stays at its least. |
| `boldMax`, `boldUp`, `boldDown` | 2, 1.25, 0.7 | How far surges grow, and by what after an easy one and a costly one. |
| `boostAfter` | 35 | Seconds without growth. `1e9` for a game with nothing to grow. |
| `formPull`, `formRate` | 0.3, 0.4 | How far past runs lean this one, and how fast runs move that. |
| `tasteRate`, `tasteWeight` | 0.3, 0.7 | How far one outcome moves a taste, and how much taste counts. |
| `idle` | 6 | Seconds with no input after which nothing is called. |
| `retry` | 1 | Seconds until a refused call is made again. |

## What to watch for

- **Bring things out of sight, or say so.** Something that appears on the screen gives the host away.
  Measure the widest screen's corner, not its middle.
- **Say what presses the player, and keep help quiet.** Announced help reads as pity.
- **Health is whatever losing looks like.** In a race it is the place, so a car last in a close pack
  is not coasting. With health always 1, a struggling player reads as a strong one and gets surges.
- **An offer can pay.** A thing that raises a score helps the strongest player most. Offer it only
  to one who is not coasting, and measure the takings with and without the host.
- **Leave out what is tuned or compared:** a scripted opening, a fight tuned to be close, a daily
  everyone shares.
- **Credit the player only with their own.** An event of another car's pickup is not a `beat` here.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Nothing is ever called | `sense.idle` is never reset, or `landmark` or `interval` stays true. |
| `surge` never comes | `ease` never reaches `surgeEase`: `strain` holds the heat up, or `easeTime` is long for the run. |
| The same answer every time | `options` offers one thing: taste and turns need at least two. |
| A replay differs | The memory is an input: keep it with the seed. |
| The readout's buttons do nothing | `force` must set `p.call` and answer it where the sim steps. |

## For agents

- Change the engine here, never in a game's copy, and take it with `umm-dev copy`. Content, and
  anything with a game's name on it, goes in the game's half.
- Prove it with stand-ins at three skills, with the host and without: quiet stretches, results and
  earnings. They can show it did no harm. They cannot show it is more fun: a person has to play it.
- Check that a world that asks for no host replays exactly as it did before.
