// @ts-check
/**
 * Draw calls, frame time and a still in each of a game's places, through the real game in
 * Chrome, for one checkout or several held back to back. The game names its places and how to
 * reach them (a places file); this runs them. See docs/perf.md, "umm-dev perf places".
 *
 * Each root (a checkout) is served by its own Vite dev server and played in one Chrome. With two
 * rounds or more the roots alternate (a, b, b, a), so a drift in the machine falls on both. Draw
 * calls are every WebGL draw in one frame, counted by wrapping the context's draw functions
 * before the page loads. The page's own animation frames never run: every frame is the script's,
 * so two runs of one checkout draw the same pixels. Frame time is frames drawn and flushed with
 * a one-pixel read, a few runs a place a round; the table gives the best run and the median of
 * all. The first round's stills of every root are diffed against the first root's.
 */
import fs from 'node:fs'
import path from 'node:path'
import { isSoftwareRenderer, launchChromium, webglRenderer } from '../media/util.mjs'
import { diffPngs } from './pixels.mjs'

/**
 * @typedef {import('playwright').Page} Page
 * @typedef {import('playwright').Browser} Browser
 * @typedef {import('./index.js').PlacesSpec} PlacesSpec
 * @typedef {import('./index.js').PlacesOptions} PlacesOptions
 * @typedef {import('./index.js').PlaceResult} PlaceResult
 * @typedef {import('./index.js').PlacesReport} PlacesReport
 * @typedef {import('./index.js').Measure} Measure
 */

/** A Deck-class machine: the Steam Deck's 1280x800, the integrated GPU, the CPU at half speed. */
export const DECK = Object.freeze({ width: 1280, height: 800, cpu: 2, igpu: true })

/** A frame over this many milliseconds is under 60 a second; the table marks it `(over)`. */
export const FRAME_BUDGET_MS = 1000 / 60

/** Chrome flags for the GPU: on, blocklist off; ANGLE on Direct3D 11 on Windows. */
export const GPU_LAUNCH_ARGS = [
  '--enable-gpu',
  '--ignore-gpu-blocklist',
  ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []),
]

/**
 * Chrome flags asking for the low-power GPU of a dual-GPU machine. Chrome honours
 * `--force_low_power_gpu` on macOS only; on Windows, Windows picks Chrome's GPU (Settings, System,
 * Display, Graphics). `runPlaces` says when a run with these drew on the same GPU as a plain one.
 */
export const IGPU_LAUNCH_ARGS = [
  '--force_low_power_gpu',
  '--use-webgpu-power-preference=force-low-power',
]

/** Chrome flags for drawing in software (SwiftShader) on purpose. */
export const CPU_LAUNCH_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']

/** An init script: the page's own animation frames never run, so every frame is the caller's. */
export function stubFrames() {
  window.requestAnimationFrame = () => 0
}

/** An init script: `window.__draws` counts every WebGL and WebGL2 draw call. */
export function countDraws() {
  const w = /** @type {any} */ (window)
  w.__draws = 0
  const names = [
    'drawElements',
    'drawArrays',
    'drawElementsInstanced',
    'drawArraysInstanced',
    'drawRangeElements',
  ]
  for (const ctx of [globalThis.WebGL2RenderingContext, globalThis.WebGLRenderingContext]) {
    if (!ctx) continue
    const proto = /** @type {any} */ (ctx.prototype)
    for (const k of names) {
      const f = proto[k]
      if (typeof f !== 'function') continue
      proto[k] = function (/** @type {unknown[]} */ ...a) {
        w.__draws++
        return f.apply(this, a)
      }
    }
  }
}

/**
 * A function's source as an expression the page can evaluate: an arrow or `function` as it is,
 * a method (`frame(dt) { ... }`) as a `function`.
 * @param {Function} fn
 */
export function pageSource(fn) {
  const src = fn.toString().trim()
  if (/^(async\s+)?function\b/.test(src) || /^(async\s*)?(\(|[\w$]+\s*=>)/.test(src)) return src
  return src.startsWith('async ') ? `async function ${src.slice(6)}` : `function ${src}`
}

/**
 * Chrome with the GPU's flags, or with `cpu` SwiftShader's, and no look at what it draws with.
 * @param {import('./index.js').GpuChromeOptions} options
 * @returns {Promise<Browser>}
 */
async function startChrome(options) {
  const pw = await import('playwright').catch(() => {
    throw new Error('this drives Chrome with Playwright: add playwright to the devDependencies')
  })
  return launchChromium(
    pw,
    {
      headless: options.headless ?? true,
      ...(options.channel ? { channel: options.channel } : {}),
      args: [
        ...(options.cpu ? CPU_LAUNCH_ARGS : GPU_LAUNCH_ARGS),
        ...(options.igpu && !options.cpu ? IGPU_LAUNCH_ARGS : []),
        ...(options.args ?? []),
      ],
    },
    () => {},
  )
}

/**
 * Stop unless a browser draws WebGL on a GPU. Closes the browser before it throws.
 * @template {Pick<Browser, 'newPage' | 'close'>} B
 * @param {B} browser
 * @returns {Promise<B>}
 */
export async function assertGpu(browser) {
  /** @type {string | null} */
  let renderer = null
  try {
    const page = await browser.newPage()
    renderer = await webglRenderer(page)
    await page.close()
  } catch (e) {
    await browser.close()
    throw e
  }
  if (renderer && !isSoftwareRenderer(renderer)) return browser
  await browser.close()
  throw new Error(
    `this browser has no GPU (WebGL draws with ${renderer ?? 'nothing'}): install Chrome, or pass { cpu: true } to draw in software on purpose`,
  )
}

/**
 * The browser a game's tools open: the machine's Chrome, then Edge, then Playwright's Chromium,
 * drawing on the GPU. Throws when it would draw in software, so a tool cannot hold the GPU lease
 * while it draws on every CPU thread. `cpu` draws in software on purpose.
 * @param {import('./index.js').GpuChromeOptions} [options]
 * @returns {Promise<Browser>}
 */
export async function launchGpuChrome(options = {}) {
  const browser = await startChrome(options)
  return options.cpu ? browser : assertGpu(browser)
}

/**
 * The renderer a plain GPU Chrome draws with, on a blank canvas: what `--igpu` is held against.
 * @param {{ args?: string[], channel?: string }} [options]
 * @returns {Promise<string>}
 */
export async function plainRenderer(options = {}) {
  const browser = await startChrome(options)
  try {
    const page = await browser.newPage()
    await page.setContent('<canvas></canvas>')
    return await gpuRenderer(page)
  } finally {
    await browser.close()
  }
}

/**
 * A warning when a low-power run drew on the same GPU as a plain one, else null.
 * @param {string} plain the plain run's renderer
 * @param {string} low the low-power run's renderer
 * @returns {string | null}
 */
export function igpuWarning(plain, low) {
  if (!plain || !low || plain !== low) return null
  return `the low-power GPU was asked for, but Chrome drew on ${low}, the same as a plain run. Chrome honours that switch on macOS only; on Windows set Chrome to "Power saving" in Settings, System, Display, Graphics, or read these numbers as ${low}'s.`
}

/**
 * Each other root's first-round stills against the first root's, written beside them as
 * `diff-<first>-<root>-<place>.png`. A pair that cannot be compared (a size mismatch, a broken
 * file) is recorded with its error; the rest still run.
 * @param {string} out
 * @param {string[]} names the roots' names, the first compared against
 * @param {string[]} places
 * @returns {PlacesReport['diffs']}
 */
export function diffStills(out, names, places) {
  /** @type {PlacesReport['diffs']} */
  const diffs = []
  const [first, ...others] = names
  if (first === undefined) return diffs
  for (const place of places)
    for (const other of others) {
      const a = path.join(out, `${first}-r0-${place}.png`)
      const b = path.join(out, `${other}-r0-${place}.png`)
      if (!fs.existsSync(a) || !fs.existsSync(b)) continue
      try {
        const d = diffPngs(fs.readFileSync(a), fs.readFileSync(b))
        fs.writeFileSync(path.join(out, `diff-${first}-${other}-${place}.png`), d.png)
        diffs.push({
          place,
          root: other,
          differ: d.differ,
          share: d.share,
          over: d.over,
          max: d.max,
        })
      } catch (e) {
        diffs.push({ place, root: other, error: /** @type {Error} */ (e).message })
      }
    }
  return diffs
}

/**
 * Serve a checkout with its own Vite dev server, on `port` or the next free one.
 * @param {string} dir the checkout's root
 * @param {{ port?: number, configFile?: string, allow?: string[] }} [options]
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 */
export async function serveRoot(dir, options = {}) {
  const vite = await import('vite').catch(() => {
    throw new Error('perf places serves each checkout with Vite: add vite to the devDependencies')
  })
  const server = await vite.createServer({
    root: dir,
    ...(options.configFile ? { configFile: path.resolve(dir, options.configFile) } : {}),
    logLevel: 'error',
    server: {
      port: options.port ?? 5173,
      strictPort: false,
      host: '127.0.0.1',
      fs: { allow: [dir, ...(options.allow ?? [])] },
    },
  })
  await server.listen()
  const url = server.resolvedUrls?.local[0]
  if (!url) {
    await server.close()
    throw new Error(`serveRoot: Vite gave no local URL for ${dir}`)
  }
  return { url, close: () => server.close() }
}

/**
 * The renderer the page's canvas draws with, as WebGL names it.
 * @param {Page} page
 * @param {string} [canvas] a selector. Default `'canvas'`.
 */
export function gpuRenderer(page, canvas = 'canvas') {
  return page.evaluate((sel) => {
    const c = /** @type {HTMLCanvasElement | null} */ (document.querySelector(sel))
    const gl = c?.getContext('webgl2') ?? c?.getContext('webgl')
    if (!gl) return ''
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  }, canvas)
}

/** The page global `frame` is installed under. */
const FRAME = '__ummFrame'

/**
 * Put the places file's `frame` on the page, so the measuring loops can call it.
 * @param {Page} page
 * @param {PlacesSpec['frame']} frame
 */
export function installFrame(page, frame) {
  return page.evaluate(`globalThis.${FRAME} = (${pageSource(frame)})`)
}

/**
 * Measure where the page stands: a still of the canvas, the draw calls in a few frames, and the
 * frame time over a few runs, the CPU throttled while frames are timed. Needs `countDraws` and
 * `stubFrames` as init scripts and `installFrame` after the load.
 * @param {Page} page
 * @param {Measure} [options]
 * @returns {Promise<{ png: Buffer, calls: number[], ms: number[] }>}
 */
export async function measurePlace(page, options = {}) {
  const canvas = options.canvas ?? 'canvas'
  const dt = options.dt ?? 1 / 60
  // The canvas alone, read in the same task as the frame drawn into it.
  const url = await page.evaluate(
    ([sel, dt, name]) => {
      const f = /** @type {any} */ (globalThis)[name]
      for (let i = 0; i < 3; i++) f(dt)
      const c = /** @type {HTMLCanvasElement | null} */ (document.querySelector(sel))
      if (!c) throw new Error(`no canvas at ${sel}`)
      return c.toDataURL('image/png')
    },
    /** @type {const} */ ([canvas, dt, FRAME]),
  )
  const calls = await page.evaluate(
    ([n, dt, name]) => {
      const g = /** @type {any} */ (globalThis)
      const out = []
      for (let i = 0; i < n; i++) {
        g.__draws = 0
        g[name](dt)
        out.push(g.__draws)
      }
      return out
    },
    /** @type {const} */ ([options.drawFrames ?? 6, dt, FRAME]),
  )
  const cpu = options.cpu ?? 1
  const cdp = cpu !== 1 ? await page.context().newCDPSession(page) : null
  await cdp?.send('Emulation.setCPUThrottlingRate', { rate: cpu })
  /** @type {number[]} */
  const ms = []
  try {
    for (let r = 0; r < (options.runs ?? 3); r++)
      ms.push(
        await page.evaluate(
          ([sel, dt, name, warm, n]) => {
            const f = /** @type {any} */ (globalThis)[name]
            const c = /** @type {HTMLCanvasElement | null} */ (document.querySelector(sel))
            const gl = c?.getContext('webgl2') ?? c?.getContext('webgl')
            if (!gl) throw new Error(`no WebGL canvas at ${sel}`)
            const px = new Uint8Array(4)
            for (let i = 0; i < warm; i++) f(dt)
            const t0 = performance.now()
            for (let i = 0; i < n; i++) {
              f(dt)
              gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
            }
            return (performance.now() - t0) / n
          },
          /** @type {const} */ ([
            canvas,
            dt,
            FRAME,
            options.warmFrames ?? 10,
            options.frames ?? 120,
          ]),
        ),
      )
  } finally {
    await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    await cdp?.detach()
  }
  ms.sort((a, b) => a - b)
  return { png: Buffer.from(url.split(',')[1] ?? '', 'base64'), calls, ms }
}

/** @param {readonly number[]} xs */
export function median(xs) {
  const s = [...xs].sort((a, b) => a - b)
  if (s.length === 0) return Number.NaN
  const mid = s.length >> 1
  return s.length % 2 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2
}

/**
 * `name=dir,name=dir`, each dir from `cwd`. A bare dir is named for its folder.
 * @param {string} list
 * @param {string} cwd
 * @returns {{ name: string, dir: string }[]}
 */
export function parseRoots(list, cwd) {
  const roots = list
    .split(',')
    .filter(Boolean)
    .map((s) => {
      const at = s.indexOf('=')
      const dir = path.resolve(cwd, at >= 0 ? s.slice(at + 1) : s)
      return { name: at >= 0 ? s.slice(0, at) : path.basename(dir), dir }
    })
  const names = roots.map((r) => r.name)
  const dup = names.find((n, i) => names.indexOf(n) !== i)
  if (dup) throw new Error(`parseRoots: two roots are named ${dup}`)
  if (roots.some((r) => !/^[\w.-]+$/.test(r.name)))
    throw new Error(
      `parseRoots: a root's name is letters, digits, dots, dashes: ${names.join(', ')}`,
    )
  return roots
}

/**
 * The order the passes run in: a warm-up on the first root, unrecorded, then each round's roots,
 * reversed on odd rounds when there are two rounds or more.
 * @template T
 * @param {readonly T[]} roots
 * @param {number} rounds
 * @param {boolean} [warm] Default true.
 * @returns {{ round: number, root: T }[]}
 */
export function passOrder(roots, rounds, warm = true) {
  /** @type {{ round: number, root: T }[]} */
  const out = []
  const first = roots[0]
  if (warm && first !== undefined) out.push({ round: -1, root: first })
  for (let round = 0; round < rounds; round++)
    for (const root of rounds > 1 && round % 2 ? [...roots].reverse() : roots)
      out.push({ round, root })
  return out
}

/** @param {number} x */
const msCell = (x) => `${x.toFixed(2)}${x > FRAME_BUDGET_MS ? ' (over)' : ''}`

/**
 * The results as a markdown table: per place, each root's most draw calls, best and median
 * frame time.
 * @param {Record<string, Record<string, PlaceResult>>} results
 * @param {readonly string[]} roots
 * @param {readonly string[]} places
 */
export function placesTable(results, roots, places) {
  const lines = [
    `| Place | ${roots.map((n) => `${n} calls | ${n} ms, best | ${n} ms, median`).join(' | ')} |`,
    `| :-- | ${roots.map(() => '--: | --: | --:').join(' | ')} |`,
  ]
  for (const place of places) {
    const cells = roots.map((n) => {
      const e = results[n]?.[place]
      return e?.ms.length
        ? `${Math.max(...e.calls)} | ${msCell(Math.min(...e.ms))} | ${msCell(median(e.ms))}`
        : '- | - | -'
    })
    lines.push(`| ${place} | ${cells.join(' | ')} |`)
  }
  return lines
}

/**
 * Run a places file over one checkout or several. Writes `<out>/<root>-r0-<place>.png`, with two
 * roots or more `<out>/diff-<first>-<root>-<place>.png`, and `<out>/table.md` and
 * `<out>/results.json`. Returns the report; `errors` holds page errors and failed requests.
 * @param {PlacesSpec} spec
 * @param {PlacesOptions} options
 * @returns {Promise<PlacesReport>}
 */
export async function runPlaces(spec, options) {
  const log = options.log ?? console.log
  const deck = options.deck === true
  const width = options.width ?? (deck ? DECK.width : 1920)
  const height = options.height ?? (deck ? DECK.height : 1080)
  const cpu = options.cpu ?? (deck ? DECK.cpu : 1)
  const igpu = options.igpu ?? deck
  const rounds = options.rounds ?? 1
  const roots = options.roots
  const out = options.out
  const only = options.only ?? []
  const all = spec.trips.flatMap((t) => t.places)
  const unknown = only.filter((p) => !all.includes(p))
  if (unknown.length)
    throw new Error(`no such place: ${unknown.join(', ')} (have ${all.join(', ')})`)
  if (!(cpu >= 1)) throw new Error(`cpu must be 1 or more, not ${cpu}`)
  if (!Number.isInteger(rounds) || rounds < 1) throw new Error(`rounds must be 1 or more`)
  if (roots.length === 0) throw new Error('no roots')
  /** @param {string} p */
  const wanted = (p) => only.length === 0 || only.includes(p)
  const places = all.filter(wanted)
  fs.mkdirSync(out, { recursive: true })
  const canvas = spec.canvas ?? 'canvas'
  /** @type {string[]} */
  const errors = []
  /** @type {Record<string, Record<string, PlaceResult>>} */
  const results = {}
  let gpu = ''
  /** @type {string[]} */
  const warnings = []
  // What a plain run draws on, to hold a low-power run against.
  const plain = igpu
    ? await plainRenderer({
        ...(options.launchArgs ? { args: options.launchArgs } : {}),
        ...(options.channel ? { channel: options.channel } : {}),
      }).catch(() => '')
    : ''
  // Not launchGpuChrome: draw calls and stills are still true in software, and the table names the
  // renderer.
  const browser = await startChrome({
    igpu,
    ...(options.launchArgs ? { args: options.launchArgs } : {}),
    ...(options.channel ? { channel: options.channel } : {}),
  })
  try {
    /** @param {string} base */
    const open = async (base) => {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
      if (spec.stubFrames ?? true) await page.addInitScript(stubFrames)
      await page.addInitScript(countDraws)
      page.on('pageerror', (e) => errors.push(String(e)))
      page.on('response', (r) => {
        if (r.status() >= 400 && !/favicon\.ico$/.test(r.url()))
          errors.push(`${r.status()} ${r.url()}`)
      })
      await page.goto(new URL(spec.query ?? '', base).href, { timeout: 120_000 })
      // Polled on a timer: the page's animation frames may be stubbed out.
      await page.waitForFunction(spec.ready, null, { timeout: 90_000, polling: 100 })
      await installFrame(page, spec.frame)
      if (!gpu) {
        gpu = await gpuRenderer(page, canvas)
        log(
          `renderer: ${gpu || 'unnamed'}${igpu ? ` (asked for the low-power GPU; a plain run draws on ${plain || 'an unnamed GPU'})` : ''}`,
        )
        const w = igpu ? igpuWarning(plain, gpu) : null
        if (w) {
          warnings.push(w)
          log(`warning: ${w}`)
        }
      }
      return page
    }
    for (const { round, root } of passOrder(roots, rounds, options.warm ?? true)) {
      const name = round < 0 ? '_warm' : root.name
      const server = await serveRoot(root.dir, {
        ...(options.port ? { port: options.port } : {}),
        ...(spec.vite ? { configFile: spec.vite } : {}),
        allow: [options.cwd ?? process.cwd()],
      })
      try {
        // The warm-up runs the first trip only: the first page in a fresh Chrome runs slow.
        const trips = round < 0 ? spec.trips.slice(0, 1) : spec.trips
        for (const trip of trips) {
          if (!trip.places.some(wanted)) continue
          const page = await open(server.url)
          try {
            await trip.run(page, {
              wanted,
              visit: async (place) => {
                if (!trip.places.includes(place))
                  throw new Error(`visit(${place}): not in this trip's places`)
                if (!wanted(place)) return
                const m = await measurePlace(page, { ...spec.measure, canvas, cpu })
                if (round === 0) fs.writeFileSync(path.join(out, `${name}-r0-${place}.png`), m.png)
                log(
                  `${name} r${round} ${place.padEnd(10)} calls ${m.calls.join('/')}  ms ${m.ms.map((x) => x.toFixed(2)).join(' ')}`,
                )
                if (round < 0) return
                const byPlace = results[name] ?? {}
                results[name] = byPlace
                const entry = byPlace[place] ?? { calls: [], ms: [] }
                byPlace[place] = entry
                entry.calls.push(Math.max(...m.calls))
                entry.ms.push(...m.ms)
              },
            })
          } finally {
            await page.close()
          }
        }
      } finally {
        await server.close()
      }
    }
  } finally {
    await browser.close()
  }

  const names = roots.map((r) => r.name)
  const first = names[0]
  const diffs = diffStills(out, names, places)
  for (const d of diffs) if ('error' in d) errors.push(`still ${d.root} ${d.place}: ${d.error}`)
  const head = `Draw calls a frame (the most in ${spec.measure?.drawFrames ?? 6} frames) and frame time (ms: the best and the median of every run of ${spec.measure?.frames ?? 120} frames, ${spec.measure?.runs ?? 3} a place a round) at ${width}x${height}, ${rounds} round(s), CPU throttle ${cpu}x, on ${gpu || 'an unnamed GPU'}.`
  const table = [
    head,
    '',
    ...placesTable(results, names, places),
    '',
    ...(diffs.length
      ? [
          `Stills against ${first}: pixels that differ at all, their share, those off by more than 16 of 255, the largest difference.`,
          '',
          '| Place | Root | Pixels | Share | Over 16 | Max |',
          '| :-- | :-- | --: | --: | --: | --: |',
          ...diffs.map((d) =>
            'error' in d
              ? `| ${d.place} | ${d.root} | not compared: ${d.error} | | | |`
              : `| ${d.place} | ${d.root} | ${d.differ} | ${(100 * d.share).toFixed(3)}% | ${d.over} | ${d.max} |`,
          ),
        ]
      : []),
    ...warnings.flatMap((w) => ['', `Warning: ${w}`]),
  ].join('\n')
  fs.writeFileSync(path.join(out, 'table.md'), `${table}\n`)
  fs.writeFileSync(path.join(out, 'results.json'), `${JSON.stringify(results, null, 2)}\n`)
  return {
    results,
    table,
    diffs,
    errors: [...new Set(errors)],
    warnings,
    gpu,
    width,
    height,
    cpu,
  }
}
