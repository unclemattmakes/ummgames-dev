/**
 * The world wrapped round a globe: the curve to use unless a game has a reason for another. The sim stays flat. A point
 * `r` metres from the focus (what the camera looks at) is drawn `r` metres round a globe that touches the ground there, and
 * its height stands straight out from the globe's middle.
 *
 * There is no flat part in the middle, and nothing is only lowered. Both warp in motion: ground bends as the edge of a flat
 * part passes over it, and a wall that stays upright on a slope shears. Here the ground curves the same everywhere, so
 * moving the focus turns the world under the camera.
 *
 * A mesh bends at its vertices only. Two sheets of ground millimetres apart, with their vertices at different places, would
 * pass through each other between them. So the globe has flat faces, one to each `CELL` of the ground, and `cutToGlobe`
 * gives a sheet a vertex wherever it crosses the edge of one. Each then lies on the globe everywhere, as far from the next
 * as it was laid, to a fraction of a millimetre.
 *
 *   installGlobe()                              // once, at module load of the view
 *   setGlobe({ radius: 46, x, z, eye })         // each frame, before the draw: the camera's target, and the camera
 *   onGlobe(tag.set(x, 2, z)).project(camera)   // whatever is put on the screen by hand
 *   ground.geometry = cutToGlobe(ground.geometry, ground.matrixWorld)
 */
import * as THREE from 'three'
import { BEND_OFF, type BendRule, installBend, removeBend } from './bend'

/** Metres of ground a side to each of the globe's faces, from the world's zero. */
export const CELL = 0.5

/** Past this far round, radians, the world goes straight on down: far land must not come round the globe. */
const FAR = 1.5

export interface Globe {
  /** Metres. Smaller rolls away harder. 0 is a flat world. */
  radius: number
  /** Where it touches the ground: the point the camera looks at. */
  x: number
  z: number
  /** The ground's height there. Heights are measured from it. */
  ground?: number
  /**
   * Where the camera is. With it, what is wholly behind the world is not drawn. Leave it out where more than one camera
   * draws the globe in a frame.
   */
  eye?: Readonly<{ x: number; y: number; z: number }> | undefined
}

/** What every program reads: 1 over the radius (0 lies flat), the ground's height, and the focus. */
const GLOBE = new Float32Array(4) as Float32Array & Record<0 | 1 | 2 | 3, number>

/** The globe for the next draw. */
export function setGlobe({ radius, x, z, ground = 0, eye }: Globe): void {
  GLOBE[0] = radius > 0 ? 1 / radius : 0
  GLOBE[1] = ground
  GLOBE[2] = x
  GLOBE[3] = z
  hides = false
  if (!eye || GLOBE[0] === 0) return
  // The faces lie a little inside the round globe, so what hides is a little smaller than it.
  const r = radius - radius * (CELL / radius) ** 2 - 0.02
  axis.set(x - eye.x, ground - radius - eye.y, z - eye.z)
  const far = axis.length()
  if (far <= r) return
  hides = true
  from.set(eye.x, eye.y, eye.z)
  axis.divideScalar(far)
  rim = (far * far - r * r) / far
  sin = r / far
  cos = Math.sqrt(1 - sin * sin)
}

/** What the globe hides from the eye: a cone past its rim. */
let hides = false
const from = new THREE.Vector3()
const axis = new THREE.Vector3()
const way = new THREE.Vector3()
let rim = 0
let sin = 0
let cos = 1

/** True when a ball, where it is drawn, is wholly behind the world. Never, when `setGlobe` was given no eye. */
export function behindGlobe({ center, radius }: THREE.Sphere): boolean {
  if (!hides) return false
  way.copy(center).sub(from)
  const along = way.dot(axis)
  if (along - radius < rim) return false
  const across = Math.sqrt(Math.max(0, way.lengthSq() - along * along))
  return across * cos - along * sin < -radius
}

interface Point {
  x: number
  y: number
  z: number
}

/** A point `high` over the ground at (x, z), on the round globe. */
function round(x: number, z: number, high: number, out: Point): void {
  const k = GLOBE[0]
  const ox = x - GLOBE[2]
  const oz = z - GLOBE[3]
  const d = Math.max(Math.hypot(ox, oz), 1e-4)
  const a = Math.min(d * k, FAR)
  const past = d - a / k
  const s = Math.sin(a)
  const c = Math.cos(a)
  const half = Math.sin(a / 2)
  const away = (s / k + high * s + past * c) / d
  out.x = GLOBE[2] + ox * away
  out.y = GLOBE[1] + high * c - (2 * half * half) / k - past * s
  out.z = GLOBE[3] + oz * away
}

/**
 * How far the globe's faces lie under the round globe, over a place on the ground. The ground falls by the square of the
 * distance, near enough, so what a straight line between two corners misses is the same in every face.
 */
function under(x: number, z: number): number {
  const u = x / CELL - Math.floor(x / CELL)
  const v = z / CELL - Math.floor(z / CELL)
  return 0.5 * GLOBE[0] * CELL * CELL * (u * (1 - u) + v * (1 - v))
}

const A: Point = { x: 0, y: 0, z: 0 }

/** A point in the world, moved to where it is drawn. Every `project(camera)` of something in the scene goes through it. */
export function onGlobe<T extends Point>(p: T): T {
  if (GLOBE[0] === 0) return p
  round(p.x, p.z, p.y - GLOBE[1] - under(p.x, p.z), p)
  return p
}

/** The globe as `installBend` takes it. A shader of the game's own takes `bendGlsl(globeRule)` and its uniforms. */
export const globeRule: BendRule = {
  glsl: /* glsl */ `
uniform vec4 bendGlobe;
vec3 bendWorld(vec3 p) {
  float k = bendGlobe.x;
  if (k == 0.0) return p;
  vec2 t = fract(p.xz / ${CELL.toFixed(3)});
  float high = p.y - bendGlobe.y - ${(0.5 * CELL * CELL).toFixed(4)} * k * dot(t, 1.0 - t);
  vec2 o = p.xz - bendGlobe.zw;
  float d = max(length(o), 1e-4);
  float a = min(d * k, ${FAR.toFixed(3)});
  float past = d - a / k;
  float s = sin(0.5 * a);
  float c = cos(0.5 * a);
  float side = 2.0 * s * c;
  float up = 1.0 - 2.0 * s * s;
  p.xz = bendGlobe.zw + o * ((side / k + high * side + past * up) / d);
  p.y = bendGlobe.y + high * up - 2.0 * s * s / k - past * side;
  return p;
}
`,
  uniforms: { bendGlobe: { value: GLOBE } },
  point(x, y, z, out) {
    out.x = x
    out.y = y
    out.z = z
    return onGlobe(out)
  },
}

/** True when the ground at a point is past the horizon from `eye`, so what stands there is behind the world. */
export function pastHorizon(p: Readonly<Point>, eye: Readonly<Point>): boolean {
  const k = GLOBE[0]
  if (k === 0) return false
  round(p.x, p.z, 0, A)
  const r = 1 / k
  // The way out of the globe at that ground, against the way to the eye.
  const out = [A.x - GLOBE[2], A.y - GLOBE[1] + r, A.z - GLOBE[3]] as const
  return out[0] * (eye.x - A.x) + out[1] * (eye.y - A.y) + out[2] * (eye.z - A.z) <= 0
}

/**
 * Where a ray meets the globe, as the sim's `{ x, z }`, or null when it goes by: for a press on the ground, where
 * `groundHit` (for rules that only lower) does not fit.
 */
export function globeHit(ray: THREE.Ray): { x: number; z: number } | null {
  const { origin: o, direction: d } = ray
  const k = GLOBE[0]
  if (k === 0) {
    const t = (GLOBE[1] - o.y) / d.y
    return t > 0 && Number.isFinite(t) ? { x: o.x + d.x * t, z: o.z + d.z * t } : null
  }
  const r = 1 / k
  const c = [o.x - GLOBE[2], o.y - GLOBE[1] + r, o.z - GLOBE[3]] as const
  const b = c[0] * d.x + c[1] * d.y + c[2] * d.z
  const inside = b * b - (c[0] ** 2 + c[1] ** 2 + c[2] ** 2 - r * r)
  if (inside < 0) return null
  const t = -b - Math.sqrt(inside)
  if (t < 0) return null
  const x = c[0] + d.x * t
  const y = c[1] + d.y * t
  const z = c[2] + d.z * t
  const flat = Math.hypot(x, z)
  const away = flat < 1e-9 ? 1 : (Math.atan2(flat, y) * r) / flat
  return { x: GLOBE[2] + x * away, z: GLOBE[3] + z * away }
}

// -- culling -------------------------------------------------------------------------------------------------------

/** A ball round something, moved to where it is drawn and grown to hold the whole of it there. */
export function ballOnGlobe(ball: THREE.Sphere): THREE.Sphere {
  const k = GLOBE[0]
  if (k === 0) return ball
  // What stands high is spread out along the ground, and nothing is stretched more than its top is. The hundredth is the
  // faces', which are not quite the round globe.
  const top = ball.center.y - GLOBE[1] + ball.radius
  onGlobe(ball.center)
  ball.radius = ball.radius * Math.max(1, Math.abs(1 + k * top)) * 1.01 + 0.01
  return ball
}

const flatTest = THREE.Frustum.prototype.intersectsObject
const ball = new THREE.Sphere()

/** Whether a material's vertices go round the globe: not one kept straight, nor a shader that does not read the rule. */
function bends(m: THREE.Material): boolean {
  if (m.defines && BEND_OFF in m.defines) return false
  const { isShaderMaterial, uniforms } = m as THREE.ShaderMaterial
  return !isShaderMaterial || uniforms.bendGlobe !== undefined
}

/**
 * Three's own test, on the ball where it is drawn. What does not bend is left where it is: a post pass draws a mesh too, a
 * quad at the world's zero, and moved round the globe it is dropped and the whole screen goes black.
 */
function intersectsDrawn(this: THREE.Frustum, object: THREE.Object3D): boolean {
  const { material } = object as THREE.Mesh
  if (!(Array.isArray(material) ? material.some(bends) : bends(material)))
    return flatTest.call(this, object)
  const own = object as THREE.Mesh & {
    boundingSphere?: THREE.Sphere | null
    computeBoundingSphere?(): void
  }
  if (own.boundingSphere !== undefined) {
    if (own.boundingSphere === null) own.computeBoundingSphere!()
    ball.copy(own.boundingSphere!)
  } else {
    if (own.geometry.boundingSphere === null) own.geometry.computeBoundingSphere()
    ball.copy(own.geometry.boundingSphere!)
  }
  ballOnGlobe(ball.applyMatrix4(object.matrixWorld))
  return this.intersectsSphere(ball) && !behindGlobe(ball)
}

/**
 * Put the globe into three.js, and have it cull a thing by where it is drawn. Once, before anything is drawn. Shadows are
 * drawn and read on the flat world (the bend's default), so give each light that casts them to `castsFlat`.
 */
export function installGlobe(): void {
  installBend(globeRule)
  THREE.Frustum.prototype.intersectsObject = intersectsDrawn
}

/** Take it all back out: for a test or a dev reload. */
export function removeGlobe(): void {
  removeBend()
  THREE.Frustum.prototype.intersectsObject = flatTest
  GLOBE.fill(0)
}

/** A light whose shadows are worked out on the flat world is culled on it too. */
export function castsFlat(light: { shadow: THREE.LightShadow }): void {
  light.shadow.getFrustum().intersectsObject = flatTest
}

// -- sheets of ground ----------------------------------------------------------------------------------------------

/**
 * A geometry with a vertex wherever one of its edges crosses the edge of one of the globe's faces, `at` being where it is
 * put in the scene. What is on it (colour, sway) is as it was. The same geometry back when nothing crosses. For sheets
 * that lie on the ground: a building's walls are fine as they are.
 */
export function cutToGlobe(
  g: THREE.BufferGeometry,
  at: THREE.Matrix4 = new THREE.Matrix4(),
): THREE.BufferGeometry {
  if (!g.getAttribute('position') || Object.keys(g.morphAttributes).length > 0) return g
  return cutAcross(cutAcross(g, at, 1, 0), at, 0, 1)
}

/** Cut along every line where `x * byX + z * byZ` is a whole number of cells. */
function cutAcross(
  g: THREE.BufferGeometry,
  at: THREE.Matrix4,
  byX: number,
  byZ: number,
): THREE.BufferGeometry {
  const pos = g.getAttribute('position')
  const names = Object.keys(g.attributes)
  const from = names.map((n) => g.getAttribute(n))
  const sizes = from.map((a) => a.itemSize)
  const out: number[][] = from.map((a) => {
    const all: number[] = []
    for (let i = 0; i < a.count; i++)
      for (let k = 0; k < a.itemSize; k++) all.push(a.getComponent(i, k))
    return all
  })
  const e = at.elements
  /** How far across the lines each vertex is, in cells. */
  const w: number[] = []
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)]
    const wx = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!
    const wz = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!
    w.push((wx * byX + wz * byZ) / CELL)
  }
  /** The new vertices, by the edge and the line they are on: both triangles at an edge get the same one. */
  const made = new Map<string, number>()
  const on = (a: number, b: number, line: number): number => {
    const [i, j] = a < b ? [a, b] : [b, a]
    const key = `${i},${j},${line}`
    const had = made.get(key)
    if (had !== undefined) return had
    const t = (line - w[i]!) / (w[j]! - w[i]!)
    out.forEach((all, n) => {
      const size = sizes[n]!
      for (let k = 0; k < size; k++) {
        const v = all[i * size + k]!
        all.push(v + (all[j * size + k]! - v) * t)
      }
    })
    w.push(line)
    made.set(key, w.length - 1)
    return w.length - 1
  }
  const near = 1e-5
  const index: number[] = []
  const count = g.index?.count ?? pos.count
  const nth = (i: number): number => g.index?.getX(i) ?? i
  const fan = (poly: readonly number[]): void => {
    for (let k = 1; k + 1 < poly.length; k++) index.push(poly[0]!, poly[k]!, poly[k + 1]!)
  }
  for (let i = 0; i + 2 < count; i += 3) {
    let rest = [nth(i), nth(i + 1), nth(i + 2)]
    const ws = rest.map((v) => w[v]!)
    const first = Math.floor(Math.min(...ws) + near) + 1
    const last = Math.ceil(Math.max(...ws) - near) - 1
    for (let line = first; line <= last; line++) {
      // What is short of the line is done; the rest goes on to the next.
      const short: number[] = []
      const past: number[] = []
      rest.forEach((a, k) => {
        const b = rest[(k + 1) % rest.length]!
        const da = w[a]! - line
        const db = w[b]! - line
        if (da <= near) short.push(a)
        if (da >= -near) past.push(a)
        if ((da < -near && db > near) || (da > near && db < -near)) {
          const cut = on(a, b, line)
          short.push(cut)
          past.push(cut)
        }
      })
      fan(short)
      rest = past
    }
    fan(rest)
  }
  if (made.size === 0) return g
  const cut = new THREE.BufferGeometry()
  names.forEach((n, i) => {
    cut.setAttribute(n, new THREE.Float32BufferAttribute(out[i]!, sizes[i]!))
  })
  cut.setIndex(index)
  cut.name = g.name
  Object.assign(cut.userData, g.userData)
  cut.computeBoundingBox()
  cut.computeBoundingSphere()
  return cut
}
