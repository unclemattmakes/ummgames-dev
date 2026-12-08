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

const require = createRequire(import.meta.url)
const DIR = fileURLToPath(new URL('../../runtime/desktop', import.meta.url))
const { readSave, writeSave } = require(path.join(DIR, 'saves.cjs'))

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
      this.url = ''
      this.webContents = {
        on: (/** @type {string} */ _e, /** @type {Function} */ fn) => {
          this.input = fn
        },
        send: (/** @type {unknown[]} */ ...a) => rec.sent.push(a),
      }
      windows.push(this)
    }
    removeMenu() {}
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
      on: () => {},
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
    session: {
      defaultSession: {
        setDevicePermissionHandler: () => {
          rec.hidGranted = true
        },
        setPermissionCheckHandler: () => {},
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
      on: () => {},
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
 * Load a runtime/desktop file with `electron` answered by the stand-in, fresh each time.
 * @param {string} file
 * @param {any} electron
 */
function loadWith(file, electron) {
  const Module = /** @type {any} */ (require('node:module'))
  const original = Module._load
  Module._load = function (/** @type {string} */ request, /** @type {unknown[]} */ ...rest) {
    if (request === 'electron') return electron
    return original.call(this, request, ...rest)
  }
  try {
    const full = path.join(DIR, file)
    delete require.cache[full]
    delete require.cache[path.join(DIR, 'saves.cjs')]
    return require(full)
  } finally {
    Module._load = original
  }
}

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
      'myg:voiceLog',
      'myg:writeSave',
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
    expect(Object.keys(b).sort()).toEqual(['fullscreen', 'quit', 'saves', 'voiceLog'])
    b.quit()
    b.voiceLog({ toString: () => '[1]' })
    b.saves.write('meta', 1)
    expect(b.saves.read('meta')).toBe(true)
    expect(b.fullscreen.get()).toBe(true)
    b.fullscreen.set('yes')
    expect(f.rec.sent).toEqual([
      ['myg:quit'],
      ['myg:voiceLog', '[1]'],
      ['myg:writeSave', 'meta', '1'],
      ['myg:readSave', 'meta'],
      ['myg:isFullscreen'],
      ['myg:setFullscreen', false],
    ])
  })

  it('says how it must be started without its argument', () => {
    expect(() => loadWith('preload.cjs', fakeElectron(os.tmpdir()).electron)).toThrow(/shell\.cjs/)
  })
})
