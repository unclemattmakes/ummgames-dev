/**
 * runtime/stats in node: a game's spec, the batch check, the Worker against a fake bucket, and
 * the page's queue. The files are TypeScript, which Vitest transforms; the path is built at run
 * time so this repo's own typecheck leaves them to runtime/tsconfig.json.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

/** @param {string} rel @returns {Promise<any>} */
const load = (rel) =>
  import(/* @vite-ignore */ new URL(`../../runtime/${rel}`, import.meta.url).href)

const batch = await load('stats/batch.ts')
const { statsWorker } = await load('stats/worker.ts')
const {
  createArrival,
  createStatsQueue,
  MAX_QUEUE,
  pageSessionId,
  playtestId,
  SETTLE_MS,
  startStats,
} = await load('stats/client.ts')

/** A small game: a renderer field, and `start` (a level) and `death` (a level and a spot) events. */
const SPEC = {
  version: 3,
  /** @param {Record<string, unknown>} r */
  meta: (r) => (batch.oneOf(r.backend, ['webgl2', 'webgpu']) ? { backend: r.backend } : null),
  /** @param {Record<string, unknown>} r */
  event: (r) => {
    if (!batch.isSlug(r.level)) return null
    if (r.e === 'start') return { e: 'start', level: r.level }
    if (r.e === 'death') {
      const pos = batch.parsePos(r.pos, 2)
      return pos ? { e: 'death', level: r.level, pos } : null
    }
    return null
  },
}

const SID = 'a'.repeat(32)
/** @param {Record<string, unknown>} [over] */
const good = (over = {}) => ({
  v: 3,
  sid: SID,
  seq: 0,
  build: 'abc1234',
  backend: 'webgl2',
  events: [
    { e: 'start', level: 'one', t: 1.5, dev: 'keyboard' },
    { e: 'death', level: 'one', t: 9, dev: 'gamepad', pos: [3, -4] },
  ],
  ...over,
})

describe('parseBatch', () => {
  it('rebuilds a good batch from the fields it knows', () => {
    const b = batch.parseBatch(SPEC, { ...good(), ip: '1.2.3.4', extra: 1 })
    expect(b).toEqual(good())
    expect(b).not.toHaveProperty('ip')
  })

  it('drops an event field the spec does not name', () => {
    const raw = good({ events: [{ e: 'start', level: 'one', t: 1, dev: 'touch', name: 'x' }] })
    expect(batch.parseBatch(SPEC, raw).events[0]).toEqual({
      e: 'start',
      level: 'one',
      t: 1,
      dev: 'touch',
    })
  })

  it.each([
    ['another version', { v: 2 }, 'bad version'],
    ['a short sid', { sid: 'abc' }, 'bad sid'],
    ['a negative seq', { seq: -1 }, 'bad seq'],
    ['a build with a space', { build: 'a b' }, 'bad build'],
    ['no events', { events: [] }, 'bad events'],
    ['too many events', { events: Array(201).fill(good().events[0]) }, 'bad events'],
    ['a meta the game refuses', { backend: 'canvas' }, 'bad meta'],
    [
      'an unknown event',
      { events: [{ e: 'jump', level: 'one', t: 1, dev: 'mouse' }] },
      'bad event',
    ],
    ['a bad device', { events: [{ e: 'start', level: 'one', t: 1, dev: 'wheel' }] }, 'bad event'],
    [
      'a clock past a week',
      { events: [{ e: 'start', level: 'one', t: 1e9, dev: 'mouse' }] },
      'bad event',
    ],
    [
      'a fractional spot',
      { events: [{ e: 'death', level: 'one', t: 1, dev: 'mouse', pos: [1.5, 2] }] },
      'bad event',
    ],
  ])('refuses %s', (_, over, why) => {
    expect(batch.parseBatch(SPEC, good(over))).toBe(why)
  })

  it('refuses an event whose name the spec changed', () => {
    const lying = { ...SPEC, event: () => ({ e: 'start' }) }
    expect(batch.parseBatch(lying, good())).toBe('bad event')
  })
})

describe('parseStored', () => {
  it('keeps the Worker fields and refuses an object with no site', () => {
    const kept = { ...good(), at: '2026-11-19T00:00:00.000Z', site: 'portal', browser: 'firefox' }
    expect(batch.parseStored(SPEC, kept)).toEqual(kept)
    expect(batch.parseStored(SPEC, good())).toBeNull()
    expect(batch.parseStored(SPEC, { ...kept, browser: 'netscape' }).browser).toBe('other')
  })

  it("reads a playtest's session as the playtest's, wherever it was played", () => {
    const kept = { ...good(), at: '2026-11-19T00:00:00.000Z', site: 'site', browser: 'firefox' }
    const sid = 'b'.repeat(24) + batch.PLAYTEST_MARK
    expect(batch.parseStored(SPEC, { ...kept, sid }).site).toBe('playtest-page')
    // A game's own site of that name is left as it is.
    expect(batch.parseStored(SPEC, { ...kept, site: 'playtest' }).site).toBe('playtest')
    // Still an object the Worker kept: no site at all is still refused.
    expect(batch.parseStored(SPEC, good({ sid }))).toBeNull()
  })
})

describe("a playtest's session id", () => {
  /** @param {string} href */
  const pageAt = (href) => {
    const page = {
      location: { href },
      history: {
        state: { kept: 1 },
        /** @param {unknown} state @param {string} _ @param {URL} url */
        replaceState(state, _, url) {
          expect(state).toEqual({ kept: 1 })
          page.location.href = url.href
        },
      },
    }
    return page
  }
  const GAME = 'https://game.example/?low=1'

  it('passes the check every Worker already makes, and says what it is', () => {
    const sid = playtestId()
    expect(batch.isPlaytestSid(sid)).toBe(true)
    expect(playtestId()).not.toBe(sid)
    expect(batch.parseBatch(SPEC, good({ sid }))).toMatchObject({ sid })
    for (const not of [SID, batch.PLAYTEST_MARK, `x${sid.slice(1)}`, `${sid}0`, null, 5])
      expect(batch.isPlaytestSid(not)).toBe(false)
  })

  it('comes off the address as it is read, and a reload gets another', () => {
    const sid = playtestId()
    const page = pageAt(`${GAME}#playtest=${sid}`)
    expect(pageSessionId(page)).toBe(sid)
    expect(page.location.href).toBe(`${GAME}#playtest`)
    const again = pageSessionId(page)
    expect(batch.isPlaytestSid(again)).toBe(true)
    expect(again).not.toBe(sid)
    expect(page.location.href).toBe(`${GAME}#playtest`)
  })

  it('takes no id this file did not make', () => {
    for (const bad of ['', SID, 'hello', `${playtestId()}00`, '%3Cscript%3E']) {
      const page = pageAt(`${GAME}#playtest=${bad}`)
      const sid = pageSessionId(page)
      expect(batch.isPlaytestSid(sid)).toBe(true)
      expect(sid).not.toBe(bad)
      expect(page.location.href).toBe(`${GAME}#playtest`)
    }
  })

  it('does not use an id it could not take off the address', () => {
    const sid = playtestId()
    const page = pageAt(`${GAME}#playtest=${sid}`)
    page.history.replaceState = () => {
      throw new Error('SecurityError')
    }
    const got = pageSessionId(page)
    expect(batch.isPlaytestSid(got)).toBe(true)
    expect(got).not.toBe(sid)
  })

  it('leaves every other page as it was', () => {
    for (const href of [GAME, `${GAME}#play`, `${GAME}#playtests=${playtestId()}`]) {
      const page = pageAt(href)
      const sid = pageSessionId(page)
      expect(sid).toMatch(/^[0-9a-f]{32}$/)
      expect(batch.isPlaytestSid(sid)).toBe(false)
      expect(page.location.href).toBe(href)
    }
  })
})

describe('siteOf', () => {
  const RULES = [
    batch.CRAZYGAMES,
    { site: 'site', hosts: ['example.com'], suffixes: ['my-game.example.net'] },
    { site: 'playtest', hosts: ['playtest.example.net'] },
  ]
  it.each([
    ['https://foo.game-files.crazygames.com', 'crazygames'],
    ['https://www.crazygames.fr', 'crazygames'],
    ['https://www.crazygames.com.br', 'crazygames'],
    ['https://example.com', 'site'],
    ['https://my-game.example.net', 'site'],
    ['https://abc123.my-game.example.net', 'site'],
    ['https://playtest.example.net', 'playtest'],
    ['http://example.com', null],
    ['https://notcrazygames.com', null],
    ['https://crazygames.com.evil.net', null],
    ['https://evil-my-game.example.net', null],
    ['null', null],
    [null, null],
  ])('%s is %s', (origin, site) => {
    expect(batch.siteOf(origin, RULES)).toBe(site)
  })
})

describe('browserFamily and batchKey', () => {
  it('names only the family', () => {
    const chrome =
      'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'
    expect(batch.browserFamily(chrome)).toBe('chrome')
    expect(batch.browserFamily(`${chrome} Edg/140.0`)).toBe('edge')
    expect(batch.browserFamily('Mozilla/5.0 Gecko/20100101 Firefox/140.0')).toBe('firefox')
    expect(batch.browserFamily('Mozilla/5.0 (iPhone) Version/18.0 Safari/604.1')).toBe('safari')
    expect(batch.browserFamily(null)).toBe('other')
  })
  it('files by UTC day, session and padded seq', () => {
    const at = new Date(Date.UTC(2026, 10, 19, 23, 59))
    expect(batch.batchKey({ sid: SID, seq: 7 }, at)).toBe(`2026-11-19/${SID}/0007.json`)
  })
})

describe('statsWorker', () => {
  const AT = new Date(Date.UTC(2026, 10, 19, 6, 13))
  const make = () => {
    /** @type {Map<string, string>} */
    const kept = new Map()
    const env = {
      STATS: {
        /** @param {string} k @param {string} body */
        put: async (k, body) => void kept.set(k, body),
      },
    }
    const w = statsWorker({
      name: 'my-game',
      spec: SPEC,
      sites: [batch.CRAZYGAMES, { site: 'site', hosts: ['example.com'] }],
      now: () => AT,
    })
    /** @param {string} method @param {Record<string, string>} headers @param {string} [body] @param {string} [path] */
    const ask = (method, headers, body, path = '/') =>
      w.fetch(new Request(`https://stats.example.dev${path}`, { method, headers, body }), env)
    return { kept, ask }
  }
  const ORIGIN = { Origin: 'https://x.game-files.crazygames.com' }

  it('keeps a good batch with its site and browser family, and nothing of the request', async () => {
    const { kept, ask } = make()
    const res = await ask(
      'POST',
      {
        ...ORIGIN,
        'User-Agent': 'Mozilla/5.0 Gecko/20100101 Firefox/140.0',
        'CF-Connecting-IP': '1.2.3.4',
      },
      JSON.stringify(good()),
    )
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN.Origin)
    const body = kept.get(`2026-11-19/${SID}/0000.json`)
    expect(JSON.parse(body ?? '')).toEqual({
      ...good(),
      at: AT.toISOString(),
      site: 'crazygames',
      browser: 'firefox',
    })
    expect(body).not.toContain('1.2.3.4')
  })

  it('answers GET, and refuses a stranger, a wrong path, a big body and a bad batch', async () => {
    const { kept, ask } = make()
    expect(await (await ask('GET', {})).text()).toBe('my-game stats: ok')
    expect((await ask('GET', {}, undefined, '/x')).status).toBe(404)
    expect((await ask('POST', { Origin: 'https://evil.net' }, JSON.stringify(good()))).status).toBe(
      403,
    )
    expect((await ask('OPTIONS', ORIGIN)).status).toBe(204)
    expect((await ask('PUT', ORIGIN, '{}')).status).toBe(405)
    expect((await ask('POST', ORIGIN, 'x'.repeat(70_000))).status).toBe(413)
    // Under the limit in characters and over it in bytes, with no length sent.
    expect((await ask('POST', ORIGIN, '\u20ac'.repeat(30_000))).status).toBe(413)
    expect((await ask('POST', ORIGIN, 'nope')).status).toBe(400)
    const bad = await ask('POST', ORIGIN, JSON.stringify(good({ v: 1 })))
    expect([bad.status, await bad.text()]).toEqual([400, 'bad version'])
    expect(kept.size).toBe(0)
  })
})

describe('createStatsQueue', () => {
  it('stamps time and device, splits at 200 events and counts seq', () => {
    /** @type {any[]} */
    const sent = []
    let now = 0
    const q = createStatsQueue({
      version: 3,
      meta: { sid: SID, build: 'b1', backend: 'webgl2' },
      now: () => now,
      send: (/** @type {string} */ s) => sent.push(JSON.parse(s)),
    })
    now = 1.26
    q.push({ e: 'start', level: 'one' })
    q.device = 'touch'
    for (let i = 0; i < 250; i++) q.push({ e: 'start', level: 'one' })
    expect(q.size).toBe(251)
    q.flush()
    expect(q.size).toBe(0)
    expect(sent.map((b) => [b.seq, b.events.length])).toEqual([
      [0, 200],
      [1, 51],
    ])
    expect(sent[0].events[0]).toEqual({ e: 'start', level: 'one', t: 1.3, dev: 'keyboard' })
    expect(sent[1].events[0].dev).toBe('touch')
    // What the queue sends, the Worker's check takes.
    for (const b of sent) expect(typeof batch.parseBatch(SPEC, b)).toBe('object')
  })

  it('drops past MAX_QUEUE', () => {
    const q = createStatsQueue({
      version: 3,
      meta: { sid: SID, build: 'b' },
      now: () => 0,
      send: () => {},
    })
    for (let i = 0; i < MAX_QUEUE + 5; i++) q.push({ e: 'start', level: 'one' })
    expect(q.size).toBe(MAX_QUEUE)
  })
})

describe('arrivalEvent', () => {
  const boot = { e: 'boot', gl: true, seen: true, focus: false, coarse: false, wide: 9, low: false }
  it('rebuilds the three events from their own fields', () => {
    expect(batch.arrivalEvent({ ...boot, t: 0, dev: 'keyboard', ip: 'x' })).toEqual(boot)
    expect(batch.arrivalEvent({ e: 'settle', fps: 60, moved: false, extra: 1 })).toEqual({
      e: 'settle',
      fps: 60,
      moved: false,
    })
    expect(batch.arrivalEvent({ e: 'gone', secs: 12 })).toEqual({ e: 'gone', secs: 12 })
    expect(batch.ARRIVAL_EVENTS).toEqual(['boot', 'settle', 'gone'])
  })

  it('refuses a missing or out of range field, and any other name', () => {
    expect(batch.arrivalEvent({ ...boot, wide: 100 })).toBeNull()
    expect(batch.arrivalEvent({ ...boot, gl: 1 })).toBeNull()
    expect(batch.arrivalEvent({ e: 'settle', fps: 241, moved: true })).toBeNull()
    expect(batch.arrivalEvent({ e: 'settle', fps: 60 })).toBeNull()
    expect(batch.arrivalEvent({ e: 'gone', secs: 1.5 })).toBeNull()
    expect(batch.arrivalEvent({ e: 'start' })).toBeNull()
  })
})

describe('createArrival', () => {
  const facts = { gl: true, seen: true, focus: false, coarse: false, width: 924, low: false }
  const make = () => {
    /** @type {any[]} */
    const out = []
    const state = { started: false }
    const a = createArrival({ push: (/** @type {any} */ ev) => out.push(ev) }, () => state.started)
    return { out, state, a }
  }

  it('says boot with the width in hundreds of pixels', () => {
    const { out, a } = make()
    a.boot(facts)
    expect(out).toEqual([
      { e: 'boot', gl: true, seen: true, focus: false, coarse: false, wide: 9, low: false },
    ])
    a.boot({ ...facts, width: 20_000 })
    expect(out[1].wide).toBe(99)
  })

  it('settles once on the median of three seconds of frames, leaving a stall out', () => {
    const { out, a } = make()
    // A gap over 500 ms is a hidden tab, not a frame: alone it would settle at once, at 0 fps.
    expect(a.frame(30_000)).toBe(false)
    expect(a.frame(0)).toBe(false)
    expect(a.frame(Number.NaN)).toBe(false)
    let said = 0
    for (let ms = 0; ms < SETTLE_MS + 200; ms += 20) if (a.frame(20)) said++
    expect(said).toBe(1)
    expect(out).toEqual([{ e: 'settle', fps: 50, moved: false }])
    // What it pushes, the spec's check takes.
    for (const ev of out) expect(batch.arrivalEvent(ev)).toEqual(ev)
  })

  it('says whether the player had started by the time it settled', () => {
    const { out, state, a } = make()
    state.started = true
    for (let ms = 0; ms < SETTLE_MS; ms += 10) a.frame(10)
    expect(out).toEqual([{ e: 'settle', fps: 100, moved: true }])
  })

  it('says gone once per hide, and not at all once the player has started', () => {
    const { out, state, a } = make()
    expect(a.hide(7.4)).toBe(true)
    expect(a.hide(7.5)).toBe(true)
    expect(out).toEqual([{ e: 'gone', secs: 7 }])
    a.back()
    a.hide(20)
    expect(out.map((e) => e.secs)).toEqual([7, 20])
    a.back()
    state.started = true
    expect(a.hide(30)).toBe(false)
    expect(out).toHaveLength(2)
  })
})

describe('startStats', () => {
  /** A page with only what startStats touches: listeners, a clock and timers. */
  const page = () => {
    /** @type {Record<string, ((e?: any) => void)[]>} */
    const on = {}
    const listen = (/** @type {string} */ name, /** @type {(e?: any) => void} */ fn) => {
      on[name] = [...(on[name] ?? []), fn]
    }
    const doc = {
      hidden: false,
      visibilityState: 'visible',
      hasFocus: () => true,
      addEventListener: listen,
    }
    vi.stubGlobal('window', { addEventListener: listen, innerWidth: 1280 })
    vi.stubGlobal('document', doc)
    vi.useFakeTimers()
    /** @type {any[]} */
    const sent = []
    const queue = createStatsQueue({
      version: 3,
      meta: { sid: SID, build: 'b' },
      now: () => 0,
      send: (/** @type {string} */ s) => sent.push(...JSON.parse(s).events),
    })
    const fire = (/** @type {string} */ name, /** @type {any} */ e = undefined) => {
      for (const fn of on[name] ?? []) fn(e)
    }
    const hide = () => {
      doc.hidden = true
      doc.visibilityState = 'hidden'
      fire('visibilitychange')
      fire('pagehide')
    }
    return { queue, sent, fire, hide }
  }
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const names = (/** @type {any[]} */ evs) => evs.map((e) => e.e)

  it('sends nothing before the first input without arrival, and boot and frame do nothing', () => {
    const { queue, sent, fire, hide } = page()
    const p = startStats({ queue, leave: () => queue.push({ e: 'quit' }) })
    p.boot({ gl: true, low: false })
    for (let i = 0; i < 400; i++) p.frame(10)
    vi.advanceTimersByTime(60_000)
    hide()
    expect(sent).toEqual([])
    fire('keydown')
    hide()
    expect(names(sent)).toEqual(['quit', 'quit', 'quit', 'quit'])
  })

  it('with arrival, counts a visitor who looks and leaves', () => {
    const { queue, sent, hide } = page()
    const p = startStats({ queue, arrival: true })
    p.boot({ gl: true, low: true })
    expect(sent).toEqual([])
    for (let i = 0; i < 300; i++) p.frame(10)
    expect(sent).toMatchObject([
      { e: 'boot', gl: true, seen: true, focus: true, coarse: false, wide: 13, low: true },
      { e: 'settle', fps: 100, moved: false },
    ])
    vi.advanceTimersByTime(9000)
    hide()
    expect(names(sent)).toEqual(['boot', 'settle', 'gone'])
    expect(sent[2].secs).toBe(9)
    expect(p.armed).toBe(false)
  })

  it('with arrival, sends six seconds in whether or not there was input', () => {
    const { queue, sent } = page()
    const p = startStats({ queue, arrival: true })
    p.boot({ gl: true, low: false })
    vi.advanceTimersByTime(5999)
    expect(sent).toEqual([])
    vi.advanceTimersByTime(1)
    expect(names(sent)).toEqual(['boot'])
  })

  it('with arrival, sends a page with no renderer at once', () => {
    const { queue, sent } = page()
    startStats({ queue, arrival: true }).boot({ gl: false, low: false, coarse: true })
    expect(sent).toMatchObject([{ e: 'boot', gl: false, coarse: true }])
  })

  it('with arrival, a first use is a start: moved is true and no gone is said', () => {
    const { queue, sent, hide } = page()
    const p = startStats({ queue, arrival: true, leave: () => queue.push({ e: 'quit' }) })
    p.used('mouse')
    for (let i = 0; i < 300; i++) p.frame(10)
    hide()
    expect(names(sent)).toEqual(['settle', 'quit', 'quit'])
    expect(sent[0]).toMatchObject({ moved: true, dev: 'mouse' })
  })

  it('with arrival and its own rule, an input that is not yet play still says gone', () => {
    const { queue, sent, fire, hide } = page()
    let moved = false
    const p = startStats({ queue, arrival: { started: () => moved, sendMs: 1000 } })
    fire('pointerdown', { pointerType: 'mouse' })
    hide()
    expect(names(sent)).toEqual(['gone'])
    moved = true
    for (let i = 0; i < 300; i++) p.frame(10)
    expect(sent.at(-1)).toMatchObject({ e: 'settle', moved: true })
  })
})

describe('the copy', () => {
  it('names no import outside the folder, comments included', async () => {
    const fs = await import('node:fs')
    for (const f of ['batch.ts', 'client.ts', 'worker.ts']) {
      const text = fs.readFileSync(new URL(`../../runtime/stats/${f}`, import.meta.url), 'utf8')
      for (const m of text.matchAll(/from '([^']+)'/g)) expect(m[1], f).toMatch(/^\.\/[a-z-]+$/)
    }
  })
})
