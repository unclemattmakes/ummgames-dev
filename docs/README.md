# Docs

## Start here

| You want to | Read |
|---|---|
| Add the kit to a new game | [getting-started.md](getting-started.md) |
| Replace a game's own copies of these tools | [adopting.md](adopting.md) |
| Move a game to a newer version | [upgrading.md](upgrading.md) |
| Brief an AI agent working in a game | [agents.md](agents.md), with a block to paste into the game's `CLAUDE.md` |
| Fix an error | [troubleshooting.md](troubleshooting.md) |
| Know what is broken right now, and how to work around it | [known-issues.md](known-issues.md) |
| Change the kit itself | [maintaining.md](maintaining.md), and the repo's [CLAUDE.md](https://github.com/unclemattmakes/ummgames-dev/blob/main/CLAUDE.md) |

## By area

| Area | Page | Linked or copied |
|---|---|---|
| Capture, trailers, store art, site loops | [media.md](media.md) | linked: `umm-dev capture`, `cut`, `store`, `loop`; `@ummgames/dev/media` |
| Headers, 404, licences, app icon, the splash's markup and portrait | [build.md](build.md) | linked: `@ummgames/dev/vite`, `@ummgames/dev/testing` |
| A web portal build (CrazyGames): build plugins, the SDK adapter, a fake portal for Playwright | [portal.md](portal.md) | linked: `@ummgames/dev/vite`, `fakePortal` in `@ummgames/dev/testing`; copied: `runtime/portal/` |
| GPU lease, worktrees, merge drivers | [agent.md](agent.md) | linked: `umm-dev gpu`, `worktree`, `merge` |
| Test suites from parallel sessions sharing one CPU | [cpu.md](cpu.md) | linked: `cpuPool` in `@ummgames/dev/vitest`, `umm-dev cpu` |
| Repo guards and git hooks | [guard.md](guard.md) | linked: `umm-dev guard` |
| Decision IDs parallel sessions cannot both take, and a check of the log and its citations | [decisions.md](decisions.md) | linked: `umm-dev decisions` |
| Answering agents' questions files (retired 2026-12-03), and the answers file they read back | [answering.md](answering.md) | linked: `umm-dev questions` |
| Runtime copies and drift; the dev palette, splash, pad profiles, music sequencer core, a sim's random numbers, math, fixed step and social kernel | [runtime.md](runtime.md) | copied: `umm-dev copy`, `drift`; `runtime/` |
| Leaderboard servers on a Worker and D1: rate limits, blocks, admin routes; a D1 test shim | [board.md](board.md) | copied: `runtime/board/`; linked: `createD1` in `@ummgames/dev/testing` |
| A making-of site: pages, toys, numbers and code quoted from the source | [making-of.md](making-of.md) | linked: `umm-dev making-of`, `@ummgames/dev/making-of`, `createImportGraph` in `@ummgames/dev/testing`; copied: `runtime/making-of/` |
| Perf probes: frame times on a throttled phone, cold loads, CPU profiles; draw calls, frame time and stills by place, one checkout against another; fewer draw calls | [perf.md](perf.md) | linked: `perfConfig` in `@ummgames/dev/playwright`, `measureFrames` and friends in `@ummgames/dev/testing`, `umm-dev perf`, `@ummgames/dev/perf`; copied: `runtime/dev/perf-handle.ts`, `runtime/render/bake.ts`, `runtime/render/merge.ts` |
| A desktop build for Steam: the Electron shell, saves as files, fullscreen, Steamworks (achievements, stats, Rich Presence, Timeline), the electron-builder config, a check of the packaged exe, and the build on a paired Steam Machine or Deck | [desktop.md](desktop.md) | copied: `runtime/desktop/`; linked: `desktopBuilder`, the check and `steamMachine` in `@ummgames/dev/desktop`, `umm-dev desktop`, `umm-dev steam-machine` |
| Uploading the desktop build to Steam with SteamPipe | [steam.md](steam.md) | linked: `umm-dev steam upload` |
| A world drawn curved over a flat sim: a globe by default, or a rule of the game's own; uniforms, shadows, culling, pointer picking | [bend.md](bend.md) | copied: `runtime/render/globe.ts`, `runtime/render/bend.ts` |
| A documentary camera that films a living scene by itself: shot sequence, framing, fades, limits | [director.md](director.md) | copied: `runtime/director/` |
| A host that reads how a run feels and calls for a change, a surge, help or a boost, after Left 4 Dead's director | [pacing.md](pacing.md) | copied: `runtime/sim/pacing.ts`, `runtime/dev/pace-hud.ts` |
| A 16-bit console game's UI: one pixel size, two drawn faces, pictures as letters, gauges, keys, paper, metal type, little people who cheer on a card, line icons put on a pixel grid, and a brush that draws it on a canvas for a share card | [pixel-ui.md](pixel-ui.md) | linked: `umm-dev pixel-font`, `umm-dev pixel-icons`; copied: `runtime/ui/` |
| Biome, TypeScript, Vitest, Playwright | [presets.md](presets.md) | linked: `@ummgames/dev/biome`, `/tsconfig`, `/vitest`, `/playwright` |
| Loudness | [audio.md](audio.md) | linked: `umm-dev loudness`; `@ummgames/dev/audio` |
| Voice: ElevenLabs takes, transcripts, cuts, bins; the page's voice player | [voice.md](voice.md) | linked: `@ummgames/dev/voice`; copied: `runtime/audio/voice.ts` |
| Generated sound effects and music: takes from a prompt table, checks, slices, pitch, loops baked on the beat; the page's sample player | [sfx.md](sfx.md) | linked: `@ummgames/dev/sfx`; copied: `runtime/audio/samples.ts` |
| Play stats: events from the page to a Worker and R2, and the report's days and sessions | [stats.md](stats.md) | copied: `runtime/stats/`; linked: `@ummgames/dev/stats` |
| Session tapes: a run sent in pieces while it is played, kept by the stats Worker, so a run the player left can be played again | [tapes.md](tapes.md) | copied: `runtime/stats/tape-chunk.ts`, `tape-upload.ts`, `tape-worker.ts`; linked: `umm-dev tapes` |
| A simulated playtest: fictional players through a game's real sim and bot; dead stretches and verb ablation | [playtest.md](playtest.md) | linked: `@ummgames/dev/playtest` |
| GLB optimizing, meshopt decoding | [gltf.md](gltf.md) | linked: `umm-dev gltf`; `@ummgames/dev/gltf` |
| Art built by a script in headless Blender, with a run that fails unless the script reports a build | [blender.md](blender.md) | linked: `umm-dev blender` |

**Linked** code runs from `node_modules` and never ships in a game's build; nobody edits it in the
game. **Copied** code ships inside the game, so it is copied in with a header and owned by the
game from then on.

## How every area page is laid out

The same order everywhere, so a reader can jump straight to the part they need:
1. what it is for;
2. Quick start;
3. one section per command or export, with an options table;
4. a Config table per section of `umm-dev.config.mjs`;
5. file formats;
6. how it works;
7. Troubleshooting;
8. For agents.

## Reading order for an agent new to a game

1. The game's `CLAUDE.md`, for the block from [agents.md](agents.md).
2. The game's `umm-dev.config.mjs`, for what is configured.
3. `pnpm exec umm-dev <command> --help`, for the command it is about to run.
4. The area page's "Config", "Troubleshooting" and "For agents" sections.

These docs ship inside the package, at `node_modules/@ummgames/dev/docs/`. A game always has the
docs for the exact version it pins.
