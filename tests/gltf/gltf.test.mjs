/**
 * `@ummgames/dev/gltf` against GLBs built here in code: two identical meshes, data nothing uses,
 * and nodes whose extras a game reads.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, KHRMaterialsVolume, KHRMeshQuantization } from '@gltf-transform/extensions'
import { meshopt } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import { afterAll, describe, expect, it } from 'vitest'
import { importPackages, loadGltfDeps } from '../../src/gltf/deps.mjs'
import { parseGlb } from '../../src/gltf/glb.mjs'
import { createGltfIO, decodeMeshoptGlb, optimizeGlb } from '../../src/gltf/index.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BIN = path.join(ROOT, 'bin/umm-dev.mjs')
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-gltf-'))
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }))

/** A flat grid of unindexed triangles: every inner vertex repeats, so weld has work to do. */
function gridPositions(n = 12) {
  const out = []
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const quad = [
        [i, j],
        [i + 1, j],
        [i + 1, j + 1],
        [i, j],
        [i + 1, j + 1],
        [i, j + 1],
      ]
      for (const [x, z] of quad)
        out.push(/** @type {number} */ (x) / n, 0, /** @type {number} */ (z) / n)
    }
  return new Float32Array(out)
}

/** Two identical crates, an unused mesh and accessor, and an empty spawn marker. */
function makeDocument() {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const material = doc.createMaterial('paint').setBaseColorFactor([1, 0.5, 0.2, 1])
  const mesh = (/** @type {string} */ name) => {
    const position = doc
      .createAccessor()
      .setType('VEC3')
      .setArray(gridPositions())
      .setBuffer(buffer)
    const prim = doc.createPrimitive().setAttribute('POSITION', position).setMaterial(material)
    return doc.createMesh(name).addPrimitive(prim)
  }
  const scene = doc.createScene('level')
  scene.addChild(
    doc.createNode('crate-a').setMesh(mesh('crate')).setExtras({ tag: 'collider', id: 1 }),
  )
  scene.addChild(
    doc
      .createNode('crate-b')
      .setMesh(mesh('crate'))
      .setTranslation([2, 0, 0])
      .setExtras({ tag: 'collider', id: 2 }),
  )
  scene.addChild(doc.createNode('spawn').setExtras({ entity: 'spawn' }))
  mesh('unused') // in no scene
  doc.createAccessor('stray').setType('SCALAR').setArray(new Float32Array(500)).setBuffer(buffer)
  return doc
}

/** Corners of a box standing on the origin: 1.5 wide, 2 high, 1 deep, in 1024ths of a metre. */
const BOX = [
  [-768, 0, -512],
  [768, 0, -512],
  [768, 2048, -512],
  [-768, 2048, -512],
  [-768, 0, 512],
  [768, 0, 512],
  [768, 2048, 512],
  [-768, 2048, 512],
]
const BOX_FACES = [
  0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6,
  1, 6, 5,
]

/**
 * A box on a node at (3, 0, 0), its positions stored as `array` holds them, with `scale` on the node to
 * bring them back to metres.
 * @param {Int8Array | Int16Array | Float32Array} array
 * @param {number} scale
 * @param {boolean} [normalized]
 */
function boxDocument(array, scale, normalized = false) {
  const doc = new Document()
  const buffer = doc.createBuffer()
  if (!(array instanceof Float32Array)) doc.createExtension(KHRMeshQuantization).setRequired(true)
  const position = doc
    .createAccessor()
    .setType('VEC3')
    .setArray(array)
    .setNormalized(normalized)
    .setBuffer(buffer)
  const indices = doc
    .createAccessor()
    .setType('SCALAR')
    .setArray(new Uint16Array(BOX_FACES))
    .setBuffer(buffer)
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', position)
    .setIndices(indices)
    .setMaterial(doc.createMaterial('paint'))
  const node = doc
    .createNode('box')
    .setMesh(doc.createMesh('box').addPrimitive(prim))
    .setTranslation([3, 0, 0])
    .setScale([scale, scale, scale])
  doc.createScene('models').addChild(node)
  // Data nothing uses, so the result is smaller and gets written.
  doc.createAccessor('stray').setType('SCALAR').setArray(new Float32Array(900)).setBuffer(buffer)
  return doc
}

/**
 * Every corner the scene draws, in the world, to `digits` decimals and sorted: the shape a player sees,
 * whatever the order of the vertices or the numbers they are stored as.
 * @param {import('@gltf-transform/core').Document} doc
 * @param {number} [digits]
 */
function drawn(doc, digits = 3) {
  /** @type {Set<string>} */
  const out = new Set()
  for (const node of doc.getRoot().listNodes()) {
    const m = node.getWorldMatrix()
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const position = /** @type {import('@gltf-transform/core').Accessor} */ (
        prim.getAttribute('POSITION')
      )
      /** @type {number[]} */
      const p = []
      for (let i = 0; i < position.getCount(); i++) {
        const [x = 0, y = 0, z = 0] = position.getElement(i, p)
        const at = [0, 1, 2].map(
          (k) =>
            /** @type {number} */ (m[k]) * x +
            /** @type {number} */ (m[4 + k]) * y +
            /** @type {number} */ (m[8 + k]) * z +
            /** @type {number} */ (m[12 + k]),
        )
        out.add(at.map((v) => (v + 0).toFixed(digits).replace(/^-(0\.?0*)$/, '$1')).join(' '))
      }
    }
  }
  return [...out].sort()
}

/** A car whose wheels, lamp and exhaust are placed by empty nodes, the way a game reads them. */
function carDocument() {
  const doc = boxDocument(new Float32Array(BOX.flat().map((v) => v / 1024)), 1)
  const box = /** @type {import('@gltf-transform/core').Node} */ (doc.getRoot().listNodes()[0])
  const scene = /** @type {import('@gltf-transform/core').Scene} */ (doc.getRoot().listScenes()[0])
  box.setName('car')
  scene.addChild(doc.createNode('wheel_fl').setTranslation([-0.5, 0.25, 0.75]))
  box.addChild(doc.createNode('lamp').setTranslation([0, 0.5, 1]).setRotation([0, 1, 0, 0]))
  const mesh = box.getMesh()
  scene.addChild(doc.createNode('spare').setMesh(mesh).setTranslation([0, 0, 5]))
  return doc
}

/** @param {import('@gltf-transform/core').Document} doc */
const placed = (doc) =>
  Object.fromEntries(
    doc
      .getRoot()
      .listNodes()
      .filter((n) => n.getName())
      .map((n) => [n.getName(), [n.getTranslation(), n.getRotation(), n.getScale()]]),
  )

/**
 * Four panels of the same shape, each on a node of its own, whose materials are called `names`: the same
 * paint and extras, whatever the name. Every panel has UVs, and no material has a texture.
 * @param {string[]} names
 */
function panelsDocument(names) {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const scene = doc.createScene('panels')
  const uvs = gridPositions().filter((_, i) => i % 3 !== 1)
  for (const [i, name] of names.entries()) {
    const prim = doc
      .createPrimitive()
      .setAttribute(
        'POSITION',
        doc.createAccessor().setType('VEC3').setArray(gridPositions()).setBuffer(buffer),
      )
      .setAttribute(
        'TEXCOORD_0',
        doc.createAccessor().setType('VEC2').setArray(uvs).setBuffer(buffer),
      )
      .setMaterial(doc.createMaterial(name).setBaseColorFactor([1, 1, 1, 1]))
    scene.addChild(doc.createNode(`panel-${i}`).setMesh(doc.createMesh(`m${i}`).addPrimitive(prim)))
  }
  return doc
}

/** @param {{ getName(): string }[]} list */
const namesOf = (list) => list.map((p) => p.getName()).sort()

/** @param {string} name @param {Uint8Array} bytes */
function writeTmp(name, bytes) {
  const file = path.join(TMP, name)
  fs.writeFileSync(file, bytes)
  return file
}

/** The GLB with every EXT_meshopt_compression in its JSON chunk renamed to KHR_ (same length). */
function asKhr(/** @type {Uint8Array} */ glb) {
  const out = Buffer.from(glb)
  const len = out.readUInt32LE(12)
  const json = out.subarray(20, 20 + len).toString('utf8')
  Buffer.from(json.replaceAll('EXT_meshopt_compression', 'KHR_meshopt_compression'), 'utf8').copy(
    out,
    20,
  )
  return out
}

/** @param {import('@gltf-transform/core').Document} doc */
const accessors = (doc) =>
  doc
    .getRoot()
    .listAccessors()
    .map((a) => ({
      type: a.getType(),
      componentType: a.getComponentType(),
      normalized: a.getNormalized(),
      array: Array.from(/** @type {ArrayLike<number>} */ (a.getArray())),
    }))

describe('optimizeGlb', () => {
  it('shrinks the file, merges the identical meshes and keeps every node with its extras', async () => {
    const io = await createGltfIO()
    const bytes = await io.writeBinary(makeDocument())
    const file = writeTmp('level.glb', bytes)
    const { before, after, written } = await optimizeGlb(file)
    expect(before).toBe(bytes.length)
    expect(written).toBe(true)
    expect(after).toBe(fs.statSync(file).size)
    expect(after).toBeLessThan(before / 2)

    const doc = await io.read(file)
    const root = doc.getRoot()
    expect(root.listMeshes()).toHaveLength(1)
    const nodes = Object.fromEntries(root.listNodes().map((n) => [n.getName(), n.getExtras()]))
    expect(nodes).toEqual({
      'crate-a': { tag: 'collider', id: 1 },
      'crate-b': { tag: 'collider', id: 2 },
      spawn: { entity: 'spawn' },
    })
    expect(root.listAccessors().some((a) => a.getName() === 'stray')).toBe(false)
    expect(root.listExtensionsUsed().map((e) => e.extensionName)).toContain(
      'EXT_meshopt_compression',
    )
  })

  it.each([
    [{}, ['anchor', 'spawn']],
    [{ keepExtras: false }, ['anchor', 'spawn']],
    [{ keepEmpties: false }, ['spawn']],
    [{ keepEmpties: false, keepExtras: false }, []],
  ])('with %o, the empty nodes left are %o', async (opts, empties) => {
    const io = await createGltfIO()
    const doc = makeDocument()
    doc
      .getRoot()
      .listScenes()[0]
      ?.addChild(doc.createNode('anchor').setTranslation([0, 1, 0]))
    const file = writeTmp('empties.glb', await io.writeBinary(doc))
    await optimizeGlb(file, { ...opts, level: 'high' })
    const names = (await io.read(file))
      .getRoot()
      .listNodes()
      .map((n) => n.getName())
    expect(names.sort()).toEqual([...empties, 'crate-a', 'crate-b'].sort())
  })

  it('writes nothing on a dry run', async () => {
    const io = await createGltfIO()
    const bytes = await io.writeBinary(makeDocument())
    const file = writeTmp('dry.glb', bytes)
    const { before, after, written } = await optimizeGlb(file, { dryRun: true })
    expect([before, written]).toEqual([bytes.length, false])
    expect(after).toBeLessThan(before)
    expect(fs.readFileSync(file).equals(Buffer.from(bytes))).toBe(true)
  })

  it('leaves a file alone when the result is no smaller, as on a second run', async () => {
    const io = await createGltfIO()
    const file = writeTmp('twice.glb', await io.writeBinary(makeDocument()))
    await optimizeGlb(file)
    const once = fs.readFileSync(file)
    const second = await optimizeGlb(file)
    expect(second.written).toBe(false)
    expect(second.after).toBeGreaterThanOrEqual(second.before)
    expect(fs.readFileSync(file).equals(once)).toBe(true)
  })

  it('reads a KHR_meshopt_compression input', async () => {
    const io = await createGltfIO()
    const doc = makeDocument()
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
    const file = writeTmp('khr.glb', asKhr(await io.writeBinary(doc)))
    expect(parseGlb(fs.readFileSync(file)).json.extensionsUsed).toContain('KHR_meshopt_compression')
    const { after, written } = await optimizeGlb(file)
    expect(written).toBe(true)
    expect(after).toBe(fs.statSync(file).size)
    expect(parseGlb(fs.readFileSync(file)).json.extensionsUsed).toContain('EXT_meshopt_compression')
    const names = (await io.read(file))
      .getRoot()
      .listNodes()
      .map((n) => n.getName())
    expect(names.sort()).toEqual(['crate-a', 'crate-b', 'spawn'])
  })

  describe.each(/** @type {const} */ (['medium', 'high']))('at level %s', (level) => {
    // In 64ths of a metre, and half the size: 2 m would be 128, one more than a byte holds.
    const bytes = BOX.flat().map((v) => v / 32)
    it.each([
      ['whole shorts', new Int16Array(BOX.flat()), 1 / 1024, false],
      ['whole bytes', new Int8Array(bytes), 1 / 64, false],
      ['normalized shorts', new Int16Array(BOX.flat()), 32767 / 1024, true],
      ['floats', new Float32Array(BOX.flat().map((v) => v / 1024)), 1, false],
    ])('keeps the shape of a mesh stored as %s', async (name, array, scale, normalized) => {
      const io = await createGltfIO()
      const doc = boxDocument(array, scale, normalized)
      const before = drawn(doc)
      expect(before).toHaveLength(8)
      const file = writeTmp(`${level}-${name}.glb`, await io.writeBinary(doc))
      expect((await optimizeGlb(file, { level })).written).toBe(true)
      expect(drawn(await io.read(file))).toEqual(before)
    })
  })

  it('keeps an empty node that has a name, where it was, with no extras to save it', async () => {
    const io = await createGltfIO()
    const doc = carDocument()
    const before = placed(doc)
    const file = writeTmp('car.glb', await io.writeBinary(doc))
    expect((await optimizeGlb(file)).written).toBe(true)
    const after = placed(await io.read(file))
    expect(Object.keys(after).sort()).toEqual(['car', 'lamp', 'spare', 'wheel_fl'])
    for (const name of ['wheel_fl', 'lamp']) expect(after[name], name).toEqual(before[name])
  })

  it('leaves every node where it was with keepOrigins', async () => {
    const io = await createGltfIO()
    const doc = carDocument()
    const [before, shape] = [placed(doc), drawn(doc)]
    const file = writeTmp('origins.glb', await io.writeBinary(doc))
    expect((await optimizeGlb(file, { keepOrigins: true })).written).toBe(true)
    const result = await io.read(file)
    expect(placed(result)).toEqual(before)
    expect(drawn(result)).toEqual(shape)
  })

  it('counts the nodes whose origin moved: none with keepOrigins', async () => {
    const io = await createGltfIO()
    const file = writeTmp('moved.glb', await io.writeBinary(carDocument()))
    // The car has a child, so its mesh gets a node of its own either way. The spare has none.
    expect((await optimizeGlb(file, { dryRun: true })).originsMoved).toBe(1)
    expect((await optimizeGlb(file, { dryRun: true, keepOrigins: true })).originsMoved).toBe(0)
  })

  it('stores whole numbers as they were, on a node it does not touch, beside floats it packs', async () => {
    const io = await createGltfIO()
    const doc = boxDocument(new Int16Array(BOX.flat()), 1 / 1024)
    const scene = /** @type {import('@gltf-transform/core').Scene} */ (
      doc.getRoot().listScenes()[0]
    )
    const glass = doc.createExtension(KHRMaterialsVolume).createVolume().setThicknessFactor(512)
    doc.getRoot().listMaterials()[0]?.setExtension('KHR_materials_volume', glass)
    const position = doc
      .createAccessor()
      .setType('VEC3')
      .setArray(gridPositions())
      .setBuffer(doc.getRoot().listBuffers()[0] ?? null)
    const floor = doc
      .createMesh('floor')
      .addPrimitive(doc.createPrimitive().setAttribute('POSITION', position))
    scene.addChild(doc.createNode('floor').setMesh(floor))
    const [before, shape] = [placed(doc), drawn(doc)]
    const file = writeTmp('beside.glb', await io.writeBinary(doc))
    expect((await optimizeGlb(file)).originsMoved).toBe(1)

    const result = await io.read(file)
    expect(drawn(result)).toEqual(shape)
    expect(placed(result).box).toEqual(before.box)
    expect(placed(result).floor).not.toEqual(before.floor)
    const box = result
      .getRoot()
      .listMeshes()
      .find((m) => m.getName() === 'box')
    const prim = box?.listPrimitives()[0]
    expect(prim?.getAttribute('POSITION')?.getMax([])).toEqual([768, 2048, 512])
    const volume = /** @type {import('@gltf-transform/extensions').Volume | null | undefined} */ (
      prim?.getMaterial()?.getExtension('KHR_materials_volume')
    )
    expect(volume?.getThicknessFactor()).toBe(512)
  })

  it('keeps the shape of a mesh with whole numbers in one part and floats in another', async () => {
    const io = await createGltfIO()
    const doc = boxDocument(new Int16Array(BOX.flat()), 1 / 1024)
    const mesh = /** @type {import('@gltf-transform/core').Mesh} */ (doc.getRoot().listMeshes()[0])
    const position = doc
      .createAccessor()
      .setType('VEC3')
      .setArray(gridPositions().map((v) => v * 1024))
      .setBuffer(doc.getRoot().listBuffers()[0] ?? null)
    mesh.addPrimitive(doc.createPrimitive().setAttribute('POSITION', position))
    const shape = drawn(doc)
    const file = writeTmp('mixed.glb', await io.writeBinary(doc))
    expect((await optimizeGlb(file)).written).toBe(true)
    expect(drawn(await io.read(file))).toEqual(shape)
  })

  it('moves a morph animation with the mesh when keepOrigins gives it a node of its own', async () => {
    const io = await createGltfIO()
    const doc = carDocument()
    const root = doc.getRoot()
    const [buffer = null] = root.listBuffers()
    const spare = root.listNodes().find((n) => n.getName() === 'spare') ?? null
    const prim = /** @type {import('@gltf-transform/core').Primitive} */ (
      spare?.getMesh()?.listPrimitives()[0]
    )
    const offsets = new Float32Array(BOX.length * 3).fill(0.25)
    prim.addTarget(
      doc
        .createPrimitiveTarget()
        .setAttribute(
          'POSITION',
          doc.createAccessor().setType('VEC3').setArray(offsets).setBuffer(buffer),
        ),
    )
    spare?.setWeights([0.5])
    const numbers = (/** @type {number[]} */ v) =>
      doc.createAccessor().setType('SCALAR').setArray(new Float32Array(v)).setBuffer(buffer)
    const sampler = doc
      .createAnimationSampler()
      .setInput(numbers([0, 1]))
      .setOutput(numbers([0, 1]))
    const channel = doc
      .createAnimationChannel()
      .setTargetNode(spare)
      .setTargetPath('weights')
      .setSampler(sampler)
    doc.createAnimation('squash').addSampler(sampler).addChannel(channel)
    const file = writeTmp('morph.glb', await io.writeBinary(doc))
    await optimizeGlb(file, { keepOrigins: true })

    const result = (await io.read(file)).getRoot()
    const target = result.listAnimations()[0]?.listChannels()[0]?.getTargetNode()
    expect(target?.getMesh()).toBeTruthy()
    expect(target?.getWeights()).toEqual([0.5])
    expect(target?.getParentNode()?.getName()).toBe('spare')
  })

  it('keeps materials apart that differ only in name, and still merges the rest', async () => {
    const io = await createGltfIO()
    const doc = panelsDocument(['glow', 'paint', 'paint', 'glow'])
    const file = writeTmp('names.glb', await io.writeBinary(doc))
    await optimizeGlb(file)
    const root = (await io.read(file)).getRoot()
    expect(namesOf(root.listMaterials())).toEqual(['glow', 'paint'])
    // The meshes' own names do not keep them: one shape a material is left.
    expect(root.listMeshes()).toHaveLength(2)
    const worn = root
      .listNodes()
      .map((n) => [n.getName(), n.getMesh()?.listPrimitives()[0]?.getMaterial()?.getName()])
    expect(Object.fromEntries(worn)).toEqual({
      'panel-0': 'glow',
      'panel-1': 'paint',
      'panel-2': 'paint',
      'panel-3': 'glow',
    })
  })

  it.each(/** @type {const} */ (['medium', 'high']))(
    'drops UVs no texture uses and says so, or keeps them with keepAttributes, at level %s',
    async (level) => {
      const io = await createGltfIO()
      const bytes = await io.writeBinary(panelsDocument(['a', 'b', 'b']))
      const semantics = async (/** @type {string} */ file) =>
        (await io.read(file))
          .getRoot()
          .listMeshes()
          .map((m) => m.listPrimitives()[0]?.listSemantics().sort())

      const file = writeTmp('uvs.glb', bytes)
      // Two parts, not three: the panels that wear b are one mesh by then.
      expect((await optimizeGlb(file, { level })).attributesDropped).toBe(2)
      expect(await semantics(file)).toEqual([['POSITION'], ['POSITION']])

      fs.writeFileSync(file, bytes)
      const kept = await optimizeGlb(file, { level, keepAttributes: true })
      expect([kept.written, kept.attributesDropped]).toEqual([true, 0])
      expect(await semantics(file)).toEqual([
        ['POSITION', 'TEXCOORD_0'],
        ['POSITION', 'TEXCOORD_0'],
      ])
      // On this flat panel u is x and v is z, wherever the packing put the corners.
      const root = (await io.read(file)).getRoot()
      const prim = root.listMeshes()[0]?.listPrimitives()[0]
      const uv = /** @type {import('@gltf-transform/core').Accessor} */ (
        prim?.getAttribute('TEXCOORD_0')
      )
      const at = /** @type {import('@gltf-transform/core').Accessor} */ (
        prim?.getAttribute('POSITION')
      )
      expect(uv.getCount()).toBe(at.getCount())
      const m = /** @type {import('@gltf-transform/core').Node} */ (root.listNodes()[0])
      const [scale, move] = [m.getScale(), m.getTranslation()]
      /** @type {number[]} */
      const el = []
      for (let i = 0; i < uv.getCount(); i++) {
        const [u = 0, v = 0] = uv.getElement(i, el)
        const [x = 0, , z = 0] = at.getElement(i, el)
        expect(u).toBeCloseTo(x * scale[0] + move[0], 3)
        expect(v).toBeCloseTo(z * scale[2] + move[2], 3)
      }
    },
  )

  it('keeps a material nothing uses when it carries extras, and only then', async () => {
    const io = await createGltfIO()
    const doc = panelsDocument(['paint'])
    const root = doc.getRoot()
    doc.createMaterial('spare').setExtras({ swap: 'night' }).setRoughnessFactor(0.2)
    doc.createMaterial('left over').setRoughnessFactor(0.4)
    // A glass's thickness is rescaled on a copy of its material. The one it was copied from has to go,
    // though it carries extras too.
    const glass = doc.createExtension(KHRMaterialsVolume).createVolume().setThicknessFactor(2)
    root
      .listMaterials()[0]
      ?.setExtras({ kind: 'glass' })
      .setExtension('KHR_materials_volume', glass)
    const bytes = await io.writeBinary(doc)
    const file = writeTmp('spare.glb', bytes)
    await optimizeGlb(file)
    expect(namesOf((await io.read(file)).getRoot().listMaterials())).toEqual(['paint', 'spare'])
    fs.writeFileSync(file, bytes)
    await optimizeGlb(file, { keepExtras: false })
    expect(namesOf((await io.read(file)).getRoot().listMaterials())).toEqual(['paint'])
  })

  it('rejects a file that is not a GLB, and a level it does not know', async () => {
    const file = writeTmp('text.glb', Buffer.from('not a glb at all'))
    await expect(optimizeGlb(file)).rejects.toThrow(/not a GLB/)
    // @ts-expect-error a level that does not exist
    await expect(optimizeGlb(file, { level: 'low' })).rejects.toThrow(/medium or high/)
  })
})

describe('decodeMeshoptGlb', () => {
  /** A meshopt-compressed GLB, and the accessors glTF-Transform's own decoder reads from it. */
  async function compressed() {
    const io = await createGltfIO()
    const doc = makeDocument()
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high' }))
    const ext = await io.writeBinary(doc)
    return { ext, expected: accessors(await io.readBinary(ext)) }
  }
  const plainIO = () => new NodeIO().registerExtensions(ALL_EXTENSIONS)

  it('turns EXT_ and KHR_meshopt GLBs into plain ones with the same accessor data', async () => {
    const { ext, expected } = await compressed()
    expect(expected.length).toBeGreaterThan(0)
    // Without a decoder, the compressed file does not read: the check below can fail.
    await expect(plainIO().readBinary(ext)).rejects.toThrow()

    for (const input of [ext, asKhr(ext)]) {
      const plain = await decodeMeshoptGlb(input)
      const { json } = parseGlb(plain)
      expect(json.extensionsUsed ?? []).not.toContain('EXT_meshopt_compression')
      expect(json.extensionsUsed ?? []).not.toContain('KHR_meshopt_compression')
      expect(json.extensionsRequired ?? []).not.toContain('EXT_meshopt_compression')
      expect(json.buffers).toHaveLength(1)
      expect(accessors(await plainIO().readBinary(new Uint8Array(plain)))).toEqual(expected)
    }
  })

  it('returns a GLB without meshopt unchanged', async () => {
    const bytes = await plainIO().writeBinary(makeDocument())
    expect(Buffer.from(await decodeMeshoptGlb(bytes)).equals(Buffer.from(bytes))).toBe(true)
  })
})

describe('missing packages', () => {
  /** @param {string[]} absent */
  const loader = (absent) => async (/** @type {string} */ name) => {
    if (absent.includes(name))
      throw Object.assign(new Error(`Cannot find package '${name}'`), {
        code: 'ERR_MODULE_NOT_FOUND',
      })
    return import(/* @vite-ignore */ name)
  }

  it('names every missing package and the line that installs them', async () => {
    await expect(
      importPackages(['meshoptimizer', '@gltf-transform/core'], loader(['meshoptimizer'])),
    ).rejects.toThrow(
      /needs meshoptimizer, which is not installed.*pnpm add -D .*meshoptimizer@1\.3\.0/,
    )
    await expect(
      loadGltfDeps(loader(['@gltf-transform/core', '@gltf-transform/functions'])),
    ).rejects.toThrow(/needs @gltf-transform\/core, @gltf-transform\/functions, which are/)
  })

  it('passes any other import error through', async () => {
    const broken = async () => {
      throw new SyntaxError('bad module')
    }
    await expect(importPackages(['meshoptimizer'], broken)).rejects.toThrow('bad module')
  })
})

describe('umm-dev gltf', () => {
  /** @param {string[]} args */
  const cli = (args) =>
    spawnSync(process.execPath, [BIN, 'gltf', ...args], { encoding: 'utf8', timeout: 60_000 })

  it('prints its usage for --help and exits 0', () => {
    for (const args of [['--help'], ['optimize', '-h']]) {
      const res = cli(args)
      expect(res.status, args.join(' ')).toBe(0)
      expect(res.stdout).toContain('usage: umm-dev gltf optimize')
    }
  })

  it('exits 2 on a usage error', () => {
    for (const args of [
      [],
      ['shrink', 'a.glb'],
      ['optimize'],
      ['optimize', 'a.glb', '--level', 'low'],
      ['optimize', '--nope'],
    ]) {
      const res = cli(args)
      expect(res.status, args.join(' ')).toBe(2)
      expect(res.stderr, args.join(' ')).toContain('umm-dev gltf')
    }
  })

  it('prints a size line per file, and exits 1 when one fails', async () => {
    const io = await createGltfIO()
    const good = writeTmp('cli.glb', await io.writeBinary(makeDocument()))
    const res = cli(['optimize', good, path.join(TMP, 'missing.glb'), '--level', 'high'])
    expect(res.status).toBe(1)
    expect(res.stdout).toMatch(/cli\.glb: \d+ -> \d+ bytes \(\d+%\)\n/)
    expect(res.stderr).toContain('missing.glb')

    expect(res.stdout).not.toContain('prune:')

    const again = cli(['optimize', good])
    expect(again.status).toBe(0)
    expect(again.stdout).toContain('(not written: no smaller)')
    const dry = cli(['optimize', good, '--dry-run'])
    expect(dry.status).toBe(0)
    expect(dry.stdout).toContain('(dry run, not written)')
  })

  it('says what was moved or dropped, and takes the options that decide what stays', async () => {
    const io = await createGltfIO()
    const bytes = await io.writeBinary(carDocument())
    const names = async (/** @type {string} */ file) =>
      Object.keys(placed(await io.read(file))).sort()

    const plain = writeTmp('cli-car.glb', bytes)
    expect(cli(['optimize', plain]).stdout).toMatch(/origins moved .*: 1 \(--keep-origins/)
    expect(await names(plain)).toEqual(['car', 'lamp', 'spare', 'wheel_fl'])

    const kept = writeTmp('cli-origins.glb', bytes)
    expect(cli(['optimize', kept, '--keep-origins']).stdout).not.toContain('origins moved')
    const uvs = await io.writeBinary(panelsDocument(['paint']))
    const less = writeTmp('cli-uvs.glb', uvs)
    expect(cli(['optimize', less]).stdout).toMatch(/lost attributes .*: 1 \(--keep-attributes/)
    fs.writeFileSync(less, uvs)
    expect(cli(['optimize', less, '--keep-attributes']).stdout).not.toContain('lost attributes')

    const bare = writeTmp('cli-bare.glb', bytes)
    expect(cli(['optimize', bare, '--no-keep-empties']).status).toBe(0)
    expect(await names(bare)).toEqual(['car', 'spare'])
  })
})
