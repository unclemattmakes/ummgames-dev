/**
 * Pacing: a host that reads the room. It watches how a run feels to the player and says when the game
 * should bring a change, a surge or some help, and how hard to press in between. After Valve's AI
 * Director in Left 4 Dead (Booth, 2009). docs/pacing.md in the kit says how to wire it and tune it.
 *
 * It owns no content. The game tells it what happened (`feel`, `beat`) and how things stand (`PaceSense`),
 * steps it, and reads two things back:
 * - `press`: a multiplier on what comes next, always inside `cfg.press`;
 * - `call`: what the moment wants, or ''. The game answers with something of its own it can bring now
 *   (`answer`), or says it cannot (`refuse`) and is asked again shortly.
 *
 * It imports nothing and names nothing of any game: what a game brings belongs in a file of its own. The
 * state is plain data, so a save or a replay carries it, and nothing here draws a random number or
 * allocates on a step.
 *
 * The beats:
 *   coldOpen   the first seconds. Ends on the clock, after `cfg.coldOpen`.
 *   buildUp    the run as it is. Surges and changes are called from here.
 *   crescendo  a peak, called by the pacer or made by the run itself.
 *   peakFade   the peak drains: nothing is added until it has, or `fadeMax` runs out.
 *   breather   a short rest, as long as the peak was costly. A peak that cost nothing gets none.
 *   landmark   a set piece with its own pacing (a boss, a finale). The pacer only watches.
 *   interval   a rest of the game's own (a lull between attacks). Nothing is called and nothing goes stale.
 *
 * What it knows of the player past this minute:
 * - `taste`: which of the things brought are taken up and which are let go (`outcome`). What a player walks
 *   past comes less often, and what they go for comes more.
 * - `form`: how their runs have gone (`remember`, kept by the game between runs). It leans `press` and the
 *   surges, so a player wrecked in the last run is met more gently in this one.
 * - `bold`: how big the next surge may be. One that cost the player nothing makes the next bigger, and one
 *   that hurt makes it smaller.
 * - `dry`: how long since they last grew stronger (`grew`). Too long and a `boost` is called.
 *
 * Three choices, and why:
 * - A surge is called for a player who is coasting, not at the top of the intensity curve. A peak the run
 *   made by itself is let play out and nothing is piled onto it.
 * - Staleness calls a change by itself, so a run that is easy and dull is answered, not only a hard one.
 * - `peakFade` has a longest length. A horde never clears, so waiting for it to could last for ever.
 */

export type PacePhase =
  | 'coldOpen'
  | 'buildUp'
  | 'crescendo'
  | 'peakFade'
  | 'breather'
  | 'landmark'
  | 'interval'

/** What the moment wants: a change of any kind, a fight, help, or a way to grow stronger. */
export type PaceCall = '' | 'lift' | 'surge' | 'relief' | 'boost'

/** What is kept of a player between runs. Plain numbers: how runs go, and what they take up. */
export interface PaceMemory {
  /** 0 struggling to 1 coasting, over the last few runs. */
  form: number
  /** By answer, -1 always let go to 1 always taken up. */
  taste: Record<string, number>
}

export interface PaceConfig {
  /** The longest the cold open lasts, seconds. */
  coldOpen: number
  /** Heat at which a run has made its own peak, and under which a peak has drained. */
  peak: number
  fade: number
  /** Heat lost a second. */
  cool: number
  /** Seconds with nothing new until a change is called, and the same in the cold open. */
  patience: number
  coldPatience: number
  /** Seconds a crescendo holds, the longest a fade waits, and a breather's shortest and longest. */
  crescendo: number
  fadeMax: number
  breatherMin: number
  breatherMax: number
  /** Cost of a peak, as a share of the player's health, under which no breather follows. */
  tollFree: number
  /** The least and the most `press` can be. */
  pressMin: number
  pressMax: number
  /** Seconds for `ease` to follow the player most of the way, and the ease a surge asks for. */
  easeTime: number
  surgeEase: number
  /** Least seconds between two calls of a kind, and from the run's start to the first surge. */
  liftEvery: number
  surgeEvery: number
  surgeFirst: number
  reliefEvery: number
  /** Health under which help is called, and the seconds after it comes that `press` stays at its least. */
  reliefAt: number
  reliefHold: number
  /** The most `bold` can be, what a surge that cost nothing multiplies it by, and what one that hurt does. */
  boldMax: number
  boldUp: number
  boldDown: number
  /** Seconds without growing stronger until a boost is called, and the least between two. */
  boostAfter: number
  boostEvery: number
  /** How far `form` moves `ease` for the press and the surges, and how fast runs move `form`, 0 to 1. */
  formPull: number
  formRate: number
  /** How far one outcome moves a taste, and how much a taste counts when picking, both 0 to 1. */
  tasteRate: number
  tasteWeight: number
  /** Seconds with no input after which nothing is called. */
  idle: number
  /** Seconds until a call the game could not answer is made again. */
  retry: number
}

/** How things stand, filled in by the game before each step. The game keeps one and reuses it. */
export interface PaceSense {
  /** The player's health, 0 to 1. */
  health: number
  /** How pressed the player is by what stands round them now, 0 to 1. Heat never falls under it. */
  strain: number
  /** Seconds since the player last did anything. */
  idle: number
  /** A set piece has the floor: nothing is called and `press` is 1. */
  landmark: boolean
  /** A rest of the game's own is on: nothing is called, and waiting is not staleness. */
  interval?: boolean
}

export interface Pace {
  phase: PacePhase
  /** Seconds in this phase, and in the run. */
  t: number
  time: number
  /** How hot it is now, 0 to 1: hits and near things raise it, quiet cools it. */
  heat: number
  /** How long since something new, as a share of the player's patience. 1 and a change is due. */
  stale: number
  /** How easily the player is doing, 0 struggling to 1 coasting. Slow. */
  ease: number
  /** What the current peak has cost in health; in the build-up, the last `TOLL_FADE` seconds or so. */
  toll: number
  /** The breather under way's length. */
  rest: number
  press: number
  /** The size of the next surge, from 1. `mine`: the peak under way is one the pacer called. */
  bold: number
  mine: boolean
  call: PaceCall
  /** Seconds until each kind may be called again. */
  liftT: number
  surgeT: number
  reliefT: number
  boostT: number
  /** Seconds since the player last grew stronger, and of the hold after help. */
  dry: number
  hold: number
  /** `PaceMemory`'s two, as this run started and as it has gone since. */
  form: number
  taste: Record<string, number>
  /** Ease added up over `easeN` seconds: the run's average, for `remember`. */
  easeSum: number
  easeN: number
  /** Answers given, and for each answer the count it was last given at. */
  n: number
  used: Record<string, number>
  /** How many of each call were answered, and peaks the run made by itself. */
  lifts: number
  surges: number
  reliefs: number
  boosts: number
  peaks: number
  /** Calls the game had no answer to, and by answer how often it was taken up and let go. */
  refused: number
  tally: Record<string, [number, number]>
}

/**
 * A fresh pace. `ease` is where a player with no `memory` is thought to stand: 0.5 not known, less for a
 * first-timer. With one, the run starts where their runs have been.
 */
export function newPace(cfg: PaceConfig, ease = 0.5, memory?: PaceMemory): Pace {
  return {
    phase: 'coldOpen',
    t: 0,
    time: 0,
    heat: 0,
    stale: 0,
    ease: memory ? memory.form : ease,
    toll: 0,
    rest: 0,
    press: 1,
    bold: 1,
    mine: false,
    call: '',
    liftT: 0,
    surgeT: cfg.surgeFirst,
    reliefT: 0,
    boostT: 0,
    dry: 0,
    hold: 0,
    form: memory ? memory.form : 0.5,
    taste: { ...memory?.taste },
    easeSum: 0,
    easeN: 0,
    n: 0,
    used: {},
    lifts: 0,
    surges: 0,
    reliefs: 0,
    boosts: 0,
    peaks: 0,
    refused: 0,
    tally: {},
  }
}

/** Seconds over which a blow in the build-up stops counting toward the next peak's cost. */
const TOLL_FADE = 12

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)

/** Something pressed the player: heat rises by `heat`, and `cost` is the share of their health it took. */
export function feel(p: Pace, heat: number, cost = 0): void {
  p.heat = clamp(p.heat + heat, 0, 1)
  p.toll += cost
}

/** Something new happened. `weight` 1 is a big moment that clears the staleness; less clears a part. */
export function beat(p: Pace, weight: number): void {
  p.stale = Math.max(0, p.stale - weight)
}

/** The player grew stronger. */
export function grew(p: Pace): void {
  p.dry = 0
}

/** Something the game offers, brought by a call or not, was taken up or let go by the player. */
export function outcome(p: Pace, cfg: PaceConfig, id: string, taken: boolean): void {
  const was = p.taste[id] ?? 0
  p.taste[id] = was + ((taken ? 1 : -1) - was) * cfg.tasteRate
  const t = p.tally[id] ?? [0, 0]
  p.tally[id] = taken ? [t[0] + 1, t[1]] : [t[0], t[1] + 1]
}

/** What to keep of the player once a run is over. `lost`: it ended on a wreck, whatever came before. */
export function remember(p: Pace, cfg: PaceConfig, lost: boolean): PaceMemory {
  const went = lost ? 0 : p.easeN > 0 ? p.easeSum / p.easeN : p.form
  return { form: clamp(p.form + (went - p.form) * cfg.formRate, 0, 1), taste: { ...p.taste } }
}

/** A memory read back from a save, or undefined for anything that is not one. */
export function readMemory(raw: unknown): PaceMemory | undefined {
  const m = raw as Partial<PaceMemory> | null | undefined
  if (typeof m?.form !== 'number' || !Number.isFinite(m.form)) return undefined
  const taste: Record<string, number> = {}
  for (const [id, v] of Object.entries(m.taste ?? {}))
    if (typeof v === 'number' && Number.isFinite(v)) taste[id] = clamp(v, -1, 1)
  return { form: clamp(m.form, 0, 1), taste }
}

/**
 * Which of `options` to bring, or '': the one answered longest ago, never counting as longest, then the
 * earliest listed. Taste stretches or shrinks the wait, so what a player lets go comes round less often, and
 * still comes when there is nothing else.
 */
export function pickMove(p: Pace, cfg: PaceConfig, options: readonly string[]): string {
  let best = ''
  let top = Number.NEGATIVE_INFINITY
  for (const id of options) {
    const age = p.n + 1 - (p.used[id] ?? 0)
    const wait = age * (1 + (p.taste[id] ?? 0) * cfg.tasteWeight)
    if (wait > top) {
      top = wait
      best = id
    }
  }
  return best
}

/**
 * The game brought `id` in answer to the call. `weight`: how much of a change it is by itself. Less than 1 is
 * an offer (a place pointed out), worth something only once it is taken up: the next change comes sooner.
 */
export function answer(p: Pace, cfg: PaceConfig, id: string, weight = 1): void {
  if (p.call === '') return
  p.used[id] = ++p.n
  if (p.call === 'surge') {
    p.surges++
    p.surgeT = cfg.surgeEvery
    // A fight is a change too.
    p.liftT = cfg.liftEvery
    enter(p, 'crescendo')
    p.mine = true
  } else if (p.call === 'lift') {
    p.lifts++
    p.liftT = cfg.liftEvery * weight
  } else if (p.call === 'relief') {
    p.reliefs++
    p.reliefT = cfg.reliefEvery
    p.hold = cfg.reliefHold
  } else {
    p.boosts++
    p.boostT = cfg.boostEvery
  }
  p.stale = Math.min(p.stale, 1 - weight)
  p.call = ''
}

/** The game has nothing it can bring now: the call stands down and is made again in `cfg.retry` s. */
export function refuse(p: Pace, cfg: PaceConfig): void {
  if (p.call === 'surge') p.surgeT = cfg.retry
  else if (p.call === 'lift') p.liftT = cfg.retry
  else if (p.call === 'relief') p.reliefT = cfg.retry
  else if (p.call === 'boost') p.boostT = cfg.retry
  p.refused++
  p.call = ''
}

function enter(p: Pace, phase: PacePhase): void {
  p.phase = phase
  p.t = 0
  // The blows that made a peak are part of its cost, so the toll is cleared on the way out of one.
  if (phase === 'buildUp') p.toll = 0
}

/** How easily the player is doing, leaned by how their runs have gone. */
export const standing = (p: Pace, cfg: PaceConfig): number =>
  clamp(p.ease + (p.form - 0.5) * cfg.formPull, 0, 1)

/** One step: the gauges, the beat, and then `press` and `call` for the game to read. */
export function stepPace(p: Pace, cfg: PaceConfig, s: PaceSense, dt: number): void {
  p.t += dt
  p.time += dt
  p.liftT = Math.max(0, p.liftT - dt)
  p.surgeT = Math.max(0, p.surgeT - dt)
  p.reliefT = Math.max(0, p.reliefT - dt)
  p.boostT = Math.max(0, p.boostT - dt)
  p.hold = Math.max(0, p.hold - dt)
  p.heat = Math.max(p.heat - cfg.cool * dt, clamp(s.strain, 0, 1))
  const away = s.idle >= cfg.idle
  // Nobody at the controls is not a bored player.
  const interval = s.interval === true
  if (!away && !s.landmark && !interval) p.dry += dt
  if (!away && !s.landmark && !interval)
    p.stale = Math.min(1, p.stale + dt / (p.phase === 'coldOpen' ? cfg.coldPatience : cfg.patience))
  // Easy is whole and cool, hard is hurt or hot, and between the two it drifts to the middle.
  const to =
    s.health < 0.5 || p.heat >= cfg.peak ? 0 : s.health > 0.8 && p.heat < cfg.fade ? 1 : 0.5
  // An interval says nothing of how they do: anyone is whole and cool in one.
  if (!away && !interval) {
    p.ease += (to - p.ease) * Math.min(1, dt / cfg.easeTime)
    p.easeSum += p.ease * dt
    p.easeN += dt
  }

  if (s.landmark) {
    if (p.phase !== 'landmark') enter(p, 'landmark')
    p.press = 1
    p.call = ''
    p.stale = 0
    return
  }
  if (interval) {
    if (p.phase !== 'interval') enter(p, 'interval')
    p.press = 1
    p.call = ''
    p.stale = 0
    p.toll = 0
    return
  }
  switch (p.phase) {
    case 'interval':
      enter(p, 'buildUp')
      break
    case 'landmark':
      // What follows a set piece is its breather.
      p.rest = cfg.breatherMin
      enter(p, 'breather')
      break
    case 'coldOpen':
      if (p.t >= cfg.coldOpen) enter(p, 'buildUp')
      break
    case 'buildUp':
      p.toll *= 1 - Math.min(1, dt / TOLL_FADE)
      if (p.heat >= cfg.peak) {
        p.peaks++
        enter(p, 'crescendo')
      }
      break
    case 'crescendo':
      if (p.t >= cfg.crescendo) enter(p, 'peakFade')
      break
    case 'peakFade':
      if (p.heat > cfg.fade && p.t < cfg.fadeMax) break
      if (p.mine) {
        p.mine = false
        p.bold = clamp(p.bold * (p.toll < cfg.tollFree ? cfg.boldUp : cfg.boldDown), 1, cfg.boldMax)
      }
      if (p.toll < cfg.tollFree) enter(p, 'buildUp')
      else {
        // A quarter of the player's health gone in one peak is worth the longest rest.
        p.rest = cfg.breatherMin + (cfg.breatherMax - cfg.breatherMin) * Math.min(1, p.toll * 4)
        enter(p, 'breather')
      }
      break
    case 'breather':
      if (p.t >= p.rest) enter(p, 'buildUp')
      break
  }

  const at = standing(p, cfg)
  const resting = p.phase === 'peakFade' || p.phase === 'breather'
  p.press =
    p.phase === 'coldOpen'
      ? 1
      : // Only a peak that cost something is backed away from, and a player just helped.
        p.hold > 0 || (resting && p.toll >= cfg.tollFree)
        ? cfg.pressMin
        : at >= 0.5
          ? 1 + (cfg.pressMax - 1) * (at - 0.5) * 2
          : 1 - (1 - cfg.pressMin) * (0.5 - at) * 2

  p.call = ''
  if (away) return
  if (s.health < cfg.reliefAt && p.reliefT <= 0) p.call = 'relief'
  else if (p.phase === 'buildUp' && p.surgeT <= 0 && at >= cfg.surgeEase && p.heat < cfg.fade)
    p.call = 'surge'
  else if (p.phase === 'buildUp' && p.dry >= cfg.boostAfter && p.boostT <= 0) p.call = 'boost'
  else if (p.stale >= 1 && p.liftT <= 0 && !resting) p.call = 'lift'
}
