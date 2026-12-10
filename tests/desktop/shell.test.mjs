// @ts-check
/**
 * runtime/desktop/: the save files in plain Node, and the shell and its preload against a stand-in
 * for Electron that records what they ask of it: the switches, the scheme, the window, the
 * channels named for the game, the bridge, and a request pinned inside dist/. The real Electron
 * run is a game's packaged build under `umm-dev desktop check` (docs/desktop.md).
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fakeSdk, fakeSteamworks } from './fake-steamworks.mjs'

const require = createRequire(import.meta.url)
const DIR = fileURLToPath(new URL('../../runtime/desktop', import.meta.url))
const { readSave, writeSave, MAX_BYTES } = require(path.join(DIR, 'saves.cjs'))

describe('desktop/saves.cjs', () => {
  let dir = ''
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-saves-'))
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('round trips, in a folder it makes itself', () => {
    const inner = path.join(dir, 'saves')
    expect(writeSave(inner, 'meta', '{"a":1}')).toBe(true)
    expect(readSave(inner, 'meta')).toBe('{"a":1}')
    expect(readSave(inner, 'other')).toBeNull()
  })

  it('leaves no temp file, and keeps the last save as a backup', () => {
    writeSave(dir, 'meta', '{"a":1}')
    writeSave(dir, 'meta', '{"a":2}')
    expect(fs.readdirSync(dir).sort()).toEqual(['meta.json', 'meta.json.bak'])
    expect(fs.readFileSync(path.join(dir, 'meta.json.bak'), 'utf8')).toBe('{"a":1}')
  })

  it('falls back on the backup when a file is broken, and keeps a good backup', () => {
    writeSave(dir, 'meta', '{"a":1}')
    writeSave(dir, 'meta', '{"a":2}')
    fs.writeFileSync(path.join(dir, 'meta.json'), '{"a":')
    expect(readSave(dir, 'meta')).toBe('{"a":1}')
    writeSave(dir, 'meta', '{"a":3}')
    expect(fs.readFileSync(path.join(dir, 'meta.json.bak'), 'utf8')).toBe('{"a":1}')
    expect(readSave(dir, 'meta')).toBe('{"a":3}')
  })

  it('refuses what is not a save, and every name outside its folder', () => {
    writeSave(dir, 'meta', '{"a":1}')
    expect(writeSave(dir, 'meta', '{"a":')).toBe(false)
    expect(writeSave(dir, 'meta', 7)).toBe(false)
    expect(readSave(dir, 'meta')).toBe('{"a":1}')
    for (const name of ['../evil', 'a/b', '..', '', 'META', 'a.b']) {
      expect(writeSave(dir, name, '{}'), name).toBe(false)
      expect(readSave(dir, name), name).toBeNull()
    }
    expect(fs.existsSync(path.join(dir, '..', 'evil.json'))).toBe(false)
  })

  it('refuses the names Windows keeps for devices', () => {
    for (const name of ['con', 'nul', 'aux', 'prn', 'com1', 'lpt9']) {
      expect(writeSave(dir, name, '{}'), name).toBe(false)
      expect(readSave(dir, name), name).toBeNull()
    }
    expect(fs.readdirSync(dir)).toEqual([])
  })

  it('measures a save in bytes, not characters', () => {
    // Each é is one character and two bytes: under the cap counted in characters, over in bytes.
    const text = JSON.stringify('é'.repeat(MAX_BYTES / 2 + 8))
    expect(text.length).toBeLessThan(MAX_BYTES)
    expect(writeSave(dir, 'meta', text)).toBe(false)
    expect(writeSave(dir, 'meta', JSON.stringify('é'.repeat(1000)))).toBe(true)
  })
})

/**
 * A stand-in for Electron: records switches, schemes, windows, IPC handlers and the bridge.
 * @param {string} userData
 */
function fakeElectron(userData) {
  /** @type {Record<string, Function>} */
  const ipc = {}
  /** @type {any[]} */
  const windows = []
  const rec = {
    /** @type {[string, string | undefined][]} */
    switches: [],
    /** @type {any[]} */
    schemes: [],
    /** @type {Function | null} */
    handler: null,
    /** @type {string | null} */
    userData,
    hidGranted: false,
    quit: 0,
    ipc,
    windows,
    /** @type {Record<string, any>} */
    exposed: {},
    /** @type {any[]} */
    sent: [],
    /** @type {string[]} */
    opened: [],
    /** @type {Record<string, Function>} */
    perms: {},
    /** @type {[string, Function][]} */
    listeners: [],
    /** The single-instance lock's answer, and whether it was asked. */
    lock: true,
    lockAsked: false,
    /** @type {Record<string, Function>} */
    appEvents: {},
  }
  /** @type {(v?: unknown) => void} */
  let resolveReady = () => {}
  const whenReady = new Promise((r) => {
    resolveReady = r
  })
  class BrowserWindow {
    /** @param {any} o */
    constructor(o) {
      this.options = o
      this.full = o.fullscreen
      /** @type {Record<string, Function>} */
      this.events = {}
      /** @type {Function | null} */
      this.input = null
      /** @type {Record<string, Function>} */
      this.wc = {}
      /** @type {Function | null} */
      this.openHandler = null
      this.destroyed = false
      this.url = ''
      this.webContents = {
        on: (/** @type {string} */ e, /** @type {Function} */ fn) => {
          this.wc[e] = fn
          if (e === 'before-input-event') this.input = fn
        },
        setWindowOpenHandler: (/** @type {Function} */ fn) => {
          this.openHandler = fn
        },
        send: (/** @type {unknown[]} */ ...a) => rec.sent.push(a),
      }
      windows.push(this)
    }
    removeMenu() {}
    minimized = false
    focused = 0
    isMinimized() {
      return this.minimized
    }
    restore() {
      this.minimized = false
    }
    show() {}
    focus() {
      this.focused++
    }
    isDestroyed() {
      return this.destroyed
    }
    /** @param {string} e @param {Function} fn */
    on(e, fn) {
      this.events[e] = fn
    }
    isFullScreen() {
      return this.full
    }
    /** @param {boolean} on */
    setFullScreen(on) {
      this.full = on
      this.events[on ? 'enter-full-screen' : 'leave-full-screen']?.()
    }
    /** @param {string} url */
    loadURL(url) {
      this.url = url
    }
  }
  const electron = {
    app: {
      commandLine: {
        appendSwitch: (/** @type {string} */ k, /** @type {string | undefined} */ v) =>
          rec.switches.push([k, v]),
      },
      setPath: (/** @type {string} */ _k, /** @type {string} */ v) => {
        rec.userData = v
      },
      getPath: () => rec.userData,
      whenReady: () => whenReady,
      requestSingleInstanceLock: () => {
        rec.lockAsked = true
        return rec.lock
      },
      on: (/** @type {string} */ e, /** @type {Function} */ fn) => {
        rec.appEvents[e] = fn
      },
      quit: () => rec.quit++,
    },
    BrowserWindow,
    ipcMain: {
      on: (/** @type {string} */ ch, /** @type {Function} */ fn) => {
        ipc[ch] = fn
      },
    },
    protocol: {
      registerSchemesAsPrivileged: (/** @type {any[]} */ s) => rec.schemes.push(...s),
      handle: (/** @type {string} */ _s, /** @type {Function} */ fn) => {
        rec.handler = fn
      },
    },
    net: { fetch: (/** @type {string} */ url) => ({ fetched: url }) },
    shell: {
      openExternal: async (/** @type {string} */ url) => {
        rec.opened.push(url)
      },
    },
    session: {
      defaultSession: {
        setDevicePermissionHandler: (/** @type {Function} */ fn) => {
          rec.hidGranted = true
          rec.perms.device = fn
        },
        setPermissionCheckHandler: (/** @type {Function} */ fn) => {
          rec.perms.check = fn
        },
        setPermissionRequestHandler: (/** @type {Function} */ fn) => {
          rec.perms.request = fn
        },
        on: () => {},
      },
    },
    contextBridge: {
      exposeInMainWorld: (/** @type {string} */ k, /** @type {any} */ v) => {
        rec.exposed[k] = v
      },
    },
    ipcRenderer: {
      send: (/** @type {unknown[]} */ ...a) => rec.sent.push(a),
      sendSync: (/** @type {unknown[]} */ ...a) => {
        rec.sent.push(a)
        return true
      },
      on: (/** @type {string} */ c, /** @type {Function} */ fn) => {
        rec.listeners.push([c, fn])
      },
      removeListener: (/** @type {string} */ c, /** @type {Function} */ fn) => {
        rec.listeners = rec.listeners.filter(([k, f]) => k !== c || f !== fn)
      },
    },
  }
  // The shell's own `then` was added first, so it has run once this resolves.
  const ready = async () => {
    resolveReady()
    await whenReady
  }
  return { electron, rec, ready }
}

/**
 * Load a runtime/desktop file with `electron` answered by the stand-in, fresh each time, and
 * `steamworks-ffi-node` by `steamworks` when given (while the file loads and after, until the
 * test ends: steam.cjs requires it lazily).
 * @param {string} file
 * @param {any} electron
 * @param {any} [steamworks]
 */
function loadWith(file, electron, steamworks) {
  const Module = /** @type {any} */ (require('node:module'))
  const original = Module._load
  Module._load = function (/** @type {string} */ request, /** @type {unknown[]} */ ...rest) {
    if (request === 'electron') return electron
    if (request === 'steamworks-ffi-node') {
      if (steamworks) return steamworks
      throw new Error("Cannot find module 'steamworks-ffi-node'")
    }
    return original.call(this, request, ...rest)
  }
  restoreLoad = () => {
    Module._load = original
  }
  const full = path.join(DIR, file)
  delete require.cache[full]
  delete require.cache[path.join(DIR, 'saves.cjs')]
  delete require.cache[path.join(DIR, 'steam.cjs')]
  return require(full)
}
/** Undo loadWith's stand-ins: run after each test. */
let restoreLoad = () => {}
afterEach(() => {
  restoreLoad()
  restoreLoad = () => {}
})

describe('desktop/shell.cjs', () => {
  /** @type {string} */
  let tmp
  /** @type {Record<string, string | undefined>} */
  let saved
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-shell-'))
    saved = { ...process.env }
  })
  afterEach(() => {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]
    Object.assign(process.env, saved)
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it('opens the game in its window, its channels and bridge named for it', async () => {
    process.env.MYG_QUERY = '?mute=1'
    process.env.MYG_USER_DATA = path.join(tmp, 'ud')
    const f = fakeElectron(path.join(tmp, 'real'))
    const { startShell, DUALSENSE } = loadWith('shell.cjs', f.electron)
    startShell({
      title: 'My Game',
      envPrefix: 'MYG',
      bridge: 'myDesktop',
      channel: 'myg',
      dist: path.join(tmp, 'dist'),
      hid: [DUALSENSE],
      logs: { voiceLog: { file: 'voice-log.json' } },
    })
    expect(f.rec.userData).toBe(path.join(tmp, 'ud'))
    expect(f.rec.switches).toEqual([
      ['no-sandbox', undefined],
      ['no-zygote', undefined],
      ['autoplay-policy', 'no-user-gesture-required'],
    ])
    expect(f.rec.schemes[0]).toMatchObject({ scheme: 'app', privileges: { secure: true } })
    await f.ready()
    expect(f.rec.hidGranted).toBe(true)
    const win = f.rec.windows[0]
    expect(win.options).toMatchObject({
      title: 'My Game',
      width: 1280,
      height: 800,
      minWidth: 960,
      minHeight: 540,
      fullscreen: true,
    })
    expect(win.url).toBe('app://bundle/index.html?mute=1')
    const arg = win.options.webPreferences.additionalArguments[0]
    expect(JSON.parse(decodeURIComponent(arg.replace('--umm-shell=', '')))).toEqual({
      bridge: 'myDesktop',
      channel: 'myg',
      logs: ['voiceLog'],
    })
    expect(Object.keys(f.rec.ipc).sort()).toEqual([
      'myg:isFullscreen',
      'myg:quit',
      'myg:readSave',
      'myg:setFullscreen',
      'myg:steamAchievements',
      'myg:steamPresence',
      'myg:steamRunning',
      'myg:steamStats',
      'myg:steamTimeline',
      'myg:voiceLog',
      'myg:writeSave',
      'myg:writeSaveNow',
    ])
    // F11 toggles, and the page is told on the game's channel.
    win.input({ preventDefault() {} }, { type: 'keyDown', key: 'F11', alt: false })
    expect(win.full).toBe(false)
    expect(f.rec.sent.at(-1)).toEqual(['myg:fullscreen', false])
    win.input({ preventDefault() {} }, { type: 'keyDown', key: 'Enter', alt: true })
    expect(win.full).toBe(true)
    // Saves land in the user-data folder's saves/.
    f.rec.ipc['myg:writeSave']?.({}, 'meta', '{"a":1}')
    const ev = { returnValue: null }
    f.rec.ipc['myg:readSave']?.(ev, 'meta')
    expect(ev.returnValue).toBe('{"a":1}')
    expect(fs.existsSync(path.join(tmp, 'ud', 'saves', 'meta.json'))).toBe(true)
    // Every request stays inside dist/.
    const handler = /** @type {Function} */ (f.rec.handler)
    expect(handler({ url: 'app://bundle/assets/a.js' }).fetched).toMatch(/dist\/assets\/a\.js$/)
    expect(handler({ url: 'app://bundle/' }).fetched).toMatch(/dist\/index\.html$/)
    expect(handler({ url: 'app://bundle/..%2F..%2Fsecret.txt' }).status).toBe(403)
  })

  it('starts windowed when asked or chosen, on the CPU when asked, and grants no HID by default', async () => {
    process.env.GAME_SOFTWARE = '1'
    const ud = path.join(tmp, 'ud')
    fs.mkdirSync(ud, { recursive: true })
    fs.writeFileSync(path.join(ud, 'display.json'), JSON.stringify({ fullscreen: false }))
    const f = fakeElectron(ud)
    loadWith('shell.cjs', f.electron).startShell({ title: 'My Game' })
    await f.ready()
    expect(f.rec.hidGranted).toBe(false)
    expect(f.rec.windows[0].options.fullscreen).toBe(false)
    expect(f.rec.switches).toContainEqual(['use-angle', 'swiftshader'])
    expect(f.rec.ipc['game:quit']).toBeTypeOf('function')
  })

  it('keeps the window on the game: no navigation away, no new windows, allowed sites outside', async () => {
    const f = fakeElectron(tmp)
    loadWith('shell.cjs', f.electron).startShell({
      title: 'My Game',
      external: ['https://store.example.com/any/path'],
    })
    await f.ready()
    const win = f.rec.windows[0]
    /** @param {string} event @param {string} url */
    const go = (event, url) => {
      let stopped = false
      win.wc[event]({
        url,
        preventDefault() {
          stopped = true
        },
      })
      return stopped
    }
    expect(go('will-navigate', 'app://bundle/index.html?x=1')).toBe(false)
    expect(go('will-navigate', 'https://evil.example.org/')).toBe(true)
    expect(go('will-navigate', 'file:///C:/Windows/')).toBe(true)
    expect(go('will-navigate', 'https://store.example.com/app/1')).toBe(true)
    expect(go('will-redirect', 'https://store.example.com/app/1')).toBe(true)
    expect(go('will-redirect', 'app://bundle/b.html')).toBe(false)
    expect(win.openHandler({ url: 'https://evil.example.org/' })).toEqual({ action: 'deny' })
    expect(win.openHandler({ url: 'https://store.example.com/news' })).toEqual({ action: 'deny' })
    expect(win.openHandler({ url: 'http://store.example.com/news' })).toEqual({ action: 'deny' })
    expect(f.rec.opened).toEqual([
      'https://store.example.com/app/1',
      'https://store.example.com/news',
    ])
  })

  it('refuses an external origin that is not https', () => {
    const f = fakeElectron(tmp)
    const { startShell } = loadWith('shell.cjs', f.electron)
    expect(() => startShell({ title: 'G', external: ['http://example.com'] })).toThrow(/https/)
  })

  it('grants permissions to the game alone, and HID only from its list', async () => {
    const f = fakeElectron(tmp)
    const { startShell, DUALSENSE } = loadWith('shell.cjs', f.electron)
    startShell({ title: 'G', hid: [DUALSENSE] })
    await f.ready()
    const { check, request, device } = /** @type {Record<string, Function>} */ (f.rec.perms)
    const pad = { vendorId: 0x054c, productId: 0x0ce6 }
    const other = { vendorId: 0x1234, productId: 1 }
    expect(check(null, 'fullscreen', 'app://bundle', {})).toBe(true)
    expect(check(null, 'media', 'https://evil.example.org', {})).toBe(false)
    expect(check(null, 'hid', 'app://bundle', { device: pad })).toBe(true)
    expect(check(null, 'hid', 'app://bundle', { device: other })).toBe(false)
    expect(check(null, 'hid', 'https://evil.example.org', { device: pad })).toBe(false)
    /** @type {boolean[]} */
    const said = []
    request(null, 'pointerLock', (/** @type {boolean} */ ok) => said.push(ok), {
      requestingUrl: 'app://bundle/index.html',
    })
    request(null, 'media', (/** @type {boolean} */ ok) => said.push(ok), {
      requestingUrl: 'https://evil.example.org/',
    })
    expect(said).toEqual([true, false])
    expect(device({ origin: 'app://bundle', deviceType: 'hid', device: pad })).toBe(true)
    expect(device({ origin: 'https://evil.example.org', deviceType: 'hid', device: pad })).toBe(
      false,
    )
    expect(device({ origin: 'app://bundle', deviceType: 'hid', device: other })).toBe(false)
  })

  it('guards permissions with no HID list too, and grants no HID then', async () => {
    const f = fakeElectron(tmp)
    loadWith('shell.cjs', f.electron).startShell({ title: 'G' })
    await f.ready()
    const { check, request } = /** @type {Record<string, Function>} */ (f.rec.perms)
    expect(check(null, 'hid', 'app://bundle', {})).toBe(false)
    expect(check(null, 'clipboard-read', 'https://evil.example.org', {})).toBe(false)
    /** @type {boolean[]} */
    const said = []
    request(null, 'hid', (/** @type {boolean} */ ok) => said.push(ok), {
      requestingUrl: 'app://bundle/',
    })
    expect(said).toEqual([false])
  })

  it.each([
    ['quit', 'q.json'],
    ['saves', 'q.json'],
    ['writeSave', 'q.json'],
    ['setFullscreen', 'q.json'],
    ['steam', 'q.json'],
    ['steamStats', 'q.json'],
    ['steamRunning', 'q.json'],
    ['a-b', 'q.json'],
    ['log', '../out.json'],
    ['log', 'saves/meta.json'],
    ['log', 'Saves\\meta.json'],
    ['log', 'display.json'],
    ['log', path.resolve(os.tmpdir(), 'abs.json')],
    ['log', ''],
  ])('refuses a log named %j writing %j', (method, file) => {
    const f = fakeElectron(tmp)
    const { startShell } = loadWith('shell.cjs', f.electron)
    expect(() => startShell({ title: 'G', logs: { [method]: { file } } })).toThrow(/startShell: /)
  })

  it('writes overlapping logs through temp files of their own, the newest last', async () => {
    const f = fakeElectron(tmp)
    loadWith('shell.cjs', f.electron).startShell({
      title: 'G',
      logs: { voiceLog: { file: 'logs/voice.json' } },
    })
    const send = /** @type {Function} */ (f.rec.ipc['game:voiceLog'])
    // Hold both writes, then finish the newer first: the older must not land over it.
    /** @type {{ file: string, text: string, cb: (err: Error | null) => void }[]} */
    const held = []
    const real = fs.writeFile
    // @ts-expect-error a stand-in that holds each write until the test lets it finish
    fs.writeFile = (file, text, cb) => held.push({ file, text, cb })
    try {
      send({}, '[1]')
      send({}, '[2]')
      for (let i = 0; i < 200 && held.length < 2; i++) await new Promise((r) => setTimeout(r, 5))
    } finally {
      fs.writeFile = real
    }
    // Each write makes its folder first, so the two may reach writeFile in either order.
    const older = held.find((h) => h.text === '[1]')
    const newer = held.find((h) => h.text === '[2]')
    expect(older && newer).toBeTruthy()
    expect(older?.file).not.toBe(newer?.file)
    for (const h of held) fs.writeFileSync(h.file, h.text)
    newer?.cb(null)
    older?.cb(null)
    const dir = path.join(tmp, 'logs')
    for (let i = 0; i < 200; i++) {
      if (fs.readdirSync(dir).length === 1) break
      await new Promise((r) => setTimeout(r, 5))
    }
    expect(fs.readdirSync(dir)).toEqual(['voice.json'])
    expect(fs.readFileSync(path.join(dir, 'voice.json'), 'utf8')).toBe('[2]')
  })

  it('runs one game per profile: a second launch quits and brings the first forward', async () => {
    process.env.GAME_USER_DATA = path.join(tmp, 'ud')
    const f = fakeElectron(path.join(tmp, 'real'))
    loadWith('shell.cjs', f.electron).startShell({ title: 'G' })
    expect(f.rec.lockAsked).toBe(true)
    await f.ready()
    const win = f.rec.windows[0]
    win.minimized = true
    f.rec.appEvents['second-instance']?.()
    expect(win.minimized).toBe(false)
    expect(win.focused).toBe(1)

    const second = fakeElectron(path.join(tmp, 'real'))
    second.rec.lock = false
    loadWith('shell.cjs', second.electron).startShell({ title: 'G' })
    expect(second.rec.quit).toBe(1)
    await second.ready()
    expect(second.rec.windows).toEqual([])
    expect(Object.keys(second.rec.ipc)).toEqual([])
  })

  it('takes no lock when asked not to', async () => {
    const f = fakeElectron(tmp)
    f.rec.lock = false
    loadWith('shell.cjs', f.electron).startShell({ title: 'G', singleInstance: false })
    await f.ready()
    expect(f.rec.lockAsked).toBe(false)
    expect(f.rec.windows).toHaveLength(1)
  })

  it('confirms a write the page waits for, and says when it was refused', () => {
    const f = fakeElectron(tmp)
    loadWith('shell.cjs', f.electron).startShell({ title: 'G' })
    const now = /** @type {Function} */ (f.rec.ipc['game:writeSaveNow'])
    const ok = { returnValue: null }
    now(ok, 'meta', '{"a":1}')
    expect(ok.returnValue).toBe(true)
    expect(fs.readFileSync(path.join(tmp, 'saves', 'meta.json'), 'utf8')).toBe('{"a":1}')
    const bad = { returnValue: null }
    now(bad, 'meta', '{"a":')
    expect(bad.returnValue).toBe(false)
    const outside = { returnValue: null }
    now(outside, '../meta', '{}')
    expect(outside.returnValue).toBe(false)
  })

  it('answers Steam calls as off, with no steam option, and never loads steam.cjs', async () => {
    const f = fakeElectron(tmp)
    loadWith('shell.cjs', f.electron).startShell({ title: 'G' })
    expect(require.cache[path.join(DIR, 'steam.cjs')]).toBeUndefined()
    const ev = { returnValue: null }
    f.rec.ipc['game:steamRunning']?.(ev)
    expect(ev.returnValue).toBe(false)
    for (const c of ['steamAchievements', 'steamStats', 'steamPresence', 'steamTimeline'])
      expect(() => f.rec.ipc[`game:${c}`]?.({}, { bad: () => 1 })).not.toThrow()
  })

  it('starts Steam from the option, the environment over it, and stops it at quit', async () => {
    process.env.GAME_STEAM_APPID = '480'
    const sdkPath = fakeSdk(tmp)
    const s = fakeSteamworks()
    const f = fakeElectron(tmp)
    loadWith('shell.cjs', f.electron, s.module).startShell({
      title: 'G',
      steam: { appId: 123, sdkPath },
    })
    expect(s.calls).toContainEqual(['init', 480])
    const ev = { returnValue: null }
    f.rec.ipc['game:steamRunning']?.(ev)
    expect(ev.returnValue).toBe(true)
    s.calls.length = 0
    f.rec.ipc['game:steamStats']?.({}, { runs: 2 })
    f.rec.ipc['game:steamPresence']?.({}, {})
    f.rec.ipc['game:steamTimeline']?.({}, { icon: 'steam_marker', title: 'T' })
    f.rec.ipc['game:steamAchievements']?.({}, ['WIN'])
    await new Promise((r) => setTimeout(r, 0))
    expect(s.calls).toEqual([
      ['SetStatInt32', 'USERSTATS', 'runs', 2],
      ['StoreStats', 'USERSTATS'],
      ['ClearRichPresence', 'FRIENDS'],
      ['AddInstantaneousTimelineEvent', 'TIMELINE', 'T', '', 'steam_marker', 0, 0, 1],
      ['SetAchievement', 'USERSTATS', 'WIN'],
      ['StoreStats', 'USERSTATS'],
    ])
    f.rec.appEvents['will-quit']?.()
    expect(s.calls.at(-1)).toEqual(['shutdown'])
  })

  it('leaves Steam off when the environment says 0, whatever the option', () => {
    process.env.GAME_STEAM_APPID = '0'
    const s = fakeSteamworks()
    const f = fakeElectron(tmp)
    loadWith('shell.cjs', f.electron, s.module).startShell({
      title: 'G',
      steam: { appId: 123, sdkPath: fakeSdk(tmp) },
    })
    expect(s.calls).toEqual([])
    const ev = { returnValue: null }
    f.rec.ipc['game:steamRunning']?.(ev)
    expect(ev.returnValue).toBe(false)
  })

  it('opens no window when Steam relaunches the game itself', async () => {
    const s = fakeSteamworks({ restart: true })
    const f = fakeElectron(tmp)
    loadWith('shell.cjs', f.electron, s.module).startShell({
      title: 'G',
      steam: { appId: 480, sdkPath: fakeSdk(tmp), restartIfNecessary: true },
    })
    await f.ready()
    expect(f.rec.quit).toBe(1)
    expect(f.rec.windows).toEqual([])
  })

  it('tells a closed window nothing when the fullscreen changes', async () => {
    const f = fakeElectron(tmp)
    loadWith('shell.cjs', f.electron).startShell({ title: 'G' })
    await f.ready()
    const win = f.rec.windows[0]
    win.destroyed = true
    const before = f.rec.sent.length
    win.events['leave-full-screen']()
    expect(f.rec.sent.length).toBe(before)
  })
})

describe('desktop/preload.cjs', () => {
  it('puts the bridge on the page, a method per log, on the game’s channels', () => {
    const f = fakeElectron(os.tmpdir())
    const arg = `--umm-shell=${encodeURIComponent(JSON.stringify({ bridge: 'myDesktop', channel: 'myg', logs: ['voiceLog'] }))}`
    process.argv.push(arg)
    try {
      loadWith('preload.cjs', f.electron)
    } finally {
      process.argv.splice(process.argv.indexOf(arg), 1)
    }
    const b = f.rec.exposed.myDesktop
    expect(Object.keys(b).sort()).toEqual(['fullscreen', 'quit', 'saves', 'steam', 'voiceLog'])
    expect(Object.keys(b.saves).sort()).toEqual(['read', 'write', 'writeNow'])
    b.quit()
    b.voiceLog({ toString: () => '[1]' })
    b.saves.write('meta', 1)
    expect(b.saves.read('meta')).toBe(true)
    expect(b.fullscreen.get()).toBe(true)
    b.fullscreen.set('yes')
    expect(b.saves.writeNow('meta', 2)).toBe(true)
    expect(f.rec.sent).toEqual([
      ['myg:quit'],
      ['myg:voiceLog', '[1]'],
      ['myg:writeSave', 'meta', '1'],
      ['myg:readSave', 'meta'],
      ['myg:isFullscreen'],
      ['myg:setFullscreen', false],
      ['myg:writeSaveNow', 'meta', '2'],
    ])
  })

  it('gives the page an unsubscribe for fullscreen changes, never Electron itself', () => {
    const f = fakeElectron(os.tmpdir())
    const arg = `--umm-shell=${encodeURIComponent(JSON.stringify({ bridge: 'b', channel: 'g', logs: [] }))}`
    process.argv.push(arg)
    try {
      loadWith('preload.cjs', f.electron)
    } finally {
      process.argv.splice(process.argv.indexOf(arg), 1)
    }
    /** @type {boolean[]} */
    const heard = []
    const off = f.rec.exposed.b.fullscreen.onChange((/** @type {boolean} */ on) => heard.push(on))
    expect(off).toBeTypeOf('function')
    expect(f.rec.listeners.map(([c]) => c)).toEqual(['g:fullscreen'])
    f.rec.listeners[0]?.[1]({}, true)
    off()
    expect(f.rec.listeners).toEqual([])
    expect(heard).toEqual([true])
  })

  it('puts steam on the bridge, asks once whether it runs, and never throws', () => {
    const f = fakeElectron(os.tmpdir())
    const arg = `--umm-shell=${encodeURIComponent(JSON.stringify({ bridge: 'b', channel: 'g', logs: [] }))}`
    process.argv.push(arg)
    try {
      loadWith('preload.cjs', f.electron)
    } finally {
      process.argv.splice(process.argv.indexOf(arg), 1)
    }
    const s = f.rec.exposed.b.steam
    expect(Object.keys(s).sort()).toEqual([
      'achievements',
      'presence',
      'running',
      'stats',
      'timeline',
    ])
    expect(s.running()).toBe(true)
    expect(s.running()).toBe(true)
    s.achievements(['A'])
    s.stats({ a: 1 })
    s.presence({})
    s.timeline({ icon: 'steam_marker', title: 'T' })
    expect(f.rec.sent).toEqual([
      ['g:steamRunning'],
      ['g:steamAchievements', ['A']],
      ['g:steamStats', { a: 1 }],
      ['g:steamPresence', {}],
      ['g:steamTimeline', { icon: 'steam_marker', title: 'T' }],
    ])
    // A value IPC cannot copy throws in Electron's send: the bridge swallows it.
    f.electron.ipcRenderer.send = () => {
      throw new Error('An object could not be cloned')
    }
    expect(s.stats({ f: () => 1 })).toBeUndefined()
  })

  it('says how it must be started without its argument', () => {
    expect(() => loadWith('preload.cjs', fakeElectron(os.tmpdir()).electron)).toThrow(/shell\.cjs/)
  })
})
