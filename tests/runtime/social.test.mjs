/**
 * runtime/sim/social.ts: the kernel's laws. The daily cap on closeness, favours that sum to zero,
 * an opinion that travels only between two who share a place, the night's settling, and the trace
 * back through a log of causes.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** @param {string} rel @returns {Promise<any>} */
const load = (rel) =>
  import(/* @vite-ignore */ new URL(`../../runtime/${rel}`, import.meta.url).href)

const {
  applyDailyCappedAffinity,
  edgeOf,
  getGraphStats,
  getOrCreateSocialEdge,
  relaxAndPruneSocialGraph,
  rewriteColocationAndGossip,
  rewriteInteractionEdge,
  SOCIAL_DEFAULTS,
  socialEdgeKey,
  traceCausalChain,
} = await load('sim/social.ts')
const { mulberry32 } = await load('sim/rng.ts')

const T = SOCIAL_DEFAULTS
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
/** An id whose good standing never fades, as a game's player would be. */
const PLAYER = 'player'

/** @returns {Record<string, any>} */
const newGraph = () => ({})

describe('the social kernel', () => {
  it('caps closeness gained in a day, and not what is lost', () => {
    const graph = newGraph()
    const edge = getOrCreateSocialEdge(graph, 'a', 'b', 1)
    expect(applyDailyCappedAffinity(edge, 1, 2, 3)).toBe(2)
    expect(applyDailyCappedAffinity(edge, 1, 2, 3)).toBe(1)
    expect(applyDailyCappedAffinity(edge, 1, 5, 3)).toBe(0)
    expect(applyDailyCappedAffinity(edge, 2, 5, 3)).toBe(3)
    expect(edge.affinity).toBe(6)
    expect(applyDailyCappedAffinity(edge, 2, -20, 3)).toBe(-6)
  })

  it('keeps a favour owed one way the favour owed the other, to the unit', () => {
    const graph = newGraph()
    rewriteInteractionEdge(graph, 'a', 'b', 1, { debtDelta: 3 }, T)
    rewriteInteractionEdge(graph, 'b', 'a', 2, { debtDelta: 1 }, T)
    expect(edgeOf(graph, 'a', 'b')?.debt).toBe(2)
    expect(edgeOf(graph, 'b', 'a')?.debt).toBe(-2)
  })

  it('passes an opinion on only from someone who holds it to someone beside them', () => {
    let tellings = 0
    for (const seed of SEEDS) {
      const graph = newGraph()
      rewriteInteractionEdge(graph, 'a', 'c', 1, { trust: -40 }, T)
      const told = rewriteColocationAndGossip(graph, ['a', 'b'], 1, mulberry32(seed), true, {
        ...T,
        gossipSocial: 1,
      })
      // Only a holds a view of c. If b happens to do the talking, nothing is told: b has nothing
      // to tell.
      for (const g of told) expect([g.from, g.to, g.about]).toEqual(['a', 'b', 'c'])
      expect(told.length).toBeLessThanOrEqual(1)
      expect(edgeOf(graph, 'b', 'c')?.trust ?? 0).toBe(told.length === 1 ? -7 : 0)
      // d was not there: d has heard nothing.
      expect(edgeOf(graph, 'd', 'c')).toBeUndefined()
      tellings += told.length
    }
    expect(tellings).toBeGreaterThan(0)
    expect(tellings).toBeLessThan(SEEDS.length)
  })

  it('tells nothing weaker than the floor, and nothing the hearer already thinks', () => {
    const mild = newGraph()
    rewriteInteractionEdge(mild, 'a', 'c', 1, { trust: -(T.gossipFloor - 1) }, T)
    const all = { ...T, gossipSocial: 1 }
    expect(rewriteColocationAndGossip(mild, ['a', 'b'], 1, mulberry32(1), true, all)).toEqual([])
    const agreed = newGraph()
    rewriteInteractionEdge(agreed, 'a', 'c', 1, { trust: -40 }, T)
    rewriteInteractionEdge(agreed, 'b', 'c', 1, { trust: -40 }, T)
    expect(rewriteColocationAndGossip(agreed, ['a', 'b'], 1, mulberry32(1), true, all)).toEqual([])
  })

  it('settles old opinions, a bad one faster, and never fades what anyone makes of a kept id', () => {
    const graph = newGraph()
    rewriteInteractionEdge(graph, 'a', 'b', 1, { trust: 20 }, T)
    rewriteInteractionEdge(graph, 'b', 'a', 1, { trust: -20 }, T)
    rewriteInteractionEdge(graph, 'a', PLAYER, 1, { trust: 20 }, T)
    rewriteInteractionEdge(graph, 'b', PLAYER, 1, { trust: -20 }, T)
    const alive = new Set(['a', 'b', PLAYER])
    relaxAndPruneSocialGraph(graph, alive, 2, T, new Set([PLAYER]))
    expect(edgeOf(graph, 'a', 'b')?.trust).toBe(20)
    relaxAndPruneSocialGraph(graph, alive, 5, T, new Set([PLAYER]))
    expect(edgeOf(graph, 'a', 'b')?.trust).toBe(20 - T.fadeIdle)
    expect(edgeOf(graph, 'b', 'a')?.trust).toBe(-20 + T.healIdle)
    expect(edgeOf(graph, 'a', PLAYER)?.trust).toBe(20)
    expect(edgeOf(graph, 'b', PLAYER)?.trust).toBe(-20 + T.healIdle)
    // Someone gone takes their edges with them.
    relaxAndPruneSocialGraph(graph, new Set(['a', PLAYER]), 6, T)
    expect(Object.keys(graph)).toEqual(['a>player'])
  })

  it('an opinion heard today settles from today', () => {
    let heard = 0
    for (let seed = 1; seed <= 20; seed++) {
      const graph = newGraph()
      rewriteInteractionEdge(graph, 'a', 'c', 1, { trust: 60 }, T)
      getOrCreateSocialEdge(graph, 'b', 'c', 1)
      const told = rewriteColocationAndGossip(graph, ['a', 'b'], 9, mulberry32(seed), true, {
        ...T,
        gossipSocial: 1,
      })
      if (told.length === 0) continue
      heard += 1
      expect(edgeOf(graph, 'b', 'c')?.met).toBe(9)
    }
    expect(heard).toBeGreaterThan(0)
  })
})

describe('the kernel as the kit ships it', () => {
  it('has a default for every tuning number, and uses them when none is passed', () => {
    expect(T).toEqual({
      affinityCap: 3,
      socialTrust: 3,
      meetTrust: 1,
      shunAt: -30,
      gossipSocial: 0.55,
      gossipChance: 0.25,
      gossipFloor: 22,
      gossipShare: 0.175,
      gossipMax: 14,
      idleDays: 2,
      fadeIdle: 1,
      healIdle: 2,
      friendAt: 35,
      soreAt: -30,
    })
    // The same run with the tuning left out and with the defaults passed.
    const run = (/** @type {any} */ t) => {
      const graph = newGraph()
      const rng = mulberry32(7)
      const here = ['a', 'b', 'c', 'd']
      rewriteInteractionEdge(graph, 'a', 'd', 1, { trust: -50, affinity: 9 }, t)
      for (let day = 1; day <= 12; day++) {
        rewriteColocationAndGossip(graph, here, day, rng, day % 2 === 0, t)
        relaxAndPruneSocialGraph(graph, new Set(here), day, t)
      }
      return { graph, stats: getGraphStats(graph, t) }
    }
    const bare = run(undefined)
    expect(bare).toEqual(run(T))
    expect(bare.stats.edges).toBeGreaterThan(0)
    // The cap came from the defaults: 9 was asked for on day 1.
    const capped = newGraph()
    rewriteInteractionEdge(capped, 'a', 'd', 1, { affinity: 9 })
    expect(edgeOf(capped, 'a', 'd')?.affinity).toBe(T.affinityCap)
  })

  it('is the same on every run of a seed, and keeps every edge in range and every favour paired', () => {
    const run = (/** @type {number} */ seed) => {
      const graph = newGraph()
      const rng = mulberry32(seed)
      const here = ['a', 'b', 'c', 'd', 'e']
      for (let day = 1; day <= 60; day++) {
        const from = here[day % 5]
        const to = here[(day * 3 + 1) % 5]
        rewriteInteractionEdge(
          graph,
          from,
          to,
          day,
          { trust: (rng() - 0.6) * 60, affinity: (rng() - 0.3) * 10, debtDelta: rng() * 4 - 2 },
          T,
        )
        rewriteColocationAndGossip(graph, here, day, rng, day % 3 === 0, T)
        relaxAndPruneSocialGraph(graph, new Set(here), day, T)
      }
      return graph
    }
    for (const seed of SEEDS) {
      const graph = run(seed)
      expect(JSON.stringify(graph)).toBe(JSON.stringify(run(seed)))
      for (const edge of Object.values(graph)) {
        expect(edge.trust).toBeGreaterThanOrEqual(-100)
        expect(edge.trust).toBeLessThanOrEqual(100)
        expect(Number.isInteger(edge.trust)).toBe(true)
        expect(edge.affinity).toBeGreaterThanOrEqual(0)
        expect(edge.affinity).toBeLessThanOrEqual(100)
        expect(edge.gained).toBeLessThanOrEqual(T.affinityCap)
        expect(edge.debt + (edgeOf(graph, edge.to, edge.from)?.debt ?? 0)).toBe(0)
      }
    }
    expect(JSON.stringify(run(1))).not.toBe(JSON.stringify(run(2)))
  })

  it('warms nobody who shuns the other, and tells nothing to someone the teller cannot stand', () => {
    for (const seed of SEEDS) {
      const graph = newGraph()
      rewriteInteractionEdge(graph, 'a', 'b', 1, { trust: T.shunAt }, T)
      rewriteInteractionEdge(graph, 'b', 'a', 1, { trust: T.shunAt }, T)
      rewriteInteractionEdge(graph, 'a', 'c', 1, { trust: 80 }, T)
      rewriteInteractionEdge(graph, 'b', 'c', 1, { trust: -80 }, T)
      const told = rewriteColocationAndGossip(graph, ['a', 'b'], 1, mulberry32(seed), true, {
        ...T,
        gossipSocial: 1,
      })
      expect(told).toEqual([])
      expect(edgeOf(graph, 'a', 'b')).toMatchObject({ trust: T.shunAt, affinity: 0 })
      expect(edgeOf(graph, 'b', 'a')).toMatchObject({ trust: T.shunAt, affinity: 0 })
    }
  })

  it('counts the warm and the sore by the tuning', () => {
    const graph = newGraph()
    expect(getGraphStats(graph)).toEqual({ edges: 0, warm: 0, sore: 0, averageTrust: 0 })
    rewriteInteractionEdge(graph, 'a', 'b', 1, { trust: T.friendAt })
    rewriteInteractionEdge(graph, 'b', 'a', 1, { trust: T.soreAt })
    rewriteInteractionEdge(graph, 'a', 'c', 1, { trust: T.friendAt - 1 })
    expect(getGraphStats(graph)).toEqual({ edges: 3, warm: 1, sore: 1, averageTrust: 13 })
    expect(getGraphStats(graph, { ...T, friendAt: 34, soreAt: -31 })).toMatchObject({
      warm: 2,
      sore: 0,
    })
    expect(socialEdgeKey('a', 'b')).toBe('a>b')
  })

  it('traces what led to an event, nearest first, each cause once', () => {
    const log = [
      { id: 1, causes: [] },
      { id: 2, causes: [1] },
      { id: 3, causes: [1] },
      { id: 4, causes: [2, 3, 9] },
      { id: 5, causes: [4] },
    ]
    const ids = (/** @type {any[]} */ chain) => chain.map((e) => e.id)
    expect(ids(traceCausalChain(log, 5))).toEqual([4, 2, 3, 1])
    expect(ids(traceCausalChain(log, 5, 2))).toEqual([4, 2, 3])
    expect(traceCausalChain(log, 1)).toEqual([])
    // An id that is not in the log, and a cause that has left it.
    expect(traceCausalChain(log, 99)).toEqual([])
    expect(ids(traceCausalChain(log.slice(3), 5))).toEqual([4])
    // A loop in the log ends.
    const loop = [
      { id: 1, causes: [2] },
      { id: 2, causes: [1] },
    ]
    expect(ids(traceCausalChain(loop, 1, 50))).toEqual([2])
  })

  it('imports nothing, and reads no clock, page or engine random number', () => {
    const text = readFileSync(new URL('../../runtime/sim/social.ts', import.meta.url), 'utf8')
    expect(text).not.toMatch(/^\s*import\b/m)
    // Games' sim guards grep whole files, comments too.
    expect(text).not.toMatch(/Math\.random|Date\.now|performance\.now|document\.|window\./)
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    expect(code).not.toMatch(/Math\.(sin|cos|tan|asin|acos|atan|atan2|exp|log|pow)\b|\*\*/)
  })
})
