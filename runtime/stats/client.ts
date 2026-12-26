// Play stats in the page: a queue of events, batched and posted to the game's stats Worker
// (worker.ts) with `navigator.sendBeacon`. The game decides what to record; this file decides
// when and how it goes.
//
// - Never on the load path. Nothing is sent before the player's first input; then every
//   `flushMs` and when the page hides or closes. A send is fire and forget: a down endpoint is
//   invisible to the player.
// - With `arrival` on, a page load is counted before any input: a visitor who looks and leaves,
//   and a player whose device makes no key or press, would otherwise send nothing at all. The
//   page says what it met (`boot`), how fast it drew (`settle`) and how long a visitor who never
//   started looked (`gone`), and sends once a few seconds in and as it hides, armed or not.
// - Nothing personal. A random id per page load, never stored (no localStorage, no cookie), the
//   build, the game's own batch fields and the device last used.
//
// PAGE-SAFE. `createStatsQueue` has no DOM, so a unit test drives it; `startStats` listens on the
// page. Imports only batch.ts.

import {
  type ArrivalEvent,
  type Batch,
  type Device,
  type EventBase,
  isPlaytestSid,
  MAX_EVENTS,
  MAX_T,
  PLAYTEST_MARK,
  type Unstamped,
} from './batch'

/** Past this many unsent events, more are dropped: an endpoint cannot keep a runaway session. */
export const MAX_QUEUE = 2000
/** How often a batch goes while playing, by default. */
export const FLUSH_MS = 30_000

/** An event as the game pushes it: the queue adds `t` and `dev`. */
export type Pushed<E extends EventBase> = Unstamped<E>

export interface StatsQueue<E extends EventBase> {
  /** Events waiting to go. */
  readonly size: number
  /** The device last used; each event carries it. */
  device: Device
  /** Queue one event, stamped with the clock and the device. Dropped past `MAX_QUEUE`. */
  push(ev: Pushed<E>): void
  /** Send what is queued, at most `MAX_EVENTS` a batch. */
  flush(): void
}

export interface StatsQueueOptions<M> {
  /** The game's batch version (`StatsSpec.version`). */
  version: number
  /** The session id (`sessionId()`), the build and the game's own batch fields. */
  meta: { sid: string; build: string } & M
  /** Seconds since the page loaded. */
  now: () => number
  /** Where a batch goes, as its JSON text. */
  send: (body: string) => void
  /** Sees every event as it is queued (a console log). */
  log?: (ev: EventBase) => void
}

/** A queue apart from the page: what to send and in what batches. */
export function createStatsQueue<M, E extends EventBase>(o: StatsQueueOptions<M>): StatsQueue<E> {
  const queue: E[] = []
  let seq = 0
  let device: Device = 'keyboard'
  return {
    get size() {
      return queue.length
    },
    get device() {
      return device
    },
    set device(d: Device) {
      device = d
    },
    push(ev) {
      if (queue.length >= MAX_QUEUE) return
      const full = { ...ev, t: Math.round(o.now() * 10) / 10, dev: device } as E
      queue.push(full)
      o.log?.(full)
    },
    flush() {
      while (queue.length > 0) {
        const events = queue.splice(0, MAX_EVENTS)
        const batch = { ...o.meta, v: o.version, seq: seq++, events } as Batch<M, E>
        o.send(JSON.stringify(batch))
      }
    },
  }
}

/** Fire and forget: a beacon, or a keepalive fetch where there is no beacon or it was refused. */
export function post(url: string, body: string): void {
  try {
    // A string goes as text/plain: a simple request, so no CORS preflight.
    if (navigator.sendBeacon?.(url, body)) return
  } catch {
    // Fall through to fetch.
  }
  try {
    // no-cors: the answer is never read, and a refusal logs nothing.
    void fetch(url, {
      method: 'POST',
      body,
      keepalive: true,
      mode: 'no-cors',
      credentials: 'omit',
    }).catch(() => {})
  } catch {
    // Nothing: the player must never notice.
  }
}

/** 32 random hex characters: a session id, made per page load and never stored. */
export function sessionId(): string {
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

/** A session id for a playtest: random like any other, with the ending that says so. */
export const playtestId = (): string => sessionId().slice(0, -PLAYTEST_MARK.length) + PLAYTEST_MARK

/** The name in the address's fragment that carries a playtest's id: `#playtest=<id>`. */
export const PLAYTEST_KEY = 'playtest'

/** The part of `window` `pageSessionId` needs, so a test can hand in its own. */
export interface SessionPage {
  readonly location: { readonly href: string }
  readonly history: Pick<History, 'state' | 'replaceState'>
}

/**
 * This page load's session id: the one a playtest page handed over in the fragment
 * (`#playtest=<id>`), else `sessionId()`. Call it once a page load and keep the answer.
 *
 * An id is good for one load. A second load under it would start again at batch 0 and overwrite
 * the first load's in the bucket, so the id comes off the address as it is read and `#playtest`
 * stays: a reload finds that, and gets an id of its own that still ends in the mark. A fragment
 * with an id this file did not make gets a fresh one the same way.
 *
 * A fragment and not a query: it never reaches a server, and a game's flags are in the query.
 */
export function pageSessionId(page: SessionPage = window): string {
  let url: URL
  try {
    url = new URL(page.location.href)
  } catch {
    return sessionId()
  }
  const m = /^#playtest(?:=(.*))?$/.exec(url.hash)
  if (!m) return sessionId()
  const given = m[1]
  if (given === undefined) return playtestId()
  url.hash = PLAYTEST_KEY
  try {
    page.history.replaceState(page.history.state, '', url)
  } catch {
    // The address could not be changed, so a reload would bring the same id back: do not use it.
    return playtestId()
  }
  return isPlaytestSid(given) ? given : playtestId()
}

/** Drawn time, in milliseconds, that `settle` measures over. */
export const SETTLE_MS = 3000
/** A gap between frames longer than this is a hidden tab or a stall, not a frame: it is left out. */
export const FRAME_GAP_MS = 500
/** With `arrival` on, the page sends once this long after it starts, input or none, by default. */
export const ARRIVAL_SEND_MS = 6000

/** What the page is like at boot, for the `boot` event. */
export interface BootFacts {
  /** The renderer started. */
  gl: boolean
  /** The tab was on screen. */
  seen: boolean
  /** The page had the keyboard. */
  focus: boolean
  /** The main pointer is a finger. */
  coarse: boolean
  /** The frame's width in pixels. */
  width: number
  /** The game's low quality tier is in force. */
  low: boolean
}

export interface Arrival {
  /** Once, at boot: pushes `boot`. */
  boot(f: BootFacts): void
  /**
   * Every drawn frame, with the milliseconds since the one before. A gap of zero or less, or over
   * `FRAME_GAP_MS`, is not a frame. After `SETTLE_MS` of drawn time it pushes `settle`, once,
   * and returns true, so the caller can send it.
   */
  frame(gapMs: number): boolean
  /**
   * The page hid, `secs` seconds after boot. Pushes `gone` when the player has not started, once
   * per hide (a page fires both `visibilitychange` and `pagehide`). True when the player has not
   * started, pushed or not.
   */
  hide(secs: number): boolean
  /** The page shows again: the next hide may say `gone` again. */
  back(): void
}

/**
 * The three arrival events apart from the page, so a unit test drives it with a plain queue.
 * `started` says whether the player has started: `startStats` passes its `armed`, or the game's
 * own rule.
 */
export function createArrival(
  queue: { push(ev: Pushed<ArrivalEvent>): void },
  started: () => boolean,
): Arrival {
  const gaps: number[] = []
  let drawn = 0
  let settled = false
  let goneSaid = false
  return {
    boot(f) {
      queue.push({
        e: 'boot',
        gl: f.gl,
        seen: f.seen,
        focus: f.focus,
        coarse: f.coarse,
        wide: Math.max(0, Math.min(99, Math.round(f.width / 100))),
        low: f.low,
      })
    },
    frame(gapMs) {
      if (settled || !(gapMs > 0) || gapMs > FRAME_GAP_MS) return false
      gaps.push(gapMs)
      drawn += gapMs
      if (drawn < SETTLE_MS) return false
      settled = true
      const sorted = gaps.slice().sort((a, b) => a - b)
      const mid = sorted[Math.floor(sorted.length / 2)] ?? 0
      queue.push({
        e: 'settle',
        fps: mid > 0 ? Math.max(0, Math.min(240, Math.round(1000 / mid))) : 0,
        moved: started(),
      })
      goneSaid = false
      return true
    },
    hide(secs) {
      if (started()) return false
      if (!goneSaid) {
        goneSaid = true
        queue.push({ e: 'gone', secs: Math.max(0, Math.min(MAX_T, Math.round(secs))) })
      }
      return true
    },
    back() {
      goneSaid = false
    },
  }
}

export interface StatsPage {
  /** The player has pressed something, so batches may go. */
  readonly armed: boolean
  /**
   * A device the page cannot see was used: call with `gamepad` when the game's input takes a
   * pad (the DOM has no event for one). Arms sending like any first input.
   */
  used(d: Device): void
  /**
   * With `arrival` on: say what the page is like, once, as soon as the renderer has started or
   * failed. The page reads the rest of `BootFacts` itself, unless given here. With `gl` false it
   * sends at once: a page that cannot draw has nothing more to say. Without `arrival` it does
   * nothing.
   */
  boot(f: Pick<BootFacts, 'gl' | 'low'> & Partial<BootFacts>): void
  /**
   * With `arrival` on: call every drawn frame with the milliseconds since the one before. It
   * sends `settle` once `SETTLE_MS` of frames are drawn. Without `arrival` it does nothing.
   */
  frame(gapMs: number): void
}

export interface ArrivalOptions {
  /**
   * Whether the player has started, for `settle.moved` and `gone`. Default: `armed`, the first
   * key, pointer press or `used()`. A game whose first input is not yet play (a click that only
   * focuses the frame) passes its own rule, such as its first move.
   */
  started?: () => boolean
  /** When the one unarmed send goes, in milliseconds after `startStats`. Default `ARRIVAL_SEND_MS`. */
  sendMs?: number
}

export interface StartStatsOptions {
  /** The queue to flush. */
  queue: StatsQueue<EventBase>
  /** Called as the page hides or closes, before the flush: push the game's quit event here. */
  leave?: () => void
  /** Called as the page shows again after hiding. */
  back?: () => void
  /** How often to flush once armed. Default `FLUSH_MS`. */
  flushMs?: number
  /**
   * Count the page before the first input: `true`, or its options. The game's event union must
   * include `ArrivalEvent` and its spec must pass those names to `arrivalEvent` (batch.ts), or the
   * Worker refuses every batch that carries one. Call `boot` and `frame` on the page it returns.
   */
  arrival?: boolean | ArrivalOptions
}

/**
 * Listen on the page: the first key, pointer press or `used()` arms sending and sets the
 * device; a mouse move after that says mouse (pointer-lock aiming moves without a press);
 * every `flushMs` it flushes; on `visibilitychange` to hidden and on `pagehide` it calls `leave`
 * and flushes.
 *
 * With `arrival`, it also sends before it is armed: once `sendMs` in, when `settle` is pushed,
 * and as the page hides, where a `gone` goes first if the player has not started. `leave` still
 * runs on every hide, so a game that pushes its own quit there holds it back until the player has
 * started.
 */
export function startStats(o: StartStatsOptions): StatsPage {
  const { queue } = o
  let armed = false
  const flush = () => {
    if (armed) queue.flush()
  }
  const ao: ArrivalOptions | null = o.arrival ? (o.arrival === true ? {} : o.arrival) : null
  const arrival = ao ? createArrival(queue, ao.started ?? (() => armed)) : null
  const bootAt = performance.now()
  if (ao) setTimeout(() => queue.flush(), ao.sendMs ?? ARRIVAL_SEND_MS)
  const used = (d: Device) => {
    queue.device = d
    if (armed) return
    armed = true
    setInterval(flush, o.flushMs ?? FLUSH_MS)
  }
  const opts = { capture: true, passive: true }
  window.addEventListener('keydown', () => used('keyboard'), opts)
  window.addEventListener(
    'pointerdown',
    (e) => used(e.pointerType === 'mouse' ? 'mouse' : 'touch'),
    opts,
  )
  window.addEventListener(
    'pointermove',
    (e) => {
      if (armed && e.pointerType === 'mouse') queue.device = 'mouse'
    },
    opts,
  )
  const leave = () => {
    arrival?.hide((performance.now() - bootAt) / 1000)
    o.leave?.()
    if (arrival) queue.flush()
    else flush()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') leave()
    else {
      arrival?.back()
      o.back?.()
    }
  })
  window.addEventListener('pagehide', leave)
  return {
    get armed() {
      return armed
    },
    used,
    boot(f) {
      if (!arrival) return
      arrival.boot({
        seen: !document.hidden,
        focus: document.hasFocus(),
        coarse: window.matchMedia?.('(pointer: coarse)').matches ?? false,
        width: window.innerWidth,
        ...f,
      })
      if (!f.gl) queue.flush()
    },
    frame(gapMs) {
      if (arrival?.frame(gapMs)) queue.flush()
    },
  }
}
