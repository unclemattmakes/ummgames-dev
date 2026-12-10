// @ts-check
/**
 * The desktop shell's preload: the game's ways out of the page, on `window[bridge]`.
 *
 * - `quit()` closes the game.
 * - `saves.read(name)` and `saves.write(name, text)` read and write the save files
 *   (`saves.cjs`). The read is synchronous, so a page can load its saves at boot, before
 *   anything draws. `write` returns nothing and is not waited for. `saves.writeNow(name, text)`
 *   waits until the save is on disk and returns true, or false when it was refused: use it on
 *   pagehide, where a plain write may not leave the page in time.
 * - `fullscreen.get()`, `fullscreen.set(on)` and `fullscreen.onChange(fn)` read, set and follow
 *   the window, however it changed (F11, Alt+Enter, the game's settings). `onChange` returns a
 *   function that stops following.
 * - `steam.running()`, `steam.achievements(ids)`, `steam.stats(stats)`, `steam.presence(values)`
 *   and `steam.timeline(moment)`: Steam, through `steam.cjs`. There whether Steam is on or off;
 *   off, `running()` is false and the rest do nothing. `running()` asks once and keeps the
 *   answer, since the shell decides at launch. None of them throws, and none waits.
 * - one method per log the shell keeps (`logs` in `shell.cjs`): `<method>(text)` writes it whole
 *   beside the saves.
 *
 * Sandboxed, so it requires nothing but `electron`. `shell.cjs` hands it the bridge's name, the
 * channel prefix and the log methods as one argument, `--umm-shell=<JSON>`.
 */
const { contextBridge, ipcRenderer } = require('electron')

/** @type {{ bridge: string, channel: string, logs: string[] }} */
const config = (() => {
  const arg = process.argv.find((a) => a.startsWith('--umm-shell='))
  if (!arg) throw new Error('preload.cjs: no --umm-shell argument; start the window from shell.cjs')
  return JSON.parse(decodeURIComponent(arg.slice('--umm-shell='.length)))
})()
const ch = (/** @type {string} */ name) => `${config.channel}:${name}`

/**
 * Send to the shell without throwing: a value IPC cannot copy (a function, say) is dropped here,
 * as the shell would drop a bad one.
 * @param {string} name @param {unknown} value
 */
const sendSafe = (name, value) => {
  try {
    ipcRenderer.send(ch(name), value)
  } catch {}
}
/** @type {boolean | undefined} */
let steamRunning

/** @type {Record<string, unknown>} */
const api = {
  quit: () => ipcRenderer.send(ch('quit')),
  saves: {
    read: (/** @type {unknown} */ name) => ipcRenderer.sendSync(ch('readSave'), String(name)),
    write: (/** @type {unknown} */ name, /** @type {unknown} */ text) =>
      ipcRenderer.send(ch('writeSave'), String(name), String(text)),
    writeNow: (/** @type {unknown} */ name, /** @type {unknown} */ text) =>
      ipcRenderer.sendSync(ch('writeSaveNow'), String(name), String(text)) === true,
  },
  fullscreen: {
    get: () => ipcRenderer.sendSync(ch('isFullscreen')) === true,
    set: (/** @type {unknown} */ on) => ipcRenderer.send(ch('setFullscreen'), on === true),
    // Returns an unsubscribe, never Electron's ipcRenderer, which must not reach the page.
    onChange: (/** @type {(on: boolean) => void} */ fn) => {
      const listener = (/** @type {unknown} */ _event, /** @type {unknown} */ on) => fn(on === true)
      ipcRenderer.on(ch('fullscreen'), listener)
      return () => {
        ipcRenderer.removeListener(ch('fullscreen'), listener)
      }
    },
  },
  steam: {
    running: () => {
      if (steamRunning === undefined)
        steamRunning = ipcRenderer.sendSync(ch('steamRunning')) === true
      return steamRunning
    },
    achievements: (/** @type {unknown} */ ids) => sendSafe('steamAchievements', ids),
    stats: (/** @type {unknown} */ stats) => sendSafe('steamStats', stats),
    presence: (/** @type {unknown} */ values) => sendSafe('steamPresence', values),
    timeline: (/** @type {unknown} */ moment) => sendSafe('steamTimeline', moment),
  },
}
for (const method of config.logs)
  api[method] = (/** @type {unknown} */ text) => ipcRenderer.send(ch(method), String(text))

contextBridge.exposeInMainWorld(config.bridge, api)
