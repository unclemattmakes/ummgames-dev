/**
 * runtime/director/, run in node: the director, the framing and the rig need no WebGL, only
 * three's maths and a camera. The files are TypeScript, which Vitest transforms; the path is
 * built at run time so this repo's own typecheck leaves them to runtime/tsconfig.json.
 */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

/** @param {string} rel @returns {Promise<any>} */
const load = (rel) =>
  import(/* @vite-ignore */ new URL(`../../runtime/${rel}`, import.meta.url).href)

const { Director, DURATIONS, LOOKS, POOLS, SHOTS, MIN_SHOT_S } = await load('director/director.ts')
const { Framing } = await load('director/framing.ts')
const { DirectedCamera } = await load('director/rig.ts')
const { DISTANCES, SPEEDS, scaleOf } = await load('director/scale.ts')

/** A seeded random, so a run repeats. @param {number} seed */
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** @typedef {{ at: THREE.Vector3, heading: number, alive: boolean, speed: number }} Fish */

/**
 * A shoal swimming in circles over a sloped floor under a surface. `k` scales the whole tank: its
 * fish's places and speeds, and its floor.
 * @param {number} n @param {number} [k]
 */
function tank(n = 12, k = 1) {
  /** @type {Fish[]} */
  const fish = []
  const r = rng(7)
  for (let i = 0; i < n; i++) {
    fish.push({
      at: new THREE.Vector3((r() - 0.5) * 12 * k, (-4 + r() * 3) * k, (r() - 0.5) * 12 * k),
      heading: r() * Math.PI * 2,
      alive: true,
      speed: (0.4 + r() * 0.6) * k,
    })
  }
  const ground = (/** @type {number} */ x, /** @type {number} */ z) => -7 * k + 0.05 * x + 0.02 * z
  const stage = {
    view: {
      alive: (/** @type {Fish} */ f) => f.alive,
      position: (/** @type {Fish} */ f) => f.at,
      forward: (/** @type {Fish} */ f, /** @type {THREE.Vector3} */ out) =>
        out.set(Math.cos(f.heading), 0, Math.sin(f.heading)),
    },
    subjects: () => fish.filter((f) => f.alive),
    groundAt: ground,
    ceiling: 0,
  }
  /** @param {number} dt */
  const swim = (dt) => {
    for (const f of fish) {
      if (!f.alive) {
        f.at.y = Math.max(ground(f.at.x, f.at.z), f.at.y - 0.5 * k * dt)
        continue
      }
      f.heading += 0.3 * dt
      f.at.x += Math.cos(f.heading) * f.speed * dt
      f.at.z += Math.sin(f.heading) * f.speed * dt
    }
  }
  return { fish, stage, swim, ground }
}

/** @param {string} kind @param {any} [subject] @param {string | null} [shot] */
const moment = (kind, subject = null, shot = null) => ({
  moment: true,
  excitement: kind,
  priority: kind === 'EPIC' ? 0.9 : 0.6,
  shot,
  subject,
})

describe('the director', () => {
  it('opens wide for 10 s, then cuts to a shot from the phase pool, never the same twice running', () => {
    const { stage } = tank()
    const d = new Director({ view: stage.view, random: rng(1) })
    expect(d.shot.type).toBe('ESTABLISHING_WIDE')
    expect(d.update(9.9, null)).toBeNull()
    const types = [d.shot.type]
    for (let i = 0; i < 4000; i++) {
      const next = d.update(0.25, null)
      if (!next) continue
      expect(SHOTS).toContain(next.type)
      expect(POOLS[d.phase]).toContain(next.type)
      expect(next.type).not.toBe(types[types.length - 1])
      const range = DURATIONS[next.type]
      expect(next.duration).toBeGreaterThanOrEqual(range.min)
      expect(next.duration).toBeLessThanOrEqual(range.max)
      expect(next.transition).toBe('FADE_BLACK')
      types.push(next.type)
    }
    // 1000 s of film: about 70 shots, every phase visited.
    expect(types.length).toBeGreaterThan(50)
    expect(new Set(types).size).toBeGreaterThan(6)
  })

  it('repeats exactly from the same seed', () => {
    const { stage } = tank()
    const run = () => {
      const d = new Director({ view: stage.view, random: rng(42) })
      const out = []
      for (let i = 0; i < 2000; i++) {
        const s = d.update(0.25, null)
        if (s) out.push(`${s.type}:${s.duration.toFixed(3)}`)
      }
      return out
    }
    expect(run()).toEqual(run())
  })

  it("cuts hard to an EPIC moment once the shot has run its minimum, on the scout's own shot", () => {
    const { stage, fish } = tank()
    const d = new Director({ view: stage.view, random: rng(2) })
    const epic = moment('EPIC', fish[3], 'MACRO_DETAIL')
    expect(d.update(MIN_SHOT_S - 1, epic)).toBeNull()
    const cut = d.update(1.01, epic)
    expect(cut?.type).toBe('MACRO_DETAIL')
    expect(cut?.transition).toBe('CUT')
    expect(cut?.priority).toBe('INTERRUPT')
    expect(cut?.subject).toBe(fish[3])
  })

  it('takes a HIGH moment only past half way through the shot, and a LOW one never', () => {
    const { stage, fish } = tank()
    const d = new Director({ view: stage.view, random: rng(3) })
    d.update(10.01, null)
    // A shot of 14 s or more, so its half way comes after the minimum.
    d.shot.duration = 16
    expect(d.update(7, moment('LOW', fish[0]))).toBeNull()
    expect(d.update(0.5, moment('HIGH', fish[0]))).toBeNull()
    const cut = d.update(0.6, moment('HIGH', fish[0], 'REACTION_CUT'))
    expect(cut?.type).toBe('REACTION_CUT')
    expect(cut?.transition).toBe('CUT')
  })

  it('follows a subject that dies in shot down for 3 s, holds 2.5 s, then moves on', () => {
    const { stage, fish } = tank()
    const d = new Director({ view: stage.view, random: rng(4) })
    d.shot = { ...d.shot, type: 'SIDE_TRACK', subject: fish[0], duration: 60 }
    d.update(1, null)
    fish[0].alive = false
    expect(d.update(0.1, null)).toBeNull()
    expect(d.shot.death?.phase).toBe('FOLLOW_DOWN')
    expect(d.shot.death?.at).toBeInstanceOf(THREE.Vector3)
    expect(d.update(3.1, null)).toBeNull()
    expect(d.shot.death?.phase).toBe('HOLD_BEAT')
    const next = d.update(2.5, null)
    expect(next).not.toBeNull()
    expect(next.death).toBeNull()
  })

  it('describes every shot it can call', () => {
    for (const s of SHOTS) {
      expect(DURATIONS[s]).toBeDefined()
      expect(LOOKS[s]).toBeDefined()
    }
  })
})

describe('the framing', () => {
  it('keeps every shot above the ground and under the ceiling, as the subjects swim', () => {
    const { stage, fish, swim, ground } = tank()
    const framing = new Framing(stage, rng(5))
    for (const type of SHOTS) {
      framing.reset()
      const shot = {
        type,
        duration: 12,
        subject: fish[1],
        transition: 'FADE_BLACK',
        focus: 'DEEP',
        priority: 'NORMAL',
        death: null,
      }
      for (let i = 0; i < 300; i++) {
        swim(1 / 30)
        const f = framing.frame(shot, 1 / 30)
        // The edge shot sits 0.6 over the ground; the rest at least 0.3, less a tolerance for the
        // look-up shot, which reads the ground under its subject rather than under itself.
        expect(f.position.y, type).toBeGreaterThan(ground(f.position.x, f.position.z) - 0.4)
        expect(f.position.y, type).toBeLessThanOrEqual(stage.ceiling - 0.3 + 1e-9)
        expect(Number.isFinite(f.lookAt.x + f.lookAt.y + f.lookAt.z), type).toBe(true)
      }
    }
  })

  it('moves its target no faster than 0.5 a second within a shot', () => {
    const { stage, fish, swim } = tank()
    const framing = new Framing(stage, rng(6))
    const shot = {
      type: 'CHASE_FOLLOW',
      duration: 12,
      subject: fish[2],
      transition: 'CUT',
      focus: 'MEDIUM',
      priority: 'NORMAL',
      death: null,
    }
    const last = framing.frame(shot, 0).position.clone()
    for (let i = 0; i < 200; i++) {
      swim(0.1)
      const p = framing.frame(shot, 0.1).position
      expect(p.distanceTo(last)).toBeLessThanOrEqual(0.05 + 1e-9)
      last.copy(p)
    }
  })
})

describe('the rig', () => {
  it('fades through black between shots, and keeps to its speed and turn the rest of the time', () => {
    const { stage, swim, ground } = tank()
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100)
    camera.position.set(0, -3, 8)
    const rig = new DirectedCamera(camera, { stage, random: rng(8) })
    let blacks = 0
    let wasBlack = false
    const dt = 1 / 30
    for (let i = 0; i < 30 * 120; i++) {
      swim(dt)
      const before = camera.position.clone()
      rig.update(dt, null)
      expect(rig.fade).toBeGreaterThanOrEqual(0)
      expect(rig.fade).toBeLessThanOrEqual(1)
      if (rig.fade === 1 && !wasBlack) blacks++
      const jumped = rig.fade === 1 || wasBlack
      wasBlack = rig.fade === 1
      if (!jumped) {
        expect(camera.position.distanceTo(before)).toBeLessThanOrEqual(0.5 * dt + 1e-6)
        expect(rig.turn).toBeLessThanOrEqual(30.01)
      }
      expect(camera.position.y).toBeGreaterThan(ground(camera.position.x, camera.position.z) - 0.5)
    }
    // Two minutes of film: several shots, each one through black.
    expect(blacks).toBeGreaterThan(3)
  })

  it('finds a subject for a shot that needs one', () => {
    const { stage, fish } = tank()
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100)
    const rig = new DirectedCamera(camera, { stage, random: rng(9) })
    rig.update(MIN_SHOT_S + 0.1, moment('EPIC', null, 'SIDE_TRACK'))
    expect(rig.shot.type).toBe('SIDE_TRACK')
    expect(fish).toContain(rig.shot.subject)
  })
})

describe('the scale', () => {
  it('is the defaults at size 1 and pace 1', () => {
    const { d, v, size, pace } = scaleOf()
    expect(d).toEqual(DISTANCES)
    expect(v).toEqual(SPEEDS)
    expect([size, pace]).toEqual([1, 1])
  })

  it('multiplies distances and speeds in units by size, every speed and turn by pace', () => {
    const { d, v } = scaleOf({ size: 10, pace: 2 })
    for (const k of Object.keys(DISTANCES)) expect(d[k], k).toBeCloseTo(DISTANCES[k] * 10, 9)
    for (const k of ['maxSpeed', 'maxLookSpeed', 'targetSpeed', 'lookTargetSpeed', 'reveal']) {
      expect(v[k], k).toBeCloseTo(SPEEDS[k] * 20, 9)
    }
    for (const k of [
      'maxTurn',
      'wideOrbit',
      'portraitOrbit',
      'revealOrbit',
      'hidePan',
      'edgeDrift',
    ]) {
      expect(v[k], k).toBeCloseTo(SPEEDS[k] * 2, 9)
    }
  })

  it('takes a value given by name as it is, and refuses a size or pace that is not above 0', () => {
    const { d, v } = scaleOf({ size: 10, distances: { portrait: 4 }, speeds: { maxTurn: 45 } })
    expect(d.portrait).toBe(4)
    expect(d.sideTrack).toBeCloseTo(28, 9)
    expect(v.maxTurn).toBe(45)
    expect(() => scaleOf({ size: 0 })).toThrow(RangeError)
    expect(() => scaleOf({ pace: Number.NaN })).toThrow(RangeError)
  })

  it('frames a tank ten times the size ten times as far, shot for shot', () => {
    const small = tank(12, 1)
    const big = tank(12, 10)
    const a = new Framing(small.stage, rng(11))
    const b = new Framing(big.stage, rng(11), { size: 10 })
    for (const type of SHOTS) {
      a.reset()
      b.reset()
      /** @param {Fish} subject */
      const shot = (subject) => ({
        type,
        duration: 12,
        subject,
        transition: 'FADE_BLACK',
        focus: 'DEEP',
        priority: 'NORMAL',
        death: null,
      })
      const sa = shot(small.fish[1])
      const sb = shot(big.fish[1])
      for (let i = 0; i < 200; i++) {
        small.swim(1 / 30)
        big.swim(1 / 30)
        const fa = a.frame(sa, 1 / 30)
        const fb = b.frame(sb, 1 / 30)
        expect(fb.position.distanceTo(fa.position.clone().multiplyScalar(10)), type).toBeLessThan(
          1e-6,
        )
        expect(fb.lookAt.distanceTo(fa.lookAt.clone().multiplyScalar(10)), type).toBeLessThan(1e-6)
      }
    }
  })

  it('lets a rig at size 10 and pace 2 move at 10 a second and turn at 60 degrees, no more', () => {
    const { stage, swim, ground } = tank(12, 10)
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1000)
    camera.position.set(0, -30, 80)
    const rig = new DirectedCamera(camera, { stage, random: rng(12), size: 10, pace: 2 })
    expect(rig.scale.v.maxSpeed).toBeCloseTo(10, 9)
    let fastest = 0
    let wasBlack = false
    const dt = 1 / 30
    for (let i = 0; i < 30 * 120; i++) {
      swim(dt)
      const before = camera.position.clone()
      rig.update(dt, null)
      const jumped = rig.fade === 1 || wasBlack
      wasBlack = rig.fade === 1
      if (!jumped) {
        const moved = camera.position.distanceTo(before) / dt
        expect(moved).toBeLessThanOrEqual(10 + 1e-6)
        expect(rig.turn).toBeLessThanOrEqual(60.01)
        fastest = Math.max(fastest, moved)
      }
      expect(camera.position.y).toBeGreaterThan(ground(camera.position.x, camera.position.z) - 5)
    }
    // It does move faster than a rig at the defaults ever may: the limits did scale.
    expect(fastest).toBeGreaterThan(0.5)
  })
})
