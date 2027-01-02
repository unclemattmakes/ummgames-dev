# ummgames-dev

`@ummgames/dev` holds the tools every Uncle Matt Makes game shares, so a tool built for one game
is there for the next. It covers:

- **Capture:** record a game in virtual time.
- **Video:** cut trailers and store previews from an edit list.
- **Store art:** make covers and icons.
- **Site builds:** headers, a 404 page, licences and the app icon for a game's own site.
- **Portal builds:** a CrazyGames build checked against the upload rules, and an SDK adapter that
  plays on without the SDK.
- **3D assets:** shrink GLB files, and read meshopt-compressed ones.
- **Agent sessions:** share one GPU, and the CPU's test workers, between parallel sessions.
- **Configs:** start every game from one set of lint, type and test configs.

## Install

```sh
pnpm add -D github:unclemattmakes/ummgames-dev     # or: npm i -D github:unclemattmakes/ummgames-dev
pnpm exec umm-dev help                                     # or: npx umm-dev help
```

**Track `main`.** Games install the kit with no tag, so `pnpm update @ummgames/dev` moves a game
to the newest commit ([docs/upgrading.md](docs/upgrading.md)). The lockfile records the exact commit,
so nothing changes under a game until it updates. The repo is
public, so installing needs no credentials.

**Requirements:**
- pnpm 10 or 11, or npm 11.
- Node 22 or later.
- The media commands need `ffmpeg` and `ffprobe` on `PATH`.
- `umm-dev gltf` and `@ummgames/dev/gltf` need the glTF-Transform packages and meshoptimizer in
  the game ([docs/gltf.md](docs/gltf.md)).
- Capture and store art need a Chromium: Playwright's (`pnpm exec playwright install chromium`),
  or else an installed Chrome or Edge.

## Where to start

| You want to | Read |
|---|---|
| Add the kit to a new game | [docs/getting-started.md](docs/getting-started.md) |
| Replace a game's own copies of these tools | [docs/adopting.md](docs/adopting.md) |
| Brief an AI agent working in a game | [docs/agents.md](docs/agents.md) |
| Look something up | [docs/README.md](docs/README.md), the map of every page |
| Change the kit itself | [docs/maintaining.md](docs/maintaining.md) |

## Tools are linked, runtime code is copied

- **Linked tools.** Commands, Vite plugins, test helpers and config presets run from
  `node_modules`. None of them ships in a game's build, and nobody edits them in a game.
- **Copied runtime code.** Code that ships inside a game lives in `runtime/`: the splash, the dev
  palette and perf HUD, three.js draw-call merging, the gamepad profiles and stick shaping, the pure core of a procedural music
  sequencer (pitch, form, conductor, step clock) and its instruments, a sim's seeded random
  numbers, deterministic math and fixed step, a social kernel, a pixel UI's size, pictures, finishes
  and canvas brush ([docs/pixel-ui.md](docs/pixel-ui.md)), a site Worker's security headers, the core of a
  leaderboard server ([docs/board.md](docs/board.md)), a web portal's SDK adapter
  ([docs/portal.md](docs/portal.md)), an Electron shell for Steam, with optional Steamworks ([docs/desktop.md](docs/desktop.md)).
  - `umm-dev copy <path>` writes one of those files into the game. Line 1 is a header naming this
    repo, the version and the path, plus a hash of the body. From then on the game owns its copy.
  - `umm-dev drift` shows, for each copy, whether the game changed it and whether the installed
    kit has a newer version of it ([docs/runtime.md](docs/runtime.md)).

## Commands

Run `pnpm exec umm-dev help` for the list, and `umm-dev <command> --help` for a command's options.

| Command | What it does | Docs |
|---|---|---|
| `umm-dev capture` | Record shots of the game in virtual time: every frame exact, an mp4 per shot, contact sheets, `expect` checks | [media](docs/media.md) |
| `umm-dev cut` | Cut a video from an edit list: dissolves, wipes, speed, reverse, reframing, overlays, cards, music. `--print` works without ffmpeg | [media](docs/media.md) |
| `umm-dev store` | Make a store kit: capture, covers and icons from the game's own templates, preview cuts, a review sheet, checks against a storefront's preset, and a dated zip of the last kit | [media](docs/media.md) |
| `umm-dev loop` | Make a site loop: a silent 720p faststart mp4 and a poster, from a cut or a store preview | [media](docs/media.md) |
| `umm-dev loudness` | Meter audio: integrated LUFS, true peak, momentary max, checked against a target | [audio](docs/audio.md) |
| `umm-dev gltf` | Shrink GLB files in place: dedup, weld, prune, meshopt. Never joins meshes, so node and material names, extras and empty anchors survive | [gltf](docs/gltf.md) |
| `umm-dev blender` | Run a Python script in headless Blender; fail unless it reports what it built, since Blender exits 0 after a script error | [blender](docs/blender.md) |
| `umm-dev pixel-font` | Build a game's two pixel faces, three woff2 files, from text drawings; a game lays its own letters over the kit's | [pixel-ui](docs/pixel-ui.md) |
| `umm-dev pixel-icons` | Put a game's line icons on a pixel grid, as rows of letters, so one set of drawings serves | [pixel-ui](docs/pixel-ui.md) |
| `umm-dev portal` | Check a portal build in Chrome: the upload rules, other hosts, missing files, sockets, load time, SDK call order, and the game's own play steps | [portal](docs/portal.md) |
| `umm-dev making-of` | Check a making-of site in a real browser: shoot each toy, fail on a blank toy, a console error or an element past the screen's edge | [making-of](docs/making-of.md) |
| `umm-dev copy` | Copy a `runtime/` file or folder into the game, stamped with its version and hash | [runtime](docs/runtime.md) |
| `umm-dev drift` | Report how far each copy has moved, here and upstream (`--diff`, `--strict`) | [runtime](docs/runtime.md) |
| `umm-dev gpu` | Share one GPU between parallel sessions on the machine: run, status, wait, release | [agent](docs/agent.md) |
| `umm-dev cpu` | Show how the test suites running on the machine share its CPU: who has how many workers | [cpu](docs/cpu.md) |
| `umm-dev worktree` | Hydrate a new git worktree, or remove one without following its links | [agent](docs/agent.md) |
| `umm-dev merge` | Resolve markdown append and table-row conflicts, by hand or as a merge driver | [agent](docs/agent.md) |
| `umm-dev guard` | Repo guards: em dashes, CLAUDE.md size, a path denylist, git hooks | [guard](docs/guard.md) |
| `umm-dev decisions` | Decision IDs from the date and a slug, so parallel sessions never clash; a check that the log and every citation agree | [decisions](docs/decisions.md) |
| `umm-dev desktop` | `desktop check` drives a packaged desktop build and fails if the shell breaks: fullscreen keys, storage, saves, the window, Steam off | [desktop](docs/desktop.md) |
| `umm-dev steam-machine` | Put the packaged Windows build on a paired Steam Machine or Deck over the network, compare every file, and list it in Steam there; `--look`, `--run` | [desktop](docs/desktop.md) |
| `umm-dev steam` | `steam upload` stages the packaged Windows build and uploads it with SteamPipe; `--dry-run` stops before steamcmd | [steam](docs/steam.md) |
| `umm-dev tapes` | Session tapes, runs sent in pieces while they are played: a local sink that runs the game's stats Worker, pull the kept pieces, list the runs, join one into a tape | [tapes](docs/tapes.md) |
| `umm-dev perf` | `perf top` sums a CPU profile's self time by function; `perf places` measures draw calls, frame time and stills in each of the game's places, one checkout against another | [perf](docs/perf.md) |
| `umm-dev questions` | Retired 2026-12-03: lists what an old questions file still holds while a repo retires it | [questions](docs/answering.md) |

## Configuration

**Each game keeps its own settings** in `umm-dev.config.mjs` at its root. Every command reads only
its own section, so a game configures only the tools it uses.

```js
// @ts-check
import { defineConfig } from '@ummgames/dev'

export default defineConfig({
  capture: { debugGlobal: '__game' },
  runtime: { into: 'src' },
})
```

**`defineConfig` is typed.** With `// @ts-check` at the top, an editor flags an unknown section or
a mistyped key. `tsc` does too, once the game's tsconfig has `"allowJs": true` and lists
`umm-dev.config.mjs` in `include` ([docs/getting-started.md](docs/getting-started.md#3-take-the-presets)).
Each section's keys and defaults are in a "Config" table on its area's page:

| Section | Read by | Page |
|---|---|---|
| `capture`, `store`, `loop` | `capture`, `cut`, `store`, `loop` | [media.md](docs/media.md) |
| `gpu`, `worktree` | `gpu`, `worktree` | [agent.md](docs/agent.md) |
| `guard` | `guard` | [guard.md](docs/guard.md) |
| `runtime` | `copy`, `drift` | [runtime.md](docs/runtime.md) |
| `loudness` | `loudness` | [audio.md](docs/audio.md) |
| `desktop` | `desktop check`, `steam-machine` | [desktop.md](docs/desktop.md) |
| `steam` | `steam upload` | [steam.md](docs/steam.md) |
| `tapes` | `tapes` | [tapes.md](docs/tapes.md) |
| `pixelFont` | `pixel-font` | [pixel-ui.md](docs/pixel-ui.md) |
| `pixelIcons` | `pixel-icons` | [pixel-ui.md](docs/pixel-ui.md) |

The root is the nearest folder at or above the working directory that holds a `package.json`, so
commands work from a subfolder or from a git worktree. A section merges over the defaults one
level deep.

## Vite plugins and testing

```js
// vite.config.mjs
import { defineConfig } from 'vite'
import { headers, notFoundPage } from '@ummgames/dev/vite'

export default defineConfig({
  plugins: [headers({ immutableAssets: true }), notFoundPage()],
})
```

**Framing.** The headers refuse framing by any other origin. They are for the game's own site.

**Night mode.** `headers()` also puts `<meta name="darkreader-lock">` in each page's head, so Brave's
Night Mode does not repaint the game's menus.

**More plugins.** Licences, the app icon and a share card are plugins too, and so is the
loading splash's page side: `devSplash({ game })` writes its markup into `index.html` and
serves the brand portrait, so a game keeps neither. `refuseForeign(req, res)` guards a game's own
dev write endpoints against other sites' pages.

`@ummgames/dev/testing` has `headersFor(dist, pathname)`, which reads the headers Cloudflare
Pages would send from a build's `_headers`. See [docs/build.md](docs/build.md). It also has
`createD1()`, a D1 binding over `node:sqlite` for testing a board server
([docs/board.md](docs/board.md)).

**Web portals.** `vite build --mode portal` with `portalSdk`, `portalNoSelect`, `portalPrune`,
`portalSiteOnly` and `portalCheck` makes a folder CrazyGames takes as it is. `runtime/portal/` is
the SDK adapter the game calls, and `fakePortal` in `@ummgames/dev/testing` runs the build in
Playwright as the portal does. `umm-dev portal check` runs it in Chrome with the game's own
steps and gives a verdict. `portalLeaks` fails a site build that holds more portal-only names
than its baseline. See [docs/portal.md](docs/portal.md).

## Presets

```jsonc
// biome.json
{ "extends": ["@ummgames/dev/biome"], "files": { "includes": ["**", "!public"] } }
```

```jsonc
// tsconfig.json
{
  "extends": "@ummgames/dev/tsconfig",
  "compilerOptions": { "types": ["vite/client"], "paths": { "@/*": ["./src/*"] } },
  "include": ["src/**/*", "tests/**/*"]
}
```

```ts
// vitest.config.ts
export default defineConfig(vitestConfig({ root: import.meta.url }))
// playwright.config.ts
export default defineConfig(playwrightConfig({ device: devices['Desktop Chrome'], port: 5180 }))
```

`vitestConfig` comes from `@ummgames/dev/vitest`, and `playwrightConfig` from
`@ummgames/dev/playwright`. See [docs/presets.md](docs/presets.md).

## Libraries

`@ummgames/dev/media` is the code behind the media commands: the capture clock, the edit-list
validator and planner, the store checks. `@ummgames/dev/audio` is the loudness meter and a mix bus, for meters
that run inside a game's own tools. `@ummgames/dev/gltf` is a glTF-Transform `NodeIO` with both
meshopt codecs, the shrink pass behind `umm-dev gltf`, and a decoder for KHR_meshopt_compression
GLBs; its glTF packages are optional peers a game adds itself ([docs/gltf.md](docs/gltf.md)).
`@ummgames/dev/making-of` is a making-of site's build plugin and its source pass, which quotes
numbers and code from the game's source; `typescript` is an optional peer a game adds itself
([docs/making-of.md](docs/making-of.md)).
`@ummgames/dev/perf` is the code behind `umm-dev perf`: a places run, a Vite server per checkout,
`launchGpuChrome` (the browser for any tool that draws the game), a draw counter and a pixel diff
([docs/perf.md](docs/perf.md)).
`@ummgames/dev/desktop` is the linked half of the desktop shell: the electron-builder config (with
Steam's packages when asked), the check that drives the packaged exe, and `steamMachine`, the way to a paired Steam
Machine for a game's own tools; `runtime/desktop/` is the shell a game copies
([docs/desktop.md](docs/desktop.md)).
`@ummgames/dev/voice` is the shared half of a game's voice tools: ElevenLabs requests with the key
read in one place, Scribe transcripts, the best of a few seeds by its words, ffmpeg cuts for spoken
and sung takes, and bins of pieces for the page. `runtime/audio/voice.ts` is the player a game
copies to say them ([docs/voice.md](docs/voice.md)).
`@ummgames/dev/sfx` makes and ships a game's generated sound effects and music: takes from a
prompt table kept in a manifest, checks, hits sliced from a take, pitch, peak-matching, loops baked
on the beat, stings trimmed. `runtime/audio/samples.ts` is the player a game copies to pick a piece
of each sound ([docs/sfx.md](docs/sfx.md)).
`@ummgames/dev/stats` is a play stats report's shared half: day ranges, pulling a bucket's days
with rclone, grouping kept batches into sessions, and the arrivals rows for page loads counted
before their first input. `runtime/stats/` is the page's queue, the
batch check and the Worker a game copies ([docs/stats.md](docs/stats.md)). The same folder holds
session tapes: a run's inputs sent in pieces while it is played and kept by the same Worker, so a
run the player left can be played again ([docs/tapes.md](docs/tapes.md)).
`@ummgames/dev/playtest` is a simulated playtest: fictional players from weighted archetypes play
a game's deterministic sim through its bot under a model of attention, plus probes for dead
stretches and for run length with each verb turned off ([docs/playtest.md](docs/playtest.md)).
`runtime/sim/pacing.ts` is a host that reads how a run feels and says when the game should bring a
change, a surge or some help ([docs/pacing.md](docs/pacing.md)).
`runtime/sim/social.ts` is a social kernel: trust, closeness and favours between agents on one
graph, changed only by sharing a place and by what one does to another, with opinions passed on
between those who meet ([docs/runtime.md](docs/runtime.md#socialts)).

## For AI agents

Agents working in a game that uses the kit should follow [docs/agents.md](docs/agents.md). It has
a block to paste into the game's `CLAUDE.md`. Agents changing this repo follow its
[CLAUDE.md](https://github.com/unclemattmakes/ummgames-dev/blob/main/CLAUDE.md) and
[docs/maintaining.md](docs/maintaining.md).

## Versions

Releases are tags that never move; every one is listed in [CHANGELOG.md](CHANGELOG.md). Moving a
game to the newest kit is covered in [docs/upgrading.md](docs/upgrading.md).

## Licence

MIT. See [LICENSE](LICENSE).
