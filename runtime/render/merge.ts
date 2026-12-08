/**
 * Merge: fewer draw calls for a still scene of placed models. Every mesh is one draw call, and a
 * glTF from Blender is one mesh per material, so a scene of placed models costs a draw per
 * material per model. Merging bakes each piece's place into its vertices and draws a whole
 * stretch of pieces in a few calls:
 * - by material (`by: 'material'`): one mesh per material, the material kept, for paints the
 *   game swaps or tints by reference;
 * - by colour (`by: 'colour'`): one mesh per kind and finish, each vertex carrying its own
 *   paint's colour. The cheapest in draw calls. `kind` sorts paints into kinds by material (a
 *   game's glow rule, say: alive, lamp, dead); each kind's paint is named for it, and its
 *   emissive is tinted by the vertex colour, so a merged glow still glows its own colour. A
 *   paint a vertex colour cannot stand in for (see-through, a texture, vertex colours of its own,
 *   a plain paint lit from within) keeps its own mesh;
 * - in bands (`band`): pieces sorted into squares (or east-west strips) of `size` units by where
 *   they stand, each band merged on its own, so a band out of view is culled whole;
 * - flat apart (`flat`): pieces no taller than this, lying no higher than this off the floor,
 *   keep to their own meshes, so a look that casts no shadow from a flat mesh (`isFlat`) still
 *   sees them as flat;
 * - thing by thing (`order: 'thing'`): each placed thing's triangles one run of the index, so a
 *   draw range can draw only some things (`thingsOf`, `drawnByThings`, `showThings`).
 *
 * Merged meshes are indexed (each model's vertices once), so a merge costs the vertex shader no
 * more than the pieces did. Source geometry is read, never changed. Mirrored pieces (a negative
 * scale) have their triangles turned back over, so they still face out.
 *
 * Also here: `adoptByName` (share one material per palette name), `partsOf` and `placedPieces`
 * (a model placed many times), `instance` (instanced meshes for pieces that must stay their own
 * objects) and `freezeStill` (matrices worked out once for things that never move).
 *
 * `./bake.ts` merges one part's meshes by finish, keeping a part's sockets; this file merges a
 * scene of placed pieces, with kinds, bands, flat pieces and things. Each stands alone.
 *
 * Imports `three`, nothing else. The game must depend on `three`.
 */
import * as THREE from 'three'

/** One mesh of a model: its geometry, its material, and where it sits in the model's own space. */
export interface Part {
  geometry: THREE.BufferGeometry
  material: THREE.Material
  local: THREE.Matrix4
}

/** A mesh to merge: its geometry and material, where it goes, and where it stands for banding. */
export interface Piece {
  geometry: THREE.BufferGeometry
  material: THREE.Material
  matrix: THREE.Matrix4
  /** Where the piece stands on the ground, for its band: a placed model's own spot, so it stays in one band. */
  at?: { x: number; z: number } | undefined
  /** Part of the geometry's index (or vertices) only: a multi-material mesh's group. */
  start?: number | undefined
  count?: number | undefined
}

/** A colour merge's kind of paint: '' for a plain paint, else a name such as `live` or `lamp`. */
export type PaintKind = (material: THREE.MeshStandardMaterial) => string

export interface MergeOptions {
  /** One mesh per material (kept), or one per kind and finish (vertex-coloured). */
  by: 'material' | 'colour'
  /**
   * Colour merging only: each paint's kind. Kinds merge apart, and a kind's paint is named
   * `<kind>-merged` with its emissive tinted by the vertex colour; '' is a plain paint, named
   * `merged`, and a plain paint with an emissive of its own keeps its own mesh. Default: every
   * paint is plain.
   */
  kind?: PaintKind
  /**
   * Sort pieces into bands this many units across, by `at` (else where the piece's origin
   * lands): east-west strips only (`x`), or squares (`xz`, the default).
   */
  band?: { size: number; axes?: 'x' | 'xz' }
  /**
   * Pieces this tall or less, lying no higher than this off the floor (`isFlat`), merge apart
   * from the rest, in meshes no taller, so they stay flat to the look.
   */
  flat?: number
  /**
   * What `flat` is judged on: each piece's own geometry, as the look judges a mesh drawn apart
   * (`piece`, the default), or all of one material in a band at once, as a merge by material
   * drew it (`material`).
   */
  flatBy?: 'piece' | 'material'
  /** Colour merging only: draw every merged paint on this side, whatever the sources'. */
  side?: THREE.Side
  /**
   * How a colour merge lays each mesh's pieces: in their materials' order, as three.js drew them
   * apart (`material`, the default); in the order given (`given`); or thing by thing (`thing`):
   * the things (the pieces that share one `at`, a placed model's) in the order given, each
   * thing's own pieces in their materials' order, so a thing's triangles are one run of the
   * index, and each mesh lists its things' runs (`thingsOf`). A merge by material keeps the order
   * given, but for `thing`, which works the same there.
   */
  order?: 'material' | 'given' | 'thing'
  /** The group's name, and each mesh's prefix. Default `'merged'`. */
  name?: string
  /** Placed once and never moved: the meshes work their matrices out once. Default true. */
  still?: boolean
}

// -- the flat rule ------------------------------------------------------------------------------

/**
 * The flat rule: a mesh no taller than `flat`, whose bottom lies no higher than `flat`, is flat.
 * A look can cast no shadow from a flat mesh (a rug, a path, a puddle); a thin piece up off the
 * floor (a table top) is not flat, so it casts.
 */
export function isFlat(height: number, bottom: number, flat: number): boolean {
  return height <= flat && bottom <= flat
}

// -- materials by palette name ------------------------------------------------------------------

/**
 * Swap each mesh's material under `root` for the game's own by palette name: `pick(name)` where
 * it has one, else the first material of that name seen (kept in `shared`), so every copy of a
 * model shares its paint. Returns `root`.
 */
export function adoptByName(
  root: THREE.Object3D,
  pick: (name: string) => THREE.Material | undefined,
  shared?: Map<string, THREE.Material>,
): THREE.Object3D {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || Array.isArray(mesh.material)) return
    const name = mesh.material.name
    let m = pick(name) ?? shared?.get(name)
    if (!m) {
      m = mesh.material
      shared?.set(name, m)
    }
    mesh.material = m
  })
  return root
}

// -- pieces -------------------------------------------------------------------------------------

const isPlainMesh = (o: THREE.Object3D): o is THREE.Mesh =>
  (o as THREE.Mesh).isMesh === true &&
  !(o as THREE.InstancedMesh).isInstancedMesh &&
  !(o as THREE.SkinnedMesh).isSkinnedMesh

/** A model's meshes as parts in its own space (materials by `adopt` when given). For placing it many times. */
export function partsOf(
  root: THREE.Object3D,
  adopt?: (material: THREE.Material) => THREE.Material,
): Part[] {
  root.updateMatrixWorld(true)
  const inv = root.matrixWorld.clone().invert()
  const out: Part[] = []
  root.traverse((o) => {
    if (!isPlainMesh(o) || Array.isArray(o.material)) return
    out.push({
      geometry: o.geometry,
      material: adopt ? adopt(o.material) : o.material,
      local: inv.clone().multiply(o.matrixWorld),
    })
  })
  return out
}

const UP = new THREE.Vector3(0, 1, 0)

/** A placement as a matrix: at (x, y, z), turned `yaw` degrees about +y, scaled evenly. */
export function placement(
  x: number,
  y: number,
  z: number,
  yaw: number,
  scale: number,
): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(UP, THREE.MathUtils.degToRad(yaw)),
    new THREE.Vector3(scale, scale, scale),
  )
}

/** The x and z a matrix moves the origin to. */
const spot = (m: THREE.Matrix4): { x: number; z: number } => ({
  x: m.elements[12] ?? 0,
  z: m.elements[14] ?? 0,
})

/** A model's parts placed by `at`: one piece each, banded by where the model stands. */
export function placedPieces(parts: readonly Part[], at: THREE.Matrix4): Piece[] {
  const where = spot(at)
  return parts.map((p) => ({
    geometry: p.geometry,
    material: p.material,
    matrix: at.clone().multiply(p.local),
    at: where,
  }))
}

/**
 * The visible meshes under `root` as pieces in `root`'s own space. Each child of `root` is one
 * thing for banding: its pieces take its place on the ground.
 */
export function piecesOf(root: THREE.Object3D): Piece[] {
  root.updateMatrixWorld(true)
  const inv = root.matrixWorld.clone().invert()
  const out: Piece[] = []
  const v = new THREE.Vector3()
  for (const child of root.children) {
    if (!child.visible) continue
    v.setFromMatrixPosition(child.matrixWorld).applyMatrix4(inv)
    const at = { x: v.x, z: v.z }
    child.traverseVisible((o) => {
      if (isPlainMesh(o)) out.push(...meshPieces(o, inv.clone().multiply(o.matrixWorld), at))
    })
  }
  return out
}

/** A mesh's pieces: itself, or one a material group when it has several materials. */
function meshPieces(o: THREE.Mesh, matrix: THREE.Matrix4, at?: Piece['at']): Piece[] {
  if (!Array.isArray(o.material))
    return [{ geometry: o.geometry, material: o.material, matrix, at }]
  const out: Piece[] = []
  for (const g of o.geometry.groups) {
    const material = o.material[g.materialIndex ?? 0]
    if (material)
      out.push({ geometry: o.geometry, material, matrix, at, start: g.start, count: g.count })
  }
  return out
}

// -- bands --------------------------------------------------------------------------------------

/** The band a point falls in: squares `size` units on a side, or east-west strips `size` wide. */
export function bandOf(x: number, z: number, size: number, axes: 'x' | 'xz' = 'xz'): string {
  const i = Math.floor(x / size)
  return axes === 'x' ? `${i}` : `${i},${Math.floor(z / size)}`
}

// -- the merged paint ---------------------------------------------------------------------------

const MAPS = [
  'map',
  'lightMap',
  'aoMap',
  'emissiveMap',
  'bumpMap',
  'normalMap',
  'displacementMap',
  'roughnessMap',
  'metalnessMap',
  'alphaMap',
  'envMap',
] as const

const PLAIN: PaintKind = () => ''

/**
 * True when a vertex colour can stand in for this material's paint: a plain, opaque standard
 * material with no maps and no vertex colours of its own. A plain paint (`kind` gives '') lit
 * from within is not; a paint of another kind may carry an emissive, which its merged paint
 * keeps by kind.
 */
export function paintsByVertex(
  m: THREE.Material,
  kind: PaintKind = PLAIN,
): m is THREE.MeshStandardMaterial {
  const s = m as THREE.MeshStandardMaterial
  if (!s.isMeshStandardMaterial || (m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial)
    return false
  if (s.transparent || s.alphaTest > 0 || s.vertexColors || s.wireframe) return false
  for (const k of MAPS) if (s[k]) return false
  if (kind(s) === '' && s.emissiveIntensity > 0 && s.emissive.getHex() !== 0) return false
  return true
}

/** What a vertex-coloured paint keeps of its sources besides colour: they share a merged paint when these agree. */
export interface Finish {
  kind: string
  roughness: number
  metalness: number
  side: THREE.Side
  flatShading: boolean
  fog: boolean
}

const finishKey = (f: Finish): string =>
  [f.kind, f.roughness, f.metalness, f.side, f.flatShading, f.fog].join('|')

const mergedPaints = new Map<string, THREE.MeshStandardMaterial>()

/**
 * The paint a colour merge draws with: white, coloured by each vertex's own paint, one per kind
 * and finish, shared by every merge. Named for its kind (`merged`, `<kind>-merged`), so a rule
 * that reads names finds it. A kind's emissive, which the game sets (to white, for a paint that
 * glows its own colour), is tinted by the vertex colour too.
 */
export function mergedPaint(finish: Finish): THREE.MeshStandardMaterial {
  const key = finishKey(finish)
  let m = mergedPaints.get(key)
  if (m) return m
  m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: finish.roughness,
    metalness: finish.metalness,
    side: finish.side,
    flatShading: finish.flatShading,
    fog: finish.fog,
    vertexColors: true,
  })
  m.name = finish.kind === '' ? 'merged' : `${finish.kind}-merged`
  if (finish.kind !== '') {
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;',
      )
    }
    m.customProgramCacheKey = () => 'merged-kind'
  }
  mergedPaints.set(key, m)
  return m
}

// -- merging ------------------------------------------------------------------------------------

interface Bucket {
  material: THREE.Material
  /** Vertex colours from each piece's own paint (a colour merge). */
  coloured: boolean
  pieces: Piece[]
}

const flatNormals = new WeakMap<THREE.BufferGeometry, THREE.BufferAttribute>()

/** A geometry's normals, worked out once on a copy when it has none. */
function normalsOf(
  g: THREE.BufferGeometry,
): THREE.BufferAttribute | THREE.InterleavedBufferAttribute {
  const own = g.getAttribute('normal')
  if (own) return own
  let n = flatNormals.get(g)
  if (!n) {
    const c = new THREE.BufferGeometry()
    c.setAttribute('position', g.getAttribute('position'))
    if (g.index) c.setIndex(g.index)
    c.computeVertexNormals()
    n = c.getAttribute('normal') as THREE.BufferAttribute
    flatNormals.set(g, n)
  }
  return n
}

/** How tall a piece's own geometry is: what a look reads to call a mesh flat. */
function ownHeight(p: Piece): number {
  const g = p.geometry
  if (!g.boundingBox) g.computeBoundingBox()
  const b = g.boundingBox as THREE.Box3
  return b.max.y - b.min.y
}

/** The lowest and highest a piece reaches once placed, over its vertices. */
function rise(p: Piece): [number, number] {
  const pa = p.geometry.getAttribute('position')
  const e = p.matrix.elements
  const [e1, e5, e9, e13] = [e[1] ?? 0, e[5] ?? 0, e[9] ?? 0, e[13] ?? 0]
  let lo = Number.POSITIVE_INFINITY
  let hi = Number.NEGATIVE_INFINITY
  for (let i = 0; i < pa.count; i++) {
    const y = e1 * pa.getX(i) + e5 * pa.getY(i) + e9 * pa.getZ(i) + e13
    if (y < lo) lo = y
    if (y > hi) hi = y
  }
  return [lo, hi]
}

/** A piece's rise, worked out once and kept in `rises`. */
function riseOf(p: Piece, rises: Map<Piece, [number, number]>): [number, number] {
  let r = rises.get(p)
  if (!r) {
    r = rise(p)
    rises.set(p, r)
  }
  return r
}

/** A material's id, the order three.js made it in. */
const materialId = (m: THREE.Material): number => (m as unknown as { id: number }).id

/** One thing's run of a merged mesh's index (`order: 'thing'`): where it stands, and its triangles. */
export interface Thing {
  x: number
  z: number
  /** The run, in the index: its first entry and how many (three a triangle), as a draw range takes them. */
  start: number
  count: number
}

/** The thing a piece belongs to: its `at` (shared by a placed model's pieces), else the piece itself. */
const thingKey = (p: Piece): object => p.at ?? p

/** Where a piece stands: its `at`, else where its origin lands. */
const standsAt = (p: Piece): { x: number; z: number } => p.at ?? spot(p.matrix)

/** How many index entries a piece draws. */
function drawnCount(p: Piece): number {
  const g = p.geometry
  const all = g.index ? g.index.count : g.getAttribute('position').count
  const start = p.start ?? 0
  return p.count === undefined ? all - start : Math.min(p.count, all - start)
}

/**
 * One bucket's pieces as one indexed geometry, each piece's place baked in. A colour merge lays
 * the pieces in the order three.js drew their own materials (by material id, as its stable
 * painter sort does), so where two paints lie in one plane the one drawn last before still wins
 * (the depth test lets a later equal depth through).
 */
function bakeBucket(b: Bucket, order: NonNullable<MergeOptions['order']>): THREE.BufferGeometry {
  const byMaterial = (x: Piece, y: Piece): number => materialId(x.material) - materialId(y.material)
  let pieces = b.coloured && order === 'material' ? [...b.pieces].sort(byMaterial) : b.pieces
  if (order === 'thing') {
    const things = new Map<object, Piece[]>()
    for (const p of b.pieces) {
      const k = thingKey(p)
      const list = things.get(k)
      if (list) list.push(p)
      else things.set(k, [p])
    }
    pieces = [...things.values()].flatMap((list) => (b.coloured ? list.sort(byMaterial) : list))
  }
  const runs: Thing[] = []
  let thing: object | null = null
  let verts = 0
  let tris = 0
  for (const p of pieces) {
    verts += p.geometry.getAttribute('position').count
    tris += drawnCount(p)
  }
  const pos = new Float32Array(verts * 3)
  const nor = new Float32Array(verts * 3)
  const col = b.coloured ? new Float32Array(verts * 3) : null
  const idx = verts > 65535 ? new Uint32Array(tris) : new Uint16Array(tris)
  const nm = new THREE.Matrix3()
  const v = new THREE.Vector3()
  let vo = 0
  let io = 0
  for (const p of pieces) {
    const g = p.geometry
    const pa = g.getAttribute('position')
    const na = normalsOf(g)
    nm.getNormalMatrix(p.matrix)
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(p.matrix)
      pos[(vo + i) * 3] = v.x
      pos[(vo + i) * 3 + 1] = v.y
      pos[(vo + i) * 3 + 2] = v.z
      v.fromBufferAttribute(na, i).applyMatrix3(nm).normalize()
      nor[(vo + i) * 3] = v.x
      nor[(vo + i) * 3 + 1] = v.y
      nor[(vo + i) * 3 + 2] = v.z
    }
    if (col) {
      const c = (p.material as THREE.MeshStandardMaterial).color
      for (let i = 0; i < pa.count; i++) {
        col[(vo + i) * 3] = c.r
        col[(vo + i) * 3 + 1] = c.g
        col[(vo + i) * 3 + 2] = c.b
      }
    }
    // A mirrored piece (a negative scale) is turned inside out: its triangles' last two corners swap back.
    const flip = p.matrix.determinant() < 0
    const ix = g.index
    const start = p.start ?? 0
    const count = drawnCount(p)
    for (let k = 0; k < count; k++) {
      const corner = k % 3
      const kk = flip && corner > 0 ? k - corner + (3 - corner) : k
      idx[io + k] = (ix ? ix.getX(start + kk) : start + kk) + vo
    }
    if (order === 'thing') {
      const k = thingKey(p)
      const last = runs[runs.length - 1]
      if (k !== thing || !last) {
        thing = k
        runs.push({ ...standsAt(p), start: io, count })
      } else last.count += count
    }
    io += count
    vo += pa.count
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  geo.computeBoundingSphere()
  geo.computeBoundingBox()
  if (order === 'thing') geo.userData.things = runs
  return geo
}

/** A merged mesh's things, in the order laid, when it was merged thing by thing; else none. */
export function thingsOf(mesh: THREE.Mesh): readonly Thing[] {
  return (mesh.geometry.userData.things as Thing[] | undefined) ?? []
}

/**
 * Make a mesh merged thing by thing drawable a thing at a time: its material in a list of one,
 * so three.js draws it by the groups of its index, a call a group; all of it to start with.
 */
export function drawnByThings(mesh: THREE.Mesh): void {
  if (!Array.isArray(mesh.material)) mesh.material = [mesh.material]
  mesh.geometry.clearGroups()
  mesh.geometry.addGroup(0, mesh.geometry.index?.count ?? 0, 0)
}

/**
 * Draw only the things of `things[from..to)` (a mesh's own, `thingsOf`) that `show` picks, each
 * run of neighbours one group, so one draw; hidden when none is picked. For a mesh made
 * `drawnByThings`.
 */
export function showThings(
  mesh: THREE.Mesh,
  things: readonly Thing[],
  show: (t: Thing) => boolean,
  from = 0,
  to = things.length,
): void {
  const g = mesh.geometry
  g.clearGroups()
  let end = -1
  for (let i = from; i < to; i++) {
    const t = things[i]
    if (!t || !show(t)) continue
    const last = g.groups[g.groups.length - 1]
    if (last && t.start === end) last.count += t.count
    else g.addGroup(t.start, t.count, 0)
    end = t.start + t.count
  }
  mesh.visible = g.groups.length > 0
}

/**
 * Merge still pieces into a few meshes, by material or by colour, in bands when asked. Returns a
 * group of them in the pieces' space (the group itself at the origin).
 */
export function mergePieces(pieces: Iterable<Piece>, options: MergeOptions): THREE.Group {
  const group = new THREE.Group()
  group.name = options.name ?? 'merged'
  const kind = options.kind ?? PLAIN
  const buckets = new Map<string, Bucket>()
  const makers = new Map<string, () => Bucket>()
  const flats = new Map<string, { p: Piece; y0: number; y1: number }[]>()
  const ids = new Map<THREE.Material, number>()
  /** Put a piece in the bucket `key`, made as the bucket `of` is when it is new. */
  const put = (key: string, p: Piece, of = key): void => {
    let b = buckets.get(key)
    if (!b) {
      const make = makers.get(of)
      if (!make) throw new Error(`mergePieces: no bucket for ${of}`)
      b = make()
      buckets.set(key, b)
    }
    b.pieces.push(p)
  }
  const entries: { p: Piece; key: string; group: string }[] = []
  for (const p of pieces) {
    const where = standsAt(p)
    const band = options.band ? bandOf(where.x, where.z, options.band.size, options.band.axes) : ''
    const m = p.material
    let id = ids.get(m)
    if (id === undefined) {
      id = ids.size
      ids.set(m, id)
    }
    let key: string
    if (options.by === 'colour' && paintsByVertex(m, kind)) {
      const finish: Finish = {
        kind: kind(m),
        roughness: m.roughness,
        metalness: m.metalness,
        side: options.side ?? m.side,
        flatShading: m.flatShading,
        fog: m.fog,
      }
      key = `${band}|${finishKey(finish)}`
      if (!makers.has(key))
        makers.set(key, () => ({ material: mergedPaint(finish), coloured: true, pieces: [] }))
    } else {
      key = `${band}|#${id}`
      if (!makers.has(key)) makers.set(key, () => ({ material: m, coloured: false, pieces: [] }))
    }
    entries.push({ p, key, group: `${band}|#${id}` })
  }
  // What is flat, as a look would judge it drawn apart (`isFlat`): each piece's own geometry and
  // where it lies (`flatBy: 'piece'`), or all of one material in a band together, as a merge by
  // material drew it (`flatBy: 'material'`). A thin piece up off the floor is not flat.
  const flat = options.flat
  const rises = new Map<Piece, [number, number]>()
  const groupFlat = new Map<string, boolean>()
  if (flat !== undefined && options.flatBy === 'material') {
    const spans = new Map<string, [number, number]>()
    for (const e of entries) {
      const r = riseOf(e.p, rises)
      const s = spans.get(e.group)
      spans.set(e.group, s ? [Math.min(s[0], r[0]), Math.max(s[1], r[1])] : [r[0], r[1]])
    }
    for (const [g, [y0, y1]] of spans) groupFlat.set(g, isFlat(y1 - y0, y0, flat))
  }
  for (const e of entries) {
    const thin =
      flat !== undefined &&
      (options.flatBy === 'material'
        ? groupFlat.get(e.group) === true
        : isFlat(ownHeight(e.p), riseOf(e.p, rises)[0], flat))
    if (!thin) {
      put(e.key, e.p)
      continue
    }
    const [y0, y1] = riseOf(e.p, rises)
    const list = flats.get(e.key) ?? []
    list.push({ p: e.p, y0, y1 })
    flats.set(e.key, list)
  }
  // Flat pieces in meshes of their own, no taller than `flat` between them, so a look still takes
  // each mesh for flat: lowest first, a new mesh whenever the next would make it taller. A piece
  // standing taller than `flat` once placed (a board stood on end) joins the rest.
  const limit = flat ?? 0
  for (const [key, list] of flats) {
    list.sort((a, b) => a.y0 - b.y0)
    let n = 0
    let from = Number.NEGATIVE_INFINITY
    for (const f of list) {
      if (f.y1 - f.y0 > limit) {
        put(key, f.p)
        continue
      }
      if (f.y1 - from > limit) {
        n++
        from = f.y0
      }
      put(`${key}|flat${n}`, f.p, key)
    }
  }
  for (const [key, b] of buckets) {
    const mesh = new THREE.Mesh(bakeBucket(b, options.order ?? 'material'), b.material)
    mesh.name = `${group.name}:${key}`
    group.add(mesh)
  }
  if (options.still ?? true) {
    group.updateMatrixWorld(true)
    group.traverse((o) => {
      o.matrixAutoUpdate = false
    })
  }
  return group
}

/**
 * A group of still things, merged: every visible mesh under `group` baked in place, the result
 * in a new group with `group`'s own name and place. Each child of `group` is one thing for
 * banding.
 */
export function mergeGroup(group: THREE.Object3D, options: MergeOptions): THREE.Group {
  const out = mergePieces(piecesOf(group), { name: group.name, ...options })
  out.position.copy(group.position)
  out.quaternion.copy(group.quaternion)
  out.scale.copy(group.scale)
  out.updateMatrix()
  out.updateMatrixWorld(true)
  return out
}

/**
 * One model merged: its visible meshes baked into a few, in a new group in the model's own
 * space, but for the nodes named in `keep` (a part that moves on its own, say), which come across
 * whole, in the same place. For a model copied many times: merge it once, then clone the result.
 */
export function mergeModel(
  root: THREE.Object3D,
  options: MergeOptions & { keep?: readonly string[] },
): THREE.Group {
  root.updateMatrixWorld(true)
  const inv = root.matrixWorld.clone().invert()
  const pieces: Piece[] = []
  const kept: THREE.Object3D[] = []
  const walk = (o: THREE.Object3D): void => {
    if (!o.visible) return
    if (o !== root && options.keep?.includes(o.name)) {
      kept.push(o)
      return
    }
    if (isPlainMesh(o)) pieces.push(...meshPieces(o, inv.clone().multiply(o.matrixWorld)))
    for (const c of o.children) walk(c)
  }
  walk(root)
  const out = mergePieces(pieces, { name: root.name, ...options })
  for (const k of kept) {
    inv.clone().multiply(k.matrixWorld).decompose(k.position, k.quaternion, k.scale)
    k.removeFromParent()
    out.add(k)
  }
  return out
}

// -- instancing ---------------------------------------------------------------------------------

/** A thing to stand many times: a model, where, which way (degrees about +y) and how big. */
export interface Placed {
  model: string
  x: number
  y?: number
  z: number
  yaw: number
  scale: number
}

/**
 * Stand a list of placements as instanced meshes, one per model part (in bands, when asked), for
 * pieces laid many times that must stay their own objects (a wall that sinks as a whole, say).
 * `parts(model)` gives a model's parts.
 */
export function instance(
  parts: (model: string) => readonly Part[],
  list: readonly Placed[],
  band?: { size: number; axes?: 'x' | 'xz' },
): THREE.Group {
  const group = new THREE.Group()
  const buckets = new Map<string, Placed[]>()
  for (const d of list) {
    const key = `${band ? bandOf(d.x, d.z, band.size, band.axes) : ''}|${d.model}`
    const b = buckets.get(key)
    if (b) b.push(d)
    else buckets.set(key, [d])
  }
  for (const items of buckets.values()) {
    const first = items[0]
    if (!first) continue
    for (const part of parts(first.model)) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, items.length)
      items.forEach((d, i) => {
        mesh.setMatrixAt(i, placement(d.x, d.y ?? 0, d.z, d.yaw, d.scale).multiply(part.local))
      })
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
      group.add(mesh)
    }
  }
  return group
}

// -- still things -------------------------------------------------------------------------------

/**
 * Every child of `group` but those in `moving`, with all beneath it, works its matrices out once
 * now and never again: three.js skips a subtree whose root does not update itself. For things
 * placed once and never moved.
 */
export function freezeStill(group: THREE.Object3D, moving: ReadonlySet<THREE.Object3D>): void {
  for (const child of group.children) {
    if (moving.has(child)) continue
    child.updateMatrixWorld(true)
    child.traverse((o) => {
      o.matrixAutoUpdate = false
      o.matrixWorldAutoUpdate = false
    })
  }
}
