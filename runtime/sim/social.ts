/**
 * The social kernel: one directed graph of what each agent makes of each other, and a few small
 * local rules that change it. Nothing is scripted. Two agents change their opinion of each other
 * only by sharing a place or by what one does to the other, and an opinion travels only from
 * someone who holds it to someone standing beside them. A town's view of one of its own comes out
 * of that, a day at a time. docs/runtime.md in the kit says how to wire it.
 *
 * An edge holds three things `from` has toward `to`:
 * - `trust`, -100 to 100: whether they count on them;
 * - `affinity`, 0 to 100: how close they feel, gained at most `affinityCap` a day;
 * - `debt`: favours. It is written on both edges at once, so a pair always sums to zero.
 *
 * The rules:
 * - `rewriteInteractionEdge`: one thing `to` did, as `from` sees it.
 * - `rewriteColocationAndGossip`: everyone at one place for one stretch of the day. A few pairs
 *   meet, warm to each other, and one may tell the other their strongest opinion of a third.
 * - `relaxAndPruneSocialGraph`: the night's settling. Opinions of someone not met drift toward
 *   nothing, a bad one faster than a good one, and edges to someone gone are dropped.
 * - `traceCausalChain`: what led to an event, back through a log of causes.
 *
 * It imports nothing and names nothing of any game: an agent is an id, and the player can be one
 * like any other. It is pure. The caller passes the day and the dice, and the graph is plain data,
 * so a save or a replay carries it. The numbers that set the feel are `SocialTuning`; four are
 * kept as written here (the -10 and -15 trust floors, the 0.7 of an opinion already shared, the
 * 5 idle days before an empty edge is dropped).
 */

/** The numbers that set the feel. `SOCIAL_DEFAULTS` has a value for each. */
export interface SocialTuning {
  /** The most closeness one edge gains in a day. */
  affinityCap: number
  /** Trust each of a pair gains from sharing a social place. */
  socialTrust: number
  /** Trust each of a pair gains from sharing any other place. */
  meetTrust: number
  /** Trust at or under which a pair avoid each other: sharing a place then warms neither. */
  shunAt: number
  /** The chance one of a pair passes an opinion on at a social place. */
  gossipSocial: number
  /** The same chance at any other place. */
  gossipChance: number
  /** How strong an opinion is, either way, before it is told. */
  gossipFloor: number
  /** The share of the teller's opinion the hearer takes, rounded once. */
  gossipShare: number
  /** The most one telling moves the hearer, either way. */
  gossipMax: number
  /** Days apart before an opinion starts to settle. */
  idleDays: number
  /** Good opinion lost for each night past `idleDays`. */
  fadeIdle: number
  /** Bad opinion healed for each night past `idleDays`. */
  healIdle: number
  /** Trust at or over which `getGraphStats` counts an edge as warm. */
  friendAt: number
  /** Trust at or under which `getGraphStats` counts an edge as sore. */
  soreAt: number
}

export const SOCIAL_DEFAULTS: Readonly<SocialTuning> = {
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
}

/** What `from` thinks of `to`. */
export interface SocialEdge {
  from: string
  to: string
  /** -100 to 100: whether they count on them. */
  trust: number
  /** 0 to 100: how close they feel. */
  affinity: number
  /** Favours: above zero, `to` owes `from`. Always the negative of the edge back. */
  debt: number
  /** The day they last met, or last heard of them. */
  met: number
  /** The day closeness was last gained, and how much that day, for the daily cap. */
  gainDay: number
  gained: number
}

/** Every edge, by `socialEdgeKey`. Plain data: it saves as it is. */
export type SocialGraph = Record<string, SocialEdge>

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v))

/** The key of the edge from `from` to `to`. An id must not contain `>`. */
export const socialEdgeKey = (from: string, to: string): string => `${from}>${to}`

/** The edge from `from` to `to`, or undefined when they have never met. Reads only. */
export const edgeOf = (graph: SocialGraph, from: string, to: string): SocialEdge | undefined =>
  graph[socialEdgeKey(from, to)]

export function getOrCreateSocialEdge(
  graph: SocialGraph,
  from: string,
  to: string,
  day: number,
): SocialEdge {
  const key = socialEdgeKey(from, to)
  let edge = graph[key]
  if (!edge) {
    edge = { from, to, trust: 0, affinity: 0, debt: 0, met: day, gainDay: 0, gained: 0 }
    graph[key] = edge
  }
  return edge
}

/**
 * Adds closeness to one edge, never more than `cap` in a day, so a friendship takes days however
 * many times two people meet. A loss is not capped. Returns what was applied.
 */
export function applyDailyCappedAffinity(
  edge: SocialEdge,
  day: number,
  rawDelta: number,
  cap: number = SOCIAL_DEFAULTS.affinityCap,
): number {
  const delta = Math.round(rawDelta)
  if (delta === 0) return 0
  const before = edge.affinity
  if (delta < 0) {
    edge.affinity = clamp(edge.affinity + delta, 0, 100)
    return edge.affinity - before
  }
  if (edge.gainDay !== day) {
    edge.gainDay = day
    edge.gained = 0
  }
  const allowed = Math.min(delta, Math.max(0, cap - edge.gained))
  if (allowed <= 0) return 0
  edge.affinity = clamp(edge.affinity + allowed, 0, 100)
  edge.gained += edge.affinity - before
  return edge.affinity - before
}

/**
 * One thing `to` did, as `from` sees it: trust and closeness move on the edge from `from` to `to`,
 * and a favour is written on both edges so the pair always sums to zero.
 */
export function rewriteInteractionEdge(
  graph: SocialGraph,
  from: string,
  to: string,
  day: number,
  deltas: { trust?: number; affinity?: number; debtDelta?: number },
  t: Readonly<SocialTuning> = SOCIAL_DEFAULTS,
): void {
  if (from === to) return
  const forward = getOrCreateSocialEdge(graph, from, to, day)
  if (deltas.trust !== undefined) {
    forward.trust = clamp(Math.round(forward.trust + deltas.trust), -100, 100)
  }
  if (deltas.affinity !== undefined) {
    applyDailyCappedAffinity(forward, day, deltas.affinity, t.affinityCap)
  }
  forward.met = day
  if (deltas.debtDelta !== undefined && deltas.debtDelta !== 0) {
    const d = Math.round(deltas.debtDelta)
    forward.debt += d
    const back = getOrCreateSocialEdge(graph, to, from, day)
    back.debt -= d
    back.met = day
  }
}

/** One opinion passed on: `from` told `to` what they think of `about`. */
export interface TriangleGossipPropagation {
  from: string
  to: string
  about: string
  deltaTrust: number
}

/**
 * Everyone at one place for one stretch of the day. A few pairs among them meet: each warms to
 * the other a little (more at a social place) unless they shun each other, and one may tell the
 * other their strongest opinion of a third, who need not be there. That third may be the player:
 * this is how a town comes to a view of you from what you did to one of them.
 *
 * Draws from `rng`, in order, for each of up to four pairs: two to pick the pair, one for the
 * closeness gained (only when neither shuns the other and both trust at -10 or over), and one for
 * the telling (only when the teller's trust is -15 or over). A pair drawn twice is skipped after
 * its two draws.
 */
export function rewriteColocationAndGossip(
  graph: SocialGraph,
  here: readonly string[],
  day: number,
  rng: () => number,
  social: boolean,
  t: Readonly<SocialTuning> = SOCIAL_DEFAULTS,
): TriangleGossipPropagation[] {
  const told: TriangleGossipPropagation[] = []
  if (here.length < 2) return told
  const pairLimit = Math.min(4, Math.floor(here.length * 1.5))
  const seen = new Set<string>()
  for (let p = 0; p < pairLimit; p++) {
    const iA = Math.floor(rng() * here.length)
    let iB = Math.floor(rng() * (here.length - 1))
    if (iB >= iA) iB += 1
    const a = here[iA]
    const b = here[iB]
    if (a === undefined || b === undefined) continue
    const pair = a < b ? `${a}|${b}` : `${b}|${a}`
    if (seen.has(pair)) continue
    seen.add(pair)

    const ab = getOrCreateSocialEdge(graph, a, b, day)
    const ba = getOrCreateSocialEdge(graph, b, a, day)
    ab.met = day
    ba.met = day

    // 1. Sharing the place.
    const gain = social ? t.socialTrust : t.meetTrust
    if (ab.trust > t.shunAt && ba.trust > t.shunAt) {
      ab.trust = clamp(ab.trust + gain, -100, 100)
      ba.trust = clamp(ba.trust + gain, -100, 100)
      if (ab.trust >= -10 && ba.trust >= -10) {
        const warm = social ? 1 + Math.floor(rng() * 3) : 1 + Math.floor(rng() * 2)
        applyDailyCappedAffinity(ab, day, warm, t.affinityCap)
        applyDailyCappedAffinity(ba, day, warm, t.affinityCap)
      }
    }

    // 2. Triangle closure: a tells b their strongest opinion of someone else.
    if (ab.trust >= -15 && rng() < (social ? t.gossipSocial : t.gossipChance)) {
      let strongest: SocialEdge | null = null
      let most = t.gossipFloor - 1
      for (const key in graph) {
        const edge = graph[key]
        if (!edge || edge.from !== a || edge.to === b) continue
        const size = Math.abs(edge.trust)
        if (size > most) {
          most = size
          strongest = edge
        }
      }
      if (strongest) {
        const hears = getOrCreateSocialEdge(graph, b, strongest.to, day)
        const share = strongest.trust * t.gossipShare
        // Only while b has not already come round to it.
        const further =
          (share < 0 && hears.trust > strongest.trust * 0.7) ||
          (share > 0 && hears.trust < strongest.trust * 0.7)
        const applied = clamp(Math.round(share), -t.gossipMax, t.gossipMax)
        if (further && applied !== 0) {
          hears.trust = clamp(hears.trust + applied, -100, 100)
          // Hearsay is fresh today: it settles from now, not from when the hearer last met its
          // subject.
          hears.met = day
          told.push({ from: a, to: b, about: strongest.to, deltaTrust: applied })
        }
      }
    }
  }
  return told
}

/**
 * The night's settling: edges to or from someone gone are dropped; an opinion of someone not met
 * for `idleDays` drifts toward nothing, a bad one faster than a good one. `keep` names ids whose
 * good standing never fades from absence (the player, say: a bond with you then falls only by
 * what you do). A bad opinion of a kept id still heals.
 */
export function relaxAndPruneSocialGraph(
  graph: SocialGraph,
  alive: ReadonlySet<string>,
  day: number,
  t: Readonly<SocialTuning> = SOCIAL_DEFAULTS,
  keep: ReadonlySet<string> = new Set(),
): void {
  for (const key in graph) {
    const edge = graph[key]
    if (!edge) continue
    if (!alive.has(edge.from) || !alive.has(edge.to)) {
      delete graph[key]
      continue
    }
    const idle = day - edge.met
    if (idle >= t.idleDays) {
      if (edge.trust > 0 && !keep.has(edge.to)) edge.trust = Math.max(0, edge.trust - t.fadeIdle)
      else if (edge.trust < 0) edge.trust = Math.min(0, edge.trust + t.healIdle)
    }
    if (edge.trust === 0 && edge.affinity === 0 && edge.debt === 0 && idle >= 5) delete graph[key]
  }
}

/** A count of the graph: its edges, the warm and the sore among them, and the mean trust. */
export function getGraphStats(
  graph: SocialGraph,
  t: Readonly<SocialTuning> = SOCIAL_DEFAULTS,
): { edges: number; warm: number; sore: number; averageTrust: number } {
  const edges = Object.values(graph)
  if (edges.length === 0) return { edges: 0, warm: 0, sore: 0, averageTrust: 0 }
  let sum = 0
  let warm = 0
  let sore = 0
  for (const e of edges) {
    sum += e.trust
    if (e.trust >= t.friendAt) warm += 1
    if (e.trust <= t.soreAt) sore += 1
  }
  return {
    edges: edges.length,
    warm,
    sore,
    averageTrust: Math.round((sum / edges.length) * 100) / 100,
  }
}

/** Anything with an id and the ids of what led to it. */
export interface Caused {
  id: number
  causes: readonly number[]
}

/**
 * What led to `id`, nearest first, back through `causes` to `maxDepth` steps. Breadth first, each
 * event once. A cause that has left the log is skipped.
 */
export function traceCausalChain<T extends Caused>(
  log: readonly T[],
  id: number,
  maxDepth = 5,
): T[] {
  const byId = new Map(log.map((e) => [e.id, e]))
  const chain: T[] = []
  const seen = new Set<number>([id])
  let front = [id]
  for (let depth = 0; depth < maxDepth && front.length > 0; depth++) {
    const next: number[] = []
    for (const at of front) {
      for (const cause of byId.get(at)?.causes ?? []) {
        const event = byId.get(cause)
        if (!event || seen.has(cause)) continue
        seen.add(cause)
        chain.push(event)
        next.push(cause)
      }
    }
    front = next
  }
  return chain
}
