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
 * - One game per user-data folder: a second launch quits and brings the first window forward
 *   (`singleInstance: false` turns this off).
 * - Logs a game sends whole (`logs`) land beside the saves, written to a temp file and renamed.
 * - HID devices named in `hid` are granted with no chooser (a DualSense the game rumbles itself).
 * - The window never leaves the game: a navigation or redirect away from `app://bundle/` is
 *   stopped, `window.open` makes no window, and only `app://bundle` is granted permissions. An
 *   https origin in `external` opens in the player's browser instead.
 * - Chromium's sandbox and zygote are off on every platform (see the switches below); sound may
 *   start with no gesture.
 * - Steam (`steam.cjs`), when the `steam` option is given: achievements, stats, Rich Presence and
 *   Timeline moments. The bridge has `steam` either way; with Steam off its calls do nothing.
 *
 * Environment, for checks and Steam launch options, each with the game's `envPrefix`:
 * `<P>_USER_DATA` (a folder of the check's own), `<P>_WINDOWED=1`, `<P>_SOFTWARE=1` (WebGL on the
 * CPU), `<P>_QUERY` (the page's URL flags: `GAME_QUERY="mute=1" %command%`), `<P>_STEAM_APPID`
 * (the Steam app id, over the option's; `480` is Valve's test app, `0` turns Steam off).
 *
 * Requires `electron`, which the game depends on, and `./saves.cjs` beside it, and `./steam.cjs`
 * only with the `steam` option; the window loads `./preload.cjs` beside it. Copy the folder:
 * `umm-dev copy desktop --to electron/`.
 */

const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { app, BrowserWindow, ipcMain, protocol, net, session, shell } = require('electron')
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
 *   external?: readonly string[],
 *   singleInstance?: boolean,
 *   steam?: SteamOptions,
 * }} ShellOptions
 *
 * @typedef {{
 *   appId?: number,
 *   restartIfNecessary?: boolean,
 *   sdkPath?: string,
 * }} SteamOptions
 */

/** True for a URL or origin on the game's own scheme and host, `app://bundle`. @param {string} url */
function inBundle(url) {
  try {
    const u = new URL(url)
    return u.protocol === 'app:' && u.host === 'bundle'
  } catch {
    return false
  }
}

/** The bridge's own members and the shell's channels: a log may not take one of these names. */
const RESERVED = Object.freeze([
  'quit',
  'saves',
  'fullscreen',
  'readSave',
  'writeSave',
  'writeSaveNow',
  'isFullscreen',
  'setFullscreen',
  'steam',
  'steamRunning',
  'steamAchievements',
  'steamStats',
  'steamPresence',
  'steamTimeline',
])

/**
 * Throws when a log would shadow the bridge or a channel, or write outside the user-data folder,
 * into the saves, or over display.json.
 * @param {Record<string, { file: string, maxBytes?: number }>} logs
 */
function checkLogs(logs) {
  for (const [method, log] of Object.entries(logs)) {
    if (!/^[A-Za-z_$][\w$]*$/.test(method) || RESERVED.includes(method))
      throw new Error(`startShell: a log cannot be named ${JSON.stringify(method)}`)
    const file = typeof log?.file === 'string' ? path.normalize(log.file) : ''
    const top = file.split(/[\\/]/)[0]?.toLowerCase()
    if (
      !file ||
      file === '.' ||
      path.isAbsolute(file) ||
      top === '..' ||
      top === 'saves' ||
      file.toLowerCase() === 'display.json'
    )
      throw new Error(
        `startShell: log ${method}'s file must be a path inside the user-data folder, outside saves/ and not display.json: ${JSON.stringify(log?.file)}`,
      )
  }
}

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
  checkLogs(logs)
  const external = (options.external ?? []).map((o) => {
    const u = new URL(o)
    if (u.protocol !== 'https:') throw new Error(`startShell: external origins are https: ${o}`)
    return u.origin
  })
  /** True for an https URL on an origin the game lets open in the player's browser. @param {string} url */
  const isExternal = (url) => {
    try {
      const u = new URL(url)
      return u.protocol === 'https:' && external.includes(u.origin)
    } catch {
      return false
    }
  }

  // Checks run on a folder of their own: a run on the real one could open the player's game, and
  // with saves in files it could do worse.
  if (env('USER_DATA')) app.setPath('userData', env('USER_DATA'))

  // One game per profile: a second launch would share the saves and both would write them. The
  // lock is per user-data folder, so it is taken after the folder is set; a second launch quits
  // and brings the first window forward.
  /** @type {import('electron').BrowserWindow | null} */
  let mainWindow = null
  if (options.singleInstance !== false) {
    if (!app.requestSingleInstanceLock()) {
      app.quit()
      return
    }
    app.on('second-instance', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    })
  }

  // Chromium's sandbox and zygote are off on every platform, Windows too. On Linux, Steam installs
  // depot files without the setuid bit and the Steam Linux Runtime rejects the zygote's
  // namespaces. On the Deck the Windows exe runs under Proton (Wine), where Chromium's Windows
  // sandbox is the likely trouble; a test on a Deck would settle whether these are needed there.
  // The page is local and its navigation is pinned to app://bundle/ (below).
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

  // Steam, when the game asks for it (steam.cjs). It starts before the window, so Steam knows
  // the game before anything draws; anything missing leaves it off, said in one console line.
  /** @type {import('./steam.cjs').Steam | null} */
  const steam = options.steam
    ? require('./steam.cjs').startSteam({
        envAppId: env('STEAM_APPID'),
        quit: () => app.quit(),
        ...(options.steam.appId !== undefined ? { appId: options.steam.appId } : {}),
        ...(options.steam.restartIfNecessary !== undefined
          ? { restartIfNecessary: options.steam.restartIfNecessary }
          : {}),
        ...(options.steam.sdkPath !== undefined ? { sdkPath: options.steam.sdkPath } : {}),
      })
    : null
  if (steam?.restarting) return
  app.on('will-quit', () => steam?.shutdown())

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
    mainWindow = win
    win.removeMenu()
    // The window never leaves the game: a link or redirect elsewhere would hand that site the
    // whole bridge. An allowed https origin opens in the player's browser instead.
    win.webContents.on('will-navigate', (event) => {
      if (inBundle(event.url)) return
      event.preventDefault()
      if (isExternal(event.url)) void shell.openExternal(event.url)
    })
    win.webContents.on('will-redirect', (event) => {
      if (!inBundle(event.url)) event.preventDefault()
    })
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (isExternal(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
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
      if (!win.isDestroyed()) win.webContents.send(ch('fullscreen'), on)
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

  // Steam's calls (steam.cjs checks every value). With Steam off, or no steam option, running()
  // is false and the rest do nothing.
  ipcMain.on(ch('steamRunning'), (event) => {
    event.returnValue = steam?.running() === true
  })
  ipcMain.on(ch('steamAchievements'), (_event, ids) => void steam?.achievements(ids))
  ipcMain.on(ch('steamStats'), (_event, stats) => steam?.stats(stats))
  ipcMain.on(ch('steamPresence'), (_event, values) => steam?.presence(values))
  ipcMain.on(ch('steamTimeline'), (_event, e) => steam?.timeline(e))

  // The saves (saves.cjs). The page reads them synchronously at boot, before anything draws.
  const savesDir = () => path.join(app.getPath('userData'), 'saves')
  ipcMain.on(ch('readSave'), (event, name) => {
    event.returnValue = readSave(savesDir(), name)
  })
  ipcMain.on(ch('writeSave'), (_event, name, text) => writeSave(savesDir(), name, text))
  // The confirmed write: the page waits for it and hears whether the save is on disk. For
  // pagehide, where a plain send may not reach this process before the page goes.
  ipcMain.on(ch('writeSaveNow'), (event, name, text) => {
    event.returnValue = writeSave(savesDir(), name, text)
  })

  // Logs the game sends whole every so often, beside the saves, so a playtest can be read
  // afterwards. Written to a temp file of its own and renamed, so a crash never leaves half a
  // log; when writes overlap, an older one that finishes last is dropped, never renamed over a
  // newer one.
  let tmpCount = 0
  for (const [method, log] of Object.entries(logs)) {
    const max = log.maxBytes ?? 8 * 1024 * 1024
    let sent = 0
    let landed = 0
    ipcMain.on(ch(method), (_event, text) => {
      if (typeof text !== 'string' || Buffer.byteLength(text) > max) return
      const file = path.join(app.getPath('userData'), log.file)
      const n = ++sent
      const tmp = `${file}.${process.pid}-${++tmpCount}.tmp`
      fs.mkdir(path.dirname(file), { recursive: true }, () => {
        fs.writeFile(tmp, text, (err) => {
          if (err) return
          if (n < landed) return fs.rm(tmp, { force: true }, () => {})
          landed = n
          fs.rename(tmp, file, () => {})
        })
      })
    })
  }

  // HID devices the game opens itself (a DualSense, which Chromium cannot rumble through the
  // Gamepad API): granted with no chooser, so navigator.hid.getDevices() finds one at launch and
  // when it wakes. Nothing else HID is granted.
  const hid = options.hid ?? []
  const isGranted = (/** @type {{ vendorId: number, productId: number } | undefined} */ d) =>
    !!d && hid.some((h) => d.vendorId === h.vendorId && h.productIds.includes(d.productId))

  // Permissions go to the game's own origin only. A HID check is the game's HID list.
  function guardPermissions() {
    const ses = session.defaultSession
    ses.setPermissionCheckHandler((_wc, permission, origin, details) => {
      if (!inBundle(origin)) return false
      if (permission !== 'hid') return true
      if (!hid.length) return false
      // A HID check carries the device; Electron's types leave it out.
      const d = /** @type {{ device?: { vendorId: number, productId: number } } | undefined} */ (
        details
      )
      return !d?.device || isGranted(d.device)
    })
    ses.setPermissionRequestHandler((_wc, permission, callback, details) =>
      callback(inBundle(details.requestingUrl) && (permission !== 'hid' || hid.length > 0)),
    )
  }

  function grantHid() {
    const ses = session.defaultSession
    ses.setDevicePermissionHandler(
      (details) =>
        inBundle(details.origin) &&
        details.deviceType === 'hid' &&
        isGranted(/** @type {{ vendorId: number, productId: number }} */ (details.device)),
    )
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
    guardPermissions()
    if (hid.length) grantHid()
    createWindow()
  })

  app.on('window-all-closed', () => app.quit())
}

module.exports = { startShell, DUALSENSE, RESERVED }
