// @ts-check
/**
 * `@ummgames/dev/perf`: perf tools that drive the real game. A places run (draw calls, frame
 * time and stills in each of a game's places, one checkout against another), the pieces it is
 * made of for a game's own tools (a Vite server per checkout, Chrome on the GPU, a draw counter,
 * a pixel diff), and the CPU profile summary behind `umm-dev perf top`. See docs/perf.md.
 */

export { decodePng, diffPixels, diffPngs } from './pixels.mjs'
export {
  assertGpu,
  CPU_LAUNCH_ARGS,
  countDraws,
  DECK,
  diffStills,
  FRAME_BUDGET_MS,
  GPU_LAUNCH_ARGS,
  gpuRenderer,
  IGPU_LAUNCH_ARGS,
  igpuWarning,
  installFrame,
  launchGpuChrome,
  measurePlace,
  median,
  pageSource,
  parseRoots,
  passOrder,
  placesTable,
  plainRenderer,
  runPlaces,
  serveRoot,
  stubFrames,
} from './places.mjs'
export { formatTop, selfTime } from './profile.mjs'
