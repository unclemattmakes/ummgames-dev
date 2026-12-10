// @ts-check
/**
 * runtime/desktop/steam.cjs against a stand-in for steamworks-ffi-node: Steam stays off, in one
 * line, whatever is missing; every value from the page is checked; achievements and stats are
 * stored once per call; the Timeline binds to whichever call the dll has. The real Steam run is a
 * developer's, with the SDK and app 480 (docs/desktop.md).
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
const {
  startSteam,
  pickAppId,
  checkAchievements,
  checkStats,
  checkPresence,
  checkTimeline,
  LIMITS,
} = require(path.join(DIR, 'steam.cjs'))

/** @type {string} */
let tmp
/** @type {string} */
let sdkPath
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-steam-'))
  sdkPath = fakeSdk(tmp)
})
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

/**
 * Start against the stand-in, on Windows x64, with the log kept.
 * @param {Parameters<typeof fakeSteamworks>[0]} [fake]
 * @param {Record<string, unknown>} [more]
 */
function start(fake, more = {}) {
  const f = fakeSteamworks(fake)
  /** @type {string[]} */
  const lines = []
  const steam = startSteam({
    appId: 480,
    sdkPath,
    platform: 'win32',
    arch: 'x64',
    load: () => f.module,
    log: (/** @type {string} */ l) => lines.push(l),
    ...more,
  })
  return { steam, f, lines }
}

/** Every call does nothing and none throws. @param {any} steam */
async function allNoOps(steam) {
  expect(steam.running()).toBe(false)
  expect(await steam.achievements(['A'])).toBe(0)
  expect(steam.stats({ A: 1 })).toBe(0)
  expect(steam.presence({ status: 'x' })).toBe(0)
  expect(steam.timeline({ icon: 'steam_marker', title: 't' })).toBe(false)
  steam.shutdown()
}

describe('steam.cjs off', () => {
  it('stays off with no app id, without loading the package', async () => {
    let loaded = 0
    /** @type {string[]} */
    const lines = []
    const steam = startSteam({
      load: () => {
        loaded++
        return {}
      },
      log: (/** @type {string} */ l) => lines.push(l),
    })
    await allNoOps(steam)
    expect(loaded).toBe(0)
    expect(lines).toEqual(['steam: off, no app id'])
  })

  it('stays off, in one line, when the package is missing', async () => {
    const { steam, lines } = start(undefined, {
      load: () => {
        throw new Error("Cannot find module 'steamworks-ffi-node'")
      },
    })
    await allNoOps(steam)
    expect(lines).toEqual([
      "steam: off, steamworks-ffi-node did not load: Cannot find module 'steamworks-ffi-node'",
    ])
  })

  it('stays off when the game has no dll, before asking Steam anything', async () => {
    fs.rmSync(sdkPath, { recursive: true })
    const { steam, f, lines } = start()
    await allNoOps(steam)
    expect(f.calls).toEqual([])
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^steam: off, no win64\/steam_api64\.dll in .*redistributable_bin$/)
  })

  it('stays off when Steam will not start, and says what the package said', async () => {
    const { steam, f, lines } = start({ init: false })
    await allNoOps(steam)
    expect(f.calls).toEqual([
      ['setSdkPath', path.resolve(sdkPath)],
      ['init', 480],
    ])
    expect(lines).toEqual([
      'steam: off, SteamAPI_Init failed (is Steam running and signed in?): [Steamworks] ERROR: SteamAPI_Init() failed.',
    ])
  })

  it('stays off when the package lacks a binding it needs, and shuts Steam down again', async () => {
    const { steam, f, lines } = start({ drop: ['SteamAPI_ISteamUserStats_StoreStats'] })
    await allNoOps(steam)
    expect(f.calls.at(-1)).toEqual(['shutdown'])
    expect(lines[0]).toMatch(/has no SteamAPI_ISteamUserStats_StoreStats/)
  })

  it('stays off and never throws when the package itself throws', async () => {
    const { steam, lines } = start(undefined, {
      load: () => ({
        default: {
          getInstance() {
            throw new Error('boom')
          },
        },
      }),
    })
    await allNoOps(steam)
    expect(lines).toEqual(['steam: off, Steam did not start: boom'])
  })
})

describe('steam.cjs app id', () => {
  it('takes the environment over the option, and 0 turns Steam off', () => {
    expect(pickAppId(123, '')).toBe(123)
    expect(pickAppId(123, '480')).toBe(480)
    expect(pickAppId(123, '0')).toBeNull()
    expect(pickAppId(undefined, '')).toBeNull()
    for (const bad of [-1, 1.5, 2 ** 32, Number.NaN]) expect(pickAppId(bad, '')).toBeNull()
    expect(pickAppId(undefined, 'abc')).toBeNull()
  })

  it('starts on the environment app id', () => {
    const { steam, f } = start(undefined, { appId: 123, envAppId: '480' })
    expect(steam.running()).toBe(true)
    expect(f.calls).toContainEqual(['init', 480])
    steam.shutdown()
  })

  it('asks Steam to relaunch the game only when told to, and quits when it does', () => {
    const plain = start()
    expect(plain.f.calls.some((c) => c[0] === 'restartAppIfNecessary')).toBe(false)
    plain.steam.shutdown()
    let quit = 0
    const r = start({ restart: true }, { restartIfNecessary: true, quit: () => quit++ })
    expect(r.steam.restarting).toBe(true)
    expect(r.steam.running()).toBe(false)
    expect(quit).toBe(1)
    expect(r.f.calls.some((c) => c[0] === 'init')).toBe(false)
    const stay = start({ restart: false }, { restartIfNecessary: true, quit: () => quit++ })
    expect(stay.steam.running()).toBe(true)
    expect(quit).toBe(1)
    stay.steam.shutdown()
  })
})

describe('steam.cjs on', () => {
  it('sets each achievement not yet set, then stores once', async () => {
    const { steam, f, lines } = start({ unlocked: ['OLD'] })
    expect(lines).toEqual(['steam: on, app 480'])
    f.calls.length = 0
    expect(await steam.achievements(['FIRST', 'OLD', 'SECOND', 'FIRST', 'bad id', 7])).toBe(2)
    expect(f.calls).toEqual([
      ['SetAchievement', 'USERSTATS', 'FIRST'],
      ['SetAchievement', 'USERSTATS', 'SECOND'],
      ['StoreStats', 'USERSTATS'],
    ])
    f.calls.length = 0
    expect(await steam.achievements(['OLD'])).toBe(0)
    expect(await steam.achievements(['UNKNOWN_ONE'])).toBe(0)
    expect(f.calls).toEqual([['SetAchievement', 'USERSTATS', 'UNKNOWN_ONE']])
    expect(await steam.achievements('FIRST')).toBe(0)
    expect(await steam.achievements(Array(LIMITS.count + 1).fill('A'))).toBe(0)
    steam.shutdown()
  })

  it('sets each stat as a whole INT32, then stores once', () => {
    const { steam, f } = start()
    f.calls.length = 0
    expect(
      steam.stats({ runs: 3, best: 12.9, deep: -1e12, huge: 1e12, nan: Number.NaN, s: '4' }),
    ).toBe(4)
    expect(f.calls).toEqual([
      ['SetStatInt32', 'USERSTATS', 'runs', 3],
      ['SetStatInt32', 'USERSTATS', 'best', 12],
      ['SetStatInt32', 'USERSTATS', 'deep', -2147483648],
      ['SetStatInt32', 'USERSTATS', 'huge', 2147483647],
      ['StoreStats', 'USERSTATS'],
    ])
    f.calls.length = 0
    expect(steam.stats({})).toBe(0)
    expect(steam.stats([1])).toBe(0)
    expect(steam.stats(null)).toBe(0)
    expect(f.calls).toEqual([])
    steam.shutdown()
  })

  it('sets Rich Presence per key, and an empty object clears it all', () => {
    const { steam, f } = start()
    f.calls.length = 0
    expect(steam.presence({ status: 'Sector 2', steam_display: '#Room', 'bad key': 'x' })).toBe(2)
    expect(steam.presence({ long: 'x'.repeat(LIMITS.value + 1), num: 3 })).toBe(0)
    expect(steam.presence({})).toBe(0)
    expect(f.calls).toEqual([
      ['SetRichPresence', 'FRIENDS', 'status', 'Sector 2'],
      ['SetRichPresence', 'FRIENDS', 'steam_display', '#Room'],
      ['ClearRichPresence', 'FRIENDS'],
    ])
    const many = Object.fromEntries(
      Array.from({ length: LIMITS.keys + 1 }, (_, i) => [`k${i}`, 'v']),
    )
    expect(steam.presence(many)).toBe(0)
    steam.shutdown()
  })

  it('adds an instant Timeline moment with the newest call, title first', () => {
    const { steam, f } = start({ timeline: 'instant' })
    f.calls.length = 0
    expect(steam.timeline({ icon: 'steam_combat', title: 'Boss down', priority: 2000 })).toBe(true)
    expect(
      steam.timeline({
        icon: 'steam_marker',
        title: 'Sector 2',
        description: 'Lift',
        priority: 3.7,
      }),
    ).toBe(true)
    expect(f.calls).toEqual([
      ['AddInstantaneousTimelineEvent', 'TIMELINE', 'Boss down', '', 'steam_combat', 1000, 0, 1],
      ['AddInstantaneousTimelineEvent', 'TIMELINE', 'Sector 2', 'Lift', 'steam_marker', 3, 0, 1],
    ])
    steam.shutdown()
  })

  it('falls back on the 1.60 Timeline call, icon first, and does nothing without one', () => {
    const old = start({ timeline: 'old' })
    old.f.calls.length = 0
    expect(old.steam.timeline({ icon: 'steam_marker', title: 'T' })).toBe(true)
    expect(old.f.calls).toEqual([
      ['AddTimelineEvent', 'TIMELINE', 'steam_marker', 'T', '', 0, 0, 0, 1],
    ])
    old.steam.shutdown()
    const none = start({ timeline: 'none' })
    expect(none.lines).toEqual(['steam: on, app 480 (no Timeline in this steam_api)'])
    expect(none.steam.timeline({ icon: 'steam_marker', title: 'T' })).toBe(false)
    none.steam.shutdown()
  })

  it('says once per kind what it dropped', async () => {
    const { steam, lines } = start()
    steam.stats({ a: Number.NaN })
    steam.stats({ b: Number.POSITIVE_INFINITY })
    steam.timeline({ icon: 'no spaces', title: 't' })
    steam.timeline({})
    await steam.achievements(['a b'])
    await steam.achievements(['c d'])
    expect(lines.slice(1)).toHaveLength(3)
    expect(lines.slice(1).map((l) => l.split(':')[0])).toEqual(['steam', 'steam', 'steam'])
    steam.shutdown()
  })

  it('runs callbacks while on, and stops at shutdown', async () => {
    const { steam, f } = start(undefined, { callbackMs: 5 })
    for (let i = 0; i < 100 && f.rec.callbacks < 2; i++) await new Promise((r) => setTimeout(r, 5))
    expect(f.rec.callbacks).toBeGreaterThanOrEqual(2)
    steam.shutdown()
    const after = f.rec.callbacks
    await new Promise((r) => setTimeout(r, 30))
    expect(f.rec.callbacks).toBe(after)
    expect(f.calls.at(-1)).toEqual(['shutdown'])
    expect(steam.running()).toBe(false)
    expect(steam.stats({ a: 1 })).toBe(0)
  })
})

describe('steam.cjs checks', () => {
  it('bounds names, counts and text', () => {
    expect(checkAchievements(['A_1', '1A', '', 'x'.repeat(LIMITS.name + 1)])).toEqual({
      ok: ['A_1'],
      dropped: 3,
    })
    expect(checkAchievements({})).toBeNull()
    expect(checkStats({ a: Number.NEGATIVE_INFINITY })).toEqual({ ok: [], dropped: 1 })
    // A value is counted in UTF-8 bytes: each é is two.
    expect(checkPresence({ status: 'é'.repeat(128) })).toEqual({ ok: [], dropped: 1 })
    expect(checkPresence({ status: 'é'.repeat(127) })?.ok).toHaveLength(1)
    expect(checkTimeline({ icon: 'steam_marker', title: 't', description: 5 })).toBeNull()
    expect(checkTimeline({ icon: 'steam_marker', title: 't', priority: Number.NaN })).toBeNull()
    expect(checkTimeline({ icon: 'steam_marker', title: 't', priority: -4 })).toEqual({
      icon: 'steam_marker',
      title: 't',
      description: '',
      priority: 0,
    })
  })
})
