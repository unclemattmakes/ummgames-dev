# Desktop: the Electron shell for Steam

A game's Vite build in a window of its own, for Steam on Windows, and on the Steam Deck through
Proton. The shell serves `dist/` over a private `app://` scheme, opens fullscreen unless the
player chose a window, toggles it with F11 and Alt+Enter, keeps saves as files for Steam Cloud,
and hands the page a small bridge: quit, saves, fullscreen, Steam and any logs the game keeps.
Steamworks (achievements, stats, Rich Presence, Timeline moments) is optional, and off unless
the game asks for it. The package is a Windows game folder for a Steam depot, with no installer.
Uploading it to Steam is [steam.md](steam.md).

| Piece | Kind | What it does |
|---|---|---|
| `runtime/desktop/shell.cjs` | copied | The main process: the window, the scheme, fullscreen, saves, logs, HID grants |
| `runtime/desktop/preload.cjs` | copied | The bridge on `window`: `quit`, `saves`, `fullscreen`, `steam`, the logs |
| `runtime/desktop/saves.cjs` | copied | Saves as files, with a backup; plain Node |
| `runtime/desktop/steam.cjs` | copied | Steamworks, optional: loads `steamworks-ffi-node` and Valve's dll, checks every value from the page |
| `desktopBuilder` in `@ummgames/dev/desktop` | linked | The electron-builder config: the shell's files and `dist/`, no asar, the Windows `dir` target |
| `umm-dev desktop check` and `runShellChecks` | linked | Drives the packaged exe and fails if the shell breaks |
| `umm-dev steam-machine` and `steamMachine` | linked | Puts the packaged build on a paired Steam Machine or Deck, over the network |

The shell is copied because it ships inside the exe. The game writes one small file of its own,
`main.cjs`, that calls `startShell` with its name and settings.

## Quick start

From the game's root, with `electron` and `electron-builder` in its devDependencies at exact
versions, and `playwright` for the check:

```sh
pnpm exec umm-dev copy desktop --to electron/   # shell.cjs, preload.cjs, saves.cjs, steam.cjs
```

The copy says `steamworks-ffi-node` is not in package.json. Add it only for Steam (below).

`electron/main.cjs` (package.json's `"main": "electron/main.cjs"`):

```js
const { startShell } = require('./shell.cjs')
startShell({ title: 'My Game', envPrefix: 'MYGAME', bridge: 'myGameDesktop', channel: 'mygame' })
```

`electron-builder.js`, beside package.json:

```js
import { desktopBuilder } from '@ummgames/dev/desktop'
export default desktopBuilder({ appId: 'com.example.my-game', productName: 'My Game', executableName: 'MyGame' })
```

Then `vite build && electron-builder --win dir` makes `dist-electron/win-unpacked/MyGame.exe`.
`electron-builder` looks for a YAML config before `electron-builder.js`: delete any
`electron-builder.yml`. In a game without `"type": "module"`, name it `electron-builder.cjs` and
use `require`.

Check it, with `desktop` in `umm-dev.config.mjs` (below):

```sh
pnpm exec umm-dev desktop check
```

When it works, every line starts `ok` and the last says `all passed`.

## Steam quick start

1. **Download the Steamworks SDK.** This is the developer's step: it needs a Steamworks partner
   sign-in, and Valve's licence keeps the dll out of npm and out of this kit. From
   partner.steamgames.com, download the SDK and copy its `redistributable_bin` folder to
   `steamworks_sdk/redistributable_bin` at the game's root. The package needs only
   `win64/steam_api64.dll`. Whether to commit it is the game's call; the kit never does.
2. **Add the package**, pinned, and tell pnpm not to run its scripts (koffi's builds from source
   when no prebuilt fits; the prebuilt comes as an optional package):
   ```sh
   pnpm add -D -E steamworks-ffi-node@0.12.0
   ```
   ```yaml
   # pnpm-workspace.yaml
   allowBuilds:
     koffi: false
     steamworks-ffi-node: false
   ```
3. **Ask for Steam** in `main.cjs`, and pack it in `electron-builder.js`:
   ```js
   startShell({ title: 'My Game', envPrefix: 'MYGAME', bridge: 'myGameDesktop', steam: { appId: 1234560 } })
   ```
   ```js
   export default desktopBuilder({ appId: 'com.example.my-game', productName: 'My Game', executableName: 'MyGame', steam: true })
   ```
4. **Try it on Valve's test app.** With Steam running and signed in, start the game with
   `MYGAME_STEAM_APPID=480` (Spacewar, which every account can use). The console says
   `steam: on, app 480`, and `window.myGameDesktop.steam.running()` is true. Without Steam, or
   without the dll, it says `steam: off, <why>` and the game runs as before.

## `runtime/desktop/shell.cjs`

`startShell(options)` starts the shell. Call it once, from the game's Electron entry. It
requires `electron` and `./saves.cjs`, and `./steam.cjs` only with the `steam` option; the
window loads `./preload.cjs`, beside it.

| Option | Type | Default | What it does |
|---|---|---|---|
| `title` | string | required | The window's title. |
| `envPrefix` | string | `'GAME'` | The prefix of the environment variables below. |
| `bridge` | string | `'gameDesktop'` | The name of the bridge on `window`. |
| `channel` | string | `'game'` | The IPC channel prefix: `<channel>:quit`, `<channel>:readSave` and so on. |
| `dist` | string | `<shell folder>/../dist` | The built game. |
| `width`, `height` | number | `1280`, `800` | The window's size when it is a window. The Deck's screen is 1280x800. |
| `minWidth`, `minHeight` | number | `960`, `540` | The smallest window. |
| `backgroundColor` | string | `'#000000'` | Shown before the page draws. |
| `hid` | `{ vendorId, productIds }[]` | `[]` | HID devices granted with no chooser. `DUALSENSE` is exported. Nothing is granted when empty. |
| `logs` | `{ [method]: { file, maxBytes? } }` | `{}` | Logs the page sends whole. Each becomes a method on the bridge, `<method>(text)`, and the text lands in `<userData>/<file>`. `maxBytes` defaults to 8 MiB of UTF-8; a longer text is dropped. `startShell` throws on a log named like a bridge member or channel (`RESERVED`: `quit`, `saves`, `fullscreen`, `readSave`, `writeSave`, `writeSaveNow`, `isFullscreen`, `setFullscreen`), a name that is not an identifier, or a file outside the user-data folder, in `saves/`, or `display.json`. |
| `switches` | `(string \| [string, string])[]` | `[]` | More Chromium switches. |
| `singleInstance` | boolean | `true` | One game per user-data folder: a second launch quits and brings the first window forward, so two games never write one save. `false` turns it off. |
| `external` | string[] | `[]` | https origins a link may open in the player's browser (`'https://store.steampowered.com'`). Everything else outside the game is refused. `startShell` throws on an origin that is not https. |
| `steam` | `{ appId?, restartIfNecessary?, sdkPath? }` | none | Steamworks (`steam.cjs`). Without it Steam is never loaded, and the bridge's `steam` answers as off. See below. |

**`steam`'s keys:**

| Key | Type | Default | What it does |
|---|---|---|---|
| `appId` | number | none | The game's Steam app id. `<P>_STEAM_APPID` overrides it. With neither, Steam stays off. |
| `restartIfNecessary` | boolean | `false` | Call `SteamAPI_RestartAppIfNecessary` first: a launch from outside Steam quits, and Steam starts the game. Only for a build that ships; it would stop every local run. |
| `sdkPath` | string | `<shell folder>/../steamworks_sdk` | The folder holding `redistributable_bin`: the game root when run from source, `resources/app` in the package. |

**Environment**, each with the game's prefix, for checks and Steam launch options:

| Variable | What it does |
|---|---|
| `<P>_USER_DATA` | A user-data folder of the check's own, so a check never opens the player's saves. |
| `<P>_WINDOWED=1` | Open as a window this launch, whatever `display.json` says. |
| `<P>_SOFTWARE=1` | WebGL on the CPU (SwiftShader), for a machine or CI with no GPU. |
| `<P>_QUERY` | The page's URL flags: `MYGAME_QUERY="mute=1" %command%` in Steam's launch options. |
| `<P>_STEAM_APPID` | The Steam app id, over the `steam` option's: `480` for Valve's test app, `0` for Steam off. Read only when the `steam` option is given. |

## `runtime/desktop/preload.cjs`

The bridge, on `window[bridge]`:

| Member | What it does |
|---|---|
| `quit()` | Closes the game. |
| `saves.read(name)` | The save's text, or `null`. Synchronous, so a page can load its saves at boot. A broken file falls back on its backup. |
| `saves.write(name, text)` | Writes a save, not waited for, with no answer. Refused unless `text` is one whole JSON value. |
| `saves.writeNow(name, text)` | Writes a save and waits until it is on disk: true, or false when it was refused or the write failed. Use it on `pagehide` and wherever the game must know, since a plain `write` sent as the page goes may never arrive. It blocks the page while it writes, so keep `write` for saves during play. |
| `fullscreen.get()` | True when the window is fullscreen. |
| `fullscreen.set(on)` | Sets it. |
| `fullscreen.onChange(fn)` | `fn(on)` whenever it changes, by F11, Alt+Enter or `set`. Returns a function that stops it. |
| `steam.running()` | True when Steam is on. Synchronous; asked once, since the shell decides at launch. |
| `steam.achievements(ids)` | Sets each achievement (API name) not yet set, then stores once. |
| `steam.stats(stats)` | `{ name: number }`: sets each as an INT32 stat, then stores once. |
| `steam.presence(values)` | `{ key: string }`: sets each Rich Presence key; an empty value removes its key; `{}` clears every key. |
| `steam.timeline(moment)` | `{ icon, title, description?, priority? }`: one instant moment on the Steam Timeline. |
| `<method>(text)` | One per entry in `logs`. |

The `steam` member is there whether Steam is on or off, so a game calls it without asking first.
With Steam off, `running()` is false and the rest do nothing. None of them throws or returns
anything. In TypeScript:

```ts
steam: {
  running(): boolean
  achievements(ids: string[]): void
  stats(stats: Record<string, number>): void
  presence(values: Record<string, string>): void
  timeline(e: { icon: string; title: string; description?: string; priority?: number }): void
}
```

It is sandboxed and requires only `electron`. It reads its settings from one argument the shell
passes, `--umm-shell=<JSON>`, and throws without it.

## `runtime/desktop/saves.cjs`

`readSave(dir, name)` and `writeSave(dir, name, text)`. One JSON file per save in
`<userData>/saves`, so Steam Cloud can sync the folder. A name is lower-case letters only
(`meta`, `settings`), so it cannot leave the folder, and not a name Windows keeps for a device
(`con`, `nul`, `aux`, `prn`; `com1` and `lpt1` already have digits). A write goes to a temp file,
the old save becomes `.bak`, and the temp file takes its place. A save is at most `MAX_BYTES`,
4 MiB of UTF-8.

## `runtime/desktop/steam.cjs`

`startSteam(options)`, which the shell calls. Steam is on only when all of these hold, in this
order; the first that fails leaves it off with one console line, `steam: off, <why>`:

1. an app id: the option, or `<P>_STEAM_APPID` (`0` is off);
2. `steamworks-ffi-node` loads;
3. Valve's dll is in `<sdkPath>/redistributable_bin` (`win64/steam_api64.dll` on Windows x64);
4. with `restartIfNecessary`, Steam does not ask to relaunch the game;
5. `SteamAPI_Init` answers yes: Steam is running and signed in;
6. the package has every binding this file uses.

When on, it says `steam: on, app <id>`, and runs Steam's callbacks every 100 ms until the game
quits. Every value from the page is checked in the main process; a bad entry is dropped, and the
first drop of each kind is said once:

| Value | Rule |
|---|---|
| An achievement id, a stat name | A letter or `_`, then letters, digits and `_`; at most 128 characters |
| A list of ids, an object of stats | At most 100 entries; a list is a list, an object is an object, or the call does nothing |
| A stat's value | A finite number; a fraction is cut to its whole part, and a value past INT32 is held at its end |
| A Rich Presence key | An identifier of at most 63 bytes; at most 30 keys in one call |
| A Rich Presence value | A string of at most 255 UTF-8 bytes |
| A Timeline moment | `icon` an identifier of at most 64 characters (`steam_marker`, `steam_combat`, a custom icon's name); `title` and `description` strings of at most 255 bytes; `priority` a finite number, cut to a whole one and held from 0 to 1000 (default 0) |

**The Timeline** binds to whichever call the dll has: `AddInstantaneousTimelineEvent` (SDK 1.61
and later), else `AddTimelineEvent` (1.60). An older dll has neither, and Steam says
`steam: on, app <id> (no Timeline in this steam_api)`. A moment is a marker, not a suggested clip.

## `desktopBuilder(options)`

From `@ummgames/dev/desktop`. Returns an electron-builder config.

| Option | Type | Default | What it does |
|---|---|---|---|
| `appId` | string | required | Reverse-DNS: `'com.example.my-game'`. |
| `productName` | string | required | The name Windows shows. |
| `executableName` | string | required | The exe's name, without `.exe`. |
| `copyright` | string | none | The exe's copyright line. |
| `icon` | string | `<shellDir>/icon.png` | A 256 px or larger PNG. |
| `shellDir` | string | `'electron'` | Where the game keeps the shell. |
| `shellFiles` | string[] | `SHELL_FILES` | The shell's files: `main.cjs`, `shell.cjs`, `preload.cjs`, `saves.cjs`. |
| `files` | string[] | `[]` | More globs to package. |
| `output` | string | `'dist-electron'` | Where the package goes. |
| `languages` | string[] | `['en-US']` | Chromium languages kept; each other one is about 1 MB. |
| `steam` | boolean | `false` | Pack Steam: `steam.cjs` in the shell's files, and what `steamFiles` finds (below). |
| `root` | string | `process.cwd()` | The game's root, where `steam` looks for packages and the SDK. |

The config packages the shell's files, `dist/` and `package.json` and no `node_modules` (the
game is bundled), with `asar: false`, and builds the Windows `dir` target. It throws when a
required option is missing.

**`steam: true`** adds `steamFiles(root)`: `steamworks-ffi-node`, `koffi` and
`@koromix/koffi-win32-x64`, each found in the game's install (pnpm's links followed, not
`NODE_PATH`) and copied into `resources/app/node_modules/`, flat, so the shell's `require` finds
them; and `steamworks_sdk/redistributable_bin/win64/**` when the game has the dll there. It
throws when a package is not installed: package on Windows x64, where pnpm installs koffi's
Windows build. Without the dll it warns and packs none, and the game runs with Steam off.
`STEAM_FILE` (`'steam.cjs'`) and `STEAM_SDK_DIR` (`'steamworks_sdk/redistributable_bin'`) are
exported too.

## `umm-dev desktop check`

```
umm-dev desktop check [--gpu] [--out <dir>]
```

Launches the packaged exe three times on a user-data folder of its own and checks:

1. the bridge has `quit`, `saves` and `fullscreen`; its `steam` is off and none of its calls
   throws, good values or bad; F11 goes fullscreen and Alt+Enter leaves; the
   page hears both and reads the window; `display.json` keeps the choice; IndexedDB works on
   `app://`; no page errors;
2. localStorage survives a relaunch; a save is a file and a broken write is refused; a save name
   cannot leave the saves folder; a second write keeps a backup; a broken save falls back on it;
3. a chosen window opens as a window; a fresh install opens fullscreen.

| Option | What it does |
|---|---|
| `--gpu` | Render on the GPU. Wrap the run in `umm-dev gpu run`. Without it WebGL runs on the CPU, which proves the package but not the frame rate. |
| `--out <dir>` | Stills and the check's user-data folder. Default `desktop.out`. |

Every launch sets `<P>_STEAM_APPID=0`, so the check never starts Steam, whatever `main.cjs`
says. A shell copied before 0.27.0 has no `steam` on the bridge and fails that line: copy the
folder again.

Exit codes: 0 every check passed; 1 a check failed, or the exe is missing; 64 usage, or no
`desktop.exe` in the config.

### Config: `desktop`

| Key | Type | Default | What it does |
|---|---|---|---|
| `exe` | string | required | The packaged exe, from the game root: `'dist-electron/win-unpacked/MyGame.exe'`. `umm-dev steam-machine` sends the folder it is in. |
| `envPrefix` | string | `'GAME'` | The shell's `envPrefix`. |
| `bridge` | string | `'gameDesktop'` | The shell's `bridge`. |
| `query` | string | `''` | The page's URL flags for every launch: `'mute=1'`. |
| `ready` | function | the page's load | A page function, true once the game has started. |
| `out` | string | `'captures/desktop-check'` | Stills and the check's user-data folder. |
| `devkitTitle` | string | the exe's name without `.exe` | The title's name on a Steam Machine, and its folder there. Letters, digits, `_` and `-`, starting with a letter or digit. Set it when the exe's name has a space, or when two games have exes of the same name. |

## `umm-dev steam-machine`

```
umm-dev steam-machine [--look | --run] [--at <address>]
```

Puts the packaged build on a Steam Machine or a Steam Deck on the same network, as Title Upload in
Valve's SteamOS Devkit Client does, with the client's own rsync and key. Windows only.

**Once for this PC:**

1. Install the SteamOS Devkit Client from Steam (`steam://install/943760`), in Steam's own library.
2. On the machine: Settings, System, Enable Developer Mode. Then Settings, Developer, Pair new host.
3. In the client on this PC: Register.
4. Say where the machine is: `pnpm exec umm-dev steam-machine --look --at <address>`. The address is
   kept in `~/.umm-dev/steam-machine.txt` for every game, once the machine has answered. Use the
   address and not the host name: a Deck may also be called `steamdeck`.

**Then, for each build:** package the game (`electron-builder --win dir`) and run
`pnpm exec umm-dev steam-machine`. It needs `desktop.exe` in the config, and goes in this order:

1. It stops if the game is running there, from any Steam entry, before anything is written.
2. It makes `~/devkit-game/<title>` and sends the folder the exe is in. Files an older build left
   there are deleted. rsync prints nothing until it is done.
3. It compares every file by checksum, and fails if one is not the same.
4. It registers the title with Steam, for Proton Stable, and asks Steam for its list, since Steam's
   own answer is empty. The title shows as "Devkit Game: `<title>`".

| Option | What it does |
|---|---|
| `--look` | Say what is there, and whether this game or any game is running. Changes nothing. |
| `--run` | Start the title there. It takes over the machine's screen, so it is refused while any game runs. |
| `--at <address>` | Where the machine is: the first time, and when its address changes. |

- **Saves are the title's own.** It gets a Proton folder of its own, so an update keeps its saves,
  and the saves of an entry added to Steam by hand do not come along.
- **Only the Steam account signed in on the machine** when the build is sent gets the title.

Exit codes: 0 done; 1 refused, or a step failed; 64 usage, no `desktop.exe`, or a name that cannot
be a title.

### `steamMachine(options?)`

From `@ummgames/dev/desktop`, for a game's own tools, such as one that brings logs back. It uses
the same key and the same remembered address. `steamMachine({ at? })` throws when this PC has no
key, or no address is known.

| Member | What it does |
|---|---|
| `address` | Where the machine is. |
| `run(command)` | Runs one command there and returns what it printed. Throws when it fails. |
| `fetch(from, into)` | Copies files from there into a folder here. `from` starts at the machine's home folder and may hold `*`. Throws when nothing came. |
| `sync(from, to, more?)` | Makes the folder `to` there match `from` here: **it deletes what is only there.** Returns rsync's result. |

```js
import { steamMachine } from '@ummgames/dev/desktop'

// A game's user data, in whichever Proton folder Steam gave it.
const data = '.local/share/Steam/steamapps/compatdata/*/pfx/drive_c/users/steamuser/AppData/Roaming/my-game'
steamMachine().fetch(`${data}/logs/*`, 'captures/steam-machine')
```

## The check's helpers

From `@ummgames/dev/desktop`, for a game's own steps (its Quit item, its settings page):

| Export | What it does |
|---|---|
| `runShellChecks(options)` | The check above. Options are the config's, plus `gpu`, `checks` (add to a list) and `log`. Returns the checks list. |
| `createChecks(log?)` | A list that prints `ok  <what>` or `FAIL <what>`: `check(ok, what)`, `failures`, `done()` (the exit code). |
| `launchDesktop({ exe, envPrefix, userData, query?, windowed?, gpu?, env? })` | Launches the exe with Playwright: `{ app, page, errors }`, with Steam off (`<P>_STEAM_APPID=0`; `env` may set another). Throws, with the app closed, when the exe did not take `userData` (`assertOwnUserData`). |
| `assertOwnUserData(app, userData, envPrefix)` | Closes the app and throws unless it runs on `userData`. A wrong `envPrefix` would leave the exe on the player's real folder. |
| `pressKey(app, keyCode, modifiers?)` | A key through Electron's input. Playwright's own keys skip the shell's `before-input-event`, so F11 and Alt+Enter need this. |
| `isFullscreen(app)` | True when the window is fullscreen. |

A game's script runs the shell's checks first, then its own on the same list:

```js
import { launchDesktop, runShellChecks } from '@ummgames/dev/desktop'
import config from '../umm-dev.config.mjs'

const checks = await runShellChecks({ ...config.desktop, gpu: false })
// ... the game's own launches, each with checks.check(ok, what)
process.exit(checks.done())
```

`runShellChecks` empties `<out>/user-data` when it starts. A script that uses the same folder
after it should empty it again.

## How it works

- **The scheme.** `dist/` is served over `app://bundle/`, not `file://`, so Vite's absolute asset
  paths resolve and the page is a secure context (IndexedDB, WebHID). Every request is resolved
  and pinned inside `dist/`; anything else gets a 403.
- **The window never leaves the game.** A navigation or redirect away from `app://bundle/` is
  stopped, since the page it reached would have the whole bridge: saves, quit, the logs.
  `window.open` makes no window. A link to an origin in `external` opens in the player's browser
  instead. Permission checks and requests are granted to `app://bundle` only; HID only for the
  devices in `hid`.
- **The window** is read from `display.json` before the page exists, so a player who chose a
  window never sees a flash of fullscreen. Any change is written back and sent to the page.
- **The sandbox switches.** `no-sandbox` and `no-zygote` are on on every platform, Windows too.
  On Linux, Steam installs depot files without the setuid bit and the Steam Linux Runtime
  rejects the zygote's namespaces. The packaged game is a Windows exe, which the Deck runs under
  Proton (Wine), where Chromium's Windows sandbox is the likely trouble. Nobody has tested the
  exe on a Deck without them; a test there would settle whether they are needed. The page is
  local, and its navigation is pinned. Sound may start with no gesture, since a pad press is not
  a gesture to Chromium.
- **Logs** are written to a temp file of their own and renamed. When writes overlap, an older
  one that finishes last is dropped, so the newest stays.
- **The check's folder.** Straight after each launch the check asks the exe for its user-data
  folder and stops, with the app closed, unless it is the check's own. The exe has started by
  then, so a game that writes at boot may already have; the stop keeps every step off the
  player's folder.
- **The preload's settings** travel as one `additionalArguments` entry, because a sandboxed
  preload can require only `electron`.
- **Steam through `steamworks-ffi-node`.** The package loads Valve's dll with koffi and calls
  `SteamAPI_Init`. `steam.cjs` uses its flat bindings, not its helpers, because the helpers store
  stats after every achievement; it binds the Timeline itself, which the package does not cover.
  It reaches the package's `libraryLoader`, which is private in its types, so the version is
  pinned and a missing binding leaves Steam off. Steam starts in the main process before the
  window, after the single-instance lock, so a second launch never touches it.
- **The Steam Machine is known by its own SSH key,** kept in `~/.ssh/known_hosts` under the name
  `steam-machine`, whatever its address is that day. Another device that took the address is
  refused. So a PC has one machine at a time.
- **The kit typechecks the shell** against `electron` and `steamworks-ffi-node`, devDependencies
  here for their types only (`tsconfig.desktop.json`); no Electron binary is fetched. Both are in
  `RUNTIME_PACKAGES`, so `umm-dev copy` says when the game does not list one.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `preload.cjs: no --umm-shell argument` | The window was not made by `shell.cjs`. Start the game from a `main.cjs` that calls `startShell`. |
| electron-builder ignores `electron-builder.js` | An `electron-builder.yml` or a `build` key in package.json wins. Remove it. |
| A blank window, 403s in the console | `dist` points somewhere else, or the build is missing. Run `vite build`; pass `dist` if the build is not beside the shell's folder. |
| `the desktop check drives Electron with Playwright` | Add `playwright` to the game's devDependencies. |
| The check's frame rate is about 10 fps | It renders on the CPU. Run it with `--gpu` inside `umm-dev gpu run`. |
| `<exe> is missing: package the game first` | Run the game's package script (`electron-builder --win dir`) first. |
| `the exe ran on <folder>, not the check's ...: its envPrefix is not ...` | `desktop.envPrefix` in umm-dev.config.mjs is not the `envPrefix` in `main.cjs`. Make them the same. |
| `startShell: a log cannot be named ...` or `log ...'s file must be ...` | A log shadows the bridge or writes where it must not. Rename it, or put its file in the user-data folder, outside `saves/`. |
| A link in the game does nothing | Navigation away from the game is refused. Add its https origin to `external` to open it in the player's browser. |
| `steam: off, no app id` | Give `steam: { appId }` in `main.cjs`, or set `<P>_STEAM_APPID`. `0` is off on purpose. |
| `steam: off, steamworks-ffi-node did not load` | Add it to the game (Steam quick start). In the package, build with `steam: true`. |
| `steam: off, no win64/steam_api64.dll in ...` | Download the Steamworks SDK and copy `redistributable_bin` to `steamworks_sdk/` (Steam quick start), then package again. |
| `steam: off, SteamAPI_Init failed` | Steam is not running or not signed in, or the account does not own the app. Try app 480 first. |
| `desktopBuilder: steam: koffi's Windows x64 build ... is not installed` | Package on Windows x64, or install koffi's Windows build for the target. |
| A Timeline moment never shows | The dll predates the Timeline (the console says `no Timeline in this steam_api`), or the icon name is not one Steam knows. Use the SDK 1.61 or later dll. |
| `no key: pair this PC in the SteamOS Devkit Client first` | The client made no key, or this is not Windows. Pair the machine (`umm-dev steam-machine`, above). |
| `That did not work. Is the machine awake ...` | Wake it. If it is awake, its address may have changed: read it in the network settings there and pass `--at`. |
| `REMOTE HOST IDENTIFICATION HAS CHANGED` from `umm-dev steam-machine` | The device at that address is not the machine seen before. Check the address. For a new or reinstalled machine, run `ssh-keygen -R steam-machine`, then try again. |
| `the files are there, but Steam did not take it` | Steam is not running on the machine, or is in the middle of something. Start it and run the command again: only what differs is sent. |
| The Steam overlay does not draw | The shell does not hook Steam's overlay into Chromium's renderer. Not supported yet. |

## For agents

- Copy the folder, never part of it: `umm-dev copy desktop --to electron/`. The game's own
  settings live in `main.cjs`, which is not a copy. Run `umm-dev drift` after editing a copy.
- A new file the shell loads must be in `desktopBuilder`'s `shellFiles` too, or the package
  ships without it. A test that walks `main.cjs`'s requires and checks each is packaged catches
  this.
- Never run the check on the player's own user-data folder: it writes saves. It always uses
  `<out>/user-data`.
- Before `umm-dev steam-machine` sends or starts anything, run it with `--look`. If a game is
  running, somebody may be playing: leave the machine alone. Never write the machine's address in a
  tracked file.
- Do not change `envPrefix`, `bridge`, `channel` or the save folder of a game that has shipped:
  players' saves and Steam launch options depend on them.
- Never commit Valve's dll to this kit, or put it in a test. Unit tests use a stand-in for
  `steamworks-ffi-node`; a real Steam run is the developer's, on app 480, with their SDK.
- Call `steam.*` freely: off, it costs one IPC message and nothing else. Never gate game logic on
  `running()`; it only says whether Steam hears it.
