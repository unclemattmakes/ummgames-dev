/**
 * The pixel UI on a canvas: its type, paper, window and pictures, for a picture that leaves the page. A
 * share card or a clip's titles cannot use `pixel-ui.css`, because a recording does not see CSS.
 *
 *   const LOOK = { small: 'Toy Small', tall: 'Toy Tall', ink: '#101020' }
 *   await loadFaces(LOOK)
 *   const b = brush(canvas.getContext('2d'), 3, LOOK) // three of the canvas's pixels to each of the card's
 *   b.paper(10, 10, b.wide('Order 3') + 12, 15, { fill: '#f8f0e0', lit: '#f8f8f8', lip: '#c8b898' })
 *   b.word('Order 3', 16, 14, '#181828')
 *
 * Every place and size is in the card's own pixels, so nothing falls between two. A word is placed by the
 * top of its capitals. The faces, the colours and the pictures are the game's, and it passes them in.
 *
 * It imports `pixel-grid.ts` beside it. docs/pixel-ui.md in the kit says how a game wires it.
 */

import { type Grid, gridWidth, type Palette } from './pixel-grid'

/** What a game gives once: its two faces by family name, as in its `@font-face` rules, and its line. */
export interface Look {
  small: string
  tall: string
  /** The line round a box, and round a word with nothing behind it. */
  ink: string
}

/** The tall face's sizes, in rows to its em. Its small letters are its capitals. 60 is for one big word. */
export type TallRows = 20 | 40 | 60
/** The sizes of type: 10 is the small face. */
export type Rows = 10 | TallRows

/** How a word is drawn. */
export interface Type {
  /** 10 unless it says. */
  rows?: Rows
  /** The small face only, and on unless it says: the tall face has one weight. */
  bold?: boolean
  /** Ink all round, this many pixels of it and one more below, for a word with no box behind it. */
  ring?: number
  /** A colour for one shadow, a pixel down and right, for a word on a plate. */
  shadow?: string
}

/** A sheet's colours: `--ui-paper`, `--ui-white` and `--ui-paper-lip` in the game's sheet. */
export interface Paper {
  fill: string
  /** Along its top and left. */
  lit: string
  /** Along its foot and right. */
  lip: string
  /** The line round it, where that is not the look's ink. */
  line?: string
}

/** A window's colours: the sheet, and the frame's own with its lit side and its dark one. */
export interface Frame {
  fill: string
  mid: string
  lite: string
  dark: string
}

/** The colours of the plate a window's title stands on: three bands, and the two lines under them. */
export interface Plate {
  hi: string
  mid: string
  lo: string
  line: string
  lip: string
}

/**
 * Metal's flat bands from the top, each a colour and how many rows of it, of the 16 in a line of the tall
 * face at 20. A row is 0.05em of `--metal`, so the kit's gold is four bands of 4. The last one goes on down.
 */
export type Metal = readonly (readonly [colour: string, rows: number])[]

/** A few words on a flat box of one colour. */
export interface Label {
  text: string
  fill: string
  ink: string
}

/** How many rows high a capital is: 7 in the small face, 12, 24 and 36 in the tall one. */
export const capital = (rows: Rows): number => (rows === 10 ? 7 : (rows * 3) / 5)

/**
 * Loads the faces, since a canvas that draws first gets another font and says nothing. False when one is
 * missing or its name is wrong.
 */
export async function loadFaces({ small, tall }: Look): Promise<boolean> {
  try {
    const got = await Promise.all(
      [`400 10px "${small}"`, `800 10px "${small}"`, `400 20px "${tall}"`].map((font) =>
        document.fonts.load(font),
      ),
    )
    return got.every((faces) => faces.length > 0)
  } catch {
    return false
  }
}

/** `text` in lines no wider than `room`, broken between words. `wide` measures one. */
export function wrap(text: string, room: number, wide: (line: string) => number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word
    if (line && wide(longer) > room) {
      out.push(line)
      line = word
    } else line = longer
  }
  if (line) out.push(line)
  return out
}

/** The same in as many lines, about as long as each other, so no word is left on a line of its own. */
export function balance(text: string, room: number, wide: (line: string) => number): string[] {
  const loose = wrap(text, room, wide)
  let best = loose
  for (let r = room - 4; best.length > 1 && r > 0; r -= 4) {
    const tighter = wrap(text, r, wide)
    if (tighter.length > loose.length || tighter.some((line) => wide(line) > r)) break
    best = tighter
  }
  return best
}

export type Brush = ReturnType<typeof brush>

/**
 * A brush for one canvas, `u` of its pixels to each of the card's. Size the canvas first: setting its width
 * forgets everything set here.
 */
export function brush(c: CanvasRenderingContext2D, u: number, look: Look) {
  if (!Number.isInteger(u) || u < 1)
    throw new RangeError(`brush: a card pixel is a whole number of the canvas's, not ${u}`)
  c.imageSmoothingEnabled = false
  c.textBaseline = 'alphabetic'
  c.textAlign = 'left'
  const small = `"${look.small}", ui-monospace, monospace`
  // A sign the tall face lacks comes from the small one, on the same pixels.
  const tall = `"${look.tall}", ${small}`

  /** A box of one colour. */
  const box = (x: number, y: number, w: number, h: number, fill: string): void => {
    c.fillStyle = fill
    c.fillRect(Math.round(x) * u, Math.round(y) * u, Math.round(w) * u, Math.round(h) * u)
  }

  const face = (rows: Rows, bold: boolean): void => {
    c.font = `${bold && rows === 10 ? 800 : 400} ${rows * u}px ${rows === 10 ? small : tall}`
  }
  const put = (text: string, x: number, y: number, rows: Rows): void =>
    c.fillText(text, Math.round(x) * u, (Math.round(y) + capital(rows)) * u)

  /** How wide a word stands, without the empty column after its last letter. */
  const wide = (text: string, o: Type = {}): number => {
    const rows = o.rows ?? 10
    face(rows, o.bold ?? true)
    return Math.max(0, Math.round(c.measureText(text).width / u) - Math.max(1, rows / 20))
  }

  /** A word, by the top left of its first capital. */
  const word = (text: string, x: number, y: number, fill: string, o: Type = {}): void => {
    const rows = o.rows ?? 10
    face(rows, o.bold ?? true)
    if (o.ring) {
      c.fillStyle = look.ink
      for (let dy = -o.ring; dy <= o.ring + 1; dy++)
        for (let dx = -o.ring; dx <= o.ring; dx++) put(text, x + dx, y + dy, rows)
    }
    if (o.shadow) {
      c.fillStyle = o.shadow
      put(text, x + 1, y + 1, rows)
    }
    c.fillStyle = fill
    put(text, x, y, rows)
  }

  /**
   * A big word in the tall face, in bands of metal with ink round it (`px-metal px-inked`). `foot` is a colour
   * for a solid foot under it, two pixels to the right and three down, with ink round that too.
   */
  const metal = (
    text: string,
    x: number,
    y: number,
    rows: TallRows,
    bands: Metal,
    foot?: string,
  ): void => {
    face(rows, false)
    const around = (ox: number, oy: number, fill: string): void => {
      c.fillStyle = fill
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) put(text, x + ox + dx, y + oy + dy, rows)
    }
    if (foot) {
      around(3, 4, look.ink)
      around(1, 1, look.ink)
      around(2, 3, foot)
    } else around(0, 1, look.ink)
    around(0, 0, look.ink)
    // A line of the tall face is 16 rows and its capitals start on the third, on the page as here.
    const row = rows / 20
    const top = (Math.round(y) - 2 * row) * u
    const g = c.createLinearGradient(0, top, 0, top + 20 * row * u)
    let at = 0
    bands.forEach(([colour, deep], i) => {
      g.addColorStop(at / 20, colour)
      at = i === bands.length - 1 ? 20 : at + deep
      g.addColorStop(at / 20, colour)
    })
    c.fillStyle = g
    put(text, x, y, rows)
  }

  /** Ink a pixel round a box, its corners cut, and `foot` more of it below. */
  const inked = (x: number, y: number, w: number, h: number, foot = 0, line = look.ink): void => {
    box(x - 1, y, w + 2, h, line)
    box(x, y - 1, w, h + 2 + foot, line)
  }

  /** One flat colour with ink round it. */
  const flat = (x: number, y: number, w: number, h: number, fill: string): void => {
    inked(x, y, w, h)
    box(x, y, w, h, fill)
  }

  /** What is read (`px-paper`): lit along its top and left, and two pixels of line under it. */
  const paper = (x: number, y: number, w: number, h: number, p: Paper): void => {
    inked(x, y, w, h, 1, p.line)
    box(x, y, w, h, p.lit)
    box(x + 1, y + 1, w - 1, h - 1, p.lip)
    box(x + 1, y + 1, w - 2, h - 2, p.fill)
  }

  /** A sheet in a frame, which reaches five pixels outside it and six below. */
  const win = (x: number, y: number, w: number, h: number, f: Frame): void => {
    box(x - 3, y - 5, w + 6, h + 11, look.ink)
    box(x - 5, y - 3, w + 10, h + 6, look.ink)
    box(x - 2, y - 2, w + 6, h + 6, f.dark)
    box(x - 4, y - 4, w + 6, h + 6, f.lite)
    box(x - 3, y - 3, w + 6, h + 6, f.mid)
    box(x - 1, y - 1, w + 2, h + 2, f.dark)
    box(x, y, w, h, f.fill)
  }

  /** The plate across a window's top that its title stands on, at least 9 high. Two lines are under it. */
  const plate = (x: number, y: number, w: number, h: number, p: Plate): void => {
    box(x, y, w, h, p.mid)
    box(x, y, w, 3, p.hi)
    box(x, y + h - 6, w, 6, p.lo)
    box(x, y + h, w, 1, p.line)
    box(x, y + h + 1, w, 1, p.lip)
  }

  /** A picture drawn as letters, `k` card pixels to each. */
  const grid = (rows: Grid, palette: Palette, x: number, y: number, k = 1): void => {
    rows.forEach((row, j) => {
      for (const m of row.matchAll(/([a-zA-Z])\1*/g)) {
        const fill = palette[m[1] as string]
        if (fill) box(x + m.index * k, y + j * k, m[0].length * k, k, fill)
      }
    })
  }

  /** A picture over and over along a width, as a background that repeats does. The last is cut to fit. */
  const strip = (rows: Grid, palette: Palette, x: number, y: number, w: number): void => {
    const each = gridWidth(rows) || w
    for (let at = 0; at < w; at += each)
      grid(
        rows.map((row) => row.slice(0, w - at)),
        palette,
        x + at,
        y,
      )
  }

  /** Every other square of a ground, `size` to a side. */
  const tiles = (x: number, y: number, w: number, h: number, size: number, fill: string): void => {
    for (let j = 0; j * size < h; j++)
      for (let i = j % 2; i * size < w; i += 2) {
        const [left, top] = [i * size, j * size]
        box(x + left, y + top, Math.min(size, w - left), Math.min(size, h - top), fill)
      }
  }

  /**
   * Labels in rows, 11 high and 14 from one row to the next, down to `foot`, which nothing touches. Where the
   * room runs out, `rest(n)` is the label that counts the `n` left. The longest label must fit `w`.
   */
  const labels = (
    items: readonly Label[],
    at: { x: number; y: number; w: number; foot: number },
    rest: (n: number) => Label,
  ): void => {
    let { x, y } = at
    const draw = (label: Label): void => {
      const w = wide(label.text) + 6
      flat(x, y, w, 11, label.fill)
      word(label.text, x + 3, y + 1, label.ink)
      x += w + 4
    }
    for (const [i, item] of items.entries()) {
      const after = items.length - i - 1
      const over = (last: boolean): boolean => {
        // On the last row, room is kept for the count of what comes after.
        const count = last && after > 0 ? wide(rest(after).text) + 10 : 0
        return x + wide(item.text) + 6 + count > at.x + at.w
      }
      // A row has 11 of label and one of ink.
      if (y + 26 <= at.foot && x > at.x && over(false)) {
        x = at.x
        y += 14
      }
      const full = y + 26 > at.foot && over(true)
      draw(full ? rest(after + 1) : item)
      if (full) return
    }
  }

  return { box, wide, word, metal, inked, flat, paper, win, plate, grid, strip, tiles, labels }
}
