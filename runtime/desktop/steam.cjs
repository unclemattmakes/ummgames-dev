// @ts-check
/**
 * Steamworks in the desktop shell, optional: achievements, stats, Rich Presence and Timeline
 * moments for a game on Steam. `shell.cjs` starts it when `startShell` has a `steam` option, and
 * the page reaches it through the bridge's `steam` member, which is there whether Steam is on or
 * off.
 *
 * Steam is on only when everything holds: an app id (the option, or `<P>_STEAM_APPID`), the
 * `steamworks-ffi-node` package, Valve's `steam_api64.dll` in the game's
 * `steamworks_sdk/redistributable_bin/`, a running Steam client, and `SteamAPI_Init` answering
 * yes. Anything short of that leaves Steam off, says why in one console line, and makes every
 * call a no-op. Nothing here throws.
 *
 * Every value from the page is checked here, in the main process: names are short identifiers,
 * numbers are finite, strings and counts are bounded. A bad entry is dropped, with one console
 * line per kind of call.
 *
 * Achievements and stats are written to Steam's local copy one by one, then sent with one
 * `StoreStats` per call. Steam callbacks run on an interval only while Steam is on.
 *
 * `steamworks-ffi-node` (exact version) loads the dll and calls `SteamAPI_Init`. This file uses
 * its flat function bindings, not its helpers, which store after every achievement, and binds
 * the Timeline itself, which the package does not cover.
 */
const fs = require('node:fs')
const path = require('node:path')

/** What the page may send, in one call. */
const LIMITS = Object.freeze({
  /** An achievement's or stat's API name, in characters. */
  name: 128,
  /** Achievement ids, or stats, in one call. */
  count: 100,
  /** Rich Presence keys in one call: Steam keeps at most 30 per player. */
  keys: 30,
  /** A Rich Presence key, in UTF-8 bytes (Steam's 64 with its terminator). */
  key: 63,
  /** A Rich Presence value, in UTF-8 bytes (Steam's 256 with its terminator). */
  value: 255,
  /** A Timeline title or description, in UTF-8 bytes. */
  text: 255,
  /** A Timeline icon's name, in characters. */
  icon: 64,
  /** The highest Timeline priority Steam takes. */
  priority: 1000,
})

/** A name the page may give: an achievement, a stat, a Rich Presence key, a Timeline icon. */
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/

/** How often Steam's callbacks run while it is on, in milliseconds. */
const CALLBACK_MS = 100

/** Steam's interface accessors and calls this file needs from the package's bindings. */
const NEEDED = Object.freeze([
  'SteamAPI_SteamUserStats',
  'SteamAPI_SteamFriends',
  'SteamAPI_ISteamUserStats_SetAchievement',
  'SteamAPI_ISteamUserStats_SetStatInt32',
  'SteamAPI_ISteamUserStats_StoreStats',
  'SteamAPI_ISteamFriends_SetRichPresence',
  'SteamAPI_ISteamFriends_ClearRichPresence',
])

/** INT32's range, for SetStat. */
const INT32_MIN = -2147483648
const INT32_MAX = 2147483647

/** @param {unknown} s @param {number} max */
const ident = (s, max) => typeof s === 'string' && s.length <= max && IDENT.test(s)

/** @param {unknown} s @param {number} max */
const text = (s, max) => typeof s === 'string' && Buffer.byteLength(s) <= max

/** A plain object from the page: not null, not an array. @param {unknown} v */
const plain = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * The ids to set, or null when `ids` is not a list. Bad ids are dropped and counted.
 * @param {unknown} ids
 * @returns {{ ok: string[], dropped: number } | null}
 */
function checkAchievements(ids) {
  if (!Array.isArray(ids) || ids.length > LIMITS.count) return null
  const ok = ids.filter((id, i) => ident(id, LIMITS.name) && ids.indexOf(id) === i)
  return { ok, dropped: ids.length - ok.length }
}

/**
 * The stats to set, each as an INT32, or null when `stats` is not an object. A value that is
 * not a finite number is dropped; a fraction is cut to its whole part, and anything past INT32
 * is held at its end.
 * @param {unknown} stats
 * @returns {{ ok: [string, number][], dropped: number } | null}
 */
function checkStats(stats) {
  if (!plain(stats)) return null
  const all = Object.entries(/** @type {Record<string, unknown>} */ (stats))
  if (all.length > LIMITS.count) return null
  /** @type {[string, number][]} */
  const ok = []
  for (const [name, v] of all)
    if (ident(name, LIMITS.name) && typeof v === 'number' && Number.isFinite(v))
      ok.push([name, Math.min(INT32_MAX, Math.max(INT32_MIN, Math.trunc(v)))])
  return { ok, dropped: all.length - ok.length }
}

/**
 * The Rich Presence pairs to set, or null when `values` is not an object. An empty object clears
 * every key; an empty value removes its key.
 * @param {unknown} values
 * @returns {{ ok: [string, string][], dropped: number } | null}
 */
function checkPresence(values) {
  if (!plain(values)) return null
  const all = Object.entries(/** @type {Record<string, unknown>} */ (values))
  if (all.length > LIMITS.keys) return null
  /** @type {[string, string][]} */
  const ok = []
  for (const [k, v] of all)
    if (ident(k, LIMITS.key) && text(v, LIMITS.value)) ok.push([k, /** @type {string} */ (v)])
  return { ok, dropped: all.length - ok.length }
}

/**
 * The Timeline moment to add, or null when it is not one. Priority defaults to 0, is cut to a
 * whole number and held between 0 and 1000.
 * @param {unknown} e
 * @returns {{ icon: string, title: string, description: string, priority: number } | null}
 */
function checkTimeline(e) {
  if (!plain(e)) return null
  const m = /** @type {Record<string, unknown>} */ (e)
  if (!ident(m.icon, LIMITS.icon) || !text(m.title, LIMITS.text)) return null
  if (m.description !== undefined && !text(m.description, LIMITS.text)) return null
  const p = m.priority === undefined ? 0 : m.priority
  if (typeof p !== 'number' || !Number.isFinite(p)) return null
  return {
    icon: /** @type {string} */ (m.icon),
    title: /** @type {string} */ (m.title),
    description: /** @type {string | undefined} */ (m.description) ?? '',
    priority: Math.min(LIMITS.priority, Math.max(0, Math.trunc(p))),
  }
}

/**
 * The app id to start with: `<P>_STEAM_APPID` when set (`0` turns Steam off), else the option.
 * Null when there is none, or it is not a whole number from 1 to 2^32 - 1.
 * @param {number | undefined} option
 * @param {string} env
 */
function pickAppId(option, env) {
  const v = env !== '' ? Number(env) : option
  return typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 2 ** 32 ? v : null
}

/**
 * @typedef {{
 *   running(): boolean,
 *   achievements(ids: unknown): Promise<number>,
 *   stats(stats: unknown): number,
 *   presence(values: unknown): number,
 *   timeline(e: unknown): boolean,
 *   shutdown(): void,
 *   restarting: boolean,
 * }} Steam
 *
 * @typedef {{
 *   appId?: number,
 *   envAppId?: string,
 *   restartIfNecessary?: boolean,
 *   sdkPath?: string,
 *   load?: () => any,
 *   log?: (line: string) => void,
 *   quit?: () => void,
 *   callbackMs?: number,
 *   platform?: string,
 *   arch?: string,
 * }} SteamStart
 */

/**
 * Steam, off: every call a no-op.
 * @param {boolean} [restarting]
 * @returns {Steam}
 */
function offSteam(restarting = false) {
  return {
    running: () => false,
    achievements: async () => 0,
    stats: () => 0,
    presence: () => 0,
    timeline: () => false,
    shutdown() {},
    restarting,
  }
}

/** The dll's path below `redistributable_bin`, for this platform. @param {string} platform @param {string} arch */
function dllPath(platform, arch) {
  if (platform === 'win32') return arch === 'x64' ? 'win64/steam_api64.dll' : 'steam_api.dll'
  if (platform === 'darwin') return 'osx/libsteam_api.dylib'
  if (platform === 'linux')
    return arch === 'arm64' ? 'linuxarm64/libsteam_api.so' : 'linux64/libsteam_api.so'
  return ''
}

/**
 * Bind the Timeline's instant moment, newest interface first: `AddInstantaneousTimelineEvent`
 * (SDK 1.61 and later), else `AddTimelineEvent` (1.60). Null when the dll has neither.
 * @param {any} lib a koffi library
 * @returns {((icon: string, title: string, description: string, priority: number) => void) | null}
 */
function bindTimeline(lib) {
  if (!lib || typeof lib.func !== 'function') return null
  /** @param {string} name @param {string} ret @param {string[]} args */
  const fn = (name, ret, args) => {
    try {
      return lib.func(name, ret, args)
    } catch {
      return null
    }
  }
  /** @type {any} */
  let accessor = null
  for (let v = 20; v >= 1 && !accessor; v--)
    accessor = fn(`SteamAPI_SteamTimeline_v${String(v).padStart(3, '0')}`, 'void*', [])
  if (!accessor) return null
  const self = accessor()
  if (!self) return null
  // ETimelineEventClipPriority None (1): a marker on the timeline, not a suggested clip.
  const NONE = 1
  const instant = fn('SteamAPI_ISteamTimeline_AddInstantaneousTimelineEvent', 'uint64', [
    'void*',
    'str',
    'str',
    'str',
    'uint32',
    'float',
    'int',
  ])
  if (instant)
    return (icon, title, description, priority) =>
      void instant(self, title, description, icon, priority, 0, NONE)
  const old = fn('SteamAPI_ISteamTimeline_AddTimelineEvent', 'void', [
    'void*',
    'str',
    'str',
    'str',
    'uint32',
    'float',
    'float',
    'int',
  ])
  if (old)
    return (icon, title, description, priority) =>
      void old(self, icon, title, description, priority, 0, 0, NONE)
  return null
}

/**
 * Start Steam, or say in one line why it stays off. Never throws.
 * @param {SteamStart} o
 * @returns {Steam}
 */
function startSteam(o) {
  const log = o.log ?? ((/** @type {string} */ line) => console.log(line))
  /** @param {string} why */
  const off = (why) => {
    log(`steam: off, ${why}`)
    return offSteam()
  }
  const appId = pickAppId(o.appId, o.envAppId ?? '')
  if (appId === null) return off('no app id')

  /** @type {any} */
  let mod
  try {
    mod = (o.load ?? (() => require('steamworks-ffi-node')))()
  } catch (e) {
    return off(`steamworks-ffi-node did not load: ${e instanceof Error ? e.message : e}`)
  }
  const sdkPath = path.resolve(o.sdkPath ?? path.join(__dirname, '..', 'steamworks_sdk'))
  const dll = dllPath(o.platform ?? process.platform, o.arch ?? process.arch)
  if (!dll || !fs.existsSync(path.join(sdkPath, 'redistributable_bin', dll)))
    return off(
      `no ${dll || 'Steam library for this platform'} in ${path.join(sdkPath, 'redistributable_bin')}`,
    )

  /** @type {any} */
  let sdk
  let lastError = ''
  try {
    const SDK = mod?.default ?? mod?.SteamworksSDK ?? mod
    sdk = SDK.getInstance()
    // The package's own logging goes quiet; its first error joins this file's one line.
    const keep = (/** @type {unknown[]} */ ...a) => {
      lastError ||= a.map(String).join(' ').replace(/\s+/g, ' ').trim()
    }
    sdk.setLogger?.({ debug() {}, info() {}, warn: keep, error: keep })
    sdk.setSdkPath(sdkPath)
    if (o.restartIfNecessary === true && sdk.restartAppIfNecessary(appId) === true) {
      log(`steam: not launched by Steam; Steam is starting app ${appId}`)
      o.quit?.()
      return offSteam(true)
    }
    if (sdk.init({ appId }) !== true)
      return off(
        `SteamAPI_Init failed (is Steam running and signed in?)${lastError ? `: ${lastError}` : ''}`,
      )
  } catch (e) {
    return off(`Steam did not start: ${e instanceof Error ? e.message : e}`)
  }

  const L = sdk.libraryLoader
  const missing = NEEDED.filter((k) => typeof L?.[k] !== 'function')
  if (missing.length) {
    try {
      sdk.shutdown()
    } catch {}
    return off(`steamworks-ffi-node has no ${missing.join(', ')}: use the version the kit names`)
  }
  /** @type {any} */
  let userStats
  /** @type {any} */
  let friends
  /** @type {ReturnType<typeof bindTimeline>} */
  let addMoment = null
  try {
    userStats = L.SteamAPI_SteamUserStats()
    friends = L.SteamAPI_SteamFriends()
    addMoment = bindTimeline(L.getLibrary?.())
  } catch {}
  if (!userStats) {
    try {
      sdk.shutdown()
    } catch {}
    return off('no ISteamUserStats')
  }

  /** @type {Set<string>} */
  const warned = new Set()
  /** One line per kind of trouble, the first time. @param {string} kind @param {string} what */
  const warn = (kind, what) => {
    if (warned.has(kind)) return
    warned.add(kind)
    log(`steam: ${what}`)
  }
  let on = true
  const timer = setInterval(() => {
    try {
      sdk.runCallbacks()
    } catch (e) {
      warn('callbacks', `callbacks failed: ${e instanceof Error ? e.message : e}`)
    }
  }, o.callbackMs ?? CALLBACK_MS)
  timer.unref?.()
  log(`steam: on, app ${appId}${addMoment ? '' : ' (no Timeline in this steam_api)'}`)

  /** @param {string} kind @param {() => number} fn */
  const guard = (kind, fn) => {
    if (!on) return 0
    try {
      return fn()
    } catch (e) {
      warn(`${kind}-threw`, `${kind} failed: ${e instanceof Error ? e.message : e}`)
      return 0
    }
  }

  return {
    running: () => on,
    async achievements(ids) {
      if (!on) return 0
      const c = checkAchievements(ids)
      if (!c) {
        warn('achievements', `achievements takes a list of at most ${LIMITS.count} ids`)
        return 0
      }
      if (c.dropped)
        warn('achievements-id', `dropped ${c.dropped} achievement id(s) that are not identifiers`)
      /** @type {string[]} */
      const todo = []
      for (const id of c.ok) {
        try {
          if ((await sdk.achievements.isAchievementUnlocked(id)) !== true) todo.push(id)
        } catch {
          todo.push(id)
        }
      }
      return guard('achievements', () => {
        let set = 0
        for (const id of todo) if (L.SteamAPI_ISteamUserStats_SetAchievement(userStats, id)) set++
        if (set) L.SteamAPI_ISteamUserStats_StoreStats(userStats)
        return set
      })
    },
    stats(stats) {
      const c = checkStats(stats)
      if (!c) {
        warn('stats', `stats takes an object of at most ${LIMITS.count} numbers`)
        return 0
      }
      if (c.dropped)
        warn(
          'stats-entry',
          `dropped ${c.dropped} stat(s): a name that is not an identifier, or a value that is not a finite number`,
        )
      return guard('stats', () => {
        let set = 0
        for (const [name, v] of c.ok)
          if (L.SteamAPI_ISteamUserStats_SetStatInt32(userStats, name, v)) set++
        if (set) L.SteamAPI_ISteamUserStats_StoreStats(userStats)
        return set
      })
    },
    presence(values) {
      const c = checkPresence(values)
      if (!c) {
        warn('presence', `presence takes an object of at most ${LIMITS.keys} keys`)
        return 0
      }
      if (c.dropped)
        warn(
          'presence-entry',
          `dropped ${c.dropped} Rich Presence key(s): a key that is not an identifier, or a value that is not a string of at most ${LIMITS.value} bytes`,
        )
      if (!friends) return 0
      return guard('presence', () => {
        if (c.ok.length === 0 && c.dropped === 0) {
          L.SteamAPI_ISteamFriends_ClearRichPresence(friends)
          return 0
        }
        let set = 0
        for (const [k, v] of c.ok)
          if (L.SteamAPI_ISteamFriends_SetRichPresence(friends, k, v)) set++
        return set
      })
    },
    timeline(e) {
      const m = checkTimeline(e)
      if (!m) {
        warn(
          'timeline',
          'timeline takes { icon, title, description?, priority? }: an identifier icon, strings of at most 255 bytes, a finite priority',
        )
        return false
      }
      if (!addMoment) return false
      const add = addMoment
      return (
        guard('timeline', () => {
          add(m.icon, m.title, m.description, m.priority)
          return 1
        }) === 1
      )
    },
    shutdown() {
      if (!on) return
      on = false
      clearInterval(timer)
      try {
        sdk.shutdown()
      } catch {}
    },
    restarting: false,
  }
}

module.exports = {
  startSteam,
  offSteam,
  pickAppId,
  checkAchievements,
  checkStats,
  checkPresence,
  checkTimeline,
  LIMITS,
}
