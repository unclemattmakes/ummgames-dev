/**
 * runtime/render/merge.ts, run in node: three's geometry and materials need no WebGL. A merge
 * must draw the same triangles in the same colours as the pieces it replaces, keep each kind's
 * paint apart and named, and cut the draws it says it cuts. The path is built at run time so this
 * repo's own typecheck leaves the file to runtime/tsconfig.json.
 */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

/** @param {string} rel @returns {Promise<any>} */
const load = (rel) =>
  import(/* @vite-ignore */ new URL(`../../runtime/${rel}`, import.meta.url).href)

const {
  adoptByName,
  bandOf,
  drawnByThings,
  freezeStill,
  instance,
  isFlat,
  mergeGroup,
  mergeModel,
  mergePieces,
  paintsByVertex,
  partsOf,
  placedPieces,
  placement,
  showThings,
  thingsOf,
} = await load('render/merge.ts')

/** A game's kinds by material name: `live-*` alive, `lamp-*` a light, the rest plain. */
const kind = (/** @type {THREE.Material} */ m) =>
  m.name.startsWith('live-') ? 'live' : m.name.startsWith('lamp-') ? 'lamp' : ''
const COLOUR = /** @type {const} */ ({ by: 'colour', kind })

/** @param {string} name @param {number} color @param {THREE.MeshStandardMaterialParameters} [extra] */
const paint = (name, color, extra = {}) => {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, ...extra })
  m.name = name
  return m
}

/** @param {THREE.Material} m @param {number} x */
const box = (m, x, z = 0, h = 1) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, h, 0.5), m)
  mesh.position.set(x, h / 2, z)
  return mesh
}

/** @param {THREE.Object3D} m */
const geo = (m) => /** @type {THREE.Mesh} */ (m).geometry
/** @param {THREE.Object3D} m */
const mat = (m) =>
  /** @type {THREE.MeshStandardMaterial} */ (/** @type {THREE.Mesh} */ (m).material)
/** @param {THREE.Object3D} m */
const height = (m) => {
  const b = /** @type {THREE.Box3} */ (geo(m).boundingBox)
  return b.max.y - b.min.y
}

/**
 * Every triangle a group draws, in world space, as sorted rounded corner lists with its colour.
 * @param {THREE.Object3D} root
 */
function triangles(root) {
  root.updateMatrixWorld(true)
  /** @type {string[]} */
  const out = []
  const v = new THREE.Vector3()
  root.traverse((o) => {
    const mesh = /** @type {THREE.Mesh} */ (o)
    if (!mesh.isMesh) return
    const g = mesh.geometry
    const pos = g.getAttribute('position')
    const col = g.getAttribute('color')
    const n = g.index ? g.index.count : pos.count
    const c = /** @type {THREE.MeshStandardMaterial} */ (mesh.material).color
    // three.js draws a mirrored mesh with its front faces turned over: as drawn, its winding is reversed.
    const mirrored = mesh.matrixWorld.determinant() < 0
    for (let t = 0; t < n; t += 3) {
      /** @type {string[]} */
      const corners = []
      let colour = ''
      for (let k = 0; k < 3; k++) {
        const i = g.index ? g.index.getX(t + k) : t + k
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        corners.push(`${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`)
        if (k === 0)
          colour = col
            ? `${(col.getX(i) * c.r).toFixed(4)},${(col.getY(i) * c.g).toFixed(4)},${(col.getZ(i) * c.b).toFixed(4)}`
            : `${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)}`
      }
      if (mirrored) corners.reverse()
      // The winding, as a turn of the corners: kept, so a face still faces out.
      const first = corners.indexOf(/** @type {string} */ ([...corners].sort()[0]))
      const turned = [...corners.slice(first), ...corners.slice(0, first)]
      out.push(`${turned.join(' ')} ${colour}`)
    }
  })
  return out.sort()
}

describe('render/merge', () => {
  const wood = paint('wood', 0x8a5a3a)
  const stone = paint('stone', 0x9aa0a0)
  const cap = paint('live-cap', 0xff8a3a)
  const glass = paint('lamp-glass', 0xffd27a)

  function scene() {
    const g = new THREE.Group()
    g.add(box(wood, 0), box(stone, 1), box(wood, 2), box(cap, 3), box(glass, 4))
    // A turned, scaled and a mirrored piece.
    const turned = box(stone, 5)
    turned.rotation.y = 0.7
    turned.scale.set(1.5, 0.5, 2)
    const mirrored = box(cap, 6)
    mirrored.scale.x = -1
    g.add(turned, mirrored)
    return g
  }

  it('by material draws the same triangles, one mesh a material, indices kept', () => {
    const g = scene()
    const merged = mergeGroup(g, { by: 'material' })
    expect(merged.children).toHaveLength(4)
    expect(triangles(merged)).toEqual(triangles(g))
    for (const m of merged.children) expect(geo(m).index).not.toBeNull()
    // Every source vertex once: seven boxes of 24.
    const verts = merged.children.reduce(
      (/** @type {number} */ s, /** @type {THREE.Object3D} */ m) =>
        s + geo(m).getAttribute('position').count,
      0,
    )
    expect(verts).toBe(7 * 24)
  })

  it('by colour draws the same triangles in the same colours, a mesh a kind, each named', () => {
    const g = scene()
    const merged = mergeGroup(g, COLOUR)
    expect(merged.children).toHaveLength(3)
    expect(triangles(merged)).toEqual(triangles(g))
    expect(merged.children.map((/** @type {THREE.Object3D} */ m) => mat(m).name).sort()).toEqual([
      'lamp-merged',
      'live-merged',
      'merged',
    ])
    for (const m of merged.children) {
      expect(mat(m).vertexColors).toBe(true)
      expect(mat(m).color.getHex()).toBe(0xffffff)
    }
    // A kind's paint tints its emissive by the vertex colour; the plain one leaves the shader be.
    const live = /** @type {THREE.MeshStandardMaterial} */ (
      merged.children
        .map(mat)
        .find((/** @type {THREE.MeshStandardMaterial} */ m) => m.name === 'live-merged')
    )
    const shader = { fragmentShader: '#include <emissivemap_fragment>' }
    live.onBeforeCompile(/** @type {any} */ (shader), /** @type {any} */ (null))
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance *= vColor.rgb;')
    // Without kinds, every paint is plain: one mesh.
    expect(mergeGroup(scene(), { by: 'colour' }).children).toHaveLength(1)
  })

  it('keeps apart what a vertex colour cannot stand in for, and each finish', () => {
    const lit = paint('stone', 0x808080)
    lit.emissive.set(0x202020)
    const seeThrough = paint('wood', 0x808080, { transparent: true, opacity: 0.5 })
    const glossy = paint('wood', 0x808080, { roughness: 0.4 })
    expect(paintsByVertex(lit, kind)).toBe(false)
    expect(paintsByVertex(seeThrough, kind)).toBe(false)
    // A kind's emissive is the game's own glow: it still merges. Plain, it would not.
    const glowing = paint('live-fern', 0x40a040)
    glowing.emissive.copy(glowing.color)
    expect(paintsByVertex(glowing, kind)).toBe(true)
    expect(paintsByVertex(glowing)).toBe(false)
    const g = new THREE.Group()
    g.add(box(wood, 0), box(lit, 1), box(seeThrough, 2), box(glossy, 3), box(stone, 4))
    const merged = mergeGroup(g, COLOUR)
    const mats = merged.children.map(mat)
    expect(mats).toContain(lit)
    expect(mats).toContain(seeThrough)
    // wood and stone share a finish; the glossy wood has its own.
    expect(merged.children).toHaveLength(4)
    expect(triangles(merged)).toEqual(triangles(g))
  })

  it('a side given draws every merged paint on it, whatever the sources', () => {
    const g = new THREE.Group()
    g.add(box(paint('wood', 0x808080, { side: THREE.DoubleSide }), 0))
    const merged = mergeGroup(g, { ...COLOUR, side: THREE.FrontSide })
    expect(mat(merged.children[0]).side).toBe(THREE.FrontSide)
  })

  it('bands by where a thing stands, not where its vertices reach', () => {
    expect(bandOf(7.9, 3, 8, 'x')).toBe('0')
    expect(bandOf(8.1, 3, 8, 'x')).toBe('1')
    expect(bandOf(-0.1, 9, 8)).toBe('-1,1')
    const g = new THREE.Group()
    // A wide thing standing at x 7.9 reaches past 8: it stays in band 0, whole.
    const wide = new THREE.Group()
    wide.position.x = 7.9
    wide.add(new THREE.Mesh(new THREE.BoxGeometry(3, 0.2, 0.2), wood))
    g.add(box(wood, 1), wide, box(wood, 9), box(wood, 17))
    const merged = mergeGroup(g, { by: 'material', band: { size: 8, axes: 'x' } })
    expect(merged.children).toHaveLength(3)
    const counts = merged.children
      .map((/** @type {THREE.Object3D} */ m) => geo(m).getAttribute('position').count)
      .sort()
    expect(counts).toEqual([24, 24, 48])
  })

  it('holds the flat rule: thin and lying on the floor', () => {
    expect(isFlat(0.089, 0.8, 0.12)).toBe(false)
    expect(isFlat(0.02, 0, 0.12)).toBe(true)
    expect(isFlat(0.02, -0.02, 0.12)).toBe(true)
    expect(isFlat(0.3, 0, 0.12)).toBe(false)
    expect(isFlat(0.12, 0.12, 0.12)).toBe(true)
  })

  it('keeps flat things apart, so a look still casts no shadow from them', () => {
    const g = new THREE.Group()
    g.add(box(wood, 0, 0, 0.05), box(wood, 1, 0, 1))
    const merged = mergeGroup(g, { ...COLOUR, flat: 0.12 })
    expect(merged.children).toHaveLength(2)
    expect(merged.children.map(height).sort()).toEqual([
      expect.closeTo(0.05, 6),
      expect.closeTo(1, 6),
    ])
    expect(mergeGroup(g, COLOUR).children).toHaveLength(1)
    // A table top up on its legs is not flat, though as thin as the mat: it casts, so it merges
    // with the rest, and the mat on the floor stays apart.
    const top = box(wood, 2, 0, 0.05)
    top.position.y = 0.7
    g.add(top)
    const withTop = mergeGroup(g, { ...COLOUR, flat: 0.12 })
    expect(withTop.children).toHaveLength(2)
    const spans = withTop.children
      .map((/** @type {THREE.Object3D} */ m) => {
        const b = /** @type {THREE.Box3} */ (geo(m).boundingBox)
        return [b.min.y, b.max.y]
      })
      .sort((/** @type {number[]} */ a, /** @type {number[]} */ b) => (a[1] ?? 0) - (b[1] ?? 0))
    expect(spans[0]?.[1]).toBeCloseTo(0.05, 6)
    expect(spans[1]?.[0]).toBeCloseTo(0, 6)
    expect(spans[1]?.[1]).toBeCloseTo(1, 6)
    // Two mats on the floor at different heights, each flat, but not together: two meshes, each
    // still flat.
    const step = new THREE.Group()
    const raised = box(wood, 1, 0, 0.05)
    raised.position.y = 0.11
    step.add(box(wood, 0, 0, 0.05), raised)
    const mats = mergeGroup(step, { ...COLOUR, flat: 0.12 })
    expect(mats.children).toHaveLength(2)
    for (const m of mats.children) {
      const b = /** @type {THREE.Box3} */ (geo(m).boundingBox)
      expect(isFlat(b.max.y - b.min.y, b.min.y, 0.12)).toBe(true)
    }
  })

  it('judges flat by all of one paint together when asked, as a merge by material drew it', () => {
    // Two thin strings of rope, one low and one high: the low one flat on its own, the high one
    // not (it is up off the floor), and not together.
    const g = new THREE.Group()
    const rope = paint('rope', 0x806040)
    const high = box(rope, 1, 0, 0.02)
    high.position.y = 1
    g.add(box(rope, 0, 0, 0.02), high, box(wood, 2, 0, 0.05))
    const byPiece = mergeGroup(g, { ...COLOUR, flat: 0.12 })
    expect(byPiece.children.every((/** @type {THREE.Object3D} */ m) => height(m) <= 0.12)).toBe(
      true,
    )
    const bottoms = byPiece.children
      .map(
        (/** @type {THREE.Object3D} */ m) => /** @type {THREE.Box3} */ (geo(m).boundingBox).min.y,
      )
      .sort((/** @type {number} */ a, /** @type {number} */ b) => a - b)
    expect(bottoms).toEqual([expect.closeTo(0, 6), expect.closeTo(0.99, 6)])
    const byMaterial = mergeGroup(g, { ...COLOUR, flat: 0.12, flatBy: 'material' })
    // The rope casts as one tall mesh did; the wood alone is still flat.
    expect(byMaterial.children.map(height).sort()).toEqual([
      expect.closeTo(0.05, 6),
      expect.closeTo(1.01, 6),
    ])
  })

  it('lays a colour merge’s pieces in their materials’ order, as three.js drew them apart', () => {
    const late = paint('stone', 0x101010)
    const early = wood // made first, so drawn first apart
    const g = new THREE.Group()
    g.add(box(late, 0), box(early, 0))
    const merged = mergeGroup(g, COLOUR)
    const col = geo(merged.children[0]).getAttribute('color')
    // The early paint's vertices come first, the later one's after, so the later wins a tie in depth.
    expect(col.getX(0)).toBeCloseTo(early.color.r, 6)
    expect(col.getX(col.count - 1)).toBeCloseTo(late.color.r, 6)
    const given = mergeGroup(g, { ...COLOUR, order: 'given' })
    expect(geo(given.children[0]).getAttribute('color').getX(0)).toBeCloseTo(late.color.r, 6)
  })

  it('lays a merge thing by thing when asked, so a draw can take only some things', () => {
    // Three things in the order given (north to south), each of two paints, made in the
    // opposite order to the boxes.
    const early = paint('live-cap', 0xff8a3a)
    const late = paint('live-cap-spot', 0xffe0a0)
    const g = new THREE.Group()
    for (const z of [-4, 0, 6]) {
      const thing = new THREE.Group()
      thing.position.set(1, 0, z)
      thing.add(box(late, 0, 0, 0.5), box(early, 0.2, 0, 1))
      g.add(thing)
    }
    const merged = mergeGroup(g, { ...COLOUR, order: 'thing' })
    expect(merged.children).toHaveLength(1)
    expect(triangles(merged)).toEqual(triangles(g))
    const mesh = /** @type {THREE.Mesh} */ (merged.children[0])
    const things = thingsOf(mesh)
    expect(things.map((/** @type {{ x: number, z: number }} */ t) => [t.x, t.z])).toEqual([
      [1, -4],
      [1, 0],
      [1, 6],
    ])
    // Runs one after another, covering the whole index, a box (36 entries) a piece.
    expect(things[0].start).toBe(0)
    for (let i = 1; i < things.length; i++)
      expect(things[i].start).toBe(things[i - 1].start + things[i - 1].count)
    expect(
      things.reduce(
        (/** @type {number} */ s, /** @type {{ count: number }} */ t) => s + t.count,
        0,
      ),
    ).toBe(mesh.geometry.index?.count)
    // In a thing, its paints in their materials' order, as three.js drew them apart.
    expect(mesh.geometry.getAttribute('color').getX(0)).toBeCloseTo(early.color.r, 6)
    // Drawn a thing at a time: the first and last are two runs, the middle one alone is one,
    // none hides the mesh.
    drawnByThings(mesh)
    expect(Array.isArray(mesh.material)).toBe(true)
    expect(mesh.geometry.groups).toEqual([{ start: 0, count: 216, materialIndex: 0 }])
    showThings(mesh, things, (/** @type {{ z: number }} */ t) => t.z !== 0)
    expect(mesh.geometry.groups.map((r) => [r.start, r.count])).toEqual([
      [0, 72],
      [144, 72],
    ])
    showThings(mesh, things, () => true, 1, 3)
    expect(mesh.geometry.groups.map((r) => [r.start, r.count])).toEqual([[72, 144]])
    expect(mesh.visible).toBe(true)
    showThings(mesh, things, () => false)
    expect(mesh.visible).toBe(false)
  })

  it('keeps the group’s own place, and its meshes still unless asked not to', () => {
    const g = scene()
    g.position.set(10, 0, -3)
    g.rotation.y = 0.3
    const merged = mergeGroup(g, COLOUR)
    expect(merged.position.toArray()).toEqual([10, 0, -3])
    expect(triangles(merged)).toEqual(triangles(g))
    for (const m of merged.children) expect(m.matrixAutoUpdate).toBe(false)
    const moving = mergeGroup(g, { ...COLOUR, still: false })
    for (const m of moving.children) expect(m.matrixAutoUpdate).toBe(true)
  })

  it('places a model’s parts as instancing does, and stands many as instances', () => {
    const model = new THREE.Group()
    const top = box(cap, 0, 0, 0.5)
    top.position.y = 1
    model.add(box(wood, 0), top)
    const parts = partsOf(model)
    expect(parts).toHaveLength(2)
    const at = placement(3, 0, 4, 90, 2)
    const placed = model.clone()
    placed.applyMatrix4(at)
    const merged = mergePieces(placedPieces(parts, at), COLOUR)
    expect(triangles(merged)).toEqual(triangles(placed))
    const many = instance(
      () => parts,
      [
        { model: 'cap', x: 0, z: 0, yaw: 0, scale: 1 },
        { model: 'cap', x: 9, z: 0, yaw: 45, scale: 1.2 },
      ],
    )
    expect(many.children).toHaveLength(2)
    for (const m of many.children) expect(/** @type {THREE.InstancedMesh} */ (m).count).toBe(2)
  })

  it('merges a model but for the parts named to keep, which stay where they were', () => {
    const model = new THREE.Group()
    const chime = new THREE.Group()
    chime.name = 'chime'
    chime.position.set(0.3, 1.6, 0)
    chime.add(box(glass, 0, 0, 0.3))
    model.add(box(wood, 0), box(stone, 0.5), chime)
    const before = new THREE.Vector3()
    chime.updateMatrixWorld(true)
    chime.getWorldPosition(before)
    const merged = mergeModel(model, { ...COLOUR, keep: ['chime'], still: false })
    const kept = merged.getObjectByName('chime')
    expect(kept.parent).toBe(merged)
    merged.updateMatrixWorld(true)
    expect(kept.getWorldPosition(new THREE.Vector3()).toArray()).toEqual(before.toArray())
    // Wood and stone in one mesh, and the chime's own.
    expect(
      merged.children.filter(
        (/** @type {THREE.Object3D} */ c) => /** @type {THREE.Mesh} */ (c).isMesh,
      ),
    ).toHaveLength(1)
  })

  it('swaps materials by palette name, sharing the first of each', () => {
    const a = new THREE.Group()
    a.add(box(paint('wood', 0x111111), 0), box(paint('stone', 0x222222), 1))
    const b = new THREE.Group()
    b.add(box(paint('wood', 0x333333), 0))
    /** @type {Map<string, THREE.Material>} */
    const shared = new Map()
    const own = paint('stone', 0x999999)
    adoptByName(a, (/** @type {string} */ n) => (n === 'stone' ? own : undefined), shared)
    adoptByName(b, () => undefined, shared)
    expect(mat(a.children[1])).toBe(own)
    expect(mat(b.children[0])).toBe(mat(a.children[0]))
  })

  it('freezes still things but not the moving ones', () => {
    const g = new THREE.Group()
    const still = box(wood, 0)
    const moving = box(wood, 1)
    g.add(still, moving)
    freezeStill(g, new Set([moving]))
    expect(still.matrixAutoUpdate).toBe(false)
    expect(still.matrixWorldAutoUpdate).toBe(false)
    expect(moving.matrixAutoUpdate).toBe(true)
  })

  it('merges a multi-material mesh by its groups, and draws its triangles', () => {
    const g = new THREE.Group()
    const boxGeo = new THREE.BoxGeometry(1, 1, 1)
    const six = [wood, stone, cap, glass, wood, stone]
    const mesh = new THREE.Mesh(boxGeo, six)
    mesh.position.set(2, 0.5, 1)
    g.add(mesh)
    const merged = mergeGroup(g, COLOUR)
    // Plain wood and stone share a finish; the live and lamp faces are a kind each.
    expect(merged.children).toHaveLength(3)
    const drawn = merged.children.reduce(
      (/** @type {number} */ s, /** @type {THREE.Object3D} */ m) => s + (geo(m).index?.count ?? 0),
      0,
    )
    expect(drawn).toBe(36)
  })
})
