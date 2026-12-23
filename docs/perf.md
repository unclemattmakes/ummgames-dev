# Perf: the probe, places, CPU profiles and fewer draws

A game's frame budget is checked by a **perf probe**: a Playwright spec that loads a staged
worst case from the production build, lets it settle, and reads the frame times from a handle
the game puts on `window`. It runs on a desktop viewport and on a phone viewport with the CPU
throttled 4x, and times a cold load on throttled networks. When a number is over, a CPU
profile of the same run says where the time went, and `umm-dev perf top` sums it by function.
To show a render change costs nothing and looks the same, `umm-dev perf places` holds one
checkout against another in each of the game's places: draw calls, frame time and stills.

| Piece | Kind | What it does |
|---|---|---|
| `perfConfig` in `@ummgames/dev/playwright` | linked | The probe's own Playwright config: build, `vite preview`, the perf spec only |
| `measureFrames`, `coldLoad`, `cpuProfile` and friends in `@ummgames/dev/testing` | linked | The probe's steps: throttle, wait, read the handle, profile |
| `umm-dev perf top` | linked | A `.cpuprofile` summed by function |
| `umm-dev perf places` and `@ummgames/dev/perf` | linked | Draw calls, frame time and stills in each of the game's places, one checkout against another; a Deck-class run; a pixel diff |
| `runtime/dev/perf-handle.ts` | copied | The handle on `window`: `frames` and `stats()`, plus the game's own readings |
| `runtime/render/bake.ts` | copied | Merges a three.js part's per-material meshes into a few draws |
| `runtime/render/merge.ts` | copied | Merges a still scene of placed models into a few draws: by material or by colour, in bands, flat pieces apart, thing by thing; instancing |

A game that bends its world in a shader pays per draw if the shader reads `modelMatrix`:
[bend.md](bend.md#how-it-works) has the finding and the module that avoids it.

## Quick start

1. Copy the handle and the recorder into the game, and install the handle in every build (the
   probe measures the production build):

   ```sh
   pnpm exec umm-dev copy dev/perf-handle.ts
   pnpm exec umm-dev copy dev/perf-recorder.ts
   ```

   ```ts
   import { installPerfHandle } from './dev/perf-handle'

   const pf = installPerfHandle({
     extras: { info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }) },
   })
   function frame(now: number) {
     pf.frame(now)
     // ... step and render
     requestAnimationFrame(frame)
   }
   ```

2. Give the probe its own config, and keep the main config off the perf spec:

   ```ts
   // playwright.perf.config.ts
   import { defineConfig, devices } from '@playwright/test'
   import { perfConfig } from '@ummgames/dev/playwright'

   export default defineConfig(perfConfig({ device: devices['Desktop Chrome'], port: 5591, channel: 'chrome' }))
   ```

   ```ts
   // playwright.config.ts: add testIgnore
   import { PERF_SPEC, playwrightConfig } from '@ummgames/dev/playwright'
   export default defineConfig({ ...playwrightConfig({ device: devices['Desktop Chrome'] }), testIgnore: [PERF_SPEC] })
   ```

3. Write `tests/e2e/perf.spec.ts`:

   ```ts
   import { expect, test } from '@playwright/test'
   import { coldLoad, formatFrames, measureFrames, NETWORKS, PERF_DEVICES } from '@ummgames/dev/testing'

   for (const [device, budget] of [[PERF_DEVICES.desktop, 1000 / 55], [PERF_DEVICES.phone, 50]] as const) {
     test.describe(device.name, () => {
       test.use(device.use)
       test(`the worst case holds its budget (${device.name})`, async ({ page }) => {
         const { stats, extra } = await measureFrames(page, {
           url: '/?stress=300&seed=7&mute=1',
           cpu: device.cpu,
           read: ['info'],
           ...(device.cpu > 1 ? { profileMs: 3000, profileOut: 'captures/perf/phone.cpuprofile' } : {}),
         })
         console.log(`PERF ${device.name}: ${formatFrames(stats)}`, extra.info)
         expect(stats.p95Ms).toBeLessThan(budget)
       })
     })
   }

   test('a cold load on slow 4G reaches the first frame in time', async ({ page }) => {
     const ms = await coldLoad(page, '/?mute=1', { network: NETWORKS.slow4g })
     expect(ms).toBeLessThan(12_000)
   })
   ```

4. Run it inside the GPU lease, and sum the profile:

   ```sh
   pnpm exec umm-dev gpu run --name my-game-perf -- playwright test -c playwright.perf.config.ts --reporter=line
   pnpm exec umm-dev perf top captures/perf/phone.cpuprofile 15
   ```

## `perfConfig(options?)`: the probe's config

`perfConfig` is `playwrightConfig` (see [presets.md](presets.md#playwright-ummgamesdevplaywright))
with four changes:
- the web server runs `<buildCommand> && <previewCommand> --port <port> --strictPort`, so the
  probe measures the minified build players get, with three.js in production mode;
- it never reuses a server already on the port, so it cannot measure a stale build or another
  checkout's server: a busy port fails the run instead;
- only `PERF_SPEC` (every `perf.spec.ts`) runs;
- the test timeout is 120 s and the server's 300 s, for a cold build.

| Option | Value | Default | What it does |
|---|---|---|---|
| `buildCommand` | string | `'pnpm exec vite build'` | Builds the production bundle. |
| `previewCommand` | string | `'pnpm exec vite preview'` | Serves it. The preset adds `--port <port> --strictPort`. Under npm: `'npx vite preview'`. |
| `testMatch` | string or string array | `PERF_SPEC` | Which specs run. |
| `port` | number | 4173 | The preview's port and `baseURL`. `E2E_PORT` overrides it. |
| `timeout` | ms | 120 000 | Per test. |
| `webServer` | object, or `false` | | Merged over `{ reuseExistingServer: false, timeout: 300_000 }`, then over the preset's. |
| anything else | | | As `playwrightConfig`: `device`, `channel`, `headed`, `igpu`, `launchArgs`, `use`. |

`PERF_SPEC` is the glob for `perf.spec.ts`. Put it in the main config's `testIgnore`, so the
everyday e2e run skips the probe.

## The perf helpers: `@ummgames/dev/testing`

Every helper takes Playwright's `page` and drives Chrome's DevTools protocol, so they work in
Chromium only. A page keeps one protocol session, and the throttles stay on the page: use a
fresh page per case.

### `measureFrames(page, options?)`

Throttles the CPU, loads `url`, waits until the handle has counted `minFrames` frames, waits
`settleMs` more (shaders compile, the swarm fills), records a CPU profile when asked, then reads
`stats()` and each method in `read`. Returns `{ stats, extra, profile? }`. Throws
`measureFrames: window.<handle>.stats() gave nothing` when the handle is missing.

| Option | Value | Default | What it does |
|---|---|---|---|
| `url` | string | none | Load this first. Without it, measure the page where it is. |
| `cpu` | number | 1 | CPU throttle rate, set before the load. 4 is a quarter speed. |
| `handle` | string | `'__pf'` | The handle's name on `window`. |
| `minFrames` | number | 120 | Frames counted before the settle starts. |
| `settleMs` | ms | 8000 | The wait after `minFrames`. |
| `timeout` | ms | 45 000 | How long to wait for `minFrames`. |
| `read` | string array | `[]` | More handle methods to call, into `extra` by name; `null` where there is none. |
| `profileMs` | ms | 0 | Record a CPU profile this long, after the settle and before the read. |
| `profileOut` | path | none | Write the profile here, folders made. |

### `coldLoad(page, url, options)`

Throttles the network (cache off) and the CPU, navigates, and returns the milliseconds until the
handle has counted `frames` frames. `vite preview` does not compress, so scripts arrive at their
raw size: treat the result as an upper bound on a real host.

| Option | Value | Default | What it does |
|---|---|---|---|
| `network` | a `Network` | required | `NETWORKS.fast4g`, `NETWORKS.slow4g`, or the game's own. |
| `cpu` | number | 4 | CPU throttle rate. |
| `frames` | number | 2 | Frames the handle must count: 2 means the first frame was drawn. |
| `handle` | string | `'__pf'` | |
| `timeout` | ms | 60 000 | |

### The rest

| Export | What it does |
|---|---|
| `PERF_DEVICES` | `desktop`: 1280x720 at DPR 1, no throttle. `phone`: 812x375 at DPR 2, CPU 4x, a mid phone held sideways. Each is `{ name, use, cpu }`; `use` goes to `test.use`. The GPU stays this machine's, so a phone run speaks for the CPU side only. |
| `NETWORKS` | `fast4g`: 9 Mbit/s down, 60 ms latency. `slow4g`: 1.6 Mbit/s down, 150 ms. Up is a quarter of down. Bytes a second, as Chrome takes them. |
| `throttleCpu(page, rate)` | `Emulation.setCPUThrottlingRate`. Throws on a rate under 1. |
| `throttleNetwork(page, network, { cache? })` | `Network.emulateNetworkConditions`, with the cache off unless `cache: true`. |
| `waitForFrames(page, n, { handle?, timeout? })` | Waits until `window[handle].frames` is over `n`. |
| `readPerfHandle(page, method, { handle? })` | `window[handle][method]()`, or `null`. The result must be plain data. |
| `cpuProfile(page, ms, out?)` | A CPU profile over `ms`, written to `out` when given. |
| `formatFrames(stats)` | `p50 12.3 ms, p95 15.1 ms, fps 60, hitches 0`. |
| `selfTime(profile)`, `formatTop(summed, n?)` | What `umm-dev perf top` runs, for a spec that prints its own top functions. |

## `umm-dev perf`

```
umm-dev perf top <profile.cpuprofile> [n] [--json]
```

`perf top` sums a CPU profile's self time by function and prints the top `n`: share of the
profile, milliseconds, function, file and line. Functions with the same name, file and line are
one row. Chrome's own entries (`(program)`, `(idle)`, `(garbage collector)`) have no file.

| Option | Value | Default | What it does |
|---|---|---|---|
| `n` | whole number from 1 | 20 | Rows printed. |
| `--json` | | off | Every row as JSON: `{ totalMs, rows: [{ key, functionName, url, line, ms, share }] }`. |
| `-h`, `--help` | | | Print the usage. |

```
 31.2%     936.4 ms  (program)
 12.8%     384.0 ms  stepWorld assets/index-Cq2.js:1
  ...
100.0%    3001.7 ms  total
```

A minified build puts everything on line 1 of one file, so the function names carry the
meaning. For lines that mean something, profile an unminified build
(`vite build --minify false`).

**Exit codes:** 0 printed; 1 the file is missing or not a CPU profile; 64 usage.

## `umm-dev perf places`

```
umm-dev perf places <places file> [--roots <name=dir,...>] [--rounds <n>] [--size <WxH>]
                    [--deck] [--igpu] [--cpu <n>] [--only <place,...>] [--out <dir>] [--port <n>]
```

`perf places` plays the game in Chrome through the places a **places file** names, and in each
one counts the draw calls, times the frames and keeps a still. Give it two checkouts (the base
and the change) and it holds them back to back, so a render change can be shown to cost nothing
and look the same. Run it inside the GPU lease:

```sh
git worktree add captures/base main
pnpm exec umm-dev gpu run --name my-game-perf -- umm-dev perf places tools/places.mjs --roots before=captures/base,after=. --rounds 2
```

| Option | Value | Default | What it does |
|---|---|---|---|
| `<places file>` | path | required | A module whose default export is a `PlacesSpec` (below). |
| `--roots` | `name=dir,...` | `here=.` | The checkouts, from the game root. The first is the base the others' stills are diffed against. A bare dir is named for its folder. |
| `--rounds` | whole number from 1 | 1 | Rounds. From 2 the roots alternate (a, b, b, a), so a drift in the machine falls on both. |
| `--size` | `WxH` | `1920x1080`; `1280x800` with `--deck` | The viewport, at a device pixel ratio of 1. |
| `--deck` | | off | A Deck-class machine (`DECK`): 1280x800, the low-power GPU asked for, the CPU throttled 2x. Each can still be set on its own. |
| `--igpu` | | off; on with `--deck` | Asks Chrome for the low-power GPU of a dual-GPU machine. Chrome honours its switch on macOS only; on Windows, Windows picks Chrome's GPU (Settings, System, Display, Graphics). The run prints the renderer, and warns when it is the one a plain run draws on. |
| `--cpu` | number from 1 | 1; 2 with `--deck` | Chrome's CPU throttle, on only while frames are timed. |
| `--only` | `place,...` | every place | Only these places. A trip whose places are all left out is not loaded. |
| `--out` | dir | `captures/perf` | Where the files go. |
| `--port` | number | 5173 | The first port tried for each root's Vite server; the next free one is taken. |
| `-h`, `--help` | | | Print the usage. |

**What it writes** in `--out`:

| File | What |
|---|---|
| `<root>-r0-<place>.png` | The canvas at the place, first round. |
| `diff-<first>-<root>-<place>.png` | The first root's still dimmed to grey, each pixel that differs in magenta, brighter the bigger. |
| `table.md` | Per place and root: the most draw calls in a frame, the best and the median frame time; a frame over 16.7 ms is marked `(over)`. Then each still against the first root's: pixels that differ, their share, those off by more than 16 of 255, the largest difference. |
| `results.json` | `results[root][place]`: `{ calls, ms }`, every round. |

**Exit codes:** 0 done; 1 a root or the places file is missing or unreadable, a trip threw, or a
page logged an error or a request failed; 64 usage.

### The places file

```js
// tools/places.mjs
/** @type {import('@ummgames/dev/perf').PlacesSpec} */
export default {
  query: '?fresh=1&mute=1',
  canvas: '#stage',
  ready: () => window.__game !== undefined,
  frame: (dt) => window.__game.frame(dt),
  trips: [
    {
      places: ['yard', 'shop'],
      async run(page, { visit, wanted }) {
        await page.evaluate(() => window.__game.walkTo(2, 1))
        await visit('yard')
        if (!wanted('shop')) return
        await page.evaluate(() => window.__game.walkTo(30, 4))
        await visit('shop')
      },
    },
    {
      places: ['cave'],
      async run(page, { visit }) {
        await page.evaluate(() => window.__game.enter('cave'))
        await visit('cave')
      },
    },
  ],
}
```

| Key | Value | Default | What it does |
|---|---|---|---|
| `ready` | page function | required | True once the game can be driven. Polled every 100 ms, for up to 90 s. |
| `frame` | page function `(dt) => ...` | required | Steps the game `dt` seconds and draws one frame. Its source is sent to the page, so it uses nothing from the file around it. |
| `trips` | `Trip[]` | required | The page loads, in order. Each has `places` (its place names, in order, unique across trips) and `run(page, { visit, wanted })`. |
| `query` | string | `''` | Appended to each root's URL. |
| `canvas` | selector | `'canvas'` | The canvas the still and the GPU's name are read from. |
| `vite` | path | Vite's own lookup | The Vite config file in each root. |
| `stubFrames` | boolean | `true` | The page's own animation frames never run, so the game moves only when `frame` or the trip moves it. |
| `measure` | object | | `dt` (1/60), `drawFrames` (6), `runs` (3), `frames` (120), `warmFrames` (10). |

`visit(place)` measures where the game stands, when the place is wanted. `wanted(place)` says
whether it is, so a trip can skip the walk to one left out by `--only`. Throw from `run` to fail
the run with a message.

## `@ummgames/dev/perf`

The code behind `perf places`, for a game's own tools (a clip recorder, say, that needs the same
server and Chrome). Needs `playwright` and `vite` in the game.

| Export | What it does |
|---|---|
| `runPlaces(spec, options)` | What the command runs. `options`: `roots` (`{ name, dir }[]`), `out`, and as the flags: `rounds`, `width`, `height`, `deck`, `igpu`, `cpu`, `only`, `port`; also `launchArgs`, `channel`, `warm` (true), `cwd`, `log`. Returns `{ results, table, diffs, errors, warnings, gpu, width, height, cpu }`. A still pair that cannot be compared (a size mismatch) is a diff with an `error`, also in `errors`; the rest still run. |
| `serveRoot(dir, { port?, configFile?, allow? })` | A checkout on its own Vite dev server, at `127.0.0.1`. Returns `{ url, close }`. |
| `launchGpuChrome({ cpu?, igpu?, args?, channel?, headless? })` | The browser for a tool that draws the game: see below. |
| `assertGpu(browser)` | For a browser launched some other way: returns it, or closes it and throws if WebGL draws in software. |
| `plainRenderer({ args?, channel? })`, `igpuWarning(plain, low)` | The renderer a plain GPU Chrome draws with; a warning when a low-power run drew on the same one, else null. |
| `diffStills(out, names, places)` | Each other root's first-round stills against the first root's, writing the diff pictures; a pair that cannot be compared carries its `error`. |
| `stubFrames`, `countDraws` | Init scripts for `page.addInitScript`: the page's own animation frames never run; `window.__draws` counts every WebGL draw call. |
| `installFrame(page, frame)`, `measurePlace(page, measure?)` | Put `frame` on the page, then measure where it stands: `{ png, calls, ms }`. |
| `gpuRenderer(page, canvas?)` | The GPU the canvas draws with, as WebGL names it. |
| `DECK`, `FRAME_BUDGET_MS`, `GPU_LAUNCH_ARGS`, `IGPU_LAUNCH_ARGS`, `CPU_LAUNCH_ARGS` | `{ width: 1280, height: 800, cpu: 2, igpu: true }`; 1000 / 60; Chrome's flags. |
| `decodePng(bytes)`, `diffPixels(a, b, { threshold? })`, `diffPngs(a, b)` | The pixel diff, in Node: 8-bit PNGs to RGBA, and `{ differ, over, max, total, share }` with the picture. `threshold` is 16. |
| `parseRoots`, `passOrder`, `placesTable`, `median` | The pure parts, for a tool of the game's own. |
| `selfTime`, `formatTop` | As in `@ummgames/dev/testing`: what `perf top` runs. |

### `launchGpuChrome(options?)`

**Every tool that draws the game opens its browser with this.** Playwright's own
`chromium.launch()` starts a headless build with no GPU. It draws WebGL in software, on most of the
machine's threads, and it does so even while the tool holds the GPU lease: on one small test page it
took 6.5 threads for 30 frames a second, against 0.4 threads for 180 in the installed Chrome.

```js
import { launchGpuChrome } from '@ummgames/dev/perf'

const browser = await launchGpuChrome({ cpu: process.argv.includes('--cpu') })
```

```sh
pnpm exec umm-dev gpu run --name my-game-shots -- node tools/shots.mjs   # on the GPU
node tools/shots.mjs --cpu                                               # in software, no lease
```

It starts the machine's Chrome, then Edge, then Playwright's Chromium, with `GPU_LAUNCH_ARGS`. Then
it asks WebGL what it draws with, and throws if that is SwiftShader, another software renderer or
nothing. It returns Playwright's `Browser`.

| Option | Value | Default | What it does |
|---|---|---|---|
| `cpu` | boolean | `false` | Draws in software on purpose (`CPU_LAUNCH_ARGS`), with no check. For a short run without the lease. |
| `igpu` | boolean | `false` | Adds `IGPU_LAUNCH_ARGS`. Ignored with `cpu`. |
| `args` | string array | `[]` | More Chrome flags, after the kit's. |
| `channel` | string | Chrome, then Edge, then Playwright's Chromium | Only this Playwright channel. |
| `headless` | boolean | `true` | `false` opens a window. |

**`cpu` is for a short run, or a machine with no GPU.** It needs no lease, but it takes most of the
machine's threads for as long as the page is open, and other sessions' test suites then fail on
timeouts. For anything longer than a minute, wait for the lease.

**The two renderers differ by a few pixels.** Take a before and an after with the same one.

**A tool that draws no game** does not need it: a page of plain HTML or images, a 2D canvas, or a
sound render. Those can use Playwright's own launch and no lease.

## `runtime/dev/perf-handle.ts`

**Exports:** `installPerfHandle(options?)`, and the types `PerfHandle`, `PerfHandleOptions`,
`InstalledPerfHandle`. Imports `perf-recorder`; copy both.

`installPerfHandle` puts `{ frames, stats(), ...extras }` on `window` and returns
`{ handle, recorder, frame(now), remove() }`. Call `frame(now)` once per rAF: it samples the
recorder and counts the frame. Share `recorder` with a perf HUD rather than making a second one.

| Option | Default | What it does |
|---|---|---|
| `name` | `'__pf'` | The name on `target`. |
| `recorder` | a new `createPerfRecorder()` | The recorder `stats()` reads. |
| `extras` | none | More readings, each a function returning plain data: draw calls, a sim and render split, GPU time. A spec reads them with `read`. |
| `target` | `globalThis` | Where the handle goes. |

A game with its own handle of the same shape (`frames`, `stats()`) needs no copy: the helpers
read any object with those two.

## `runtime/render/bake.ts`

**Exports:** `bake(objects, space, options?)`, `bakeInPlace(part, options?)`,
`isPlainMaterial(material)`, `isBakeable(object)`, and the types `BakeOptions`,
`BakeInPlaceOptions`. Imports `three`, which the game must depend on.

A glTF from Blender arrives as one mesh per material, one draw call each. `bake` merges the
visible meshes under `objects` into `space`'s frame and folds each plain material into vertex
colour, so a part becomes one draw per plain finish (roughness, metalness, flat shading, side,
fog) plus one per material that keeps its own draw:
- glows: an emissive colour above black at an intensity above 0;
- see-through: `transparent`, or `alphaTest` above 0;
- anything vertex colour cannot stand in for: another material type, `MeshPhysicalMaterial`, a
  texture map, its own vertex colours, wireframe;
- whatever `keepApart` says, such as paints the game recolours at run time.

A kept material keeps its instance, so the game's references to it (to flash a glow, recolour a
paint) still work. `bake` changes nothing and returns the new meshes. `bakeInPlace` swaps them
into the part.

```ts
import { bakeInPlace } from './render/bake'
import { toon } from './render/shade'

const turret = gltf.scene.clone()
bakeInPlace(turret, {
  keepApart: (m) => m.name.startsWith('hull'),
  onMaterial: (m) => toon(m),
  receiveShadow: true,
})
```

| Option | Default | What it does |
|---|---|---|
| `keepApart` | none | `(material) => boolean`: true keeps a plain material in its own draw. |
| `onMaterial` | none | `(material, from) => void`, called on each new baked material with the first source material of its finish. Source materials' shader hooks are not carried over: add the game's here. |
| `castShadow` | any baked source did | Every new mesh casts shadows. |
| `receiveShadow` | any baked source did | Every new mesh receives shadows. |
| `minMeshes` | 2 | `bakeInPlace` only: fewer bakeable meshes and the part is left alone (returns `false`). |

**What `bakeInPlace` keeps.** The part keeps its name and transform. Children bake leaves out stay
where they are: empties used as sockets, lights, skinned, instanced and morphing meshes, and
hidden meshes (a muzzle flash the game shows later). A baked mesh that has children becomes a
plain `Object3D` with the same name and transform, so its children keep their place. A part that
is itself a mesh keeps an empty geometry.

## `runtime/render/merge.ts`

**Exports:** `mergePieces(pieces, options)`, `mergeGroup(group, options)`,
`mergeModel(root, options)`, `partsOf`, `placedPieces`, `placement`, `piecesOf`, `bandOf`,
`instance`, `adoptByName`, `freezeStill`, `isFlat`, `paintsByVertex`, `mergedPaint`, `thingsOf`,
`drawnByThings`, `showThings`, and the types `Part`, `Piece`, `Placed`, `Thing`, `Finish`,
`PaintKind`, `MergeOptions`. Imports `three`, which the game must depend on.

`bake.ts` merges one part's meshes. `merge.ts` merges a still scene of placed models: a field of
plants, a village, a room of furniture. Each piece's place is baked into its vertices, and the
merged meshes are indexed, so each model's vertices are there once.

```ts
import { mergeGroup, mergeModel, showThings, thingsOf, drawnByThings } from './render/merge'

const kind = (m: THREE.Material) => (m.name.startsWith('glow-') ? 'glow' : '')
// Every placed thing under `props`, a mesh per kind and finish in 8-unit squares.
scene.add(mergeGroup(props, { by: 'colour', kind, band: { size: 8 }, flat: 0.12 }))
// One model merged once, its moving lid kept whole, then cloned.
const chest = mergeModel(gltf.scene, { by: 'material', keep: ['lid'], still: false })
```

| Option | Default | What it does |
|---|---|---|
| `by` | required | `'material'`: a mesh per material, the material kept, for paints the game swaps by reference. `'colour'`: a mesh per kind and finish (roughness, metalness, side, flat shading, fog), each vertex its paint's colour. |
| `kind` | every paint `''` | `'colour'` only. `(material) => string`. Kinds merge apart; a kind's paint is named `<kind>-merged` and tints its emissive by the vertex colour, so a game's glow rule that reads names still lights it. `''` is a plain paint, named `merged`. |
| `band` | none | `{ size, axes? }`: pieces sorted into squares (`'xz'`) or east-west strips (`'x'`) of `size` units by where they stand, each merged on its own, so a band out of view is culled whole. |
| `flat` | none | Pieces no taller than this, lying no higher than this (`isFlat`), merge apart, in meshes no taller, so a look that casts no shadow from flat meshes still sees them flat. |
| `flatBy` | `'piece'` | `'material'`: judge flat by all of one material in a band at once, as a merge by material drew it. |
| `side` | the sources' | `'colour'` only: every merged paint on this side. |
| `order` | `'material'` | `'colour'` lays pieces in their materials' order, as three.js drew them apart, so a tie in depth falls the same way. `'given'`: as given. `'thing'`: each thing's pieces one run of the index, for `thingsOf` and `showThings`. |
| `name` | `'merged'` | The group's name and each mesh's prefix. `mergeGroup` and `mergeModel` use the source's. |
| `still` | `true` | The meshes work their matrices out once. |
| `keep` | none | `mergeModel` only: node names that come across whole, in place. |

**What a colour merge keeps apart.** A paint a vertex colour cannot stand in for keeps its own
mesh, with its material: see-through, a texture map, vertex colours of its own, wireframe,
another material type, `MeshPhysicalMaterial`, and a plain paint (`kind` gives `''`) with an
emissive of its own. A paint of another kind may carry an emissive.

**Things.** A thing is the pieces that share one `at`: a placed model (`placedPieces`), or a
child of the group (`mergeGroup`). With `order: 'thing'`, `thingsOf(mesh)` lists each thing's
`{ x, z, start, count }`; `drawnByThings(mesh)` then `showThings(mesh, things, show)` draws only
the things `show` picks, neighbours in one draw.

**The rest.** `instance(parts, placed, band?)` stands many placements as instanced meshes, a mesh
per model part, for pieces that must stay their own objects. `adoptByName(root, pick, shared?)`
swaps each material for the game's own of that name, sharing the first of each.
`freezeStill(group, moving)` stops matrix updates under every child but the moving ones.

## How it works

- **Frame times come from inside the page.** The handle's recorder samples each rAF timestamp,
  so the numbers are the game's own frame pacing, not Playwright's. The spec reads them once,
  after the settle.
- **The CPU throttle is Chrome's.** `Emulation.setCPUThrottlingRate` slows the renderer's main
  thread; the GPU process runs at full speed. A throttled run says how a slower CPU paces the
  frame, not what a phone's GPU can fill.
- **A sample's self time is the gap to the next sample,** as DevTools counts it. The last sample
  runs to the profile's `endTime`. Times in a profile are microseconds; `perf top` prints
  milliseconds.
- **Baking reads, never writes, the source geometry.** Each piece is copied out through the
  attribute's getters (so quantized, normalized attributes come out as floats), moved into the
  space's frame, and merged with three's `mergeGeometries`. Clones that share geometry are safe.
  A mirrored mesh (negative scale) has each triangle's winding reversed, so it still faces out.
- **A merge reads the same way, but keeps indices.** Each piece's vertices are moved into the
  merged space once and its index entries are offset, so a merge costs the vertex shader no more
  than the pieces did. A merge by colour orders pieces by material id, as three.js's painter sort
  drew them apart.
- **A places run steps the game itself.** The page's own animation frames are stubbed out, so
  two runs of one checkout draw the same pixels. Draw calls are counted by wrapping
  `drawElements`, `drawArrays` and their instanced and range forms on both WebGL contexts before
  the page loads: every draw in a frame, shadow maps and post passes too. A timed frame ends with
  a one-pixel `readPixels`, which waits for the GPU, so the time is the whole frame's.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `measureFrames: window.__pf.stats() gave nothing` | The build does not install the handle, or installs it under another name. | Install it in every build, not only dev; or pass `handle`. |
| `page.waitForFunction: Timeout 45000ms exceeded` | The handle's `frames` never rose past `minFrames`: the game did not start, or `frame(now)` is not called. | Open the URL by hand in the preview; check `__pf.frames` climbs. |
| `Error: http://localhost:<port> is already used` | Something serves on the probe's port, and `perfConfig` never reuses a server. | Stop it, or run with `E2E_PORT=<n>`. |
| A part's draw count barely fell. | Most of its materials keep their own draws: textured, see-through, glowing, or a finish of their own. | Check each with `isPlainMaterial`. Give flat paints one roughness and metalness, so they share a finish. |
| A baked part lost a glow's flash. | The game found the glow material through the old mesh. | Find it by material name or instance, which bake keeps. |
| A merged glow went dark, or every merged paint glows. | The game's glow rule reads material names, and the merge's `kind` does not match it. | Give `kind` the same rule, so each kind's paint is named `<kind>-merged`. |
| A rug merged by colour now casts a shadow. | It merged with taller pieces, and the look no longer sees a flat mesh. | Pass `flat` with the look's own limit. |
| `perf places` says `no such place`. | `--only` names a place no trip lists. | Use the names in the places file's `trips`. |
| `perf places` exits 1 after the table, with `page errors`. | The page threw, or a request answered 400 or more. | Read the lines after `page errors:`; the numbers are still in `table.md`. |
| The stills of two runs of one checkout differ. | The game reads the clock, or the trip waits on real time. | Step only through `frame` and the trip; keep `stubFrames` on. |

## For agents

- **Run the probe inside the GPU lease**, one lease per run, never nested.
- **Never gate on a number the machine cannot hold.** Set a budget a little over what the build
  holds now, and write the goal beside it.
- **Profile before changing code.** Run `umm-dev perf top` on the phone profile and fix the top
  rows; say which in the decision log.
- **Bake after any material changes** a game makes at load (toon shading, roughness), since bake
  copies finishes as they are then.
- **Hold a render change against its base with `perf places`**, two rounds, and put the table
  and any diff with pixels over 16 in the decision log. A diff of zero is the claim "looks the
  same"; a still you looked at is the claim for anything else.
- **Merge after materials are final,** as with bake: a colour merge copies each paint's colour
  into the vertices at merge time.
