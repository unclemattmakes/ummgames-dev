# Changelog

## 0.45.0 (2027-01-01)

A desktop build goes to a paired Steam Machine or Deck with one command.

- **New: `umm-dev steam-machine`.** It sends the packaged Windows build as Title Upload in Valve's SteamOS Devkit Client
  does, compares every file by checksum, and lists it in Steam there for Proton Stable. It refuses while the game runs.
  `--look` changes nothing. `--run` starts the title, and is refused while any game runs.
- **New: the machine's address is remembered once for the PC,** in `~/.umm-dev/steam-machine.txt`, not in each game.
- **New: `steamMachine` in `@ummgames/dev/desktop`,** for a game's own tools: run a command there, or bring files back.
- **New config: `desktop.devkitTitle`,** the title's name on the machine. The default is the exe's name without `.exe`.
- **Docs:** [docs/desktop.md](docs/desktop.md#umm-dev-steam-machine).
- **To take it:** nothing to change. A game with `desktop.exe` set has the command. Pair the machine in Valve's client, then
  run it once with `--look --at <address>`. A game with an upload script of its own can delete it: a title of the same
  name is updated in place and keeps its saves.

## 0.44.0 (2026-12-30)

`umm-dev gltf optimize` keeps material names, can keep UVs, and keeps the tagged materials it said it kept. That clears
the three glTF lines from the known issues.

- **Fixed: materials that differ only in name are no longer merged.** A loader that told a glowing part by its material's
  name, or swapped each kind for its own, found one of the two. Identical meshes and textures are still merged.
- **New: `--keep-attributes`** (`keepAttributes: true`) keeps vertex data nothing in the file uses, such as the UVs of a
  model the game textures in code. Dropping them is still the default, because they are large. The command now says how
  many parts lost some, and `optimizeGlb` returns `attributesDropped`.
- **Fixed: an unused material that carries `extras` is kept**, as the docs said. `--no-keep-extras` drops it.
- **Docs:** [docs/gltf.md](docs/gltf.md).
- **To take it:** nothing to change in a game. A model with materials of the same values under different names has more
  materials after its next export, so a game that draws once per material should merge them by what it makes of the name.
  Every other file comes out byte for byte as 0.43.0 made it.

## 0.43.0 (2026-12-30)

`umm-dev gltf optimize` no longer flattens a model that is quantized already, or loses the empty nodes a game places
things by.

- **Fixed: shapes folded up to a point.** Positions that were whole numbers already (KHR_mesh_quantization: shorts, with
  the scale on the node) were scaled to between -1 and 1 and rounded back into shorts, so each became -1, 0 or 1. Bytes
  came out at the wrong size instead. Both are now stored exactly as they came, and their nodes are not touched.
- **Fixed: empty nodes were dropped** unless they carried `extras`. A wheel's or a lamp's anchor, with a name and a place,
  now stays. `--no-keep-empties` (`keepEmpties: false`) drops them as before.
- **New: `--keep-origins`** (`keepOrigins: true`) leaves every node's position, turn and scale alone, and puts the mesh on
  an unnamed child. Without it a node's origin still moves to the middle of its mesh, because games take the mesh by its
  node's name. The command now says how many moved, and `optimizeGlb` returns `originsMoved`.
- **Changed: `--no-keep-extras` alone no longer drops empty nodes.** Pass `--no-keep-empties` with it.
- **Docs:** [docs/gltf.md](docs/gltf.md), "Where a node's origin goes", and three known issues of the same command.
- **To take it:** nothing to change in a game. Files with no empty nodes and no quantized input come out byte for byte as
  they did. A model that lost its anchors, or its shape, has to be exported and optimized again.

## 0.42.0 (2026-12-29)

The globe costs less to draw.

- **Faster in `runtime/render/globe.ts`: the rule is worked out once a vertex.** It was three times, at the corners of the
  face a vertex is on.
- **New: `setGlobe({ eye })` and `behindGlobe(sphere)`.** Given the camera, the cull drops what is wholly behind the world.
- **Changed: `CELL` is 0.5, and a face has no diagonal.** Ground cut with 0.41.0's `cutToGlobe` when the page loads is cut
  for the new faces with no change.
- **To take it:** `umm-dev copy --force render/globe.ts`, and pass `eye: camera.position` once the camera is placed. A
  base ground that moved by whole `CELL`s can move by whole metres.

## 0.41.0 (2026-12-29)

A curved world is a globe by default, with no flat middle.

- **New in `runtime/`: `render/globe.ts`, the default curve.** The world wrapped round a ball that touches the ground where
  the camera looks, on top of `render/bend.ts`. With it come the rule in JavaScript, culling by where things are drawn, a
  press on the ground, and `cutToGlobe`, which keeps thin sheets of ground from passing through each other.
- **Docs: no flat middle.** The kit's example had a flat disc in the middle of the curve. It warps oddly in motion, and
  [docs/bend.md](docs/bend.md#no-flat-middle) says why. The quick start is the globe now.
- **To take it:** nothing changes in a game with a curve of its own. To move to the globe, `umm-dev copy render/globe.ts`
  beside your `bend.ts`, and take your old rule and culling out.

## 0.40.0 (2026-12-26)

Recordings of play are deleted from the developer's machine too, when the privacy page says they are.

- **Changed: `umm-dev tapes pull`, `list` and `get` first delete copies older than `tapes.keepDays`, 30 by default.**
  The bucket's lifecycle rule deleted the originals, and nothing deleted what `pull` and `get` had copied. That is the
  day folders in `tapes.cache`, and in `tapes.out` the files named after a run. They say so on stderr. `0` keeps all.
- **Fixed in `runtime/stats/worker.ts` and `tape-worker.ts`: the size limit counts bytes.** With no `Content-Length`
  it counted characters, so a body of 64 Ki characters could be three times the limit.
- **To take it:** update the kit. If your privacy page names other days, set `tapes.keepDays`. Then
  `umm-dev copy --force stats/worker.ts` and `stats/tape-worker.ts`, which reach players with the Worker's next deploy.
- **Docs:** [docs/tapes.md](docs/tapes.md#umm-dev-tapes).

## 0.39.0 (2026-12-26)

Brave's Night Mode on iPhone no longer repaints a game's menus.

- **New in `headers()`: Dark Reader's lock tag.** Night Mode is the Dark Reader library, which turned a site's orange
  brown and its yellow buttons olive and left the pictures alone. It skips a page whose head has
  `<meta name="darkreader-lock">`, so `headers()` now puts that tag first in the head of every page Vite builds. A page
  that has it gets no second one. `darkReaderLock: false` leaves it out.
- **`notFoundPage()`** writes the tag into its page too.
- **New: `DARK_READER_LOCK` and `hasDarkReaderLock(html)`**, for a page Vite does not build.
- **To take it:** update the kit, build and deploy. A game that calls `headers()` changes nothing. One that does not,
  or that has its own `.html` in `public/`, adds the tag to that page's head by hand.
- **Docs:** [docs/build.md](docs/build.md#headersoptions-_headers).

## 0.38.1 (2026-12-26)

- **Changed: a playtest page's sessions are read back under the site `playtest-page`, not `playtest`** (0.38.0).
  Games already kept the runs of their own dev servers under `playtest`, so a report could not tell a stranger from
  the developer. The ids and their ending are the same.
- **To take it:** `umm-dev copy --force stats/batch.ts`.

## 0.38.0 (2026-12-26)

A playtest page can hand a game its session id, so a stranger's answer, stats and recording are read together.

- **New in `runtime/stats/client.ts`: `playtestId()` and `pageSessionId()`.** A page that gives strangers a game to
  try opens it at `#playtest=<id>`. The game calls `pageSessionId()` in place of `sessionId()` and gets that id
  once; a reload gets one of its own.
- **New in `runtime/stats/batch.ts`: `PLAYTEST_MARK`, `PLAYTEST_SITE` and `isPlaytestSid()`.** The id's last eight
  characters say it is a playtest, so there is no new field and no Worker to deploy.
- **Changed: `parseStored` and `umm-dev tapes list` give such a session the site `playtest`.** A report by site no
  longer counts it with the game's own visitors. No id made before this ends in the mark, but for one in four
  billion.
- **New in `@ummgames/dev/stats`:** the same three names, for a tool with no game's copy.
- **To take it:** `umm-dev copy --force stats/batch.ts` and `stats/client.ts`, then call `pageSessionId()` once where
  the game called `sessionId()`.
- **Docs:** [docs/stats.md](docs/stats.md#playtests).

## 0.37.0 (2026-12-25)

The pixel UI on a canvas, for a picture that leaves the page. Two games had drawn it for themselves.

- **New: `runtime/ui/pixel-brush.ts`**. A share card or a clip's titles cannot use `pixel-ui.css`, because a
  recording does not see the page. `brush` draws words in the two faces, metal type, paper, a window with
  its plate, flat boxes, pictures from `pixel-grid.ts`, a strip of one, tiles, and labels in rows. Everything
  is in whole card pixels. `wrap` and `balance` break a line, and `loadFaces` says when a face is missing. The game
  passes its faces, its colours and its pictures: the file has none.
- **Held to the page:** a slow test draws the paper, a window, plain words and metal by the sheet and by the
  brush, and compares the two pictures pixel for pixel.
- **Different from the games' own copies:**
  - Every word is placed by the top of its capitals, which are 12 rows of a line of 20. One copy counted 14, so
    its tall words sat a row low; the other placed words by the baseline.
  - The corners of a paper and of a window are the page's.
  - A metal band has a height of its own, so steel can be drawn as well as gold.
  - Labels in rows keep room for the count of what is left out, on a row that starts with a long one too.
- **Found on the way:** a GPU softens canvas type of about 160 to 320 pixels on every side. A card that is drawn
  once and saved asks for `getContext('2d', { willReadFrequently: true })`.
- **To take it:** `umm-dev copy ui/pixel-brush.ts`. It needs `ui/pixel-grid.ts` beside it.
- **Docs:** [docs/pixel-ui.md](docs/pixel-ui.md#runtimeuipixel-brushts).

## 0.36.0 (2026-12-23)

The pixel UI gets its people: little figures who stand on a card and cheer, wait or slump with what it
says. With them come the other pieces a second game had drawn for itself.

- **New: `pixel-people.ts`, `pixel-crew.ts` and `pixel-people.css`** in `runtime/ui/`. A person from a mood, a
  hat, a thing in the hand and a look; `lookOf(seed)` for one of 216 people who is always the same for a
  seed; a portrait for a licence. They stand on a card, on a podium or beside a bubble, at the size there is
  room for. A title that hops in letter by letter, and confetti.
- **New: `umm-dev pixel-icons`**, and `pixel-icon.ts` to draw what it writes. It puts a game's line icons on a
  grid of 12 and of 16 pixels, so one set of drawings serves. Config: `pixelIcons`.
- **New: `pixel-line.ts`** (a map's roads and marks in whole squares), **`pixel-round.ts`** (round touch controls
  in square pixels) and **`pixelate.ts`** (a smooth drawing made to order, brought down to pixels).
- **New in `pixel-ui.css`:** `px-key-picked` (the key a pad has chosen), `px-tile` and `px-tile-on`, `px-bar`,
  `px-cap`, `px-point`, `px-mark`, `px-icon`, `px-veil` and `px-veil-lit`, and `px-calm`. Nothing that was
  there changed.
- **Changed: the specimen page** (`umm-dev pixel-font --specimen`) shows all of it, on both grounds.
- **To take it:** `umm-dev copy ui/pixel-ui.css`, and whichever of the others the game wants. A game that ran
  `umm-dev copy ui` before now gets all of them from the same command, so name the files.
- **Docs:** [docs/pixel-ui.md](docs/pixel-ui.md).

## 0.35.0 (2026-12-22)

One browser for every tool that draws a game, and it stops if it has no GPU.

- **Changed: `launchGpuChrome` checks the renderer.** It throws when WebGL would draw in software,
  where it used to carry on. Playwright's bare `chromium.launch()` has no GPU, and on one small test
  page it took 6.5 CPU threads for 30 frames a second, against 0.4 for 180 in the installed Chrome.
- **New: `launchGpuChrome({ cpu: true })`** draws in software on purpose, for a run with no GPU lease.
  Its flags are `CPU_LAUNCH_ARGS`.
- **New: `assertGpu(browser)`** makes the same check on a browser launched some other way.
- **Not changed: `umm-dev perf places`** still runs without a GPU, and names the renderer.
- **Decided: `cpu` is an option, not read from the command line.** `perf places --cpu <n>` already
  means a throttle, so a tool passes `cpu: process.argv.includes('--cpu')` itself.
- **Fixed, in the kit's own slow tests:** starting or closing a browser has 60 s, not 10. On a busy machine
  that limit failed a suite whose tests all passed.
- **Docs:** [docs/perf.md](docs/perf.md#launchgpuchromeoptions).
- **To take it:** in a tool that draws the game, replace `chromium.launch(...)` with
  `launchGpuChrome(...)` from `@ummgames/dev/perf`. A tool that already calls it needs `cpu: true` on
  a machine with no GPU.

## 0.34.0 (2026-12-22)

A 16-bit console game's UI: one pixel size, two drawn faces, and the finishes, so no game keeps a
drifting copy.

- **New: `umm-dev pixel-font`**. Builds a game's two pixel faces, three woff2 files, from drawings
  in text files. `--family Toy` names them `Toy Small` and `Toy Tall`. A game's own drawings are
  laid over the kit's (`--small`, `--bold`, `--tall`), so a game that needs one more sign draws one
  sign. `--sheet` draws every face on one picture, and `--specimen` writes a page with every piece in
  every state. New config section `pixelFont`. It needs Python with fonttools and brotli.
- **New: `runtime/ui/pixel.ts`**. `pixelSize` picks the UI's pixel for a window, always a whole
  number of the screen's. `setPixels` keeps it on the page as `--px`, with `--pz` and `--pi` for a
  panel that is scaled up whole, and tells the game each time.
- **New: `runtime/ui/pixel-grid.ts`**. Pictures written as letters, drawn as crisp SVG: markup, a
  background, or a set of `--art-<name>` variables. `gridFaults` is for a game's test. The pictures
  and the palette stay in the game.
- **New: `runtime/ui/pixel-ui.css`**. The gauge, key, paper and metal type as classes, all on
  `--px`. The gauge's gunmetal is inside the file, so there is no picture to copy. A key has seven
  states, two of them new: `px-key-poor` (cannot be paid for yet) and `px-key-wait` (recharging).
- **Why:** three games had copied these by hand within two days, and the copies had begun to
  differ. The letters were the same in all three; what had changed is taken here: a bold m and w
  that are drawn, not doubled (they read as a block), eight signs, and the smallest pixel for a
  window with no size yet.
- **Changed from the games' copies, after a review as an art director would give it:** the blue and
  red keys are deeper, so a white word on them has 4.5 to 1 (it had 2.8 on blue). The focus ring has
  ink on both sides, since a white one vanished on a pale ground. Under the pointer a key grows a
  pixel at its top, where it was a tenth brighter; one that is not ready does not. A pressed key is
  shaded along its top. A disabled key is a flat plate with a darker word. The hot metal's foot is
  brighter. The bold of M, W and `# … " & @ % * °` is drawn, and the tall 8 has a waist, so it is
  not a B.
- **Declined from that review:** spaced-out outlined words (a wider letter breaks a game's layout; use
  bold), a new bold m and w (the ones offered did not read as letters), one light from straight above
  (keys and paper already share one, from the top left), dither or a white line on a recharging key
  (they cross the word), its fill as a strip along the foot (three pixels are hard to read at a
  glance), an amber word on a key that cannot be paid for (yellow is the way on), and cut corners
  (every frame has them).
- **Decided: the finishes are classes, not variables.** A variable made of `--px` keeps the pixel of
  the element that set it, so a zoomed panel would draw its frames at the page's size. The
  alternative was a set of variables each game lists its own selectors against.
- **Decided: a game's trim stays in the game.** The strip along a plate, the plate itself, the
  pictures, the palette and any key colour past blue, yellow and red are not here.
- **Decided: the font builder stays Python,** run by the linked command. fonttools writes the font,
  and a second writer in JavaScript would be new code to trust. Only a game that rebuilds its faces
  needs Python; the woff2 files are committed.
- **Docs:** [docs/pixel-ui.md](docs/pixel-ui.md).
- **To take it:** nothing changes for a game that does not want it. A game with its own copies
  follows docs/pixel-ui.md, "Moving a game off its own copies".

## 0.33.1 (2026-12-22)

- **Fixed: a long suite stuck on one worker.** A suite that found one slot free took it at once, and
  a suite's number of workers is fixed once it starts. On the first day a run of 1,400 tests did that
  11 seconds before four slots came free. A suite now waits up to `waitSeconds` for two slots before it
  settles for less. One that asks for a single worker still starts at once.
- **To take it:** nothing to change in a game.

## 0.33.0 (2026-12-22)

Test suites share the CPU, so parallel sessions stop starving each other.

- **New: the CPU pool.** Left alone, Vitest starts a worker for every CPU thread but one, and no
  suite knows about the next. Now a suite books its workers from one pool per machine: the
  machine's threads less four, and at most half of them for one suite. With every slot taken it
  waits up to 60 s, then starts with one worker, so nobody queues behind a long run. Short of memory
  it runs narrower.
- **`vitestConfig` adds it** as the first `globalSetup`. A config that does not use the preset takes
  `cpuPool` from `@ummgames/dev/vitest` and puts it in its own `globalSetup`.
- **New: `umm-dev cpu status`** shows which suites are running and how many workers each has.
- **A suite alone on the machine is slower than before**, since it no longer takes every thread.
  `settings.json` in the pool's folder sets the numbers for one machine.
- **Docs:** [docs/cpu.md](docs/cpu.md).
- **To take it:** nothing to change in a game that uses `vitestConfig`. Do not set
  `VITEST_MAX_WORKERS` in a session's environment: it overrides the command line.

## 0.32.0 (2026-12-22)

The GPU lease no longer waits on a dead run whose pid Windows gave to another program.

- **Fixed: a dead ticket that looked alive.** `umm-dev gpu` judged a queue ticket, and the holder,
  by its pid alone. Windows reuses pids, so a killed waiter's ticket could stand at the head of the
  line under a stranger's pid: the lease was free, and every session behind it waited until the
  ticket was six hours old. Tickets and the holder file now carry a `started` line, when their
  process started, and a pid held by a process created after that counts as gone.
- **Mixed versions share the lease as before.** The new line comes last, and older versions and
  bash scripts ignore it. A ticket without it is judged by the second it was filed in, so a newer
  waiter, or one `umm-dev gpu status`, clears an older version's dead ticket too.
- **`gpu status --json`** gains `runnerGone`, and `started` and `childStarted` on the holder.
- **Docs:** [docs/agent.md](docs/agent.md), "The queue and stale locks".
- **To take it:** nothing to change in a game.

## 0.31.0 (2026-12-20)

The headless Blender runner, so no game keeps a copy.

- **New: `umm-dev blender <script.py> [args...]`**. Runs one Python script in headless Blender
  with the factory settings, from the game's root. A script reports what it made on `BUILT` and
  `RENDER` lines, and table rows on `TABLE` lines. The run fails, with all of Blender's output,
  when Blender exits non-zero, when the output holds a Python traceback, or when no `BUILT` or
  `RENDER` line was printed. Blender exits 0 after a script error, so the exit code alone proves
  nothing. `BLENDER_EXE` names another Blender.
- **Why:** ten games carried this as `tools/blender/run.mjs`, in several versions. Some printed
  `TABLE` rows and some did not. This is the newest of them, unchanged in what it runs.
- **Docs:** [docs/blender.md](docs/blender.md).
- **To take it:** in the game's `package.json`, set `"blender": "umm-dev blender"`, delete
  `tools/blender/run.mjs`, and change any mention of `node tools/blender/run.mjs` to
  `pnpm blender`. Script paths and the lines a script prints are the same.

## 0.30.0 (2026-12-18)

A social kernel: what each agent in a sim makes of each other, and how an opinion spreads.

- **New: `runtime/sim/social.ts`**. One directed graph of trust, closeness and favours between
  agents, and the rules that change it. `rewriteInteractionEdge` writes what one did to another.
  `rewriteColocationAndGossip` takes everyone at one place: pairs warm to each other, and one may
  tell the other their strongest opinion of a third. `relaxAndPruneSocialGraph` settles old
  opinions each night, a bad one faster than a good one, and takes a `keep` set of ids whose good
  standing never fades from absence. `applyDailyCappedAffinity` holds closeness to a few points a
  day. `getGraphStats` counts the warm and the sore. `traceCausalChain` walks back through a log
  of causes. An agent is an id. The fourteen numbers that set the feel are `SocialTuning`, with
  `SOCIAL_DEFAULTS`. It imports nothing, draws only from the `rng` passed in, and the graph is
  plain data for a save.
- **Docs:** a `social.ts` section in docs/runtime.md, with the tuning table, the order of its
  draws, and what to check when a game adopts it over a copy of its own.
- **To take it:** nothing changes for a game that does not want it. A game that does runs
  `umm-dev copy sim/social.ts`. A game that already has its own copy names it with `--to` and
  `--force`, after reading docs/runtime.md, "Adopting it over a game's own copy": field names,
  the edge key and one rounding may differ from an older copy.

## 0.29.0 (2026-12-18)

Session tapes: a run sent in pieces while it is played, so a run the player left can be played
again.

- **New: `runtime/stats/tape-chunk.ts`**, the shape of one piece. `parseChunk(raw, head)` rebuilds
  a piece from known fields only, `chunkKey` names where it is kept
  (`tapes/<UTC day>/<sid>/<run>-<seq>.json`), and `joinChunks` puts a run's pieces back together
  in any order, stopping at the first one missing. A step is `width` bytes, 1 to 64. A choice is
  2 to 8 whole numbers. A mark is `tick` plus up to eleven values the game names. How a run was
  set up (`head`) is the game's own shape, checked by a function the game passes. It imports
  nothing.
- **New: `runtime/stats/tape-upload.ts`**, the page's uploader. `createTapeUploader` cuts the tape
  being written `first` seconds into a run, then every `every` seconds, at the run's end, when
  the page hides and when another run begins. It reads the game's tape writer through a
  `TapeSource` adapter. A run whose piece would break a limit is dropped and never throws; `stop`
  lets the game drop one itself.
- **New: `runtime/stats/tape-worker.ts`**, `tapeWorker({ sites, head })`: the handler for
  `POST /tape` in the game's stats Worker. It keeps the rebuilt piece, when and from which site,
  and nothing else.
- **New: `umm-dev tapes`**. `sink` runs the game's own stats Worker under node and keeps pieces
  on this machine; `pull` copies the bucket's pieces (rclone, or the Cloudflare API with
  wrangler's login); `list` prints the runs, how long each was played and how it ended; `get`
  joins a run into one tape file. New config section `tapes` (`bucket`, `remote`, `worker`,
  `chunk`, `cache`, `out`, `hz`). `list` and `get` load the game's copy of `tape-chunk.ts` as
  TypeScript, which needs Node 22.18 or later.
- **New in `@ummgames/dev/stats`:** `hasRemote`, `wranglerToken` and `pullDaysApi`, for a report
  tool on a machine with no rclone remote. `pullDaysApi` reads a bucket's days through the
  Cloudflare API.
- **New: docs/tapes.md**, with the wiring, the formats, how a game plays a tape back, and the
  privacy rule: a tape holds inputs and settings only, and a game says so on its privacy page
  before it sends any.
- **To take it:** nothing changes for a game that does not want it. A game that does copies the
  three files (`umm-dev copy stats/tape-chunk.ts`, `stats/tape-upload.ts`,
  `stats/tape-worker.ts`), writes a `TapeSource` adapter over its tape writer, routes `/tape` in
  its stats Worker, adds the `tapes` config section, a paragraph on its privacy page and a
  lifecycle rule for the bucket's `tapes/` prefix: docs/tapes.md, "Quick start". A game with its
  own earlier tapes code must move page and Worker together: a piece is now version 2, with
  `width` in place of a co-op flag, a free-form mark, and `head` in place of a seed and settings,
  and a version 2 Worker refuses version 1 pieces.

## 0.28.0 (2026-12-17)

Pacing: a host that reads how a run feels, after the director in Left 4 Dead.

- **New: `runtime/sim/pacing.ts`**, the engine. The game tells it what happened and how the player
  stands, and reads back `press` (how hard to press) and `call` (`lift`, `surge`, `relief`, `boost`
  or none). It keeps what it learned of a player between runs as plain data. It imports nothing and
  is deterministic.
- **New: `runtime/dev/pace-hud.ts`**, its dev readout, with a button for each call. It takes the pace
  itself, not a game's world, so a copy needs no edits.
- **New: docs/pacing.md**, with the wiring, numbers to start from and what to watch for.
- **To take it:** nothing changes for a game that does not want it. A game with its own copy runs
  `umm-dev copy sim/pacing.ts --force` and `umm-dev copy dev/pace-hud.ts --force`, then passes the
  readout its pace: `hud.update(world.pace, dt)`.

## 0.27.0 (2026-12-09)

Steam, both ends: Steamworks in the desktop shell, and the SteamPipe upload as a kit command.

- **New: `runtime/desktop/steam.cjs`, optional Steamworks in the shell.** `startShell` takes
  `steam: { appId?, restartIfNecessary?, sdkPath? }`, and `<P>_STEAM_APPID` overrides the app id
  (`480` for Valve's test app, `0` for off). It loads `steamworks-ffi-node` 0.12.0 lazily, with
  Valve's dll from the game's `steamworks_sdk/redistributable_bin/`. No app id, no package, no
  dll, no Steam client or a failed init each leave Steam off with one console line, and every
  call a no-op. Callbacks run every 100 ms only while on. `restartAppIfNecessary` is called only
  with `restartIfNecessary: true`.
- **New: `steam` on the bridge**, there whether Steam is on or off:
  `running(): boolean` (synchronous), `achievements(ids: string[])` (sets each not yet set, then
  one `StoreStats`), `stats(stats: Record<string, number>)` (INT32 `SetStat` each, then one
  `StoreStats`), `presence(values: Record<string, string>)` (`SetRichPresence` per key; `{}`
  clears all), `timeline({ icon, title, description?, priority? })` (one instant Timeline
  moment). The main process checks every value: identifiers of bounded length, finite numbers,
  bounded strings and counts. None of the calls throws. The IPC names join `RESERVED`, so a log
  cannot shadow `steam`.
- **New: `desktopBuilder({ steam: true })`** packs `steam.cjs`, `steamworks-ffi-node`, `koffi`
  and `@koromix/koffi-win32-x64` (found through the game's install, copied flat into
  `resources/app/node_modules/`), and `steamworks_sdk/redistributable_bin/win64/**` when the game
  has the dll. `steamFiles`, `STEAM_FILE` and `STEAM_SDK_DIR` are exported. New `root` option.
- **New: `umm-dev desktop check` checks Steam off.** Every launch sets `<P>_STEAM_APPID=0`, and
  the first checks that `steam.running()` is false and no call throws.
- **New: `umm-dev steam upload [--dry-run] [--bundle <dir>]`**, the SteamPipe upload in the kit.
  It stages the packaged build in `<dir>/content/windows`, writes the app and depot scripts from
  code (no templates in the game), and runs `steamcmd +run_app_build`. The ids and the account
  come from `STEAM_APPID`, `STEAM_DEPOT_WINDOWS`, `STEAM_USERNAME` and `STEAM_PASSWORD` (or
  steamcmd's saved login), never from config. The description is package.json's version and the
  short commit. New config section `steam` (`bundle`, `dir`, `exclude`). docs/steam.md.
- **`umm-dev copy`** says `steamworks-ffi-node` is needed only for the `steam` option, instead of
  "add it". `RUNTIME_PACKAGES` gains `steamworks-ffi-node`, scoped to `desktop/`.
- **Tested against real Steam (2026-12-09):** the bridge on app 480 in Node and in Electron
  44.9.3, with four Valve-signed `steam_api64.dll` files of different SDK ages: on, presence set
  and cleared, a Timeline moment through both calls (1.61 and later, and 1.60), and a dll older
  than the Timeline staying quiet. A scratch package built by electron-builder with `steam: true`
  started Steam from inside the package. Not tested: an achievement or stat that exists (only
  unknown names were sent, so no account changed), Steam's overlay, the Deck, and a real upload
  (needs a build account).
- **Taken on the rec (2026-12-09):** the bridge uses the package's flat bindings through its
  private `libraryLoader`, since its helpers store after every achievement and it has no
  Timeline; a missing binding leaves Steam off, and the version is pinned. The alternative, its
  helpers, would break "one StoreStats per call". `steam: true` packs only the win64 dll, not all
  of `redistributable_bin`, since the package is Windows x64. A stat's fraction is cut, and an
  out-of-range value held at INT32's end, rather than the stat dropped. A Timeline moment is a
  marker with no suggested clip. `<P>_STEAM_APPID=0` means off, so the desktop check never starts
  Steam whatever `main.cjs` says. The upload keeps the env names games' own scripts used
  (`BUILD_DESCRIPTION`, `STEAM_SET_LIVE`, `STEAM_PREVIEW`, `STEAM_CMD`) and adds `+dirty` to the
  description of an unclean tree.
- **To take it:** `pnpm update @ummgames/dev`, then copy the shell again
  (`umm-dev copy desktop --to electron/`): `umm-dev desktop check` fails on a shell without
  `steam` on the bridge. For Steam, follow docs/desktop.md's Steam quick start. A game moving its
  own SteamPipe script to `umm-dev steam upload` deletes its VDF templates and gitignores
  `steam/`.

## 0.26.1 (2026-12-09)

- **Fix: `umm-dev decisions` never scans `node_modules`.** In a repo with no `.gitignore`, git
  lists `node_modules` as untracked, and the check read the kit's own docs there and failed on
  their example IDs. Found by the 0.26.0 install check in a scratch project.

## 0.26.0 (2026-12-09)

- **New: `umm-dev decisions`, dated decision IDs and a check.** A counter ("the next D-number")
  clashed again and again when parallel sessions wrote one log, and each clash meant renumbering
  through code, docs and commits. `decisions id <words>` prints an ID from the date and a slug
  (`D-2026-12-09-camera-hurry`), which needs no look at the log. `decisions` (or
  `decisions check`) fails on a dated ID defined twice, a malformed one, a numbered entry after
  dated IDs began, and a citation in any text file that the log does not define. An old numbered
  clash is a warning: old numbers are frozen, never renumbered. New config section `decisions`
  (`logs`, `exclude`); most games need none. docs/decisions.md.
- **docs/agents.md:** the paste block gains a line on dated IDs. Paste it into each game's
  `CLAUDE.md` in place of any "fetch main before taking a number" rule.
- **Taken on the rec (2026-12-09):** the slug is capped at five words and must be lowercase, so
  IDs stay short enough for a code comment and one spelling per decision. Old numbered citations
  (`D12`) are not checked, because in code that pattern is too often something else. The switch
  needs no marker: a log's first dated entry is where numbers stop.
- **To take it:** `pnpm update @ummgames/dev`, add `umm-dev decisions` to the game's check
  script, and update the `CLAUDE.md` block. Nothing changes until the log's first dated entry.

## 0.25.0 (2026-12-09)

From the 2026-12-06 review, and two `headers()` changes several games asked for.

- **Fix: a game's own `rules['/*']` joins the one `/*` rule.** It was written as a second `/*`
  block, and Cloudflare keeps one rule per pattern, so a game that added
  `{ 'X-Robots-Tag': 'noindex' }` this way could lose its security headers. Now its headers
  join the kit's in one block and take none of the 100 rules. Where the game names a header the
  kit sends, the game's value still wins, as `runtime/worker/security-headers.ts` has it.
- **New: a long cache on an `/assets/*` pattern rule fails the config.** A rule in `rules` over
  the assets (`/*`, `/assets/*`, `/assets/:name`) whose `Cache-Control` says `immutable` or a
  `max-age` or `s-maxage` over a day throws when the config loads: Cloudflare puts it on a 404
  too, the 0.22.0 bug. A day or less, one named file, and other folders still pass.
- **Fix: `headersFile({ immutableAssets: true })` warns.** Since 0.22.0 it wrote no cache rules
  and said nothing. The plugin no longer passes the key on, so only a game calling
  `headersFile` itself sees the warning.
- **Deprecated: `unhashedUnderAssets`.** Nothing in the kit calls it since 0.22.0. It stays
  until the next breaking release.
- **Taken on the rec (2026-12-09):** `headersFile` warns on `immutableAssets` instead of
  throwing, as the review suggested, because a throw would fail a game's build that calls it
  today. The refusal is scoped to patterns over `assetsDir` and `/*`, at over a day, so a game's
  one-day `/assets/*` rule and a station's rule over another folder still build. A game's `/*`
  header that names a kit header still replaces it, as before and as the Worker's copy does; the
  alternative, throwing, would break a game that relies on it.
- **To take it:** `pnpm update @ummgames/dev` and rebuild. A game with an `/assets/*` immutable
  rule in `rules` now fails its config: drop the rule and pass `immutableAssets: true`. A game
  that folded its own `/*` headers in by hand can pass them in `rules['/*']` instead.

## 0.24.2 (2026-12-08)

- **Fix: one game per profile.** Two launches shared one user-data folder and both wrote the
  saves. The shell now takes Electron's single-instance lock (per user-data folder, so a check's
  own folder never meets the player's game): a second launch quits, and the first window is
  restored and brought forward. `singleInstance: false` turns it off.
- **New: `saves.writeNow(name, text)` on the bridge,** a write the page waits for: true once the
  save is on disk, false when it was refused or failed. `saves.write` was, and stays, a send
  with no answer, so a refused write went unheard and one sent on `pagehide` might never arrive.
  `writeSaveNow` joins the names a log may not take.
- **Fix:** `shell.cjs` no longer declares `BUNDLE`, which nothing read (a lint warning in a game
  that copies it).
- **Taken on the rec (2026-12-08):** `writeNow` is a new method, not a change to `write`, so a
  game's existing writes keep their behaviour; it blocks the page while it writes, so it suits
  pagehide and checkpoints, not saves every frame. The lock is on by default, since a second
  game on one profile can only lose saves.
- **To take it:** `pnpm update @ummgames/dev`, `umm-dev copy desktop --to electron/` (the
  0.24.0 or 0.24.1 copies update in place when untouched), package, and run the desktop check.
  To make the last save on close certain, call `saves.writeNow` from the page's `pagehide`
  handler. A game that wants two copies open at once passes `singleInstance: false`.

## 0.24.1 (2026-12-08)

Fixes from a review of 0.23.0 and 0.24.0.

- **Fix: the desktop window never leaves the game.** A link or redirect could take the window to
  any site, which then had the whole bridge (saves, quit, the logs), and `window.open` made a
  child window. Now a navigation or redirect away from `app://bundle/` is stopped, `window.open`
  makes no window, and a new `external` option lists the https origins a link may open in the
  player's browser (default none). Permission checks and requests are granted to `app://bundle`
  only, with or without `hid`; before, a game with `hid` set granted every other permission to
  any page. HID is granted as before, and now only to the game's origin.
- **Fix: `umm-dev desktop check` stops on the player's own folder.** When `desktop.envPrefix`
  did not match `main.cjs`'s, the exe ran on the real user-data folder and the check wrote saves
  and `display.json` there before failing. Each launch now asks the exe for its folder first,
  and closes it with an error naming the mismatch unless it is the check's own
  (`assertOwnUserData`).
- **Fix: logs.** `startShell` throws on a log named like a bridge member or channel (`quit`,
  `saves`, `fullscreen`, `readSave`, `writeSave`, `isFullscreen`, `setFullscreen`), a name that
  is not an identifier, or a file outside the user-data folder, in `saves/`, or `display.json`.
  Each write has a temp file of its own, and an older write that finishes after a newer one is
  dropped; a log in a subfolder now has its folder made. `maxBytes` counts bytes of UTF-8.
- **Fix: saves.** A Windows device name (`con`, `nul`, `aux`, `prn`) is refused, and
  `MAX_BYTES` counts bytes of UTF-8, not characters.
- **Fix: the bridge.** `fullscreen.onChange` returns a function that stops it; before, it
  returned Electron's `ipcRenderer` to the page. The shell no longer sends to a closed window.
- **Docs: the sandbox switches.** `no-sandbox` and `no-zygote` are on on every platform, not on
  Linux only as the comment said. They are kept: the Deck runs the Windows exe under Proton,
  where they are likely needed, and a test on a Deck would settle it. Behaviour is unchanged.
- **Fix: `umm-dev perf places`.** A still pair that cannot be compared (a size mismatch) is
  recorded in the table and `errors` with its reason; before, it threw and lost the whole report
  (`diffStills`). `--igpu` and `--deck` now print the renderer, and warn when it is the one a
  plain run draws on: Chrome honours `--force_low_power_gpu` on macOS only, and on Windows,
  Windows picks Chrome's GPU (`plainRenderer`, `igpuWarning`, and `warnings` in the report).
- **Changed: `RUNTIME_SCOPES`.** `electron` and Node's own `node:` modules may be named only in
  `runtime/desktop/`; `three` anywhere (`runtimeImportAllowed`).
- **Taken on the rec (2026-12-08):** permissions are granted to the game's origin by name, not
  per permission, so a game's fullscreen, pointer lock and the like keep working; the
  alternative, a list of allowed permissions, would break a game that uses one not on it. The
  sandbox switches stay on until a Deck test says otherwise.
- **To take it:** `pnpm update @ummgames/dev`. A game with 0.24.0 copies runs
  `umm-dev copy desktop --to electron/` (no `--force` needed while the copies are untouched;
  `umm-dev drift` says so), then packages and runs its desktop check. A game whose page opens
  links (a store page, a wishlist button) adds their https origins to `external` in `main.cjs`;
  until then those links do nothing. A game whose log names a reserved word or writes into
  `saves/` gets an error at start: rename it. A page that kept `onChange`'s return value now gets
  an unsubscribe. Nothing else changes.

## 0.24.0 (2026-12-08)

- **New: `runtime/desktop/`, an Electron shell for Steam.** A game's Vite build in a window of
  its own, on Windows and on the Steam Deck through Proton: `dist/` served over a private
  `app://` scheme pinned inside the folder, fullscreen unless the player chose a window
  (`display.json`), F11 and Alt+Enter, saves as files with a backup for Steam Cloud, logs the
  page sends whole, and HID devices granted with no chooser (`DUALSENSE`). The bridge on
  `window` has `quit`, `saves`, `fullscreen` and one method per log. The game's `main.cjs` calls
  `startShell({ title, envPrefix, bridge, channel, hid, logs })`. See
  [docs/desktop.md](docs/desktop.md).
- **New: `@ummgames/dev/desktop`.** `desktopBuilder(options)` is the electron-builder config: the
  shell's files and `dist/` only, no asar, the Windows `dir` target, with the app id, name, exe,
  copyright and icon as options. `runShellChecks`, `launchDesktop`, `pressKey`, `isFullscreen`
  and `createChecks` drive the packaged exe with Playwright.
- **New: `umm-dev desktop check`,** which runs the shell's checks on the packaged exe: the
  bridge, F11 and Alt+Enter and the page hearing them, IndexedDB and localStorage across a
  relaunch, saves as files, a refused broken write and a name that cannot leave its folder, a
  backup, and the chosen window at the next launch. Settings in `desktop` in
  `umm-dev.config.mjs`.
- **Changed: `RUNTIME_PACKAGES` is `three` and `electron`, and `require()` counts as an import.**
  `umm-dev copy` warns when a copy requires a package the game does not list or a sibling it
  did not copy, as it does for `import`. `electron` is a devDependency here at 44.9.3, for the
  shell's typecheck only (`tsconfig.desktop.json`); its binary is never fetched.
- **Taken on the rec (2026-12-08):** the shell is runtime code, copied, not a linked module:
  it ships inside the exe, and a linked one would have to be packaged from `node_modules` with
  the rest of the kit. The game keeps a `main.cjs` of its own with its settings, so a copy stays
  untouched. The builder config is a JS helper, not a YAML preset, so the game's values are
  options and nothing is merged by hand. The preload gets its settings through one argument,
  since a sandboxed preload can require only `electron`. The check holds only what every shell
  does; a game's own steps (a Quit item, a settings page) stay in its own script, which calls
  `runShellChecks` first.
- **To take it:** `pnpm update @ummgames/dev`. A game with its own Electron shell: diff it
  against `runtime/desktop/`, then `umm-dev copy desktop --to electron/` (`--force` over files
  the game has, after the diff), and write `electron/main.cjs` as a `startShell` call with the
  old shell's title, env prefix, bridge name and IPC channel prefix, so players' saves, launch
  options and the page's bridge stay the same. Replace `electron-builder.yml` with an
  `electron-builder.js` that exports `desktopBuilder({ ... })`, and delete the yml, which
  electron-builder reads first. Add `desktop` to `umm-dev.config.mjs`, and call
  `runShellChecks` at the top of the game's own check, dropping its steps the shell's now cover.
  Package and run the check; the packaged files should match the old build's except the shell.

## 0.23.0 (2026-12-08)

- **New: `runtime/render/merge.ts`, fewer draw calls for a still scene of placed models.** A
  glTF from Blender is a mesh per material, so a scene of placed models costs a draw per material
  per model. `mergeGroup`, `mergeModel` and `mergePieces` bake each piece's place into its
  vertices and draw the scene in a few calls: by material (the material kept), or by colour (a
  mesh per kind and finish, each vertex its paint's colour); in bands culled whole; flat pieces
  apart, so a look that casts no shadow from flat meshes still sees them; and thing by thing, so
  a draw range can draw only some things (`thingsOf`, `drawnByThings`, `showThings`). Merged
  meshes keep indices. Also `instance` (instanced meshes by model part), `partsOf`,
  `placedPieces`, `placement`, `adoptByName`, `freezeStill` and `isFlat`. It stands beside
  `bake.ts` and imports nothing from it. See [docs/perf.md](docs/perf.md#runtimerendermergets).
- **New: `umm-dev perf places`, draw calls, frame time and stills in each of a game's places.**
  The game writes a places file (how to load it, step it, and walk from place to place); the
  command serves each checkout with its own Vite dev server, plays it in Chrome with the page's
  own frames stubbed out, and writes a table, the stills and a pixel diff against the first
  checkout. `--rounds 2` alternates the checkouts. `--deck` measures a Deck-class machine:
  1280x800, the low-power GPU, the CPU throttled 2x while frames are timed; `--igpu` and `--cpu`
  work alone. See [docs/perf.md](docs/perf.md#umm-dev-perf-places).
- **New: `@ummgames/dev/perf`,** the code behind it, for a game's own tools: `runPlaces`,
  `serveRoot`, `launchGpuChrome`, `stubFrames`, `countDraws`, `measurePlace`, `gpuRenderer`,
  `DECK`, and a pixel diff in Node (`decodePng`, `diffPixels`, `diffPngs`).
- **Taken on the rec (2026-12-08):** the merge's glow kinds are an option, `kind`, and the mode
  is named `by: 'colour'`. The alternative was the game's own name, `by: 'glow'`, with the glow
  rule's `live-` and `lamp-` prefixes built in; but those prefixes are one game's palette.
  `merge.ts` is its own file, not an extension of `bake.ts`: bake merges one part and keeps its
  sockets, merge places many models and keeps indices, and a game that wants one should not need
  the other. The places tool is a command plus a library, not a library alone, so a game's own
  file holds only its places.
- **To take it:** `pnpm update @ummgames/dev`. For the merge,
  `umm-dev copy render/merge.ts --to <its path>` (with `--dry-run` first, and `--force` to replace
  a game's own `merge.ts` after a diff). A call with `by: 'glow'` becomes
  `by: 'colour', kind: <the game's kind rule>`, where the rule returns `''` for a plain paint. For
  the places tool, move a perf script's places into a places file and run
  `umm-dev perf places <file>` inside the GPU lease. Nothing else changes.

## 0.22.0 (2026-12-05)

- **Fix: `headers({ immutableAssets: true })` no longer caches a 404 for a year.** It wrote
  `/assets/*  Cache-Control: public, max-age=31536000, immutable`, and Cloudflare puts `_headers`
  rules on a 404 too. On 2026-12-05 a game's first load after a deploy got a 404 for its main
  script with that header, most likely from an edge still on the old version, and the page stayed
  blank until a forced reload. The plugin now writes one rule per hashed file the build wrote
  (`/assets/index-DknUweGl.js`), so a name the serving version does not have matches no cache rule
  and its 404 gets the `/*` security headers and no long cache. The security headers are
  unchanged. See [docs/build.md](docs/build.md#headersoptions-_headers).
- **Up to 100 rules.** Cloudflare reads 100 `_headers` rules. After `/*` and the game's `rules`,
  the hashed files fill the rest: entry chunks, then scripts and styles, then the rest by size.
  Any left over keep the default revalidating cache, and the build warns with their names.
- **Removed: the build failure on an unhashed file under `assets/`.** It guarded the `/assets/*`
  pattern. A file without a hash, such as one from `public/assets/`, now keeps the default cache.
- **New:** `headersFile({ immutableFiles })` (the output paths to give a rule each; it throws on
  an unhashed name and on more than 100 rules), `pickImmutable(bundle, assetsDir, room)` and
  `MAX_HEADER_RULES`. `headers()` now runs `enforce: 'post'`, so files other plugins emit are
  named too.
- **Taken on the rec (2026-12-05):** one rule per file, written by `_headers` alone. The
  alternative was a Worker run first on `/assets/*` (`run_worker_first`) that sets `no-store` on a
  non-2xx answer: it keeps one rule for any number of files, but every game would need a Worker
  script and wrangler change, each asset request would run the Worker, and `_headers` does not
  reach a Worker's own responses, so the security headers would move into the Worker too.
- **To take it:** `pnpm update @ummgames/dev`, rebuild, and deploy. A game that calls
  `headersFile({ immutableAssets: true })` itself now gets no cache rule from it: pass
  `immutableFiles`, or use `headers()`. A game with its own `/assets/*` cache rule, in `rules` or
  its own plugin, has the same 404 bug: drop it. After the deploy,
  `curl -sI https://<site>/assets/nope.js` shows the security headers and no `immutable`.

## 0.21.0 (2026-12-05)

- **New: the director's distances and speeds are options (`runtime/director/scale.ts`).** Every
  distance (a portrait's orbit, a chase's place, the clearance over the ground) and every speed
  (the camera's top speed and turn, a shot's own target, orbits and pans) has a name in
  `DISTANCES` or `SPEEDS`. `size` multiplies every distance and every speed in units, for
  subjects bigger or smaller than about a unit; `pace` multiplies every speed, turn and easing
  rate, for faster subjects; `distances` and `speeds` set any one value as given. The rig takes
  them as options, `Framing` as a third argument, and `rig.scale` says what they came to. At the
  defaults the camera moves exactly as in 0.20.0, frame for frame. See
  [docs/director.md](docs/director.md#size-and-pace).
- **To take it:** `umm-dev copy director` again (the folder has a new file), then pass `size` or
  `pace` if the game needs them. Nothing else changes.

## 0.20.0 (2026-12-05)

- **New: `runtime/director/`, a documentary camera that films a living scene by itself.** An
  editor picks each shot and how long it holds, in a documentary's rhythm (`director.ts`); a
  camera operator frames it, frame by frame (`framing.ts`); a rig runs both on a three.js camera,
  with fades through black, hard cuts into a moment the game's scout reports, and limits on speed
  and turn a viewer can watch for hours (`rig.ts`). The game says how to read its subjects and
  where its ground and ceiling are (`stage.ts`), and keeps its own scout. Pass `random` for a
  sequence that repeats. Ported from a game's screensaver camera, with three of its bugs fixed: a
  scout's suggested shot is now used, the wide shot looks at the middle of everything, and a
  ground hide starts its pan afresh. See [docs/director.md](docs/director.md).
- **To take it:** `umm-dev copy director`, then describe the game's `Stage` and call
  `rig.update(dt, moment)` each frame.

## 0.19.0 (2026-12-04)

- **New: `arrival` in `startStats` (`runtime/stats/client.ts`): the stats count a page before
  the first input.** The page sent nothing until a key or a press, so a visitor who looked and
  left, and a player who only hovered a mouse, were never counted. With `arrival: true` each load
  says `boot` (did the renderer start, was the tab on screen, focus, coarse pointer, width, low
  tier), `settle` after three seconds of drawn frames (median frames a second, whether the player
  had started) and `gone` (seconds looked) when it hides before the player starts. It sends six
  seconds in, on `settle` and on every hide, armed or not. `batch.ts` exports `ArrivalEvent`,
  `ARRIVAL_EVENTS` and `arrivalEvent` for the game's spec; `client.ts` also exports
  `createArrival` for unit tests. Off by default: a game that does not pass `arrival` sends
  exactly what it sent before. See [docs/stats.md](docs/stats.md#before-the-first-input).
- **New: `arrivalRows` and `formatArrivals` in `@ummgames/dev/stats`,** the report's side: loads
  by what they met, for all loads, desktop, phone or tablet, and each build.
- **To take it:** `umm-dev copy stats/batch.ts --to <its path>` and the same for
  `stats/client.ts`. Then follow the five steps in docs/stats.md: the spec first, **the Worker
  deployed before the game**, then `arrival: true`, `page.boot` and `page.frame`.

- **docs/portal.md: the upload is the files, never a zip** (Matt, 2026-12-03: "the portal doesn't
  accept a zip"). Step 7 had offered a zip of `dist-portal/`'s contents. It now says to drag
  everything inside `dist-portal/` into the upload area together.
- **To take it:** a game with its own zip command for the upload can drop it.

- **Questions files are retired** (Matt, 2026-12-03). The agents' paste block in
  [docs/agents.md](docs/agents.md) now says: no questions file; take the rec on private, undoable
  calls and log it; ask in chat for the rest. `umm-dev questions` stays, to list an old file's
  contents while a repo retires it.
- **To take it:** replace the questions line in the game's CLAUDE.md with the new one.

- **docs/playtest.md and `src/playtest/cast.mjs` no longer quote target conversion and Day 1
  figures.** The archetypes are still judgement; nothing about them changed.

## 0.18.0 (2026-11-29)

- **New: `whenLive(p)` in `runtime/portal/portal-sdk.ts`.** The live SDK behind a portal: `p`
  when it is the SDK, a late stand-in's SDK once its slow init ends, else null. The stand-in's
  `name` reads `'none'` and its `storage` stays `localStorage` until then, so a game that checked
  `name` at boot never reached a slow SDK's cloud save. See
  [docs/portal.md](docs/portal.md#saves).
- **To take it:** a game with an untouched copy runs
  `umm-dev copy portal/portal-sdk.ts --to <its path>`, then takes in the save from
  `ready.then(whenLive)`.

- **New: `foreignRequest` and `refuseForeign` in `@ummgames/dev/vite`,** for a game's own dev
  write endpoints (a level save, a tuning save, a build button). Any page in another tab can POST
  to `localhost` without a preflight; these refuse a request whose `Sec-Fetch-Site` is not
  `same-origin` or `none`, or whose `Origin` is not the request's own `Host`, with a 403. A
  request with neither header (curl, a script) passes. `umm-dev questions` now uses the same
  rule, so it also refuses a cross-site `Sec-Fetch-Site`. See
  [docs/build.md](docs/build.md#refuseforeignreq-res-a-dev-servers-write-endpoints).
- **New: `portalLeaks()`, for the site build.** It counts portal-only names (`PORTAL_NAMES`:
  CrazyGames' SDK calls and the adapter's portal-only calls, plus any in `also`) in every script
  of the site build and fails the build when a count is over its `baseline`. A byte-for-byte
  compare of two site builds cannot tell a code move from portal code leaking past
  `if (PORTAL)`; property names, keys and strings survive minifying, so a count can. The portal
  build is skipped. `countNames` and `leaksOver` are the pure parts. See
  [docs/portal.md](docs/portal.md#portalleaksoptions).
- **To take them:** a game with its own copy of the same-origin guard imports it from
  `@ummgames/dev/vite` and deletes the copy. A game with a portal build adds `portalLeaks()` to
  its site build's plugins, builds once to read the counts, and sets `baseline`.

- **New: `@ummgames/dev/sfx`, generated sound effects and music.** A game's `tools/sfx.mjs` and
  `tools/music.mjs` become a prompt table, a SKIP list and three paths: `sfxTool` makes
  `/v1/sound-generation` takes (never remaking a sound that has takes), checks each take's onset,
  peak and length, has Scribe tag what it hears, and ships every passing take trimmed, sliced into
  single hits, pitched and peak-matched into one bin with a cues file. `musicTool` makes `/v1/music`
  takes, splits stems, bakes loops on the beat with an equal-power crossfade, trims stings, and
  levels each with `master`. The signal functions (`trim`, `slice`, `pitch`, `tempo`, `bakeLoop`,
  `trimSting`, `peakMatch`, `inspect`) are pure and tested against known signals. See
  [docs/sfx.md](docs/sfx.md).
- **New: `runtime/audio/samples.ts`,** the page's half: decode a bin of pieces, pick one other than
  the last (`nextTake`), an optional `process` hook per piece, and `Samples.rateFor` to play a tuned
  take in key.
- **Two findings it carries,** for any game with its own copy: a tempo search that rounds its lag
  to whole 10 ms hops reads the beat up to 1 BPM off, so a long loop's crossfade lays two bars a
  beat apart over each other; `tempo` now fits a line through the onsets and holds 0.01 BPM. And a
  pitch scan that probes only the semitones, unwindowed, can miss a note a few cents off by a
  semitone; `pitch` scans Hann-windowed in half-bin steps and holds two cents from C4 to C8.
- **To take it:** nothing changes until a game adopts it ([docs/sfx.md](docs/sfx.md)).

- **New: `runtime/render/bend.ts`, a world bend.** A game draws its flat sim curved (a horizon
  that falls away, a half pipe, a road turned in plan) by writing one rule three ways: GLSL
  (`vec3 bendWorld(vec3 p)`), its uniforms, and the same rule in JavaScript. `installBend(rule)`
  patches three's `project_vertex` chunk once, so every built-in material bends, and adds the
  rule's uniforms to every `ShaderLib` entry, so they reach every program whatever
  `onBeforeCompile` a material has. `keepStraight(root)` and the `BEND_OFF` define keep a part
  straight at no cost; `shadows: 'flat' | 'bent'` picks how the shadow map is drawn and read;
  `groundHit(rule, ray)` finds a press on the bent ground; `bendGlsl(rule)` is for hand-written
  shaders. It imports `three`. See [docs/bend.md](docs/bend.md).
- **A finding it carries:** a bend that reads `modelMatrix` in the chunk has three upload that
  matrix for every draw (75 uploads and 0.3 ms a frame in one game, on a phone at a 4x CPU
  throttle). The module rebuilds the scene point from the eye's point and `viewMatrix`, which
  three sends once a program, and refuses a rule that names `modelMatrix`.
- **To take it:** nothing changes until a game copies it. A game with its own patch of
  `project_vertex` adopts it by shape (a dome, a half pipe, a map in plan):
  [docs/bend.md](docs/bend.md#adopting-it-over-a-games-own-bend). A hand patch that sets
  `Material.prototype.onBeforeCompile` loses that hook and every call to it.

- **New: `@ummgames/dev/playtest`, a simulated playtest.** A game writes an adapter (start a run,
  step it with its bot, read its moments, over and won, and an optional between-runs hook) and
  the kit runs a seeded cast of fictional players through it: seven default archetypes of a web
  portal's audience, verbs found on a timetable, an attention model with drought, frame rate drag
  and habituation, Day 1 odds, a `BOREDOM` scale, JSON day records and a text report. Two
  sim-only probes come with it: `deadStretches` (stretches with no moment, by skill) and
  `verbAblation` (run length with each verb off). Pure: no DOM, no node APIs. See
  [docs/playtest.md](docs/playtest.md).
- **To take it:** nothing changes until a game adds a lab probe. A game with its own copy of this
  loop moves onto `runPlaytest` with its verbs listed in the order its copy drew them, and gets
  the same days for the same seed. In the kit's records the chances of quitting on a loss and of
  leaving between runs are `loseQuit` and `betweenLeave`, and those exits are `lost` and
  `between`; the adapter's `labels` give the report the game's own words.

- **New: a script rule for `headers()`, off by default.** `scripts: true` adds
  `script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com; object-src 'none';
  base-uri 'self'` to the `/*` Content-Security-Policy, after `frame-ancestors`, so an HTML
  injection cannot run script. `scripts: { hosts, wasm, webAnalytics, reportOnly }` adds script
  origins, drops wasm or the Web Analytics beacon, or sends the rule as Report-Only.
  `runtime/worker/security-headers.ts` takes the same option, and `scriptPolicy()` gives the
  directives. See [docs/build.md](docs/build.md#headersoptions-_headers).
- **To take it:** nothing changes until a site passes `scripts`. To turn it on, build, serve
  `dist/` with its `_headers` and play with the console open. A site Worker with a copy of
  `security-headers.ts` copies it again and passes the same `scripts`.

- **New: a perf probe kit.** See [docs/perf.md](docs/perf.md).
  - `perfConfig` in `@ummgames/dev/playwright` is the probe's own config: the production build
    on `vite preview`, only `perf.spec.ts` (`PERF_SPEC`), never a reused server.
  - `@ummgames/dev/testing` gains `measureFrames` (throttle the CPU, load, settle, read the
    handle, optionally keep a CPU profile), `coldLoad` (first frame on a throttled network),
    `cpuProfile`, `throttleCpu`, `throttleNetwork`, `waitForFrames`, `readPerfHandle`,
    `formatFrames`, and the presets `PERF_DEVICES` (desktop, phone at CPU 4x) and `NETWORKS`
    (fast and slow 4G).
  - `runtime/dev/perf-handle.ts` puts the `window.__pf` handle the helpers read: `frames`,
    `stats()` from the perf recorder, and the game's own readings.
- **New: `umm-dev perf top <profile> [n]`.** Sums a `.cpuprofile`'s self time by function and
  prints the top ones, or every row with `--json`. A sample's time is the gap to the next
  sample, as DevTools counts it.
- **New: `runtime/render/bake.ts`.** Merges a three.js part's per-material meshes into one
  vertex-coloured draw per plain finish, keeping glows, see-through, textured and named
  materials (`keepApart`) as their own draws, with a hook for the game's shader
  (`onMaterial`). `bakeInPlace` leaves sockets, hidden and skinned meshes where they are. It
  imports `three`.
- **Changed: a runtime file may import a package the game already has.** Rule 4 now allows the
  packages in `RUNTIME_PACKAGES` (`three`), which the kit keeps as exact devDependencies so the
  runtime typecheck covers them. `umm-dev copy` says when the game's package.json does not list
  one: `imports three, which the game's package.json does not list: add it`.
- **To take them:** nothing changes until a game uses them. A game with its own probe moves its
  config onto `perfConfig`, its steps onto the helpers, and its profile script onto
  `umm-dev perf top`. A game with its own baker of this shape copies `render/bake.ts` with
  `--force` over it and passes its rules as options.

## 0.17.0 (2026-11-19)

- **New: `portal.endpoints` for `umm-dev portal check`.** Origins the build may send to, such as
  a play stats Worker. The check answers each request to one with a 204 itself, so nothing reaches
  the network, and lists it in the run's `posted` in `report.json`. Before this, a portal build
  with telemetry failed every run on "asked other hosts". Any other host still fails.
- **To take it:** nothing. A game whose portal build sends play stats adds the Worker's origin.

## 0.16.1 (2026-11-19)

- **Fix: `runtime/stats` types a union of events.** `Pushed<E>` and a spec's `event` return were a
  plain `Omit` of the union, which keeps only the fields every event shares, so pushing an event
  with its own fields failed to typecheck. Both are now `Unstamped<E>`, which omits per member.
- **Fix: copying `runtime/stats` no longer warns** that `worker.ts` imports files that are not
  beside it. The warning came from an example in a comment.
- **To take it:** `umm-dev copy stats` again over an untouched copy.

## 0.16.0 (2026-11-19)

- **New: play stats.** `runtime/stats/` is a game's play telemetry, copied with
  `umm-dev copy stats`: `batch.ts` checks a batch through the game's own spec (its version, its
  batch fields, its events) and keeps nothing else; `client.ts` queues events in the page and
  sends them by beacon after the first input, every 30 s and as the page hides; `worker.ts` is
  the Cloudflare Worker that matches the origin to a site and keeps each batch in R2 with no IP.
  `@ummgames/dev/stats` is the report's shared half: day ranges, rclone pulls, sessions, a
  median and a text table. See [docs/stats.md](docs/stats.md).
- **To take it:** nothing. A game with its own stats pipeline of this shape can copy the folder
  and write its events as a `StatsSpec`.

## 0.15.0 (2026-11-15)

- **New: `runtime/audio/mix.ts`, a mixer a game copies.** `createMix(ctx, options)` builds named
  buses at levels in dB into a glue compressor, a limiter, an optional soft clip and a master
  trim, on a live `AudioContext` or an `OfflineAudioContext`. Chosen buses dip under talk
  (`mix.talk(at, talking)`), chosen buses skip the glue, a shared room can be added, and
  `mix.solo` renders one stem. Imports only `pitch.ts`. See
  [docs/runtime.md](docs/runtime.md#mixts).
- **New in docs/audio.md: rendering a game's sound offline,** a window at a time with
  `OfflineAudioContext.suspend(t)`, not every note up front.
- **To take it:** nothing. A game with its own mixer of this shape can run
  `umm-dev copy audio/mix.ts audio/pitch.ts` and pass its level table as `buses`.
- **New: `@ummgames/dev/voice`, the shared half of a game's voice tools.** `call` makes one
  ElevenLabs request with the key read in one place (the environment, `.env.local`, then the
  Windows user variables, never printed) and waits out a 429. `transcribe` returns Scribe's
  words with times, `wordsOf` compares a take's text with what was heard, and `inPool` runs takes
  a few at a time. `cut` cuts a spoken take to a mono piece and reports its length; `soundEnds`
  and `shipSung` ship a sung take with its seconds to where its sound ends, optionally trimmed
  there. See [docs/voice.md](docs/voice.md).
- **To take it:** nothing. A game with its own copies of these helpers can import them instead;
  its paths now resolve against the working directory.
- **New: `runtime/audio/voice.ts`, a voice player a game copies.** `VoiceBins` fetches each
  speaker's bin once; `VoicePlayer` decodes a piece when a line says it, keeps the last 40, gives
  the floor to the newest line (one still decoding loses its turn), fades the line before, drops a
  line more than 0.5 s late, and splices several pieces as one line. `overlap` lines talk over
  the floor; `board` and `schedule` let a game keep its own boards and layouts. Every outcome
  goes to `log`. See [docs/voice.md](docs/voice.md#the-player-runtimeaudiovoicets).
- **New in `@ummgames/dev/voice`: the take loop and bins.** `wordList` and `misses` count the
  words a take got wrong, `takeKey` keys a take by what made it, `bestTake` tries seeds until
  a take is clean and keeps the closest, and `packBins` and `writeBins` ship pieces in the
  player's format.
- **The player, after three games moved onto it.** `VoiceBins` takes an `onError(bin, reason)`.
  `say` takes `data`, handed to a game's own `schedule`, and `onStart({ when, ends })`. `hush`
  now stops an overlap line still decoding. A line holds the floor until its `ends`, so a burst
  after the words is faded with it. `VoiceContext` includes `createBuffer`, for a `board`.
- **`packBins(pieces, { bin: false })`** leaves the bin off each cue. **`encodeWav(chans, { bits:
  16 })`** writes 16-bit; 24 stays the default.
- **`transcribe` takes the audio's bytes** as well as a path, and `fields` for more form fields
  (`{ tag_audio_events: 'false' }`) and `type` and `name` for its media type and file name.
- **To take them:** a game with a voice player copied from another game runs
  `umm-dev copy audio/voice.ts` and follows "Adopting the player in a game" in docs/voice.md.

## 0.14.1 (2026-11-14)

- **Fix: the kit's own docs page is no longer read as a questions file.** The page was
  `docs/questions.md`, a name `umm-dev questions` reads, so run over a folder holding the kit it
  listed five of the page's format notes as open questions. The page is now
  [docs/answering.md](docs/answering.md), and a test checks that the kit holds no file the
  scan reads.
- **To take it:** nothing. An `ANSWERS.md` written by 0.14.0 names the old page in its header;
  read docs/answering.md instead.

## 0.14.0 (2026-11-14)

- **New: `umm-dev questions`, a page for answering agents' questions.** It reads every
  questions file (`docs/QUESTIONS.md`, `questions-for-<name>.md` and the like) in a repo, or in
  every repo under a folder with `--root ..`, and shows one card at a time: the question, its
  context and its recommendation. `Y` goes with the recommendation, `N` says no, `/` then
  `Enter` answers in your own words, `D` drops a stale question, `S` puts one off, `U` undoes.
  A list view answers rows with one click. Each answer is written at once to `ANSWERS.md`
  beside the questions file, for the repo's next session to fold into its decision log.
  `umm-dev questions list` prints the same as text or JSON. The parser reads the shapes these
  files already have, so none needs rewriting. See [docs/answering.md](docs/answering.md).
- **The agents' paste block** in [docs/agents.md](docs/agents.md) has a line on questions and
  answers.
- **To take it:** nothing to change. To have agents read answers back, paste the new line from
  docs/agents.md into the game's CLAUDE.md.

## 0.13.1 (2026-11-14)

- **Fix: a note's touch line keeps its row on a touch screen.** 0.13.0 showed a
  `dev-splash__touch` line with `display: revert`, which dropped `dev-splash__controls`' flex row,
  so its items stacked. Each device's lines are now hidden on the other device instead.
- **A short screen** (440 px tall or less, such as a phone on its side) sets the note closer and
  smaller, so it keeps clear of the loading word.
- **To take it:** copy `runtime/boot/dev-splash.css` again (`umm-dev copy`).

## 0.13.0 (2026-11-14)

- **New: the splash can say what the game is, and that it is loading.** `devSplash` takes
  `note`, the game's own HTML under the lockup (what it is about, its controls), and `loading`,
  a word over the bar with dots that count up, so the bar no longer reads as another underline
  under the typed word. Both are off by default, so a game that passes neither looks the same.
  `dev-splash.css` styles a note's `<p>` lines, `<kbd>` keycaps and a
  `<ul class="dev-splash__controls">` row, and shows a line marked `dev-splash__keys` only with a
  mouse and keys and one marked `dev-splash__touch` only on a touch screen. `#dev-splash` is now a
  column, which changes nothing with the lockup alone. See [docs/build.md](docs/build.md).
- **To take it:** copy `runtime/boot/dev-splash.css` again (`umm-dev copy`), then pass `note` or
  `loading`. Without the new copy, the note shows unstyled.

## 0.12.1 (2026-11-13)

- **Fix: a slow CrazyGames SDK init no longer silences the portal.** `createPortalSdk` gave up on
  `init()` after `initWaitMs` (5 s) and returned the stub for good, so the portal heard no
  `loadingStart`, `loadingStop` or `gameplayStart`. In CrazyGames' own QA preview on 2026-11-13,
  init took 7 to 9 s (with an ad blocker on), and the QA checklist read "First gameplay start: No"
  for Bitto's First Job. Now boot still plays on at `initWaitMs`, but with a stand-in that joins
  the SDK when `init()` ends and replays `loadingStart`, `loadingStop`, `gameplayStart`, the
  feedback context and the listeners. A fast init and a failed init behave as before.
  `latePortal(ready, warn)` is exported for a game that builds its own. The fake portal answers
  `init()` at once, which is why `portalCheck` never saw this.
- **To take it:** copy `runtime/portal/portal-sdk.ts` again (`umm-dev copy`), rebuild the portal
  build, and check it in CrazyGames' QA preview: its Log tab should list `gameplayStart`.

## 0.12.0 (2026-11-12)

Three things each game's CrazyGames build had grown a copy of are in the kit now. Nothing in a
game must change; each is opt-in. See [docs/portal.md](docs/portal.md).

- **New: `umm-dev portal check`** (`runPortalCheck` in `@ummgames/dev/testing`). It builds the
  portal folder if `portal.build` is set, holds it to `checkPortalBuild`, scans its code for the
  game's `portal.forbidden` words, then opens it in the fake portal in Chrome once per run: by
  default CrazyGames' smallest desktop frame, 907 x 510, with the SDK and with the SDK blocked.
  Each run waits for `portal.ready`, shoots the title, runs the game's `portal.play` steps, and
  fails on a console error, another host, a missing file, a socket, a load over 20 s, or SDK
  calls out of order (`init` first, `loadingStart` then `loadingStop`, no `gameplayStart` before
  it or twice in a row, a `gameplayStart` once play ran). `noAds` fails any ad request, for a
  Basic Launch. A run with `touch: true` is an emulated phone. `--cpu` draws in software with no
  GPU lease. Stills and `report.json` go to `test-results/portal-check/`. A new `portal` section
  in `umm-dev.config.mjs` holds the settings.
- **New: `portalNoSelect()`** in `@ummgames/dev/vite`. It adds
  `body{-webkit-user-select:none;-moz-user-select:none;-ms-user-select:none;user-select:none}` to
  the portal build's `<head>`, as CrazyGames' technical rules ask. `NO_SELECT_CSS` and
  `noSelectCss(selector)` are exported too.
- **New: `licences({ text: 'notices.txt', textHeader })`** writes every shipped package's notice
  into one plain-text file at the top of the build, under the game's own copyright lines. It is
  read from `node_modules` like the rest, so three.js's MIT notice, which the minifier drops from
  the bundle, ships whenever `three` is a dependency. Use it in the site build as well as the
  portal build. `licencesText(list, { header, intro })` is the same text as a function.
- **To switch a game over:** replace its own portal runner with a `portal` section and
  `umm-dev portal check`, its hand-written `user-select` style with `portalNoSelect()`, and its
  hand-written `notices.txt` with `licences({ text: 'notices.txt', textHeader })`. Pass
  `include: ['@ummgames/dev']` to list the kit's own licence for its copied runtime code.

## 0.11.3 (2026-11-12)

- **The copyright holder is UMM LLC.** `LICENSE` and `package.json`'s `author` named "Uncle Matt
  Makes"; Matt formed UMM LLC on 2026-11-12 and asked for the games' copyright to name it, and the
  kit's runtime code ships inside every game. The licence stays MIT. "Uncle Matt Makes" stays the
  brand: the splash, the descriptions and the docs keep it.

## 0.11.2 (2026-11-12)

- **`presets/crazygames.json`: both preview videos are required.** CrazyGames' covers page, read
  2026-11-12, marks the landscape (1080p, 16:9) and portrait (1080p, 2:3) videos mandatory at
  submission. `umm-dev store` now fails a kit without them.
- **docs/portal.md:** with `publicDir` off, Vite does not rebase a root-absolute link to a public
  file in `index.html`, so `portalCheck` fails it; write it relative. And keep a game's adapter
  glue as plain functions, since an object the code writes to keeps the adapter in the site
  bundle. Both found by a game adopting 0.11.1.

## 0.11.1 (2026-11-12)

- **`runtime/portal/portal-sdk.ts`: the two top-level `Object.freeze` calls are marked
  `/* @__PURE__ */`.** A game that imports the adapter and calls it only under `if (PORTAL)` kept a
  bare `Object.freeze({...})` statement in its site bundle, because the bundler treats the call as a
  side effect. That shifted minified names, so the site build was no longer byte for byte the same.
  With the marks, the site bundle drops both. Re-copy with `umm-dev copy portal`.

## 0.11.0 (2026-11-12)

The web portal tools are back, checked against CrazyGames' rules as they read on 2026-11-12, and
the shared sim, input, audio and Worker runtime files (under "Also in 0.11.0"). Nothing in a game
must change. See [docs/portal.md](docs/portal.md).

**Why they came back.** 0.2.0 removed them, and each game that ships to a portal then kept its
own copy. One copy here is easier to keep right. The plugins and the fake portal are 0.1.2's, the
adapter is 0.1.2's with its late-ad mute fix, and what the games' copies grew since (a size line
on every build, a public folder listed by rule) is folded in.

- **`@ummgames/dev/vite`:** `portalSdk`, `portalPrune`, `portalSiteOnly` and `portalAssets` as in
  0.1.x, and `PORTAL_MODE`, `CRAZYGAMES_SDK_URL`, `CRAZYGAMES_LIMITS`, `orphanChunks`,
  `stripSiteOnly`, `overLimits`.
- **New: `portalCheck()`.** It reads the folder Vite wrote, `publicDir` copies included, and fails
  the build on more than 1,500 files or 50 MB, no `index.html` at the top, a root-absolute `src`
  or `href` in `index.html`, a source map, a dotfile, a `_headers`, or a `data-site-only` element
  left in. It prints the size on every build, and whether it fits the 20 MB mobile homepage.
  `checkPortalBuild(dir)` is the same check as a function.
- **New: `publicFiles(dir, { exclude })`**, every file in `public/` but dotfiles, site files and
  the excluded prefixes, for `portalAssets({ paths })`. `SITE_FILES` and
  `CRAZYGAMES_MOBILE_BYTES` are exported too.
- **Changed from 0.1.x:** `portalAssets` no longer checks limits; `limits` there throws when the
  config loads, pointing at `portalCheck`. The limits are decimal: 50 MB is 50,000,000 bytes, not
  52,428,800, the stricter reading of CrazyGames' "50MB". `CRAZYGAMES_ORIGINS` is not back: the
  portal hosts the files, so the portal build carries no `_headers`.
- **`runtime/portal/`** (`umm-dev copy portal`): `build-target.ts` (`PORTAL`) and
  `portal-sdk.ts`. The adapter keeps 0.1.2's calls and adds `rewardedAd()` (true only when the ad
  played to the end), `hasAdblock()`, `progress(percent)`, `setContext()`, `settings()` and
  `onSettings()`, `device`, `locale`, and `storage`, which saves through the SDK's data module and
  falls back to `localStorage`. The portal's `muteAudio` setting now mutes the game through the
  same `setMuted` an ad uses, from boot. With the SDK missing, blocked, slow or disabled, every
  call is a no-op and the game plays on: a Basic Launch needs no SDK.
- **`@ummgames/dev/testing`:** `fakePortal`, `fakeSdkScript`, `PORTAL_HOST` and
  `CRAZYGAMES_SDK_URL`. The fake SDK gains rewarded ads, settings, the data module, system info
  and `hasAdblock`; the portal gains `data()` and `setSettings()`. `applyHeaders` is gone with
  the portal's `_headers`.
- docs/portal.md is back, rewritten for the above.

**What a game must change:** nothing. A game that kept a copy of 0.1.x's portal code can drop it
for these: the 0.1.x calls are unchanged, but move `portalAssets({ limits })` to `portalCheck()`.
A game that takes the new `sim/rng.ts` calls `unitOnSphere(rng, out)` where it called
`rng.unit(out)` (below).

### Also in 0.11.0

- **`runtime/sim/sphere.ts`: `unitOnSphere(rng, out)`, out of `rng.ts`.** `Rng.unit` called
  `Math.cos` and `Math.sin`, so a sim whose guard test bans engine trig could not copy `rng.ts`. The
  direction is now a free function in its own file, with the same two draws in the same order; a game
  that called `rng.unit(out)` calls `unitOnSphere(rng, out)`. A test keeps engine trig out of `rng.ts`
  and `det.ts`.

- **New runtime files a game copies: `sim/rng.ts`, `sim/det.ts`, `sim/fixed-step.ts`,
  `input/stick.ts`, `audio/synth.ts` and `worker/security-headers.ts`.** Each was a file several
  games held their own copies of. The kit's file gives the same outputs as those copies: the same
  draws for a seed, the same floats to the bit, the same headers in the same order. Golden tests
  taken from the copies hold it there (`tests/runtime/sim-goldens.mjs`). Where copies differed, the
  difference is an option, not a fix: `new Rng(seed, { zeroSeed: GOLDEN_SEED, emptyPick:
  'undefined' })` keeps a copy that swapped a seed of 0 and returned `undefined` from an empty
  `pick`. `securityHeaders()` takes `headers()`'s `framedBy` and `rules` and returns exactly its
  `/*` set, for what a site Worker's script answers, which `_headers` never reaches; a kit test
  fails if the two differ. `audio/synth.ts` imports `audio/pitch.ts`. Nothing changes for a game
  until it takes a copy. docs/runtime.md, "`runtime/sim/`" and the other new sections, including
  how a game moves onto each.

- **`umm-dev copy --from <source>`: copy from the game's own sources.** Code that several games
  share but that cannot be public now copies like a runtime file. A game names each source in
  `runtime.sources` (`{ <name>: { repo, ref } }`), a git checkout on the same machine. Copy reads
  committed work at `ref` through git, and stamps the source's name, the commit that last changed
  the file, its path and its hash. `umm-dev drift` reads `runtime.sources` too, compares each such
  copy with the source at `ref`, diffs against the file at the header's commit, and calls a copy
  whose source is not on this machine `source not found`. A relative `repo` is read from the
  game's main checkout, so it works from every worktree. Nothing changes for a game without
  sources. `--ref` reads one copy at another commit-ish, such as a branch not merged yet.
  docs/runtime.md, "Copying from the game's own sources".

- **`headers()` sends `nosniff` and a referrer policy.** The set left both to Cloudflare Pages,
  which sends them itself, but every game site is on Workers static assets, which sends neither, so
  four sites and tv.ummgames.com went without them. A site with its own `_headers` that already has
  them (Blazewing's) is unchanged. Rebuild and deploy a site to pick it up.

- **`headers({ framedBy })`.** Exact `https://` origins that may frame the site build beside its own,
  for a station that airs a game. They join `frame-ancestors 'self'`, and `X-Frame-Options` is left
  out. Anything but an exact `https://` origin throws when the config loads. Without it, nothing
  changes.

- docs/audio.md: **the 0.10.0 note on recording sound calls was wrong.** It said the `state` hook
  records a game's sound calls frame by frame. The hook runs only on recorded frames, so calls from
  before the clip opens would all land on frame 0, and the route was never tested. The page now says
  the kit doesn't record them yet, that the mix bus is the last stage only, and what `cut` needs from
  an edit planned in beats.

## 0.10.2 (2026-11-04)

Fixes found by the release gate failing on a shared machine. Nothing in a game must change, but a
shot's first frames can move: see the first entry.

- `capture`: **a slow page load moved the game along.** The clock counted boot frames from the
  moment the page opened, so a game whose script arrived 532 real frames late (seen on a busy
  machine) was 532 frames younger at tick 0, and every frame of the shot differed from the last
  capture's, though `states.jsonl` agreed. Boot time now starts when the game first asks for a frame,
  or when the page finishes loading if it never does. `bootFrames` counts from there.
  `tests/media/media.slow.test.mjs` holds the game's script back to prove it, and its compare tests
  no longer need an earlier test: run alone, they printed `pixels: 0/0`.
- `gpu run`: **the watchdog starved on a busy machine.** It inherited `gpu.priority`, so the query
  that finds a dead run's command tree ran below normal and took more than 12 s. The command ran on,
  and the next waiter reclaimed the lease on top of it. It now raises itself to normal first.
- `gpu run`: **a waiter could crash the holder on Windows.** Replacing the holder file while a waiter
  was reading it threw `EPERM`, and the run died holding the lease until a reclaim. It now waits
  the read out. A waiter taking the lock while the last one was being deleted died the same way.

## 0.10.1 (2026-11-04)

The toy host and the shot check, fixed for a phone. A game with a copy of `toy-host.ts` should take
the new one (`umm-dev drift` prints the line).

- `runtime/making-of/toy-host.ts`: **a toy could stay on its poster on screen.** `near` fires only on
  crossing its margin, so a toy evicted inside the margin had nothing to bring it back, and a reader
  who scrolled back a little found an empty frame. A toy now mounts on reaching the screen too.
- `createLiveSet`: `seen` gave a place to anything it saw, so 2D toys filled the 3D cap and were then
  disposed as if they held a context. Only what was admitted holds a place now. A toy admitted while
  off screen no longer counts as on screen, which had kept it from ever being evicted.
- A toy evicted while its `mount` was running used to land on its poster, uncounted by the cap. It is
  now dropped when `mount` returns.
- `umm-dev making-of shot`: centres each stage and reads it before shooting the toy. A toy taller
  than the screen left its stage off the top, the capture's own scroll woke the toy above, and the
  page moved mid-capture: "drew nothing" for a toy that had drawn. It also waits for a stage the page
  builds after `load`.
- A clean shot does not prove the host. It passes each toy once, and the stuck poster needs a reader
  who comes back, so `tests/making-of/shot.slow.test.mjs` walks a page down and back instead.
## 0.10.0 (2026-11-04)

A mix bus. Nothing in a game must change.

**The kit could meter a soundtrack and put one in a cut, but not make one.** A tool that renders
its own stems now has the rest in `@ummgames/dev/audio`. See
[docs/audio.md](docs/audio.md#the-mix-bus).

- `master`, `limit`, `duck`, `phone`, `peakAt`, `gain`, `dbToGain`, `biquad`, `pass`, `shelf` and
  `encodeWav`, on plain channel arrays at any sample rate. The limiter's detector is the meter's
  true-peak interpolator.
- `Loudness` gains `range`, the loudness range in LU, so `umm-dev loudness --json` rows carry it too.
- docs/audio.md says how a soundtrack goes into `umm-dev cut`, and how the `state` hook records a
  game's sound calls frame by frame during a capture.

## 0.9.0 (2026-11-04)

A shared making-of core. Nothing in a game must change.

**Games that built a making-of each kept a fork of the same plumbing.** It now lives here, so a fix
reaches them all. See [docs/making-of.md](docs/making-of.md).

- `@ummgames/dev/making-of`: `createMakingOf(options)`, the site's Vite plugin, with the site's
  name, nav, footer, chapter list and the game's own page passes as options; and the source pass
  behind `data-const` and `data-snippet`, which reads numbers statically and cuts code by name,
  including JSON paths and `Class.member`.
- `umm-dev making-of shot`: loads every page in Chrome, shoots each toy, and exits 1 on a toy that
  drew nothing, a console error, or an element past the screen's edge.
- `createImportGraph` in `@ummgames/dev/testing`: the static import walker a site's guards use.
- `runtime/making-of/`: the toy host, controls, a 2D canvas, the page starters and a base
  stylesheet with tokens a game overrides.
- `typescript` joins the optional peers. Only `@ummgames/dev/making-of` needs it.
- **What a game may change:** nothing is required. A game with its own making-of can follow the
  quick start in [docs/making-of.md](docs/making-of.md) and delete its forks. Two things differ from
  the forks: a snippet's path links to a repo only when the game passes `source.repoBlob`, and
  `createToyClock` takes the game's step as an argument.

## 0.8.0 (2026-11-01)

A shared rumble scheduler. Nothing in a game must change.

- `runtime/input/haptics.ts`: rumble with a priority scheduler, so a light tick never cuts off a
  heavy hit. The game passes its own table of effects; the scheduler is pure (it takes the time),
  and `padSink`, `phoneSink` and `bothSinks` are the only code that touches a device. A hum under
  the effects, a strength slider, an on/off switch and a hold for pauses. Grown from a game's own
  copy; see [docs/runtime.md](docs/runtime.md#hapticsts).
- **What a game may change:** nothing is required. A game with its own rumble code can take
  `umm-dev copy input/haptics.ts` and keep its effects table beside it.
- `devSplash` and `injectSplash` skip a `<body>`, `</head>` or `id="dev-splash"` named inside a
  comment, `<script>` or `<style>`. Before, a comment naming `<body>` in the head put the whole
  splash inside the head's `<style>` (found moving platformer onto the plugin).
- Games track `main` instead of pinning a tag. Install lines name no tag
  (`github:unclemattmakes/ummgames-dev`); the lockfile still records the commit, and
  `pnpm update @ummgames/dev` moves a game to the newest. Tags are still cut for the changelog
  and for `umm-dev drift`, which fetches originals by tag.
- LICENSE says the MIT licence does not cover the Uncle Matt Makes portrait
  (`src/vite/brand/uncle-matt-circle.webp`): it is the brand mark, all rights reserved.

## 0.7.0 (2026-11-01)

The loading splash's page side moves into the kit. Nothing in a game must change.

**A game names itself once and the kit writes the splash.** Each game that showed the splash
kept its own copy of the markup (one sizer per word, kept in step with its word list by hand),
its own copy of the portrait, and its own steady watch. These now come from the kit.

- New Vite plugin `devSplash(options?)` in `@ummgames/dev/vite`. It writes the `#dev-splash`
  block first in `<body>` of `index.html`, with a sizer per word built from `game`, and links
  the game's copy of `dev-splash.css` before Vite reads the page, in dev and build. It serves
  the brand portrait in dev, emits it in the build at `brand/uncle-matt-circle.webp`, and names
  it on the `<img>` as `data-src`. Options: `game`, `words`, `portrait` (`true`, a path, or
  `false`), `portraitPath`, `css`, `url` and `page`. A page with its own `#dev-splash` keeps
  it, and a portrait at the same path in `public/` wins. Its helpers `splashWords`,
  `splashMarkup` and `injectSplash` and the constants `SPLASH_WORDS`, `SPLASH_PORTRAIT`,
  `SPLASH_PORTRAIT_FILE` and `SPLASH_CSS` are exported too. See
  [docs/build.md](docs/build.md#devsplashoptions-the-loading-splashs-page).
- `runtime/boot/dev-splash.ts`: `splashWords(game, words?)`, `splashWordsIn(root)`, and
  `createSteadyWatch(options?)` with `STEADY_WATCH` (`frameMs` 34, `frames` 20, `giveUpMs`
  3000). `startDevSplash` with no `words` types the sizers' words, and with no `portraitUrl`
  loads the `<img>`'s `data-src`. Passing either works as before, and markup with no
  `data-src` still means no portrait.
- **What a game may change:** nothing is required. A game with the hand-written splash takes
  the new `dev-splash.ts` (`umm-dev drift` prints the line), adds `devSplash({ game })`, and
  deletes its markup, stylesheet link, portrait, word list and steady watch:
  [docs/runtime.md, adopting the splash](docs/runtime.md#adopting-the-splash).

## 0.6.1 (2026-10-31)

A fix to `cut`. Nothing in a game must change.

**An overlay or card that ends with the cut stays on to the last frame.** Before, every overlay
and card faded out over its last `fade` seconds, so an end logo either faded away as the cut ended
or had to come on with no fade at all
([#1](https://github.com/unclemattmakes/ummgames-dev/issues/1)). Now one whose `to` is the
cut's length fades in only; the cut's own `fadeOut` still fades everything. One that ends earlier
fades in and out as before.

- **What a game may change:** nothing is required. An edit list that set `fade: 0` on an end
  logo to keep it on screen can now give it a fade-in. One that relied on an end overlay fading
  out before the last frame should end it a little earlier, or use the cut's `fadeOut`.

## 0.6.0 (2026-10-30)

A shared procedural music core and a shared leaderboard-server core. Nothing in a game must
change.

**A shared core for procedural music.** Five games each wrote their own step sequencer with the
same pure parts: scale degrees, where a step falls in its bar and form, when a song or a layer
may change, and the look-ahead clock. `runtime/audio/` now holds all four, with no Web Audio and
no clock, so a game copies them and keeps only its voices, patches and tracks.

- New runtime file `runtime/audio/form.ts`: `position` (bar, beat, phrase, pass, first and last
  bar of a step), `sectionAt` and `FORM` (`A B A2 D`), `lineAt` (a melody written a bar at a
  time), `holdSteps` (how long a note holds), `hitAt` (drum strings, with `DRUM_WEIGHTS` or the
  game's own), `swingOffset`, `stepsToGrid`, `snapToGrid` and `resumeBar`.
- New runtime file `runtime/audio/conductor.ts`: `Conductor`, which holds the song and the level
  and lands each change only on its line (a song on a bar or phrase line, a rise and a fall on
  the boundary the options give, or one a change names), and `levelFor` (intensity to level,
  with hysteresis). After a stall it waits for the next line queued, so nothing changes mid-bar.
- `runtime/audio/pitch.ts`: `chordTones(scale, root, size?)`, and the scales `LYDIAN`,
  `MIXOLYDIAN` and `PHRYGIAN_DOMINANT`.
- `runtime/audio/step-clock.ts`: `advanceSteps` takes a step length per step (`StepLength`, a
  number or a function of the step), so a tempo can change on a bar line. A number works as
  before.
- See [docs/runtime.md](docs/runtime.md#runtimeaudio).
- **What a game may change:** nothing is required. A game with copies of `pitch.ts` or
  `step-clock.ts` sees them as `changed upstream` in `umm-dev drift`, and takes them with the line
  drift prints. A game with its own sequencer copies `form.ts` and `conductor.ts`
  (`umm-dev copy audio`) and moves to them a piece at a time.

**A shared leaderboard-server core to copy, and a D1 binding for tests.** Games that run their
own board on a Cloudflare Worker over D1 can take the parts every board does the same way,
instead of keeping drifting copies of each other's.

- New runtime folder `runtime/board/`: capped body reads and JSON refusals (`http.ts`), SHA-256
  owner-key and salted-sender hashes with IPv6 folded to its /64 (`digest.ts`), random ids
  (`ids.ts`), the generated-handle word lists (`handles.ts`), fixed-window rate limits in a
  `rate` table (`rate.ts`), the `rate`, `blocks` and `admin_log` schema with `schemaProblems`
  (`schema.ts`), blocks and the admin log (`moderation.ts`), the bearer-token admin door with
  block and log routes (`admin.ts`), and the front of a submit with a per-day stored cap
  (`submit.ts`). The game keeps its runs table, validator, board keys and public routes, and
  meets the core through `defineBoard(config)` (`board.ts`): its block kinds, its own sweep and
  its refusal shape. Copy it with `umm-dev copy board`. See [docs/board.md](docs/board.md).
- New in `@ummgames/dev/testing`: `createD1(options?)`, a D1 binding over `node:sqlite` with a
  migrations folder applied, and `parameterCount(sql)`. It keeps D1's behaviours a test could
  otherwise pass without: SQL compiled at run time, `D1_TYPE_ERROR` on `undefined`, a wrong
  number of bindings refused, per-statement `changes`, blobs as number arrays, a batch rolled
  back whole. Needs node 22.13 or later, and loads `node:sqlite` only when called.
- **What a game may change:** nothing is required. A game with its own board can move onto the
  core a piece at a time ([docs/board.md](docs/board.md#moving-a-games-own-board-onto-the-core)).
  Its rate rows start again once if they counted hours rather than ms.

## 0.5.0 (2026-10-30)

**A shared GLB shrink pass, and Web Audio sequencer helpers to copy.** Games that carried their
own glTF optimize script, meshopt decoder or pitch helpers can use these instead.

- New command `umm-dev gltf optimize <file...> [--level medium|high] [--no-keep-extras]
  [--dry-run]`: dedup, weld, prune and meshopt compression, rewriting each GLB in place and
  printing a size line per file. It never joins or flattens meshes, so node extras survive, and
  it writes a file only when the result is smaller, so a second run leaves it alone.
  See [docs/gltf.md](docs/gltf.md).
- New entry point `@ummgames/dev/gltf`: `createGltfIO()` (a NodeIO with `ALL_EXTENSIONS` and
  both meshopt codecs), `decodeMeshoptGlb(glb)` (a KHR_ or EXT_meshopt_compression GLB as a
  plain one, since glTF-Transform 4.5 cannot read KHR) and `optimizeGlb(file, opts)`.
- `@gltf-transform/core`, `/extensions`, `/functions` (4.5.1) and `meshoptimizer` (1.3.0) are
  new optional peer dependencies. They are imported only when a glTF function runs, so a game
  that never uses glTF installs nothing new, and `umm-dev` starts without them.
- New runtime folder `runtime/audio/`: `pitch.ts` (`note`, `dbToGain`, `degree` and six scales)
  and `step-clock.ts` (`advanceSteps`, a look-ahead step cursor that skips onto the grid after a
  stall instead of playing a burst of late steps, and `createTicker`). Copy them with
  `umm-dev copy audio`. See [docs/runtime.md](docs/runtime.md#runtimeaudio).
- **What a game may change:** nothing is required. A game that wants `umm-dev gltf` adds the four
  glTF packages (`pnpm add -D @gltf-transform/core@4.5.1 @gltf-transform/extensions@4.5.1
  @gltf-transform/functions@4.5.1 meshoptimizer@1.3.0`); it may then replace its own optimize
  script or meshopt decoder with the kit's.

## 0.4.0 (2026-10-29)

**A hung command can no longer hold the GPU lease for hours.** Under the default
`gpu.overrun: 'warn'`, a run still warns at the end of its booking, and now stops its own
command once it is `gpu.overrunGraceMinutes` (default 30) past it, exiting 124. Before, a live
holder was never stopped: on one machine a capture that hung on its third shot held the lease
for 12.5 hours, with every other session queued behind it, until someone released it by hand.
No waiter takes the lease from a live holder; the holder's own `gpu run` stops itself.

- New `gpu` key: `overrunGraceMinutes` (default `30`). `0` stops at the booking, as `'kill'` does.
- The end-of-booking warning names when the run will be stopped, and a waiter behind a
  `umm-dev` holder past its booking is told the holder stops itself.
- **What a game may change:** nothing is required. A run that is genuinely longer than its
  booking plus 30 minutes is now stopped: book what it takes (`--long` over 45m), or raise
  `overrunGraceMinutes`. A game on `overrun: 'kill'` sees no change.

## 0.3.0 (2026-10-25)

**`store` can archive the previous kit.** A new opt-in `archive` step, run first, zips the last
kit (all of `<out>` but `<out>/capture`) to `<archiveDir>/<out>-<YYYY-MM-DD>.zip` before
anything overwrites it. The date is when the kit's captures were made; a second archive of one
date gets `-2`, `-3` and on. Run it with `umm-dev store --archive`, alone with
`--steps archive`, or on every run with `store.archive: true`.

- New `store` keys: `archive` (default `false`) and `archiveDir` (default `'store-archive'`).
- Capture's `meta.json` now records `capturedAt`, an ISO time. For captures made before this,
  the archive step uses the `meta.json` file's time.
- `@ummgames/dev/media` exports `archiveKit`, `captureDate` and `writeZip` (a dependency-free zip
  writer; no zip64, so under 4 GB).
- **What a game may change:** nothing is required. A game that wants a dated history of its
  store kits adds `store-archive/` to `.gitignore` (or commits it on purpose) and runs
  `umm-dev store --archive`, or sets `archive: true`.

## 0.2.2 (2026-10-25)

**`cut` joins a dissolve that follows a hard cut.** An edit list with a hard cut (no `dissolve`)
and any `dissolve` after it failed in the final pass with `First input link main timebase
(1/1000000) do not match the corresponding second input link xfade timebase`: the hard cut's
`concat` changes the stream's timebase, and `xfade` needs both inputs on one. Such a join now puts
every segment on ffmpeg's default timebase first. Joins without that mix build the same commands
as before.

- **What a game may change:** nothing is required. An edit list that turned its hard cuts into
  short dissolves to get round this can use hard cuts again.
- The README and `docs/upgrading.md` install lines name the current tag again (0.2.1 left them
  on `v0.2.0`).

## 0.2.1 (2026-10-25)

**capture and store draw on the GPU by default.** With no `capture.browser.channel`, the browser
is now the installed Chrome, then Edge, then Playwright's Chromium (it was Playwright's Chromium
first). Playwright's headless shell draws WebGL in software (SwiftShader), which made a 3D
game's capture about 20x slower; the installed Chrome uses the GPU while still headless. Each
game had been finding this out for itself and setting `channel: 'chrome'`.

- Capture checks the WebGL renderer once per run and warns when it is a software one
  (SwiftShader, llvmpipe, WARP), with the fix.
- Falling back to Playwright's Chromium is logged, since it means software drawing.
- **What a game may change:** nothing is required. `browser: { channel: 'chrome' }` in
  `umm-dev.config.mjs` is now the default and can go. A game that wants Playwright's own build
  sets `channel: 'chromium'`. Footage from Chrome can differ by a few pixels from the headless
  shell's, so a game comparing against old captures should re-capture its reference once.

## 0.2.0 (2026-10-25)

**The web portal tools are removed.** The kit now covers a game's own site build only. A game
that ships to a portal keeps that code itself, or stays on 0.1.x.

- **Gone from `@ummgames/dev/vite`:** `portalSdk`, `portalPrune`, `portalSiteOnly`,
  `portalAssets`, `stripSiteOnly`, `orphanChunks`, `overLimits`, `PORTAL_MODE`,
  `CRAZYGAMES_SDK_URL`, `CRAZYGAMES_ORIGINS` and `CRAZYGAMES_LIMITS`.
- **Gone from `@ummgames/dev/testing`:** `fakePortal`, `fakeSdkScript`, `PORTAL_HOST` and
  `CRAZYGAMES_SDK_URL`. `headersFor` stays, now documented in `docs/build.md`.
- **Gone from `runtime/`:** `runtime/portal/` (`portal-sdk.ts`, `build-target.ts`). A game's
  copies keep working; `umm-dev drift` reports them as `no longer shipped`.
- **`headers()` is for the site build only.** `target` and `frameAncestors` are removed, and
  `securityHeaders()` takes no options. Passing either option throws when the config loads, so
  an old portal config fails instead of shipping headers that refuse the portal's frame.
- `docs/portal.md` is removed.
- **The store kit stays.** `umm-dev store` and `presets/crazygames.json` are unchanged; their
  docs say "storefront" where they said "portal".

**What a game must change:**
- Any import of the names above: move that code into the game, or keep the game on `v0.1.2`.
- `headers({ target: 'portal' })`: drop `headers()` from that build and write its `_headers`
  yourself. The site build's `headers()` is unchanged.
- Copies of `runtime/portal/` fail `umm-dev drift --strict`, which counts `no longer shipped` as
  drift. Delete each copy's line 1 header: the file is the game's own from then on.
- Nothing for a game that uses only the site build plugins, the media chain, the agent tools,
  guards or presets.

**Dependencies:** this repo's own Vite moves to 8.3.5 and Vitest to 4.1.12, clearing the audit
advisories against 8.2.1 and 4.1.10. The `vite` peer range games see is unchanged (`>=7`).
Two GPU lease tests no longer depend on how fast the machine starts processes.

## 0.1.2 (2026-10-24)

- **The paste block in `docs/agents.md` keeps every `@` inside backticks.** Claude Code reads a
  bare `@path` in a CLAUDE.md as a file import, and the block had three bare
  `@ummgames/dev` mentions. A docs test now holds the block, and this repo's CLAUDE.md, to that
  rule. A game that pasted the v0.1.1 block can wrap those three mentions by hand.

## 0.1.1 (2026-10-24)

**A full documentation pass,** for people and for AI agents.
- **One layout for every area page:**
  1. what it is for;
  2. Quick start;
  3. options tables;
  4. Config tables with defaults;
  5. file formats;
  6. how it works;
  7. Troubleshooting with the real messages;
  8. For agents.
- **New pages:**
  - `docs/README.md`, the map of every page;
  - `getting-started.md`;
  - `adopting.md`, for a game with its own copies;
  - `upgrading.md`;
  - `agents.md`, with a block to paste into a game's CLAUDE.md;
  - `troubleshooting.md`;
  - `known-issues.md`, the bugs found in this pass and not yet fixed, with workarounds;
  - `maintaining.md`.
- **Corrections from adopting the kit in a real npm game by following only the docs:**
  - the agents block works with either package manager;
  - typechecking `umm-dev.config.mjs` needs `allowJs`, and the file in the tsconfig's `include`;
  - the presets' tools must be installed by the game;
  - Playwright empties capture's default output folder;
  - the portal spec needs its own Playwright config;
  - `store --steps check` lists what a portal needs.
- `CHANGELOG.md` now ships in the package.
- `CaptureClock` types `ready`'s second argument.
- `tests/docs.test.mjs` checks that every link and anchor resolves, every command's `--help`
  runs, and every config section has a Config table.

**`defineConfig` is typed.** `UmmDevConfig` covers every section, and every section's type is
exported. With `// @ts-check` in `umm-dev.config.mjs`, a misspelt section or key is a type error.

**Fixes:**
- `--help` after a subcommand prints the usage and runs nothing. `gpu wait --help` used to wait.
- A hook skips the denylist when `guard.denylist` is `false`, as it does for `null`. It used to
  fail every commit.
- `copy`'s refusal names the `--to` it needs. Followed literally, the old hint wrote to the
  default path.

**Runtime files: comments only.** The doc comments changed in five files:
- `runtime/portal/portal-sdk.ts`;
- `runtime/portal/build-target.ts`;
- `runtime/input/pad-profiles.ts`;
- `runtime/boot/dev-splash.ts`;
- `runtime/dev/palette.ts`.

No code changed in any of them. After moving to the release that carries this, `umm-dev drift`
shows untouched copies of these files as `changed upstream`; `umm-dev copy` updates them in
place.

## 0.1.0 (2026-10-24)

The first release. These are tools that each game used to keep its own drifting copy of, merged into one package.

- **Media.**
  - `umm-dev capture` records in virtual time: every frame exact, seeded randomness, `expect` checks.
  - `umm-dev cut` cuts from an edit list: dissolves, wipes, cards, reframing, `--print` without ffmpeg.
  - `umm-dev store` makes a portal store kit from the game's own templates, checked against `presets/crazygames.json`.
  - `umm-dev loop` makes a site loop and its poster.
- **Portal and build.**
  - `@ummgames/dev/vite` holds the portal SDK injection, prune and site-only plugins, and `headers` with a portal build that the portal can frame.
  - It also holds the 404 page, licences, and the app icon and share card.
  - `@ummgames/dev/testing` provides `fakePortal`.
- **Agent kit.**
  - `umm-dev gpu` is a machine-wide GPU lease. It shares its lock format with the older per-repository `gpu.sh` scripts.
  - `umm-dev worktree` hydrates a worktree, or removes it after safety checks.
  - `umm-dev merge` resolves markdown conflicts, by hand or as a merge driver.
  - `umm-dev guard` checks em dashes, CLAUDE.md size and a path denylist, and installs git hooks.
- **Runtime code, copied rather than linked.**
  - `umm-dev copy` and `umm-dev drift` copy runtime files into a game and report how far each copy has moved.
  - `runtime/portal/` holds the CrazyGames SDK adapter.
    - Multiplayer is optional.
    - An ad that starts after the no-show wait now mutes the game, and unmutes it when it ends.
  - The first runtime sources: `runtime/dev/` (the dev palette, perf HUD and recorder, tuner), `runtime/input/pad-profiles.ts`, and `runtime/boot/dev-splash.ts`.
- **Presets.** Biome, tsconfig, Vitest and Playwright.
- **Audio.** `umm-dev loudness` and `@ummgames/dev/audio`, a BS.1770 meter.
- **Reviewed before release.**
  - `worktree remove` refuses nested worktrees, unreachable detached commits and hidden untracked files.
  - The watchdog never kills a pid that another process may have reused.
  - Capture output paths, drift headers and URLs are confined to their folders.
  - `guard install-hooks` and `copy --force` overwrite only what they wrote or what was named.
