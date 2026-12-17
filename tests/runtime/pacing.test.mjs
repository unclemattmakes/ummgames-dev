/**
 * runtime/sim/pacing.ts: every move between its beats and the rules it must not break; and its readout,
 * runtime/dev/pace-hud.ts, on a stand-in page.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

/** @param {string} rel @returns {Promise<any>} */
const load = (rel) =>
  import(/* @vite-ignore */ new URL(`../../runtime/${rel}`, import.meta.url).href)

const {
  answer,
  beat,
  feel,
  grew,
  newPace,
  outcome,
  pickMove,
  readMemory,
  refuse,
  remember,
  stepPace,
} = await load('sim/pacing.ts')
const { PaceHud } = await load('dev/pace-hud.ts')

const CFG = {
  coldOpen: 20,
  peak: 0.8,
  fade: 0.45,
  cool: 0.1,
  patience: 10,
  coldPatience: 5,
  crescendo: 6,
  fadeMax: 8,
  breatherMin: 4,
  breatherMax: 10,
  tollFree: 0.05,
  pressMin: 0.8,
  pressMax: 1.2,
  easeTime: 10,
  surgeEase: 0.7,
  liftEvery: 8,
  surgeEvery: 30,
  surgeFirst: 25,
  reliefEvery: 60,
  reliefAt: 0.35,
  reliefHold: 5,
  boldMax: 2,
  boldUp: 1.25,
  boldDown: 0.7,
  boostAfter: 20,
  boostEvery: 15,
  formPull: 0.4,
  formRate: 0.5,
  tasteRate: 0.5,
  tasteWeight: 0.8,
  idle: 6,
  retry: 3,
}
const DT = 1 / 60
const calm = () => ({ health: 1, strain: 0, idle: 0, landmark: false })

/**
 * Steps for `seconds`, or until `until` says so. Returns the seconds it took.
 * @param {any} p @param {any} s @param {number} seconds @param {(p: any) => boolean} [until]
 */
function run(p, s, seconds, until = () => false) {
  for (let t = 0; t < seconds; t += DT) {
    stepPace(p, CFG, s, DT)
    if (until(p)) return t
  }
  return seconds
}
const inBuildUp = () => {
  const p = newPace(CFG)
  p.phase = 'buildUp'
  return p
}

describe('the beats', () => {
  it('leaves the cold open on the clock', () => {
    const p = newPace(CFG)
    const t = run(p, calm(), 60, (q) => q.phase !== 'coldOpen')
    expect(t).toBeCloseTo(20, 0)
    expect(p.phase).toBe('buildUp')
  })

  it('lets a peak the run made play out: no call, then the fade, then a rest', () => {
    const p = inBuildUp()
    feel(p, 0.9, 0.2)
    run(p, calm(), 0.1)
    expect(p.phase).toBe('crescendo')
    const s = calm()
    let called = false
    run(p, s, 5, (q) => {
      called ||= q.call === 'surge'
      return false
    })
    expect(called).toBe(false)
    run(p, s, 20, (q) => q.phase === 'breather')
    expect(p.phase).toBe('breather')
    expect(p.press).toBe(CFG.pressMin)
    run(p, s, 12, (q) => q.phase === 'buildUp')
    expect(p.phase).toBe('buildUp')
  })

  it('gives no rest after a peak that cost nothing', () => {
    const p = inBuildUp()
    feel(p, 0.9)
    const seen = new Set()
    run(p, calm(), 30, (q) => {
      seen.add(q.phase)
      return false
    })
    expect(seen.has('crescendo')).toBe(true)
    expect(seen.has('breather')).toBe(false)
  })

  it('never waits in the fade for a crowd that does not clear', () => {
    const p = inBuildUp()
    p.phase = 'peakFade'
    const t = run(p, { ...calm(), strain: 0.7 }, 60, (q) => q.phase !== 'peakFade')
    expect(t).toBeLessThanOrEqual(CFG.fadeMax + 0.1)
  })

  it('stands back for a landmark, and rests after it', () => {
    const p = inBuildUp()
    p.ease = 1
    p.surgeT = 0
    const s = { ...calm(), landmark: true, health: 0.2 }
    run(p, s, 30, (q) => {
      expect(q.call).toBe('')
      expect(q.press).toBe(1)
      return false
    })
    expect(p.phase).toBe('landmark')
    s.landmark = false
    stepPace(p, CFG, s, DT)
    expect(p.phase).toBe('breather')
  })
})

describe('the calls', () => {
  it('calls a change once nothing new has come for as long as the player has patience', () => {
    const p = inBuildUp()
    p.ease = 0.5
    const t = run(p, { ...calm(), health: 0.7 }, 60, (q) => q.call === 'lift')
    expect(t).toBeCloseTo(CFG.patience, 0)
  })

  it('a beat puts the change off', () => {
    const p = inBuildUp()
    const s = { ...calm(), health: 0.7 }
    run(p, s, 8)
    beat(p, 1)
    expect(run(p, s, 60, (q) => q.call === 'lift')).toBeCloseTo(CFG.patience, 0)
  })

  it('calls a surge for a player who is coasting, never for one who is pressed', () => {
    const easy = inBuildUp()
    run(easy, calm(), 120, (q) => {
      beat(q, 1)
      return q.call === 'surge'
    })
    expect(easy.call).toBe('surge')
    const hard = inBuildUp()
    const t = run(hard, { ...calm(), health: 0.4, strain: 0.6 }, 120, (q) => q.call === 'surge')
    expect(t).toBe(120)
  })

  it('calls help for a player who is nearly lost, over anything else', () => {
    const p = inBuildUp()
    p.stale = 1
    stepPace(p, CFG, { ...calm(), health: 0.2 }, DT)
    expect(p.call).toBe('relief')
    answer(p, CFG, 'pod')
    stepPace(p, CFG, { ...calm(), health: 0.2 }, DT)
    expect(p.call).not.toBe('relief')
  })

  it('a call the game cannot answer comes again after the retry', () => {
    const p = inBuildUp()
    const s = { ...calm(), health: 0.7 }
    run(p, s, 30, (q) => q.call === 'lift')
    refuse(p, CFG)
    expect(run(p, s, 30, (q) => q.call === 'lift')).toBeCloseTo(CFG.retry, 0)
  })

  it('calls nothing with nobody at the controls', () => {
    const p = inBuildUp()
    p.ease = 1
    const t = run(p, { ...calm(), idle: 10 }, 120, (q) => q.call !== '')
    expect(t).toBe(120)
  })

  it('picks the answer given longest ago, so the changes take turns', () => {
    const p = inBuildUp()
    /** @type {string[]} */
    const given = []
    for (let k = 0; k < 6; k++) {
      p.call = 'lift'
      const id = pickMove(p, CFG, ['a', 'b', 'c'])
      answer(p, CFG, id)
      given.push(id)
    }
    expect(given).toEqual(['a', 'b', 'c', 'a', 'b', 'c'])
    expect(pickMove(p, CFG, [])).toBe('')
  })
})

describe('what it knows of the player', () => {
  it('brings what they let go less often, and still when there is nothing else', () => {
    const p = inBuildUp()
    for (let k = 0; k < 3; k++) outcome(p, CFG, 'a', false)
    outcome(p, CFG, 'b', true)
    /** @type {Record<string, number>} */
    const n = { a: 0, b: 0, c: 0, d: 0 }
    for (let k = 0; k < 60; k++) {
      p.call = 'lift'
      const id = pickMove(p, CFG, ['a', 'b', 'c', 'd'])
      n[id] = (n[id] ?? 0) + 1
      answer(p, CFG, id)
    }
    expect(n.b).toBeGreaterThan(n.c)
    expect(n.c).toBeGreaterThan(n.a)
    expect(n.a).toBeGreaterThan(0)
    expect(pickMove(p, CFG, ['a'])).toBe('a')
    expect(p.tally).toEqual({ a: [0, 3], b: [1, 0] })
  })

  it('remembers how runs go: a wreck starts the next one gentler, a stroll harder', () => {
    const p = newPace(CFG)
    run(p, calm(), 90)
    const easy = newPace(CFG, 0.5, remember(p, CFG, false))
    const hard = newPace(CFG, 0.5, remember(p, CFG, true))
    expect(easy.form).toBeGreaterThan(0.65)
    expect(hard.form).toBeLessThan(0.3)
    for (const q of [easy, hard]) {
      q.phase = 'buildUp'
      q.ease = 0.5
      stepPace(q, CFG, calm(), DT)
    }
    expect(easy.press).toBeGreaterThan(1)
    expect(hard.press).toBeLessThan(1)
  })

  it('reads a memory back from a save, and nothing that is not one', () => {
    const m = { form: 0.4, taste: { a: 0.5 } }
    expect(readMemory(JSON.parse(JSON.stringify(m)))).toEqual(m)
    expect(readMemory({ form: 7, taste: { a: -9, b: 'x' } })).toEqual({ form: 1, taste: { a: -1 } })
    for (const bad of [null, undefined, 3, {}, { form: 'x' }])
      expect(readMemory(bad)).toBeUndefined()
  })

  it('grows its surges while they cost nothing, and shrinks them when one hurts', () => {
    const p = inBuildUp()
    const surge = (/** @type {number} */ cost) => {
      p.call = 'surge'
      answer(p, CFG, 'x')
      feel(p, 0.1, cost)
      run(p, calm(), 60, (q) => q.phase === 'buildUp')
      return p.bold
    }
    expect(surge(0)).toBeCloseTo(1.25)
    for (let k = 0; k < 8; k++) surge(0)
    expect(p.bold).toBe(CFG.boldMax)
    expect(surge(0.3)).toBeLessThan(CFG.boldMax)
    for (let k = 0; k < 8; k++) surge(0.3)
    expect(p.bold).toBe(1)
  })

  it('counts an offer as half a change: the next comes sooner than after a whole one', () => {
    const wait = (/** @type {number} */ weight) => {
      const p = inBuildUp()
      p.surgeT = 1e9
      p.call = 'lift'
      p.stale = 1
      answer(p, CFG, 'x', weight)
      return run(p, calm(), 60, (q) => q.call === 'lift')
    }
    expect(wait(1)).toBeCloseTo(CFG.patience, 0)
    expect(wait(0.5)).toBeCloseTo(CFG.patience / 2, 0)
  })

  it('calls a boost for a player who has not grown, and not for one who has', () => {
    const dry = (/** @type {boolean} */ grows) => {
      const p = inBuildUp()
      let n = 0
      run(p, { ...calm(), health: 0.7 }, 40, (q) => {
        if (grows) grew(q)
        if (q.call === 'boost') n++
        if (q.call !== '') answer(q, CFG, q.call)
        return false
      })
      return n
    }
    expect(dry(true)).toBe(0)
    expect(dry(false)).toBe(2)
  })

  it('eases off for a while after help', () => {
    const p = inBuildUp()
    p.ease = 1
    p.call = 'relief'
    answer(p, CFG, 'pod')
    stepPace(p, CFG, calm(), DT)
    expect(p.press).toBe(CFG.pressMin)
    run(p, calm(), CFG.reliefHold + 0.1)
    expect(p.press).toBeGreaterThan(1)
  })

  it('leaves a rest of the game alone: no call, nothing stale, nothing learned of how they do', () => {
    const p = inBuildUp()
    const ease = p.ease
    let called = false
    run(p, { ...calm(), interval: true, health: 0.1 }, 40, (q) => {
      if (q.call !== '') called = true
      return false
    })
    expect(called).toBe(false)
    expect(p.phase).toBe('interval')
    expect([p.stale, p.dry, p.ease]).toEqual([0, 0, ease])
    run(p, calm(), 0.1)
    expect(p.phase).toBe('buildUp')
  })
})

describe('the rules', () => {
  it('press never leaves its bounds, whatever happens', () => {
    const p = newPace(CFG)
    let seed = 7
    const rnd = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    const s = calm()
    for (let i = 0; i < 60 * 600; i++) {
      if (rnd() < 0.02) feel(p, rnd(), rnd() * 0.2)
      if (rnd() < 0.01) beat(p, rnd())
      if (i % 120 === 0) {
        s.health = rnd()
        s.strain = rnd()
        s.landmark = rnd() < 0.1
      }
      stepPace(p, CFG, s, DT)
      if (p.call !== '') {
        if (rnd() < 0.5) answer(p, CFG, 'x')
        else refuse(p, CFG)
      }
      expect(p.press).toBeGreaterThanOrEqual(CFG.pressMin)
      expect(p.press).toBeLessThanOrEqual(CFG.pressMax)
      expect(p.heat >= 0 && p.heat <= 1 && p.ease >= 0 && p.ease <= 1).toBe(true)
    }
  })

  it('is plain data: a copy through text plays on the same', () => {
    const a = inBuildUp()
    run(a, calm(), 12)
    const b = JSON.parse(JSON.stringify(a))
    run(a, calm(), 40)
    run(b, calm(), 40)
    expect(b).toEqual(a)
  })
})

describe('the readout', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** Enough of a page for the readout: elements that keep their children, text and listeners. */
  function page() {
    /** @type {any[]} */
    const made = []
    const pen = { clearRect() {}, beginPath() {}, lineTo: vi.fn(), stroke: vi.fn() }
    vi.stubGlobal('document', {
      createElement: (/** @type {string} */ tag) => {
        /** @type {Record<string, (e: any) => void>} */
        const on = {}
        const el = {
          tag,
          style: {},
          textContent: '',
          on,
          addEventListener: (/** @type {string} */ k, /** @type {(e: any) => void} */ f) => {
            on[k] = f
          },
          append() {},
          appendChild() {},
          blur() {},
          getContext: () => pen,
        }
        made.push(el)
        return el
      },
    })
    return { made, pen }
  }

  it('reads a pace as it is, four times a second, and says when there is none', () => {
    const { made, pen } = page()
    const hud = new PaceHud({ appendChild() {} }, () => {})
    const text = made.find((e) => e.tag === 'div')
    const p = inBuildUp()
    p.call = 'lift'
    answer(p, CFG, 'crate')
    outcome(p, CFG, 'crate', true)
    hud.update(p, DT)
    expect(text.textContent).toMatch(/^buildUp 0 s/)
    expect(text.textContent).toContain('lifts 1')
    expect(text.textContent).toContain('last: crate')
    expect(text.textContent).toContain('taste crate +0.5')
    expect(pen.stroke).toHaveBeenCalledTimes(2)
    hud.update(undefined, 0.1)
    expect(text.textContent).toContain('buildUp')
    hud.update(undefined, 0.25)
    expect(text.textContent).toBe('no pacing in this run')
  })

  it('has a button for each call, and keeps the press from the game', () => {
    const { made } = page()
    const force = vi.fn()
    new PaceHud({ appendChild() {} }, force)
    const stopPropagation = vi.fn()
    for (const b of made.filter((e) => e.tag === 'button')) {
      b.on.pointerdown({ stopPropagation })
      b.on.click({})
    }
    expect(force.mock.calls.map((c) => c[0])).toEqual(['lift', 'surge', 'relief', 'boost'])
    expect(stopPropagation).toHaveBeenCalledTimes(4)
  })
})
