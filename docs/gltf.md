# glTF: optimize and decode

`umm-dev gltf optimize` shrinks a GLB in place: it merges duplicate data, welds vertices, prunes
what nothing uses, and compresses the geometry with meshopt. It is the step between a Blender
export and the file a game ships. `@ummgames/dev/gltf` exports the same pass for a game's own
tools, a glTF-Transform `NodeIO` with both meshopt codecs, and a decoder that turns a
KHR_meshopt_compression GLB into one glTF-Transform can read. It is **linked**: it runs from
`node_modules` and never ships in a game's build.

## Quick start

The glTF packages are optional peers of the kit, so a game that uses this adds them first:

```sh
pnpm add -D @gltf-transform/core@4.5.1 @gltf-transform/extensions@4.5.1 @gltf-transform/functions@4.5.1 meshoptimizer@1.3.0
pnpm exec umm-dev gltf optimize public/assets/level-1.glb
```

When it works, it prints a line per file and exits 0:

```
public/assets/level-1.glb: 21512 -> 2200 bytes (10%)
```

Under npm, run it with `npx umm-dev`.

## `umm-dev gltf optimize`

```
umm-dev gltf optimize <file...> [--level medium|high] [--keep-origins] [--keep-attributes] [--no-keep-empties] [--no-keep-extras] [--dry-run]
```

Each file is a `.glb`. The passes run in this order: `dedup()`, `weld()`, `prune()`, then the steps
of `meshopt({ level })`: reorder, quantize, compress.

| Option | Value | Default | What it does |
|---|---|---|---|
| `--level` | `medium` or `high` | `medium` | meshopt's compression level. `high` is smaller and slower to write. |
| `--keep-origins` | | off | Leave every node's position, turn and scale alone, and put its mesh on an unnamed child ("Where a node's origin goes"). |
| `--keep-attributes` | | off | Keep vertex data nothing in the file uses: UVs whose material has no texture, tangents with no normal map, a second colour. |
| `--no-keep-empties` | | keep them | Let prune remove empty nodes: no mesh, no children. One with `extras` still stays. |
| `--no-keep-extras` | | keep them | Let prune remove meshes and materials that nothing uses, and nodes outside the scene, even when they carry `extras`. With `--no-keep-empties`, empty nodes with `extras` go too. |
| `--dry-run` | | off | Print the sizes; write nothing. |
| `-h`, `--help` | | | Print the usage. |

**It never joins or flattens meshes.** Node `extras` often carry a game's tags (a collider, an
entity, an id), and the game finds those nodes by name. Every node in the scene survives, empty ones
included: a wheel's or a lamp's anchor is an empty node with a name and a place.

**Materials that differ only in name stay apart.** A game tells a glowing part by its material's name,
or swaps each kind for a material of its own. Two with the same name and the same values become one,
and so do identical meshes and textures, whatever they are called.

**UVs with no texture are dropped, and the command says so.** An export usually carries them, and they
are large. A game that puts a texture on in code needs them, so it passes `--keep-attributes`:

```
public/models/hero.glb: 88214 -> 21460 bytes (24%)
  parts that lost attributes nothing used, such as UVs: 6 (--keep-attributes keeps them)
```

**It writes only when the result is smaller.** A file optimized once has little left to give, so a
second run usually leaves it alone and says so:

```
public/assets/level-1.glb: 2200 -> 2376 bytes (108%) (not written: no smaller)
```

**Positions that are whole numbers already stay as they are.** A builder can write them itself
(KHR_mesh_quantization: bytes or shorts, with the scale on the node), on a grid it chose. Those
meshes are compressed without another rounding, and their nodes are not touched. The same goes for a
file this command has packed before.

### Where a node's origin goes

Quantizing stores a mesh's positions as whole numbers across its own box, and something has to hold
the scale and offset that undo it. **By default that is the mesh's node,** so the mesh is drawn where
it was, but the node's origin is now in the middle of the mesh and its scale is no longer 1. The
command says how many moved:

```
public/models/cars.glb: 4966800 -> 1792000 bytes (36%)
  origins moved to the middle of the mesh: 130 (--keep-origins leaves them)
```

That suits a loader which takes a mesh by its node's name and applies the node's matrix to it. It
breaks a game that sets a node's position itself, turns it about its pivot, or measures from it.

**With `--keep-origins` every node keeps its position, turn and scale,** and the mesh hangs on a new
unnamed child that holds the scale and offset. In three.js `getObjectByName('car')` is then a group
with the mesh inside it, not the mesh. Look for the mesh with `traverse`.

Two kinds of node keep their origin without the option. One with children, or with an animation of
its own, always gets the unnamed child. One whose mesh had whole numbers already keeps its mesh too.

**Exit codes.**

| Code | When |
|---|---|
| 0 | Every file was optimized, or left alone because the result was no smaller. |
| 1 | Some file failed: missing, not a GLB, or the glTF packages are not installed. The other files still run. |
| 2 | A usage error: no subcommand, no file, an unknown option, a level that is not `medium` or `high`. |

### Examples

```sh
umm-dev gltf optimize public/assets/*.glb                 # every GLB in a folder
umm-dev gltf optimize art.glb --level high                # smaller, slower to write
umm-dev gltf optimize art.glb --dry-run                   # how much it would save
umm-dev gltf optimize cars.glb --keep-origins             # the game places and turns these nodes
umm-dev gltf optimize hero.glb --keep-attributes          # the game textures this one in code
umm-dev gltf optimize art.glb --no-keep-empties           # drop anchors nothing reads
```

## `@ummgames/dev/gltf`

```js
import { createGltfIO, decodeMeshoptGlb, optimizeGlb } from '@ummgames/dev/gltf'

const { before, after, written } = await optimizeGlb('public/assets/level-1.glb', { level: 'high' })

const io = await createGltfIO()                                 // ALL_EXTENSIONS, both meshopt codecs
const doc = await io.readBinary(await decodeMeshoptGlb(bytes))  // bytes may be KHR_ or EXT_meshopt
```

| Export | What it does |
|---|---|
| `createGltfIO()` | A `NodeIO` with `ALL_EXTENSIONS` and the meshopt encoder and decoder registered. Resolves once both are ready. It reads EXT_meshopt_compression; pass KHR files through `decodeMeshoptGlb` first. |
| `decodeMeshoptGlb(glb)` | A GLB using KHR_ or EXT_meshopt_compression, as a plain GLB in a new `Buffer`. A GLB without meshopt comes back unchanged. |
| `optimizeGlb(file, opts?)` | The pass behind the command. Resolves to `{ before, after, written, originsMoved, attributesDropped }`, sizes in bytes. Rejects when the file is not a GLB. |
| `GLTF_PACKAGES` | The four packages as `name@version`, the versions the kit is tested with. |
| `MESHOPT_EXTENSIONS` | `KHR_meshopt_compression` and `EXT_meshopt_compression`. |
| `OPTIMIZE_LEVELS` | `medium` and `high`. |

**`optimizeGlb` options.**

| Option | Type | Default | What it does |
|---|---|---|---|
| `level` | `'medium'` or `'high'` | `'medium'` | meshopt's compression level. |
| `keepOrigins` | boolean | `false` | Leave every node's transform alone and put its mesh on an unnamed child ("Where a node's origin goes"). |
| `keepAttributes` | boolean | `false` | Keep vertex attributes nothing in the file uses, such as UVs whose material has no texture. |
| `keepEmpties` | boolean | `true` | Keep empty nodes, such as the anchor a wheel is placed by. |
| `keepExtras` | boolean | `true` | Keep unused meshes and materials, nodes outside the scene, and empty nodes, when they carry `extras`. |
| `dryRun` | boolean | `false` | Measure the result but leave the file as it was. |

`written` is `true` only when the file was rewritten: never on a dry run, and never when `after`
is not smaller than `before`. `originsMoved` counts the nodes whose translation changed: always 0 with
`keepOrigins`. `attributesDropped` counts the mesh parts that lost vertex attributes: always 0 with
`keepAttributes`.

**The glTF packages are imported only when a function runs.** `umm-dev` itself starts without
them, and so does a game that imports `@ummgames/dev/gltf` but never calls it. A call without
them rejects with an error naming each missing package and the install line from Quick start.

## Config

`umm-dev gltf` reads no section of `umm-dev.config.mjs`. Every option is on the command line.

## File formats

**Input.** A binary glTF 2 file (`.glb`), self-contained: its buffer is the GLB's BIN chunk. A
`.gltf` with a separate `.bin` is not read; convert it to a GLB first. Geometry may already be
compressed with KHR_ or EXT_meshopt_compression.

**Output.** A GLB with quantized attributes (KHR_mesh_quantization) and EXT_meshopt_compression.
Both are required extensions, so the loader needs a meshopt decoder: three.js has one in
`three/examples/jsm/libs/meshopt_decoder.module.js`, set with `GLTFLoader.setMeshoptDecoder`.

**A decoded GLB** (from `decodeMeshoptGlb`) has one buffer, the BIN chunk, with every view
uncompressed and 4-byte aligned. Neither meshopt name is left in `extensionsUsed` or
`extensionsRequired`. Quantized attributes stay quantized, so it may still need
KHR_mesh_quantization, which glTF-Transform reads with `ALL_EXTENSIONS`.

## How it works

- **Why decode by hand.** glTF-Transform 4.5 reads EXT_meshopt_compression, given a decoder, but
  not KHR_meshopt_compression, the ratified name. KHR also allows newer encodings and filters, which
  meshoptimizer's decoder reads. `decodeMeshoptGlb` works on the container instead: it parses the GLB,
  decodes each compressed bufferView with meshoptimizer's `decodeGltfBuffer`, copies every other
  view, and builds a new BIN chunk. The fallback buffers, which hold no data, are dropped.
- **optimize** decodes a KHR input that way, reads it with `createGltfIO()`, runs the passes,
  and writes with EXT_meshopt_compression. glTF-Transform's info logs (what prune removed) are
  quieted to warnings.
- **Why not `meshopt()` itself.** glTF-Transform's `quantize()`, which it calls, cannot take positions
  that are whole numbers but not normalized. It scales each to between -1 and 1 and writes it back
  into the same array of shorts, where it rounds to -1, 0 or 1, and the shape folds up to nothing. It
  skips bytes, but rescales their node all the same. So `src/gltf/pack.mjs` runs `meshopt()`'s steps
  itself, with the same settings, and takes those meshes off their nodes while `quantize()` runs. For
  a file without them the output is byte for byte what `meshopt()` gives, but for an unused material
  with `extras`, which `meshopt()` drops.
- **Optional peers.** The four packages are `peerDependencies` marked optional, so a game that
  never uses glTF installs none of them. The kit imports them with a dynamic `import()` inside
  each function, from the game's `node_modules`.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `@ummgames/dev/gltf needs meshoptimizer, which is not installed.` | The game lacks one or more of the glTF packages. | Run the `pnpm add -D` line the error prints. |
| `umm-dev gltf: <file>: not a GLB: no glTF magic` | The file is a `.gltf` (JSON), or not glTF at all. | Export a GLB, or convert it: `gltf-transform copy in.gltf out.glb` (from `@gltf-transform/cli`). |
| `bufferView 3 reads buffer 1, which is not the GLB's BIN chunk.` | The GLB points at an external or data-URI buffer. | Re-export as one self-contained GLB. |
| `(not written: no smaller)` on every run | The file is already optimized. | Nothing: optimize the fresh export, not the shipped file. |
| The game loads the GLB with no geometry, or throws about EXT_meshopt_compression. | The loader has no meshopt decoder. | Set one: `loader.setMeshoptDecoder(MeshoptDecoder)` in three.js. |
| An empty node is gone. | It ran with `--no-keep-empties`, or with a kit before 0.43.0, which kept only those with `extras`. | Update the kit, and run without it. |
| A node turns about its middle, or lands in the wrong place when the game sets its position. | Its origin moved to the middle of its mesh. | Optimize the fresh export with `--keep-origins`. |
| A texture put on in code shows as one flat colour. | The mesh has no UVs: nothing in the file used them. | Optimize the fresh export with `--keep-attributes`. |
| Two materials became one, and a loader cannot find the other's name. | A kit before 0.44.0 merged materials that differ only in name. | Update the kit and optimize the fresh export. |
| Every shape is flat or a point. | The export's positions were whole numbers already, and the kit was older than 0.43.0. | Update the kit and optimize the fresh export. |

## For agents

- **Optimize the fresh export, not the shipped file.** Run it as the last step of the export
  script, then commit the result. A second run has little to gain, and cannot bring an origin back.
- **Read how the game uses a node before choosing.** If it places or turns nodes, or measures from
  them, pass `--keep-origins`. If it takes a mesh by its node's name, do not.
- **Pass `--keep-attributes` when the game textures a model in code,** or draws with its UVs.
- **Read the size line.** A file that did not shrink says why. Exit 1 means a file failed and the
  others still ran.
- **Never join or flatten meshes to save more.** The game finds nodes by name and reads their
  extras.
- **Use `createGltfIO()` in a game's own glTF scripts,** and `decodeMeshoptGlb` before reading a
  KHR_meshopt_compression file, instead of a local copy of either.
- **Never edit `node_modules/@ummgames/dev`.** Report a bug upstream.
