// @ts-check
/**
 * The desktop shell: a game's Vite build in a window of its own, for Steam on Windows, and on the
 * Steam Deck through Proton. The game's own `main.cjs` calls `startShell(options)` with its name,
 * its bridge and its env prefix; everything else is here.
 *
 * - `dist/` is served over a custom `app://bundle/` scheme, not `file://`, so Vite's absolute
 *   asset paths (`/assets/...`) resolve and the page is a secure context. Every request is pinned
 *   inside `dist/`.
 * - The window opens fullscreen unless the player chose a window last time (`display.json`
 *   beside the saves, read before the page exists, so there is no flash of fullscreen). F11 and
 *   Alt+Enter toggle it; Esc is left to the game.
 * - Saves are files (`saves.cjs`), one per save, in `<userData>/saves`, for Steam Cloud.
 * - Logs a game sends whole (`logs`) land beside the saves, written to a temp file and renamed.
 * - HID devices named in `hid` are granted with no chooser (a DualSense the game rumbles itself).
 * - Linux-only sandbox switches are off (Steam installs depot files without the setuid bit, and
 *   the Steam Linux Runtime rejects the zygote's namespaces); sound may start with no gesture.
 *
 * Environment, for checks and Steam launch options, each with the game's `envPrefix`:
 * `<P>_USER_DATA` (a folder of the check's own), `<P>_WINDOWED=1`, `<P>_SOFTWARE=1` (WebGL on the
 * CPU), `<P>_QUERY` (the page's URL flags: `GAME_QUERY="mute=1" %command%`).
 *
 * Requires `electron`, which the game depends on, and `./saves.cjs` beside it; the window loads
 * `./preload.cjs` beside it. Copy the folder: `umm-dev copy desktop --to electron/`.
 */

const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { app, BrowserWindow, ipcMain, protocol, net, session } = require('electron')
const { readSave, writeSave } = require('./saves.cjs')

/** A PlayStation DualSense, by USB vendor and product ids (wired and the Edge). */
const DUALSENSE = Object.freeze({ vendorId: 0x054c, productIds: Object.freeze([0x0ce6, 0x0df2]) })

/**
 * @typedef {{ vendorId: number, productIds: readonly number[] }} HidDevice
 * @typedef {{
 *   title: string,
 *   envPrefix?: string,
 *   bridge?: string,
 *   channel?: string,
 *   dist?: string,
 *   width?: number,
 *   height?: number,
 *   minWidth?: number,
 *   minHeight?: number,
 *   backgroundColor?: string,
 *   hid?: readonly HidDevice[],
 *   logs?: Record<string, { file: string, maxBytes?: number }>,
 *   switches?: readonly (string | [string, string])[],
 * }} ShellOptions
 */

/**
 * Start the shell. Call once, from the game's Electron entry (package.json's `main`).
 * @param {ShellOptions} options
 */
function startShell(options) {
  const prefix = options.envPrefix ?? 'GAME'
  const env = (/** @type {string} */ k) => process.env[`${prefix}_${k}`] || ''
  const channel = options.channel ?? 'game'
  const ch = (/** @type {string} */ name) => `${channel}:${name}`
  const DIST = options.dist ?? path.join(__dirname, '..', 'dist')
  const logs = options.logs ?? {}

  // Checks run on a folder of their own: a run on the real one could open the player's game, and
  // with saves in files it could do worse.
  if (env('USER_DATA')) app.setPath('userData', env('USER_DATA'))

  // Steam installs depot files without the setuid bit, and the Steam Linux Runtime rejects the
  // zygote's namespaces. Both only matter on Linux; the page is local and trusted either way.
  app.commandLine.appendSwitch('no-sandbox')
  app.commandLine.appendSwitch('no-zygote')
  // Local, trusted content: music may start at launch, and a pad press can start sound (the
  // Gamepad API is not a user gesture to Chromium).
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
  // Checks without a GPU: WebGL on the CPU.
  if (env('SOFTWARE')) {
    app.commandLine.appendSwitch('use-angle', 'swiftshader')
    app.commandLine.appendSwitch('enable-unsafe-swiftshader')
  }
  for (const s of options.switches ?? [])
    if (typeof s === 'string') app.commandLine.appendSwitch(s)
    else app.commandLine.appendSwitch(s[0], s[1])

  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'app',
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
    },
  ])

  const query = env('QUERY').replace(/^\?/, '')

  // The window, kept beside the saves: read before the page exists, so a player who chose a
  // window never sees a flash of fullscreen first.
  const displayFile = () => path.join(app.getPath('userData'), 'display.json')

  function startFullscreen() {
    if (env('WINDOWED')) return false
    try {
      return JSON.parse(fs.readFileSync(displayFile(), 'utf8')).fullscreen !== false
    } catch {
      return true
    }
  }

  function createWindow() {
    const win = new BrowserWindow({
      title: options.title,
      width: options.width ?? 1280,
      height: options.height ?? 800,
      minWidth: options.minWidth ?? 960,
      minHeight: options.minHeight ?? 540,
      backgroundColor: options.backgroundColor ?? '#000000',
      fullscreen: startFullscreen(),
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        // Frames and sound keep their pace when another window covers this one.
        backgroundThrottling: false,
        additionalArguments: [
          `--umm-shell=${encodeURIComponent(
            JSON.stringify({
              bridge: options.bridge ?? 'gameDesktop',
              channel,
              logs: Object.keys(logs),
            }),
          )}`,
        ],
      },
    })
    win.removeMenu()
    // F11 and Alt+Enter toggle fullscreen. Esc is the game's, so it never leaves it.
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return
      if (input.key === 'F11' || (input.key === 'Enter' && input.alt)) {
        event.preventDefault()
        win.setFullScreen(!win.isFullScreen())
      }
    })
    // However it changed, the choice is kept and the page is told.
    const changed = (/** @type {boolean} */ on) => {
      fs.writeFile(displayFile(), JSON.stringify({ fullscreen: on }), () => {})
      win.webContents.send(ch('fullscreen'), on)
    }
    win.on('enter-full-screen', () => changed(true))
    win.on('leave-full-screen', () => changed(false))
    ipcMain.on(ch('isFullscreen'), (event) => {
      event.returnValue = win.isFullScreen()
    })
    ipcMain.on(ch('setFullscreen'), (_event, on) => win.setFullScreen(on === true))
    win.loadURL(`app://bundle/index.html${query ? `?${query}` : ''}`)
  }

  ipcMain.on(ch('quit'), () => app.quit())

  // The saves (saves.cjs). The page reads them synchronously at boot, before anything draws.
  const savesDir = () => path.join(app.getPath('userData'), 'saves')
  ipcMain.on(ch('readSave'), (event, name) => {
    event.returnValue = readSave(savesDir(), name)
  })
  ipcMain.on(ch('writeSave'), (_event, name, text) => writeSave(savesDir(), name, text))

  // Logs the game sends whole every so often, beside the saves, so a playtest can be read
  // afterwards. Written to a temp file and renamed, so a crash never leaves half a log.
  for (const [method, log] of Object.entries(logs)) {
    const max = log.maxBytes ?? 8 * 1024 * 1024
    ipcMain.on(ch(method), (_event, text) => {
      if (typeof text !== 'string' || text.length > max) return
      const file = path.join(app.getPath('userData'), log.file)
      const tmp = `${file}.tmp`
      fs.writeFile(tmp, text, (err) => {
        if (!err) fs.rename(tmp, file, () => {})
      })
    })
  }

  // HID devices the game opens itself (a DualSense, which Chromium cannot rumble through the
  // Gamepad API): granted with no chooser, so navigator.hid.getDevices() finds one at launch and
  // when it wakes. Nothing else HID is granted.
  const hid = options.hid ?? []
  const isGranted = (/** @type {{ vendorId: number, productId: number } | undefined} */ d) =>
    !!d && hid.some((h) => d.vendorId === h.vendorId && h.productIds.includes(d.productId))

  function grantHid() {
    const ses = session.defaultSession
    ses.setDevicePermissionHandler(
      (details) =>
        details.deviceType === 'hid' &&
        isGranted(/** @type {{ vendorId: number, productId: number }} */ (details.device)),
    )
    // A HID check carries the device; Electron's types leave it out.
    ses.setPermissionCheckHandler((_wc, permission, _origin, details) => {
      if (permission !== 'hid') return true
      const d = /** @type {{ device?: { vendorId: number, productId: number } } | undefined} */ (
        details
      )
      return !d?.device || isGranted(d.device)
    })
    // A requestDevice() picks the first granted device instead of showing a chooser.
    ses.on('select-hid-device', (event, details, callback) => {
      event.preventDefault()
      const pad = details.deviceList.find(isGranted)
      callback(pad ? pad.deviceId : '')
    })
  }

  app.whenReady().then(() => {
    protocol.handle('app', (request) => {
      let rel = decodeURIComponent(new URL(request.url).pathname)
      if (!rel || rel === '/') rel = '/index.html'
      // Pin every request inside dist/.
      const resolved = path.normalize(path.join(DIST, rel))
      if (resolved !== DIST && !resolved.startsWith(DIST + path.sep)) {
        return new Response('forbidden', { status: 403 })
      }
      return net.fetch(pathToFileURL(resolved).toString())
    })
    if (hid.length) grantHid()
    createWindow()
  })

  app.on('window-all-closed', () => app.quit())
}

module.exports = { startShell, DUALSENSE }
