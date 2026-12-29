/**
 * runtime/render/globe.ts, run in node: the rule in JavaScript, the cutting and the culling. That the
 * shader puts a thing in the same place is tests/runtime/bend.slow.test.mjs, in a browser.
 */
import * as THREE from 'three'
import { afterEach, describe, expect, it } from 'vitest'

/** @param {string} rel @returns {Promise<any>} */
const load = (rel) =>
  import(/* @vite-ignore */ new URL(`../../runtime/${rel}`, import.meta.url).href)

const {
  CELL,
  ballOnGlobe,
  behindGlobe,
  castsFlat,
  cutToGlobe,
  globeHit,
  globeRule,
  installGlobe,
  onGlobe,
  pastHorizon,
  removeGlobe,
  setGlobe,
} = await load('render/globe.ts')

/** @typedef {{ x: number, y: number, z: number }} Point */
const R = 40
/** @param {number} x @param {number} z @param {number} [y] @returns {Point} */
const at = (x, z, y = 0) => onGlobe({ x, y, z })
/** @param {Point} a @param {Point} b */
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

afterEach(() => removeGlobe())

describe('render/globe: the rule', () => {
  it('falls away the same on every side, from the first face on', () => {
    setGlobe({ radius: R, x: 4, z: 10 })
    expect(apart(at(4, 10), { x: 4, y: 0, z: 10 })).toBeLessThan(1e-6)
    expect(at(4, 10 + CELL).y).toBeLessThan(0)
    const north = at(4, 0).y
    expect(north).toBeCloseTo(-R * (1 - Math.cos(10 / R)), 2)
    for (const p of [at(4, 20), at(-6, 10), at(14, 10)]) expect(p.y).toBeCloseTo(north, 5)
  })

  it('keeps a building the shape it is as the focus moves', () => {
    /** @type {[number, number, number][]} */
    const corners = []
    for (const x of [0, 3]) for (const z of [0, 3]) for (const y of [0, 3]) corners.push([x, z, y])
    /** @param {number} x @param {number} z */
    const shape = (x, z) => {
      setGlobe({ radius: R, x, z })
      const drawn = corners.map((c) => at(...c))
      return drawn.flatMap((a, i) => drawn.slice(i + 1).map((b) => apart(a, b)))
    }
    const middle = shape(1.5, 1.5)
    let worst = 0
    for (let x = -13; x <= 16; x += 1.7)
      for (let z = -13; z <= 16; z += 1.7)
        shape(x, z).forEach((d, i) => {
          worst = Math.max(worst, Math.abs(d / /** @type {number} */ (middle[i]) - 1))
        })
    // A map of a globe cannot be exact: `a` round it, ground is narrower by sin(a) / a. No more.
    const a = Math.hypot(16, 16) / R
    expect(worst).toBeLessThan(1 - Math.sin(a) / a)
  })

  it('measures heights from the ground given, and is flat at no radius', () => {
    setGlobe({ radius: R, x: 0, z: 0, ground: 5 })
    expect(at(0, 0, 5).y).toBeCloseTo(5, 6)
    expect(apart(at(9, -4, 5), at(9, -4, 8))).toBeCloseTo(3, 2)
    setGlobe({ radius: 0, x: 0, z: 0 })
    expect(at(9, -4, 8)).toEqual({ x: 9, y: 8, z: -4 })
    expect(globeRule.point(9, 8, -4, { x: 0, y: 0, z: 0 })).toEqual({ x: 9, y: 8, z: -4 })
  })

  it('knows what is past the horizon, and where a press lands', () => {
    setGlobe({ radius: R, x: 0, z: 0 })
    const eye = new THREE.Vector3(0, 16, 18)
    expect(pastHorizon({ x: 0, y: 0, z: 4 }, eye)).toBe(false)
    expect(pastHorizon({ x: 0, y: 0, z: -55 }, eye)).toBe(true)
    for (const [x, z] of /** @type {[number, number][]} */ ([
      [0, 0],
      [5, -9],
      [-7, 3],
    ])) {
      const p = at(x, z)
      const way = new THREE.Vector3(p.x, p.y, p.z).sub(eye).normalize()
      const hit = globeHit(new THREE.Ray(eye.clone(), way))
      expect(Math.hypot(hit.x - x, hit.z - z)).toBeLessThan(0.02)
    }
    expect(globeHit(new THREE.Ray(eye.clone(), new THREE.Vector3(0, 1, 0)))).toBeNull()
  })
})

describe('render/globe: a sheet of ground', () => {
  /** How far a sheet's middles are from the globe, metres. @param {THREE.BufferGeometry} g */
  const off = (g) => {
    const p = g.getAttribute('position')
    const n = g.index?.count ?? p.count
    let most = 0
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) =>
        new THREE.Vector3().fromBufferAttribute(p, g.index?.getX(i + k) ?? i + k),
      )
      const flat = new THREE.Triangle(a, b, c).getMidpoint(new THREE.Vector3())
      const drawn = new THREE.Triangle(
        onGlobe(a?.clone()),
        onGlobe(b?.clone()),
        onGlobe(c?.clone()),
      ).getMidpoint(new THREE.Vector3())
      most = Math.max(most, drawn.distanceTo(onGlobe(flat)))
    }
    return most
  }

  it('lies on the globe once it is cut, and not before', () => {
    setGlobe({ radius: R, x: 1.3, z: -2.2 })
    const disc = new THREE.CircleGeometry(6, 20).rotateX(-Math.PI / 2).translate(3.3, 0, 0.4)
    expect(off(disc)).toBeGreaterThan(0.02)
    // The faces are set by the square of the distance, not the true round: a fifth of a millimetre at the most.
    expect(off(cutToGlobe(disc))).toBeLessThan(2e-4)
  })

  it('is given back as it is when it crosses nothing', () => {
    const small = new THREE.PlaneGeometry(0.3, 0.3).rotateX(-Math.PI / 2).translate(0.2, 0, 0.2)
    expect(cutToGlobe(small)).toBe(small)
  })
})

describe('render/globe: culling', () => {
  it('holds a ball round the whole of a thing as it is drawn', () => {
    setGlobe({ radius: R, x: 0, z: 2 })
    for (const [z, r] of /** @type {[number, number][]} */ ([
      [-14, 2],
      [1, 3],
      [-3, 20],
    ])) {
      const drawn = ballOnGlobe(new THREE.Sphere(new THREE.Vector3(0, 1, z), r))
      for (let a = 0; a < Math.PI * 2; a += 0.1) {
        const p = new THREE.Vector3(0, 1 + Math.sin(a) * r, z + Math.cos(a) * r)
        expect(drawn.center.distanceTo(onGlobe(p))).toBeLessThanOrEqual(drawn.radius)
      }
    }
  })

  it('drops what is behind the world, and only with an eye', () => {
    const eye = new THREE.Vector3(0, 16, 18)
    /** @param {number} z @param {number} r */
    const ball = (z, r) => ballOnGlobe(new THREE.Sphere(new THREE.Vector3(0, r, z), r))
    setGlobe({ radius: R, x: 0, z: 0, eye })
    expect(behindGlobe(ball(-45, 1))).toBe(true)
    expect(behindGlobe(ball(-10, 1))).toBe(false)
    // As far off, but tall enough to show over the horizon.
    expect(behindGlobe(ball(-45, 15))).toBe(false)
    // Whatever is dropped has the globe between it and the eye.
    for (let z = -58; z < 20; z += 2) {
      const b = ball(z, 1)
      if (!behindGlobe(b)) continue
      const top = b.center.clone().add(new THREE.Vector3(0, b.radius, 0))
      expect(globeHit(new THREE.Ray(eye.clone(), top.sub(eye).normalize()))).not.toBeNull()
    }
    setGlobe({ radius: R, x: 0, z: 0 })
    expect(behindGlobe(ball(-45, 1))).toBe(false)
  })

  it('moves what bends, and leaves alone what does not', () => {
    installGlobe()
    setGlobe({ radius: R, x: 40, z: 0 })
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix)
    // A post pass's quad: a mesh at the world's zero that no rule moves. Dropped, the screen is black.
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial())
    expect(frustum.intersectsObject(quad)).toBe(true)
    const thing = new THREE.Mesh(quad.geometry, new THREE.MeshBasicMaterial())
    expect(frustum.intersectsObject(thing)).toBe(false)
    thing.material.defines = { BEND_OFF: '' }
    expect(frustum.intersectsObject(thing)).toBe(true)
    // A light's own frustum stays on the flat world.
    const sun = new THREE.DirectionalLight()
    castsFlat(sun)
    sun.shadow.getFrustum().setFromProjectionMatrix(camera.projectionMatrix)
    thing.material.defines = {}
    expect(sun.shadow.getFrustum().intersectsObject(thing)).toBe(true)
  })
})
