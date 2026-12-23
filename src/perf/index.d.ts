/**
 * `@ummgames/dev/perf`: perf tools that drive the real game. A places run (draw calls, frame
 * time and stills in each of a game's places, one checkout against another), the pieces it is
 * made of, a pixel diff, and the CPU profile summary behind `umm-dev perf top`. Needs Playwright
 * and Vite in the game. See docs/perf.md.
 */
import type { Browser, Page } from 'playwright'
import type { CpuProfile, SelfTimeRow } from '../testing/index.js'

// -- a places file ------------------------------------------------------------------------------

/** What a trip's `run` is handed besides the page. */
export interface TripTools {
  /** Measure here as `place`, when it is wanted; else nothing. Throws for a place not in the trip. */
  visit(place: string): Promise<void>
  /** True when `place` is measured on this run (`--only`): skip the walk to one that is not. */
  wanted(place: string): boolean
}

/** One page load that visits some places in order: a day's walk, say, or an outing. */
export interface Trip {
  /** The places this trip visits, in order. Names are the game's own, unique across trips. */
  places: readonly string[]
  /**
   * Drive the game from one place to the next, calling `visit(place)` at each. The page is loaded
   * and ready; its own animation frames do not run (`stubFrames`), so the game moves only when
   * the trip steps it. Throw to fail the run.
   */
  run(page: Page, tools: TripTools): Promise<void>
}

/** How each place is measured. */
export interface Measure {
  /** Seconds a frame. Default 1/60. */
  dt?: number
  /** Frames whose draw calls are counted; the most is kept. Default 6. */
  drawFrames?: number
  /** Timed runs a place a round. Default 3. */
  runs?: number
  /** Frames a run. Default 120. */
  frames?: number
  /** Untimed frames before each run. Default 10. */
  warmFrames?: number
  /** The canvas to read, as a selector. Default `'canvas'`. */
  canvas?: string
  /** The CPU throttle while frames are timed. Default 1, none. */
  cpu?: number
}

/** A places file's default export: how to load the game, step it, and reach each place. */
export interface PlacesSpec {
  /** Appended to each root's URL: `'?fresh=1&mute=1'`. Default `''`. */
  query?: string
  /** A page function, true once the game is ready to be driven: `() => window.__game !== undefined`. */
  ready: () => unknown
  /**
   * A page function that steps the game `dt` seconds and draws one frame:
   * `(dt) => window.__game.frame(dt)`. Its source is sent to the page, so it can use nothing from
   * the places file.
   */
  frame: (dt: number) => unknown
  /** The game's canvas, as a selector. Default `'canvas'`. */
  canvas?: string
  /** The Vite config file in each root. Default: Vite's own lookup. */
  vite?: string
  /** Stub out the page's own animation frames. Default true. */
  stubFrames?: boolean
  /** How each place is measured. */
  measure?: Omit<Measure, 'canvas' | 'cpu'>
  /** The page loads, in order. */
  trips: readonly Trip[]
}

// -- a places run -------------------------------------------------------------------------------

/** One checkout: a name for the table and files, and its root. */
export interface PlacesRoot {
  name: string
  dir: string
}

export interface PlacesOptions {
  /** The checkouts, first the one the others' stills are held against. */
  roots: readonly PlacesRoot[]
  /** Where stills, diffs, `table.md` and `results.json` go. */
  out: string
  /** Rounds; from 2 the roots alternate. Default 1. */
  rounds?: number
  /** The viewport. Default 1920x1080, or 1280x800 with `deck`. */
  width?: number
  height?: number
  /** The CPU throttle while frames are timed. Default 1, or 2 with `deck`. */
  cpu?: number
  /** Chrome on the low-power GPU. Default false, or true with `deck`. */
  igpu?: boolean
  /** A Deck-class machine: `DECK`'s size, throttle and GPU, each unless given. */
  deck?: boolean
  /** Only these places. Default all. */
  only?: readonly string[]
  /** The first port tried for each root's server. Default 5173. */
  port?: number
  /** More Chrome flags. */
  launchArgs?: string[]
  /** A Playwright channel. Default: Chrome, then Edge, then Playwright's Chromium. */
  channel?: string
  /** A warm-up pass of the first trip on the first root, unrecorded. Default true. */
  warm?: boolean
  /** The game's root, which each server may also serve from. Default the working directory. */
  cwd?: string
  /** Where progress lines go. Default `console.log`. */
  log?: (line: string) => void
}

/** A place's numbers for one root, over every round. */
export interface PlaceResult {
  /** The most draw calls in a frame, one a round. */
  calls: number[]
  /** Every timed run's milliseconds a frame. */
  ms: number[]
}

/** One root's still of one place against the first root's. */
export type StillDiff =
  | { place: string; root: string; differ: number; share: number; over: number; max: number }
  | { place: string; root: string; error: string }

export interface PlacesReport {
  /** `results[root][place]`. */
  results: Record<string, Record<string, PlaceResult>>
  /** The markdown written to `table.md`. */
  table: string
  /** Each other root's first-round stills against the first root's; a pair that could not be compared carries its `error`. */
  diffs: StillDiff[]
  /** Page errors, failed requests and stills not compared, each once. */
  errors: string[]
  /** Said once in the log and at the end of `table.md`: a low-power run on the plain run's GPU. */
  warnings: string[]
  /** The GPU the canvas drew with. */
  gpu: string
  width: number
  height: number
  cpu: number
}

/**
 * Run a places file over one checkout or several: each root served by its own Vite dev server
 * and played in one Chrome. Writes `<out>/<root>-r0-<place>.png`, `diff-<first>-<root>-<place>.png`,
 * `table.md` and `results.json`.
 */
export declare function runPlaces(spec: PlacesSpec, options: PlacesOptions): Promise<PlacesReport>

/** A Deck-class machine: 1280x800, the CPU throttled 2x, the low-power GPU. */
export declare const DECK: Readonly<{ width: 1280; height: 800; cpu: 2; igpu: true }>
/** 1000 / 60: a frame over this is under 60 a second, and the table marks it `(over)`. */
export declare const FRAME_BUDGET_MS: number
/** `--enable-gpu`, `--ignore-gpu-blocklist`, and on Windows `--use-angle=d3d11`. */
export declare const GPU_LAUNCH_ARGS: readonly string[]
/**
 * `--force_low_power_gpu`, `--use-webgpu-power-preference=force-low-power`. Chrome honours the
 * first on macOS only; on Windows, Windows picks Chrome's GPU.
 */
export declare const IGPU_LAUNCH_ARGS: readonly string[]
/** `--use-angle=swiftshader`, `--enable-unsafe-swiftshader`: draw in software on purpose. */
export declare const CPU_LAUNCH_ARGS: readonly string[]

// -- the pieces ---------------------------------------------------------------------------------

export interface GpuChromeOptions {
  /**
   * Draw in software (SwiftShader) on purpose, for a short run. It needs no GPU lease, but it is far
   * slower and takes most of the machine's threads while the page is open. Default false.
   */
  cpu?: boolean
  /** Ask for the low-power GPU (`IGPU_LAUNCH_ARGS`). Ignored with `cpu`. Default false. */
  igpu?: boolean
  /** More Chrome flags, after the kit's. */
  args?: string[]
  /** A Playwright channel. Default: Chrome, then Edge, then Playwright's Chromium. */
  channel?: string
  /** Default true. */
  headless?: boolean
}

/**
 * The browser a game's tools open, drawing on the GPU: the machine's Chrome, then Edge, then
 * Playwright's Chromium. Throws when WebGL would draw in software, unless `cpu` asks for that.
 * Run it under the GPU lease, or with `cpu` without one.
 *
 *   const browser = await launchGpuChrome({ cpu: process.argv.includes('--cpu') })
 */
export declare function launchGpuChrome(options?: GpuChromeOptions): Promise<Browser>
/** For a browser launched some other way: returns it, or closes it and throws if it has no GPU. */
export declare function assertGpu<B extends Pick<Browser, 'newPage' | 'close'>>(
  browser: B,
): Promise<B>
/** A checkout served by its own Vite dev server, on `port` (default 5173) or the next free one. */
export declare function serveRoot(
  dir: string,
  options?: { port?: number; configFile?: string; allow?: string[] },
): Promise<{ url: string; close: () => Promise<void> }>
/** An init script (`page.addInitScript(stubFrames)`): the page's own animation frames never run. */
export declare function stubFrames(): void
/** An init script: `window.__draws` counts every WebGL and WebGL2 draw call. */
export declare function countDraws(): void
/** A function's source as an expression the page can evaluate; a method becomes a `function`. */
export declare function pageSource(fn: (...args: never[]) => unknown): string
/** Put a places file's `frame` on the page, for `measurePlace`. */
export declare function installFrame(page: Page, frame: PlacesSpec['frame']): Promise<unknown>
/** Measure where the page stands: a still of the canvas, draw calls, and frame times, sorted. */
export declare function measurePlace(
  page: Page,
  options?: Measure,
): Promise<{ png: Buffer; calls: number[]; ms: number[] }>
/** The renderer the canvas draws with, as WebGL names it; `''` without a WebGL canvas. */
export declare function gpuRenderer(page: Page, canvas?: string): Promise<string>

/** The renderer a plain GPU Chrome draws with, on a blank canvas. */
export declare function plainRenderer(options?: {
  args?: string[]
  channel?: string
}): Promise<string>

/** A warning when a low-power run drew on the same GPU as a plain one, else null. */
export declare function igpuWarning(plain: string, low: string): string | null

/**
 * Each other root's first-round stills (`<out>/<root>-r0-<place>.png`) against the first root's,
 * writing the diff pictures. A pair that cannot be compared is recorded with its error.
 */
export declare function diffStills(out: string, names: string[], places: string[]): StillDiff[]
/** `name=dir,name=dir`, each dir from `cwd`. A bare dir is named for its folder. */
export declare function parseRoots(list: string, cwd: string): PlacesRoot[]
/** The passes in order: a warm-up (round -1) on the first root, then the rounds, alternating from 2. */
export declare function passOrder<T>(
  roots: readonly T[],
  rounds: number,
  warm?: boolean,
): { round: number; root: T }[]
/** The middle value; the mean of the middle two for an even count. NaN for none. */
export declare function median(xs: readonly number[]): number
/** The table's lines: per place, each root's most calls and best and median milliseconds. */
export declare function placesTable(
  results: Record<string, Record<string, PlaceResult>>,
  roots: readonly string[],
  places: readonly string[],
): string[]

// -- pixels -------------------------------------------------------------------------------------

/** An image as RGBA bytes, four a pixel, row by row. */
export interface Rgba {
  width: number
  height: number
  data: Uint8Array
}

/** Two images compared. A pixel's difference is its largest over red, green and blue. */
export interface PixelDiff {
  /** Pixels that differ at all. */
  differ: number
  /** Pixels that differ by more than the threshold. */
  over: number
  /** The largest difference, 0 to 255. */
  max: number
  total: number
  /** `differ / total`. */
  share: number
  /** The first image dimmed to grey, each pixel that differs in magenta, brighter the bigger. */
  image: Rgba
}

/** Decode a PNG: 8-bit, not interlaced, grey or RGB with or without alpha. Throws on anything else. */
export declare function decodePng(bytes: Uint8Array): Rgba
/** Compare two images of one size. `threshold` default 16. */
export declare function diffPixels(a: Rgba, b: Rgba, options?: { threshold?: number }): PixelDiff
/** Two PNGs compared, with the diff picture as PNG bytes. */
export declare function diffPngs(
  a: Uint8Array,
  b: Uint8Array,
  options?: { threshold?: number },
): Omit<PixelDiff, 'image'> & { png: Buffer }

// -- CPU profiles -------------------------------------------------------------------------------

export type { CpuProfile, SelfTimeRow } from '../testing/index.js'
/** Sum a profile's self time by function, most first. */
export declare function selfTime(profile: CpuProfile): { rows: SelfTimeRow[]; totalMs: number }
/** The top `n` (default 20) rows as text, and a total line: what `umm-dev perf top` prints. */
export declare function formatTop(
  summed: { rows: SelfTimeRow[]; totalMs: number },
  n?: number,
): string
