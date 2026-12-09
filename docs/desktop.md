# Desktop: the Electron shell for Steam

A game's Vite build in a window of its own, for Steam on Windows, and on the Steam Deck through
Proton. The shell serves `dist/` over a private `app://` scheme, opens fullscreen unless the
player chose a window, toggles it with F11 and Alt+Enter, keeps saves as files for Steam Cloud,
and hands the page a small bridge: quit, saves, fullscreen and any logs the game keeps. The
package is a Windows game folder for a Steam depot, with no installer.

| Piece | Kind | What it does |
|---|---|---|
| `runtime/desktop/shell.cjs` | copied | The main process: the window, the scheme, fullscreen, saves, logs, HID grants |
| `runtime/desktop/preload.cjs` | copied | The bridge on `window`: `quit`, `saves`, `fullscreen`, the logs |
| `runtime/desktop/saves.cjs` | copied | Saves as files, with a backup; plain Node |
| `desktopBuilder` in `@ummgames/dev/desktop` | linked | The electron-builder config: the shell's files and `dist/`, no asar, the Windows `dir` target |
| `umm-dev desktop check` and `runShellChecks` | linked | Drives the packaged exe and fails if the shell breaks |

The shell is copied because it ships inside the exe. The game writes one small file of its own,
`main.cjs`, that calls `startShell` with its name and settings.

## Quick start

From the game's root, with `electron` and `electron-builder` in its devDependencies at exact
versions, and `playwright` for the check:

```sh
pnpm exec umm-dev copy desktop --to electron/   # shell.cjs, preload.cjs, saves.cjs
```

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

## `runtime/desktop/shell.cjs`

`startShell(options)` starts the shell. Call it once, from the game's Electron entry. It
requires `electron` and `./saves.cjs`; the window loads `./preload.cjs`, beside it.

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

**Environment**, each with the game's prefix, for checks and Steam launch options:

| Variable | What it does |
|---|---|
| `<P>_USER_DATA` | A user-data folder of the check's own, so a check never opens the player's saves. |
| `<P>_WINDOWED=1` | Open as a window this launch, whatever `display.json` says. |
| `<P>_SOFTWARE=1` | WebGL on the CPU (SwiftShader), for a machine or CI with no GPU. |
| `<P>_QUERY` | The page's URL flags: `MYGAME_QUERY="mute=1" %command%` in Steam's launch options. |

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
| `<method>(text)` | One per entry in `logs`. |

It is sandboxed and requires only `electron`. It reads its settings from one argument the shell
passes, `--umm-shell=<JSON>`, and throws without it.

## `runtime/desktop/saves.cjs`

`readSave(dir, name)` and `writeSave(dir, name, text)`. One JSON file per save in
`<userData>/saves`, so Steam Cloud can sync the folder. A name is lower-case letters only
(`meta`, `settings`), so it cannot leave the folder, and not a name Windows keeps for a device
(`con`, `nul`, `aux`, `prn`; `com1` and `lpt1` already have digits). A write goes to a temp file,
the old save becomes `.bak`, and the temp file takes its place. A save is at most `MAX_BYTES`,
4 MiB of UTF-8.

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

The config packages the shell's files, `dist/` and `package.json` and no `node_modules` (the
game is bundled), with `asar: false`, and builds the Windows `dir` target. It throws when a
required option is missing.

## `umm-dev desktop check`

```
umm-dev desktop check [--gpu] [--out <dir>]
```

Launches the packaged exe three times on a user-data folder of its own and checks:

1. the bridge has `quit`, `saves` and `fullscreen`; F11 goes fullscreen and Alt+Enter leaves; the
   page hears both and reads the window; `display.json` keeps the choice; IndexedDB works on
   `app://`; no page errors;
2. localStorage survives a relaunch; a save is a file and a broken write is refused; a save name
   cannot leave the saves folder; a second write keeps a backup; a broken save falls back on it;
3. a chosen window opens as a window; a fresh install opens fullscreen.

| Option | What it does |
|---|---|
| `--gpu` | Render on the GPU. Wrap the run in `umm-dev gpu run`. Without it WebGL runs on the CPU, which proves the package but not the frame rate. |
| `--out <dir>` | Stills and the check's user-data folder. Default `desktop.out`. |

Exit codes: 0 every check passed; 1 a check failed, or the exe is missing; 64 usage, or no
`desktop.exe` in the config.

### Config: `desktop`

| Key | Type | Default | What it does |
|---|---|---|---|
| `exe` | string | required | The packaged exe, from the game root: `'dist-electron/win-unpacked/MyGame.exe'`. |
| `envPrefix` | string | `'GAME'` | The shell's `envPrefix`. |
| `bridge` | string | `'gameDesktop'` | The shell's `bridge`. |
| `query` | string | `''` | The page's URL flags for every launch: `'mute=1'`. |
| `ready` | function | the page's load | A page function, true once the game has started. |
| `out` | string | `'captures/desktop-check'` | Stills and the check's user-data folder. |

## The check's helpers

From `@ummgames/dev/desktop`, for a game's own steps (its Quit item, its settings page):

| Export | What it does |
|---|---|
| `runShellChecks(options)` | The check above. Options are the config's, plus `gpu`, `checks` (add to a list) and `log`. Returns the checks list. |
| `createChecks(log?)` | A list that prints `ok  <what>` or `FAIL <what>`: `check(ok, what)`, `failures`, `done()` (the exit code). |
| `launchDesktop({ exe, envPrefix, userData, query?, windowed?, gpu?, env? })` | Launches the exe with Playwright: `{ app, page, errors }`. Throws, with the app closed, when the exe did not take `userData` (`assertOwnUserData`). |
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
- **The kit typechecks the shell** against `electron`, a devDependency here for its types only
  (`tsconfig.desktop.json`); no Electron binary is fetched. `electron` is in `RUNTIME_PACKAGES`,
  so `umm-dev copy` warns when the game does not list it.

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

## For agents

- Copy the folder, never part of it: `umm-dev copy desktop --to electron/`. The game's own
  settings live in `main.cjs`, which is not a copy. Run `umm-dev drift` after editing a copy.
- A new file the shell loads must be in `desktopBuilder`'s `shellFiles` too, or the package
  ships without it. A test that walks `main.cjs`'s requires and checks each is packaged catches
  this.
- Never run the check on the player's own user-data folder: it writes saves. It always uses
  `<out>/user-data`.
- Do not change `envPrefix`, `bridge`, `channel` or the save folder of a game that has shipped:
  players' saves and Steam launch options depend on them.
