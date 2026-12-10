// @ts-check
/**
 * Drives a packaged desktop build (the shell in `runtime/desktop/`) with Playwright's Electron
 * support, and fails if the shell breaks: the bridge is on the page, its Steam is off and
 * harmless, F11 and Alt+Enter toggle fullscreen and the page hears it, IndexedDB and localStorage
 * work on `app://` and survive a relaunch, saves are files with a backup, and the window the
 * player chose is the one the next launch opens. A game's own steps (its Quit item, its settings) use the same helpers.
 */
import fs from 'node:fs'
import path from 'node:path'

/**
 * @typedef {import('playwright').ElectronApplication} ElectronApplication
 * @typedef {import('playwright').Page} Page
 * @typedef {import('./index.js').DesktopCheckOptions} DesktopCheckOptions
 * @typedef {import('./index.js').Checks} Checks
 */

/**
 * A list of checks that prints each as it goes: `ok  ` or `FAIL`.
 * @param {(line: string) => void} [log]
 * @returns {Checks}
 */
export function createChecks(log = console.log) {
  /** @type {string[]} */
  const failures = []
  return {
    failures,
    check(ok, what) {
      log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
      if (!ok) failures.push(what)
      return ok
    },
    done() {
      log(failures.length ? `${failures.length} failed` : 'all passed')
      return failures.length ? 1 : 0
    },
  }
}

/**
 * Close the app and throw unless it runs on the check's own user-data folder. A wrong
 * `envPrefix` leaves the shell on the player's real folder, where the check would write saves and
 * display.json; this runs straight after the launch, before any step.
 * @param {Pick<ElectronApplication, 'evaluate' | 'close'>} app
 * @param {string} userData
 * @param {string} envPrefix
 */
export async function assertOwnUserData(app, userData, envPrefix) {
  const actual = await app.evaluate(({ app }) => app.getPath('userData'))
  const same = (/** @type {string} */ p) =>
    process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p)
  if (same(actual) === same(userData)) return
  await app.close().catch(() => {})
  throw new Error(
    `the exe ran on ${actual}, not the check's ${userData}: its envPrefix is not ${envPrefix}. Set desktop.envPrefix to main.cjs's envPrefix`,
  )
}

/**
 * Launch the packaged exe on a user-data folder of the check's own. Throws, with the app closed,
 * when the exe does not take that folder (see `assertOwnUserData`).
 * @param {{
 *   exe: string,
 *   envPrefix: string,
 *   userData: string,
 *   query?: string,
 *   windowed?: boolean,
 *   gpu?: boolean,
 *   env?: Record<string, string>,
 * }} o
 * @returns {Promise<{ app: ElectronApplication, page: Page, errors: string[] }>}
 */
export async function launchDesktop(o) {
  const { _electron: electron } = await import('playwright').catch(() => {
    throw new Error(
      'the desktop check drives Electron with Playwright: add playwright to the devDependencies',
    )
  })
  const p = o.envPrefix
  const app = await electron.launch({
    executablePath: o.exe,
    env: {
      .../** @type {Record<string, string>} */ (process.env),
      [`${p}_WINDOWED`]: o.windowed === false ? '' : '1',
      [`${p}_USER_DATA`]: o.userData,
      [`${p}_SOFTWARE`]: o.gpu ? '' : '1',
      [`${p}_QUERY`]: o.query ?? '',
      // Steam off, whatever app id main.cjs gives: a check never signs in to Steam.
      [`${p}_STEAM_APPID`]: '0',
      ...(o.env ?? {}),
    },
  })
  await assertOwnUserData(app, o.userData, p)
  const page = await app.firstWindow()
  /** @type {string[]} */
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  return { app, page, errors }
}

/**
 * Press a key through Electron's input, as a player does: Playwright's own keys skip the
 * shell's `before-input-event`, so F11 and Alt+Enter need this.
 * @param {ElectronApplication} app
 * @param {string} keyCode an Electron accelerator key: `'F11'`, `'Enter'`
 * @param {('alt' | 'shift' | 'control' | 'meta')[]} [modifiers]
 */
export function pressKey(app, keyCode, modifiers = []) {
  return app.evaluate(
    ({ BrowserWindow }, k) => {
      const wc = BrowserWindow.getAllWindows()[0]?.webContents
      if (!wc) throw new Error('no window')
      wc.sendInputEvent({ type: 'keyDown', keyCode: k.keyCode, modifiers: k.modifiers })
      wc.sendInputEvent({ type: 'keyUp', keyCode: k.keyCode, modifiers: k.modifiers })
    },
    { keyCode, modifiers },
  )
}

/**
 * True when the game's window is fullscreen.
 * @param {ElectronApplication} app
 * @returns {Promise<boolean>}
 */
export function isFullscreen(app) {
  return app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isFullScreen() === true,
  )
}

/** @param {number} ms */
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * The shell's checks, on a packaged exe. Returns the checks list, for a game's own steps after.
 * @param {DesktopCheckOptions} o
 * @returns {Promise<Checks>}
 */
export async function runShellChecks(o) {
  const checks = o.checks ?? createChecks(o.log)
  const { check } = checks
  const exe = path.resolve(o.exe)
  if (!fs.existsSync(exe)) throw new Error(`${o.exe} is missing: package the game first`)
  const out = path.resolve(o.out ?? 'captures/desktop-check')
  const bridge = o.bridge ?? 'gameDesktop'
  const userData = path.join(out, 'user-data')
  fs.rmSync(userData, { recursive: true, force: true })
  fs.mkdirSync(userData, { recursive: true })
  const displayFile = path.join(userData, 'display.json')
  const saveFile = path.join(userData, 'saves', 'ummcheck.json')
  const base = {
    exe,
    envPrefix: o.envPrefix ?? 'GAME',
    userData,
    query: o.query ?? '',
    gpu: o.gpu === true,
  }
  /** @param {boolean} [windowed] */
  const started = async (windowed = true) => {
    const run = await launchDesktop({ ...base, windowed })
    await run.page.waitForLoadState('load')
    if (o.ready) await run.page.waitForFunction(o.ready, null, { timeout: 60_000 })
    return run
  }
  /** @param {string[]} errors @param {string} where */
  const clean = (errors, where) =>
    check(errors.length === 0, `no page errors ${where}${errors.length ? `: ${errors[0]}` : ''}`)

  // 1. The bridge, fullscreen both ways, storage on app://.
  {
    const { app, page, errors } = await started()
    const shape = await page.evaluate((name) => {
      const b = /** @type {any} */ (window)[name]
      return b
        ? [typeof b.quit, typeof b.saves?.read, typeof b.saves?.write, typeof b.fullscreen?.get]
        : null
    }, bridge)
    check(
      JSON.stringify(shape) === JSON.stringify(['function', 'function', 'function', 'function']),
      `window.${bridge} has quit, saves and fullscreen`,
    )
    const steam = await page.evaluate((name) => {
      const s = /** @type {any} */ (window)[name]?.steam
      if (!s || typeof s.running !== 'function') return 'there is no steam on the bridge'
      try {
        if (s.running() !== false) return 'running() is not false'
        s.achievements(['UMM_CHECK'])
        s.achievements('not a list')
        s.stats({ UMM_CHECK: 1, bad: Number.NaN })
        s.presence({ status: 'check' })
        s.presence({})
        s.timeline({ icon: 'steam_marker', title: 'check' })
        s.timeline({ icon: () => 1, title: 7 })
      } catch (e) {
        return `a call threw: ${e instanceof Error ? e.message : e}`
      }
      return 'ok'
    }, bridge)
    check(
      steam === 'ok',
      `window.${bridge}.steam is off with app id 0, and its calls do not throw${steam === 'ok' ? '' : `: ${steam}`}`,
    )
    await page.evaluate((name) => {
      const w = /** @type {any} */ (window)
      w.__ummHeard = []
      w[name]?.fullscreen?.onChange((/** @type {boolean} */ on) => w.__ummHeard.push(on))
    }, bridge)
    await pressKey(app, 'F11')
    await wait(800)
    check(await isFullscreen(app), 'F11 goes fullscreen')
    await pressKey(app, 'Enter', ['alt'])
    await wait(800)
    check(!(await isFullscreen(app)), 'Alt+Enter leaves fullscreen')
    const told = await page.evaluate(() => /** @type {any} */ (window).__ummHeard)
    check(JSON.stringify(told) === '[true,false]', 'the page hears both changes')
    const shown = await page.evaluate(
      (name) => /** @type {any} */ (window)[name]?.fullscreen?.get(),
      bridge,
    )
    check(shown === false, 'the page reads the window')
    let kept = null
    try {
      kept = JSON.parse(fs.readFileSync(displayFile, 'utf8'))
    } catch {}
    check(kept?.fullscreen === false, 'the chosen window is kept in display.json')

    const idb = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const r = indexedDB.open('umm-desktop-check', 1)
          r.onupgradeneeded = () => r.result.createObjectStore('s')
          r.onerror = () => resolve(false)
          r.onsuccess = () => {
            const tx = r.result.transaction('s', 'readwrite')
            tx.objectStore('s').put(new Uint8Array([1, 2, 3]), 'k')
            tx.oncomplete = () => {
              r.result.close()
              indexedDB.deleteDatabase('umm-desktop-check')
              resolve(true)
            }
            tx.onerror = () => resolve(false)
          }
        }),
    )
    check(idb === true, 'IndexedDB works on app://')
    await page.evaluate(() => localStorage.setItem('umm.desktop-check', String(Date.now())))
    // A save through the bridge, then a broken one that must be refused.
    await page.evaluate((name) => {
      const b = /** @type {any} */ (window)[name]
      b.saves.write('ummcheck', JSON.stringify({ n: 1 }))
      b.saves.write('ummcheck', '{"n":')
      b.saves.write('../ummcheck', JSON.stringify({ n: 9 }))
    }, bridge)
    await wait(300)
    await page.screenshot({ path: path.join(out, 'shell.png') })
    clean(errors, 'in the first launch')
    await app.close()
  }

  // 2. A relaunch keeps storage and the save; a broken save falls back on its backup.
  {
    const { app, page, errors } = await started()
    check(
      (await page.evaluate(() => localStorage.getItem('umm.desktop-check'))) !== null,
      'localStorage survives a relaunch',
    )
    await page.evaluate(() => localStorage.removeItem('umm.desktop-check'))
    const read = await page.evaluate(
      (name) => /** @type {any} */ (window)[name].saves.read('ummcheck'),
      bridge,
    )
    check(read === JSON.stringify({ n: 1 }), 'a save is a file, and a broken write is refused')
    check(
      !fs.existsSync(path.join(userData, 'ummcheck.json')),
      'a save name cannot leave the saves folder',
    )
    await page.evaluate(
      (name) => /** @type {any} */ (window)[name].saves.write('ummcheck', JSON.stringify({ n: 2 })),
      bridge,
    )
    await wait(300)
    clean(errors, 'after a relaunch')
    await app.close()
    check(fs.existsSync(`${saveFile}.bak`), 'a second write keeps the first as a backup')
    fs.writeFileSync(saveFile, '{"n":')
    const again = await started()
    const rescued = await again.page.evaluate(
      (name) => /** @type {any} */ (window)[name].saves.read('ummcheck'),
      bridge,
    )
    check(rescued === JSON.stringify({ n: 1 }), 'a broken save falls back on its backup')
    await again.app.close()
  }

  // 3. The window the player chose is the one the next launch opens.
  {
    fs.writeFileSync(displayFile, JSON.stringify({ fullscreen: false }))
    const chosen = await started(false)
    check(!(await isFullscreen(chosen.app)), 'a chosen window opens as a window')
    await chosen.app.close()
    fs.rmSync(displayFile, { force: true })
    const fresh = await started(false)
    check(await isFullscreen(fresh.app), 'a fresh install opens fullscreen')
    await fresh.app.close()
  }
  return checks
}
