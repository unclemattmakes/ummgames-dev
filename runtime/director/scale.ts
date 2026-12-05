/**
 * The director's distances and speeds, and how a game sets them to its scene.
 *
 * The defaults were tuned on fish about a unit long, filmed at a diver's pace. A game sets two
 * numbers for its scene and, if it wants, any one value by name:
 *
 * - `size` multiplies every distance and every speed measured in units: 10 for subjects about ten
 *   units long. The shots keep their look; they are just bigger.
 * - `pace` multiplies every speed and turn: 2 for a camera twice as quick, for fast subjects.
 * - `distances` and `speeds` set values by name, in the scene's units. A value given here is used
 *   as it is, not multiplied by `size` or `pace`.
 *
 * See docs/director.md.
 */

/** Every named distance, in units for subjects about a unit long. `size` multiplies them. */
export const DISTANCES = {
  /** How far the camera keeps above the ground and below the ceiling. */
  clearance: 0.3,
  /** The wide shot: its orbit's radius round the middle of everything, and its height above it. */
  wideRadius: 5.5,
  wideHeight: 5,
  /** The wide shot keeps this far below the ceiling, a little more than `clearance`. */
  wideCeilingGap: 0.5,
  /** A hero portrait's orbit round its subject. */
  portrait: 2.5,
  /** A chase: behind the subject, to its side, and above it. */
  chaseBehind: 1.5,
  chaseSide: 1.8,
  chaseAbove: 0.8,
  /** A side track: square on to the subject's side. */
  sideTrack: 2.8,
  /** A ground hide: up to this far either way from a subject, this high off the ground. */
  hideScatter: 4,
  hideHeight: 0.5,
  /** A look up: this far below the subject, and up to this far aside. */
  lookUpBelow: 2,
  lookUpAside: 3,
  /** A slow reveal: from this far from its subject, pulling back to this far. */
  revealFrom: 1,
  revealTo: 6,
  /** A fly-through: starts and ends this far to the side of its two subjects. */
  flyAside: 3,
  /** A reaction cut: this far in front of the subject. */
  reaction: 1.8,
  /** A macro detail: this far behind the subject, and this far aside. */
  macroBehind: 1.5,
  macroAside: 0.3,
  /** An edge look-in: this far out from the middle of everything, this high off the ground. */
  edge: 6,
  edgeHeight: 0.6,
  /** The camera is pushed softly out of any subject nearer than this. 0 lets it pass through. */
  keepClear: 0.8,
  /** A cluster: the subjects within this of one another, for a shot's subject when it has none. */
  cluster: 10,
}

/**
 * Every named speed. Those in units a second are multiplied by `size` and `pace`; turns (degrees
 * or radians a second) by `pace` only.
 */
export const SPEEDS = {
  /** Top speed of the camera, units a second. */
  maxSpeed: 0.5,
  /** Top speed of the point it looks at, units a second. */
  maxLookSpeed: 1,
  /** Top turn, degrees a second. */
  maxTurn: 30,
  /** Top speed of a shot's own target within the shot, and of its look point, units a second. */
  targetSpeed: 0.5,
  lookTargetSpeed: 0.8,
  /** A slow reveal pulls back this fast, units a second. */
  reveal: 0.35,
  /** Orbits and pans, radians a second: the wide shot, a portrait, a reveal, a hide, an edge. */
  wideOrbit: 0.15,
  portraitOrbit: 0.08,
  revealOrbit: 0.03,
  hidePan: 0.02,
  edgeDrift: 0.01,
}

export type Distances = { [K in keyof typeof DISTANCES]: number }
export type Speeds = { [K in keyof typeof SPEEDS]: number }

/** The speeds measured in units a second, which `size` multiplies too. */
const IN_UNITS: ReadonlySet<keyof Speeds> = new Set<keyof Speeds>([
  'maxSpeed',
  'maxLookSpeed',
  'targetSpeed',
  'lookTargetSpeed',
  'reveal',
])

export interface ScaleOptions {
  /** How big the scene is against the defaults' subjects about a unit long. Default 1. */
  size?: number
  /** How quick the camera is against the defaults' diver's pace. Default 1. */
  pace?: number
  /** Distances by name, in scene units, used as given. */
  distances?: Partial<Distances>
  /** Speeds by name, used as given. */
  speeds?: Partial<Speeds>
}

/** The values a framing and a rig work with. */
export interface Scale {
  /** `size`: every distance not named in `DISTANCES` (a look's lead, a small lift) is multiplied by it. */
  size: number
  /** `pace`: the rig's easing rates are multiplied by it too. */
  pace: number
  d: Distances
  v: Speeds
}

/** The scene's values: the defaults by `size` and `pace`, then any given by name. */
export function scaleOf(options: ScaleOptions = {}): Scale {
  const size = positive(options.size, 'size')
  const pace = positive(options.pace, 'pace')
  const d = {} as Distances
  for (const k of Object.keys(DISTANCES) as (keyof Distances)[]) {
    d[k] = options.distances?.[k] ?? DISTANCES[k] * size
  }
  const v = {} as Speeds
  for (const k of Object.keys(SPEEDS) as (keyof Speeds)[]) {
    v[k] = options.speeds?.[k] ?? SPEEDS[k] * pace * (IN_UNITS.has(k) ? size : 1)
  }
  return { size, pace, d, v }
}

function positive(n: number | undefined, name: string): number {
  if (n === undefined) return 1
  if (!(Number.isFinite(n) && n > 0)) throw new RangeError(`director: ${name} must be above 0`)
  return n
}
