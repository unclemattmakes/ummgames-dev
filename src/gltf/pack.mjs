// @ts-check
/**
 * The compression step of `optimizeGlb`: glTF-Transform's `meshopt()`, taken apart into its steps so
 * that two things it does to a model can be stopped.
 *
 * 1. `quantize()` cannot take positions that are whole numbers already (KHR_mesh_quantization). It
 *    writes each one, scaled to between -1 and 1, back into the same array of whole numbers: shorts all
 *    round to -1, 0 or 1 and the shape folds up. Bytes it leaves as they are, but it rescales their
 *    node. `hold` keeps those meshes out of its reach.
 * 2. It puts the scale and offset that undo its work on the mesh's node, so the node's own origin ends
 *    up in the middle of the mesh. `hang` gives it a node of its own to write them on.
 */

/**
 * @typedef {import('@gltf-transform/core').Document} Document
 * @typedef {import('@gltf-transform/core').Accessor} Accessor
 * @typedef {import('@gltf-transform/core').Material} Material
 * @typedef {import('@gltf-transform/core').Mesh} Mesh
 * @typedef {import('@gltf-transform/core').Node} Node
 * @typedef {import('@gltf-transform/core').Primitive} Primitive
 * @typedef {import('@gltf-transform/core').PrimitiveTarget} PrimitiveTarget
 */

const INSTANCING = 'EXT_mesh_gpu_instancing'

/** @param {Mesh} mesh every primitive and morph target in it that has positions */
function shapes(mesh) {
  /** @type {{ shape: Primitive | PrimitiveTarget, position: Accessor }[]} */
  const out = []
  for (const prim of mesh.listPrimitives())
    for (const shape of [prim, ...prim.listTargets()]) {
      const position = shape.getAttribute('POSITION')
      if (position) out.push({ shape, position })
    }
  return out
}

/** @param {Accessor} a */
const isWhole = (a) => !(a.getArray() instanceof Float32Array)

/** @param {Accessor} position an accessor of whole numbers, changed to the floats they stand for */
function asFloats(position) {
  const floats = new Float32Array(position.getCount() * 3)
  /** @type {number[]} */
  const at = []
  for (let i = 0; i < position.getCount(); i++) floats.set(position.getElement(i, at), i * 3)
  return position.setArray(floats).setNormalized(false)
}

/**
 * Take every mesh whose positions are all whole numbers off its nodes, and return what puts it back as
 * it was. Between the two, `quantize()` may do what it likes to its positions: it finds no node to
 * move, and the positions it makes are thrown away. A mesh with some of each has its whole numbers
 * turned into floats instead, since a mesh has one scale and offset for all its parts.
 * @param {Document} doc
 * @param {import('./deps.mjs').GltfDeps} deps
 * @returns {() => void}
 */
function hold(doc, { core }) {
  /** @type {(() => void)[]} */
  const undo = []
  for (const mesh of doc.getRoot().listMeshes()) {
    const parts = shapes(mesh)
    const whole = parts.filter(({ position }) => isWhole(position))
    if (!whole.length) continue
    if (whole.length < parts.length) {
      for (const { shape, position } of whole) {
        // A copy: another mesh may share these positions and be held.
        shape.setAttribute('POSITION', asFloats(position.clone()))
      }
      continue
    }
    const nodes = mesh.listParents().filter((p) => p instanceof core.Node)
    const materials = mesh.listPrimitives().map((prim) => ({ prim, material: prim.getMaterial() }))
    for (const node of nodes) node.setMesh(null)
    undo.push(() => {
      for (const { shape, position } of parts) shape.setAttribute('POSITION', position)
      // A glass's thickness is in the mesh's own units, so quantize() rescaled that too.
      for (const { prim, material } of materials) prim.setMaterial(material)
      for (const node of nodes) node.setMesh(mesh)
    })
  }
  return () => {
    for (const put of undo) put()
  }
}

/**
 * Hang each mesh on a new unnamed child of its node, which `quantize()` then moves in the node's place.
 * It does the same by itself for a node that has children or is animated. A skinned or instanced mesh
 * stays: `quantize()` writes to its skin, or its instances, and leaves the node alone.
 * @param {Document} doc
 */
function hang(doc) {
  const root = doc.getRoot()
  for (const node of root.listNodes()) {
    const mesh = node.getMesh()
    if (!mesh || node.getSkin() || node.getExtension(INSTANCING)) continue
    const holder = doc.createNode().setMesh(mesh).setWeights(node.getWeights())
    node.setMesh(null).setWeights([]).addChild(holder)
    for (const animation of root.listAnimations())
      for (const channel of animation.listChannels())
        if (channel.getTargetNode() === node && channel.getTargetPath() === 'weights')
          channel.setTargetNode(holder)
  }
}

/**
 * Compress a document's geometry: reorder, quantize what is not quantized yet, and mark it for
 * EXT_meshopt_compression, which encodes as the file is written.
 * @param {Document} doc
 * @param {import('./deps.mjs').GltfDeps} deps
 * @param {{ level: 'medium' | 'high', keepOrigins: boolean }} opts
 * @returns {Promise<number>} how many nodes no longer have the origin they came with
 */
export async function packGeometry(doc, deps, { level, keepOrigins }) {
  const { core, extensions, functions } = deps
  const root = doc.getRoot()
  if (!root.listAccessors().length) return 0
  const { MeshoptEncoder } = deps.meshopt
  const high = level === 'high'
  const { EXTMeshoptCompression } = extensions

  // Before `hold`: this renumbers the vertices, so what is held has to be what it leaves.
  await doc.transform(functions.reorder({ encoder: MeshoptEncoder, target: 'size' }))
  const release = hold(doc, deps)
  const origins = root.listNodes().map((node) => ({ node, at: node.getTranslation() }))
  if (keepOrigins) hang(doc)
  const isUsed = (/** @type {Material} */ m) =>
    m.listParents().some((p) => !(p instanceof core.Root))
  const used = root.listMaterials().filter(isUsed)
  // The patterns and bits are those of glTF-Transform's meshopt(). At `high` the encoder filters
  // normals and tangents itself, so they are left for it; those of morph targets it does not.
  await doc.transform(
    functions.quantize({
      pattern: high ? /^(POSITION|TEXCOORD|JOINTS|WEIGHTS|COLOR)(_\d+)?$/ : /.*/,
      patternTargets: high
        ? /^(POSITION|TEXCOORD|JOINTS|WEIGHTS|COLOR|NORMAL|TANGENT)(_\d+)?$/
        : /.*/,
      quantizeNormal: high ? 8 : 10,
      cleanup: false,
    }),
  )
  release()
  // The clean-up quantize() would have done, after `release` so that it cannot take what was held.
  // Of the materials, only those it put a copy in place of: one nothing used before is here because
  // its extras kept it.
  for (const material of used) if (!isUsed(material)) material.dispose()
  const { ACCESSOR, MATERIAL, SKIN } = core.PropertyType
  await doc.transform(
    functions.prune({
      propertyTypes: [ACCESSOR, SKIN],
      keepAttributes: true,
    }),
    functions.dedup({ propertyTypes: [ACCESSOR, MATERIAL, SKIN], keepUniqueNames: true }),
  )
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({
      method: high
        ? EXTMeshoptCompression.EncoderMethod.FILTER
        : EXTMeshoptCompression.EncoderMethod.QUANTIZE,
    })
  return origins.filter(({ node, at }) => {
    const now = node.getTranslation()
    return at.some((v, i) => Math.abs(v - /** @type {number} */ (now[i])) > 1e-6)
  }).length
}
