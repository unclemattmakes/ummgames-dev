// @ts-check
/**
 * A stand-in for `steamworks-ffi-node`, shaped as runtime/desktop/steam.cjs uses it: the SDK's
 * instance (`setSdkPath`, `init`, `runCallbacks`, `shutdown`, `achievements.isAchievementUnlocked`),
 * its flat bindings on `libraryLoader`, and a koffi library for the Timeline. Every Steam call is
 * recorded in `calls`.
 */
import fs from 'node:fs'
import path from 'node:path'

/**
 * @param {{
 *   init?: boolean,
 *   unlocked?: string[],
 *   timeline?: 'instant' | 'old' | 'none',
 *   restart?: boolean,
 *   drop?: string[],
 * }} [o]
 */
export function fakeSteamworks(o = {}) {
  /** @type {unknown[][]} */
  const calls = []
  const rec = { callbacks: 0, logger: /** @type {any} */ (null) }
  const timeline = o.timeline ?? 'instant'
  const lib = {
    /** @param {string} name */
    func(name) {
      if (timeline !== 'none' && name === 'SteamAPI_SteamTimeline_v004') return () => 'TIMELINE'
      if (
        timeline === 'instant' &&
        name === 'SteamAPI_ISteamTimeline_AddInstantaneousTimelineEvent'
      )
        return (/** @type {unknown[]} */ ...a) =>
          calls.push(['AddInstantaneousTimelineEvent', ...a])
      if (timeline === 'old' && name === 'SteamAPI_ISteamTimeline_AddTimelineEvent')
        return (/** @type {unknown[]} */ ...a) => calls.push(['AddTimelineEvent', ...a])
      throw new Error(`no symbol ${name}`)
    },
  }
  /** @type {Record<string, Function>} */
  const libraryLoader = {
    SteamAPI_SteamUserStats: () => 'USERSTATS',
    SteamAPI_SteamFriends: () => 'FRIENDS',
    SteamAPI_ISteamUserStats_SetAchievement: (
      /** @type {string} */ s,
      /** @type {string} */ id,
    ) => {
      calls.push(['SetAchievement', s, id])
      return !id.startsWith('UNKNOWN')
    },
    SteamAPI_ISteamUserStats_SetStatInt32: (
      /** @type {string} */ s,
      /** @type {string} */ name,
      /** @type {number} */ v,
    ) => {
      calls.push(['SetStatInt32', s, name, v])
      return true
    },
    SteamAPI_ISteamUserStats_StoreStats: (/** @type {string} */ s) => {
      calls.push(['StoreStats', s])
      return true
    },
    SteamAPI_ISteamFriends_SetRichPresence: (
      /** @type {string} */ f,
      /** @type {string} */ k,
      /** @type {string} */ v,
    ) => {
      calls.push(['SetRichPresence', f, k, v])
      return true
    },
    SteamAPI_ISteamFriends_ClearRichPresence: (/** @type {string} */ f) => {
      calls.push(['ClearRichPresence', f])
    },
    getLibrary: () => lib,
  }
  for (const k of o.drop ?? []) delete libraryLoader[k]
  const sdk = {
    libraryLoader,
    achievements: {
      isAchievementUnlocked: async (/** @type {string} */ id) => (o.unlocked ?? []).includes(id),
    },
    /** @param {any} l */
    setLogger(l) {
      rec.logger = l
    },
    /** @param {string} p */
    setSdkPath(p) {
      calls.push(['setSdkPath', p])
    },
    /** @param {number} id */
    restartAppIfNecessary(id) {
      calls.push(['restartAppIfNecessary', id])
      return o.restart === true
    },
    /** @param {{ appId: number }} opts */
    init(opts) {
      calls.push(['init', opts.appId])
      if (o.init === false) rec.logger?.error('[Steamworks] ERROR: SteamAPI_Init() failed.')
      return o.init !== false
    },
    runCallbacks() {
      rec.callbacks++
    },
    shutdown() {
      calls.push(['shutdown'])
    },
  }
  return { module: { default: { getInstance: () => sdk } }, calls, rec, sdk }
}

/**
 * A game folder's Steamworks redistributables, with an empty file for the Windows x64 dll.
 * @param {string} dir
 * @returns {string} the SDK folder, `<dir>/steamworks_sdk`
 */
export function fakeSdk(dir) {
  const sdk = path.join(dir, 'steamworks_sdk')
  fs.mkdirSync(path.join(sdk, 'redistributable_bin', 'win64'), { recursive: true })
  fs.writeFileSync(path.join(sdk, 'redistributable_bin', 'win64', 'steam_api64.dll'), '')
  return sdk
}
