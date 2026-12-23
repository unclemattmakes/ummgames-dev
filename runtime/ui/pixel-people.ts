/**
 * Little people for a pixel UI: a big head, two dots for eyes and a body the size of the hat, 22 pixels
 * each way. They stand on a card and act out what it says (pixel-crew.ts), or look out of a header.
 *
 * Each is drawn once, as rows of letters, and coloured by who it is: a look is a skin, a hair, a coat
 * and a hat, and `lookOf` gives every seed one of its own. Two frames, arms down and arms up, which
 * pixel-people.css turns over.
 *
 *   box.innerHTML = personSvg({ look: lookOf(save.seed), mood: 'happy', hat: 'cap' })
 *
 * A game's own hat, or a thing in the hand, is rows of its own (`Hat`, `Held`). It is all pure: markup
 * from the arguments, so a test can draw every one. docs/pixel-ui.md in the kit shows them.
 */
import { type Grid, gridPaths, gridWidth, type Palette } from './pixel-grid'

/** Who someone is. A shade that is not given is worked out from its colour. */
export interface Look {
  skin: string
  hair: string
  coat: string
  trousers?: string
  hat?: string
  /** The lit side of the hat, white on a racer's helmet. */
  hatLight?: string
  hatShade?: string
}
/** `happy` hops with its arms up, `plain` breathes, `sad` slumps. */
export type Mood = 'happy' | 'plain' | 'sad'
export type HatName = 'none' | 'cap' | 'helmet' | 'goggles'
/**
 * What is on the head: one of these, or a game's own drawing, 22 wide and at most 8 high, whose last row
 * is the brow. `none` is hair.
 */
export type Hat = HatName | Grid
/** A thing in the hand, at most 4 wide: `up` over the raised hand, `down` (5 rows at most) at the side. */
export interface Held {
  up: Grid
  down: Grid
}
export interface Person {
  look: Look
  mood?: Mood
  hat?: Hat
  held?: Held
  /** More classes for the drawing: where they stand. */
  cls?: string
}

/** A person's rows and columns. */
export const PERSON = 22

/** Letters that mean the same on everyone. The rest are the look's (`peoplePalette`). */
const FIXED: Palette = {
  // Ink, white, the blush, the open mouth, a tear.
  k: '#181828',
  w: '#f8f8f8',
  r: '#f89088',
  m: '#d04848',
  b: '#58a8f0',
  // Glass, steel, gold.
  g: '#80d8f8',
  n: '#a8b8c8',
  y: '#f8c838',
  // Red cloth and its shade, black cloth and its light: a scarf, a top hat.
  e: '#d83840',
  E: '#a02838',
  x: '#383850',
  z: '#686888',
}

const HATS: Readonly<Record<HatName, Grid>> = {
  // A soft crown, a band and a peak.
  cap: [
    '........kkkkkk........',
    '......kkcllccckk......',
    '.....kcllcccccCCk.....',
    '....kcllcccccccCCk....',
    '....kCCCCCCCCCCCCk....',
    '...kkkkkkkkkkkkkkkk...',
  ],
  // A racer's: a shell with a white stripe over it.
  helmet: [
    '.......kkkkkkkk.......',
    '.....kkllcwwccCkk.....',
    '....kllcccwwcccCCk....',
    '...kllccccwwccccCCk...',
    '...klcccccwwcccccCk...',
    '...kCCCCCCCCCCCCCCk...',
  ],
  // A mechanic's: a tuft of hair, and goggles pushed up on it.
  goggles: [
    '.........kkkk.........',
    '......kkkhhhhkkk......',
    '.....khhhhhhhhhhk.....',
    '....kkkkkhhhhkkkkk....',
    '...kkgwgkkkkkkgwgkk...',
    '...khkkkkhhhhkkkkhk...',
  ],
  none: [
    '........kkkkkk........',
    '......kkhhhhhhkk......',
    '.....khhhhhhhhhhk.....',
    '....khhhhhhhhhhhhk....',
    '....khhhhhhhhhhhhk....',
    '...khhhhhsshhhhhhhk...',
  ],
}
const FACE: Grid = [
  '...khhsssssssssshhk...',
  '...khssssssssssssSk...',
  '...khssssssssssssSk...',
  '...khssssssssssssSk...',
  '...ksrrssssssssrrSk...',
  '....kssssssssssSSk....',
  '.....kkSSSSSSSSkk.....',
]
const BODY: Grid = [
  '.......kttttTTk.......',
  '.......kttttTTk.......',
  '.......kttttTTk.......',
  '.......kppppppk.......',
  '.......kppkkppk.......',
  '.......kkk..kkk.......',
]
const ARM_DOWN: Grid = ['.kk', 'ktk', 'ktk', 'ksk', '.k.']
const ARM_UP: Grid = ['.kk...', 'kssk..', 'kssk..', 'kttk..', '.kttk.', '..kttk', '...kkk']

/** A spanner, for whoever mends things. */
export const SPANNER: Held = {
  up: ['k.k.', 'nknk', 'nnnk', '.nk.', '.nk.'],
  down: ['.nk.', '.nk.', 'nnnk', 'nknk'],
}

type Sheet = string[][]
const sheet = (w: number, h: number): Sheet =>
  Array.from({ length: h }, () => Array.from({ length: w }, () => '.'))
const rowsOf = (g: Sheet): Grid => g.map((r) => r.join(''))

/** Lays rows over the sheet at (x, y). A dot leaves what is there, and what falls outside is dropped. */
function lay(g: Sheet, x: number, y: number, rows: Grid): void {
  rows.forEach((row, j) => {
    const to = g[y + j]
    if (!to) return
    for (let i = 0; i < row.length; i++) {
      const c = row[i] as string
      if (c !== '.' && x + i >= 0 && x + i < to.length) to[x + i] = c
    }
  })
}
/** The same rows on both sides of someone, the right one turned round. */
function both(g: Sheet, x: number, y: number, rows: Grid): void {
  lay(g, x, y, rows)
  const turned = rows.map((r) => [...r].reverse().join(''))
  lay(g, PERSON - x - gridWidth(rows), y, turned)
}

const hatRows = (hat: Hat): Grid => (typeof hat === 'string' ? HATS[hat] : hat)

/** One frame of someone, as rows: arms down, or `up`. */
export function personRows(p: Omit<Person, 'look' | 'cls'>, up: boolean): Grid {
  const mood = p.mood ?? 'happy'
  const g = sheet(PERSON, PERSON)
  const dip = mood === 'sad' ? 1 : 0
  lay(g, 0, 15, BODY)
  if (up) both(g, 0, 9, ARM_UP)
  else both(g, 5, 15, ARM_DOWN)
  const hat = hatRows(p.hat ?? 'none')
  lay(g, 0, 8 + dip - hat.length, hat)
  lay(g, 0, 8 + dip, FACE)
  const eye = 9 + dip
  if (mood === 'happy' && up) both(g, 6, eye, ['.k.', 'k.k'])
  else if (mood === 'sad') both(g, 6, eye, ['...', 'kkk'])
  else both(g, 7, eye, ['k', 'k'])
  const mouth = 12 + dip
  if (mood === 'sad') lay(g, 9, mouth, ['.kk.', 'k..k'])
  else if (up) lay(g, 9, mouth, ['kmmk', '.kk.'])
  else lay(g, 9, mouth, ['k..k', '.kk.'])
  if (mood === 'sad') lay(g, 5, 11 + dip, ['b', 'b'])
  if (p.held) {
    if (up) lay(g, 18, 10 - p.held.up.length, p.held.up)
    else lay(g, 15, 17, p.held.down)
  }
  return rowsOf(g)
}

/** `hex` (`#rrggbb`) taken down by `k`, to a colour a 16-bit console could make. */
export function shade(hex: string, k = 0.76): string {
  const part = (at: number): string => {
    const v = Number.parseInt(hex.slice(at, at + 2), 16) * k
    return Math.min(248, Math.round(v / 8) * 8)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${part(1)}${part(3)}${part(5)}`
}

/** The colours of someone's letters, for a game that draws them another way (`gridUrl`). */
export function peoplePalette(l: Look): Palette {
  const hat = l.hat ?? '#f8d020'
  return {
    ...FIXED,
    s: l.skin,
    S: shade(l.skin, 0.86),
    h: l.hair,
    t: l.coat,
    T: shade(l.coat),
    p: l.trousers ?? '#384058',
    c: hat,
    l: l.hatLight ?? '#f8f8f8',
    C: l.hatShade ?? shade(hat),
  }
}

/**
 * Someone, for pixel-people.css to size and move: one frame, and the arms up too on a `happy` one. They
 * are hidden from a screen reader: the words on the card say what they mean.
 */
export function personSvg(p: Person): string {
  const mood = p.mood ?? 'happy'
  const palette = peoplePalette(p.look)
  const frame = (up: boolean): string =>
    `<g class="px-${up ? 'up' : 'dn'}">${gridPaths(personRows(p, up), palette)}</g>`
  const cls = `px-person px-${mood}${p.cls ? ` ${p.cls}` : ''}`
  return `<svg class="${cls}" viewBox="0 0 ${PERSON} ${PERSON}" shape-rendering="crispEdges" aria-hidden="true">${frame(false)}${mood === 'happy' ? frame(true) : ''}</svg>`
}

// ---- A look for every seed. ----

/** One of `n` for a seed. Each `salt` is a feature of its own, so two of them never move together. */
export function pickOf(seed: number, salt: number, n: number): number {
  let h = (seed ^ (salt * 0x9e3779b1)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) % n
}

// The darkest skin still shows the ink of the eyes and the smile, a pixel each. Never reorder a list or
// change a salt: a save's seed is a person the player knows.
export const SKINS = ['#f0d0b0', '#e8b890', '#c89060', '#a87048', '#905838', '#784830'] as const
export const HAIRS = ['#301820', '#583820', '#a06830', '#d8b058', '#889098', '#b04030'] as const
export const COATS = ['#305888', '#704078', '#306850', '#884830', '#384050', '#786830'] as const

/** The skin, hair and coat of a seed: 216 people. A game adds the hat, or its own coat, over them. */
export function lookOf(seed: number): Look {
  return {
    skin: SKINS[pickOf(seed, 3, SKINS.length)] as string,
    hair: HAIRS[pickOf(seed, 4, HAIRS.length)] as string,
    coat: COATS[pickOf(seed, 5, COATS.length)] as string,
  }
}

// ---- Head and shoulders, for a photo on a card. ----

/** The photo's rows and columns, and how far down the head is, so a hat has room. */
export const PORTRAIT = { w: PERSON, h: 24, head: 5 } as const

const SHOULDERS: Grid = [
  '....kkttwsssswttkk....',
  '..kkttttwwsswwttttkk..',
  '.kttttttTwwwwTttttttk.',
  '.kttttttTtwwtTttttttk.',
  'kttttttttTwwTttttttttk',
  'kttttttttTTTTttttttttk',
]
/** The hair at the sides of the face, under a hat too. */
const SIDES: Readonly<Record<HairStyle, Grid>> = {
  short: [],
  bob: ['khh.', 'khh.', 'khh.', 'khh.', 'khhh', 'khhh', '.kkk'],
  bun: [],
  curls: ['khhh', 'khh.', '.khh', '..k.'],
}
const BUN: Grid = ['..kkkk..', '.khhhhk.', 'khhhhhhk', 'khhhhhhk', '.hhhhhh.']
const CURLS: Grid = [
  '.....kkk.kkkk.kkk.....',
  '....khhhkhhhhkhhhk....',
  '...khhhhhhhhhhhhhhk...',
  '..khhhhhhhhhhhhhhhhk..',
  '..khhhhhhhhhhhhhhhhk..',
  '..khhhhhhhhhhhhhhhhk..',
  '..khhhhhshhhhshhhhhk..',
]
export type HairStyle = 'short' | 'bob' | 'bun' | 'curls'
export const HAIR_STYLES: readonly HairStyle[] = ['short', 'bob', 'bun', 'curls']

/** Drawn over the finished photo at (x, y): a badge, a pair of shades, a stripe on the coat. */
export interface Pinned {
  x: number
  y: number
  rows: Grid
  /** It hides the eyes, so they are not drawn. */
  eyes?: false
}
export interface Portrait {
  look: Look
  hair?: HairStyle
  /** As a person's, but a drawing may be up to 11 high, since there is room over the head. */
  hat?: Hat
  pinned?: readonly Pinned[]
}

/** The photo as rows. Colour it with `peoplePalette`, on whatever ground the card has. */
export function portraitRows(p: Portrait): Grid {
  const g = sheet(PORTRAIT.w, PORTRAIT.h)
  const hair = p.hair ?? 'short'
  const bare = p.hat === undefined || p.hat === 'none'
  const brow = PORTRAIT.head + 6
  lay(g, 0, 18, SHOULDERS)
  lay(g, 0, brow - HATS.none.length, HATS.none)
  lay(g, 0, brow, FACE)
  if (!bare) {
    const hat = hatRows(p.hat as Hat)
    // Hair shows round a hat's foot, not over its crown.
    for (let y = 0; y < brow; y++) (g[y] as string[]).fill('.')
    lay(g, 0, brow - hat.length, hat)
  }
  both(g, 2, brow, SIDES[hair])
  if (bare && hair === 'curls') lay(g, 0, 4, CURLS)
  if (bare && hair === 'bun') lay(g, 7, 1, BUN)
  const pinned = p.pinned ?? []
  if (!pinned.some((q) => q.eyes === false)) both(g, 7, brow + 1, ['k', 'k'])
  lay(g, 9, brow + 4, ['k..k', '.kk.'])
  for (const q of pinned) lay(g, q.x, q.y, q.rows)
  return rowsOf(g)
}
