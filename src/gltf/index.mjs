// @ts-check
/**
 * `@ummgames/dev/gltf`: glTF-Transform with meshopt, the shrink pass behind `umm-dev gltf
 * optimize`, and a decoder for KHR_meshopt_compression GLBs. The glTF packages are optional
 * peers, imported only when a function here runs. See docs/gltf.md.
 */
import fs from 'node:fs'
import { loadGltfDeps } from './deps.mjs'
import { decodeMeshoptGlb, parseGlb } from './glb.mjs'
import { packGeometry } from './pack.mjs'

export { GLTF_PACKAGES } from './deps.mjs'
export { decodeMeshoptGlb, MESHOPT_EXTENSIONS } from './glb.mjs'

/** @type {readonly string[]} */
export const OPTIMIZE_LEVELS = ['medium', 'high']

/**
 * A NodeIO that reads and writes every extension glTF-Transform knows, with the meshopt encoder
 * and decoder registered and ready.
 * @returns {Promise<import('@gltf-transform/core').NodeIO>}
 */
export async function createGltfIO() {
  return ioFrom(await loadGltfDeps())
}

/** @param {import('./deps.mjs').GltfDeps} deps */
function ioFrom({ core, extensions, meshopt }) {
  return new core.NodeIO().registerExtensions(extensions.ALL_EXTENSIONS).registerDependencies({
    'meshopt.encoder': meshopt.MeshoptEncoder,
    'meshopt.decoder': meshopt.MeshoptDecoder,
  })
}

/**
 * Merge what is the same thing twice. A game may tell materials by their names (a glowing part, a kind
 * it swaps for its own), so two that differ only in name stay two. Textures come before the materials
 * that hold them, and materials before the meshes that wear them.
 * @param {import('./deps.mjs').GltfDeps} deps
 */
function merge({ core, functions: { dedup } }) {
  const { ACCESSOR, MATERIAL, MESH, SKIN, TEXTURE } = core.PropertyType
  return [
    dedup({ propertyTypes: [ACCESSOR, TEXTURE] }),
    dedup({ propertyTypes: [MATERIAL], keepUniqueNames: true }),
    dedup({ propertyTypes: [MESH, SKIN] }),
  ]
}

/**
 * Shrink a GLB in place: dedup, weld, prune, then meshopt compression with quantization. Never
 * joins or flattens meshes, so every node keeps its name and its extras, empty nodes included, and
 * never merges materials that differ in name.
 * Positions that are whole numbers already stay as they are, and so do their nodes. Reads a
 * KHR_meshopt_compression input by decoding it first; writes EXT_meshopt_compression. Writes
 * only when the result is smaller.
 * @param {string} file a .glb path
 * @param {{ level?: 'medium' | 'high', keepExtras?: boolean, keepEmpties?: boolean,
 *   keepOrigins?: boolean, keepAttributes?: boolean, dryRun?: boolean }} [opts]
 * @returns {Promise<{ before: number, after: number, written: boolean, originsMoved: number,
 *   attributesDropped: number }>}
 */
export async function optimizeGlb(file, opts = {}) {
  const {
    level = 'medium',
    keepExtras = true,
    keepEmpties = true,
    keepOrigins = false,
    keepAttributes = false,
    dryRun = false,
  } = opts
  if (!OPTIMIZE_LEVELS.includes(level))
    throw new Error(`level must be ${OPTIMIZE_LEVELS.join(' or ')}, not ${JSON.stringify(level)}`)
  const deps = await loadGltfDeps()
  const input = fs.readFileSync(file)
  const { json } = parseGlb(input)
  const khr = (json.extensionsUsed ?? []).includes('KHR_meshopt_compression')
  const plain = khr ? await decodeMeshoptGlb(input) : input
  const io = ioFrom(deps)
  const { prune, weld } = deps.functions
  const doc = await io.readBinary(new Uint8Array(plain))
  // Each transform logs what it removed at info level; a size line per file is enough.
  doc.setLogger(new deps.core.Logger(deps.core.Logger.Verbosity.WARN))
  await doc.transform(...merge(deps), weld())
  const parts = doc
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())
    .map((part) => ({ part, had: part.listSemantics().length }))
  await doc.transform(prune({ keepExtras, keepAttributes, keepLeaves: keepEmpties }))
  const attributesDropped = parts.filter(
    ({ part, had }) => !part.isDisposed() && part.listSemantics().length < had,
  ).length
  const originsMoved = await packGeometry(doc, deps, { level, keepOrigins })
  const out = await io.writeBinary(doc)
  const written = !dryRun && out.length < input.length
  if (written) fs.writeFileSync(file, out)
  return { before: input.length, after: out.length, written, originsMoved, attributesDropped }
}
