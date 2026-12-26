/**
 * runtime/ui/pixel-brush.ts: what it paints, box by box, and where it puts its words (docs/pixel-ui.md).
 * That it draws what `pixel-ui.css` draws, in the real faces, is tests/pixel/pixel-font.slow.test.mjs.
 */
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'

const FILE = new URL('../../runtime/ui/pixel-brush.ts', import.meta.url)
/** @type {any} */
const { balance, brush, capital, loadFaces, wrap } = await import(/* @vite-ignore */ FILE.href)

const LOOK = { small: 'Toy Small', tall: 'Toy Tall', ink: 'k' }

/**
 * A canvas that keeps the cells it is painted in, `u` of its pixels to each, and the words put on it. A
 * colour here is a letter, so what is painted reads back as a picture. Every sign is four wide and a
 * space, in rows of the size in force.
 * @param {number} u
 */
function canvas(u) {
  /** @type {Map<string, string>} */
  const cells = new Map()
  /** @type {{ text: string, x: number, y: number, fill: unknown, font: string }[]} */
  const words = []
  /** @type {number[]} */
  const loose = []
  const rows = () => Number(/ (\d+)px /.exec(c.font)?.[1]) / u
  const c = /** @type {any} */ ({
    font: '',
    fillStyle: '',
    imageSmoothingEnabled: true,
    measureText: (/** @type {string} */ t) => ({
      width: t.length * 5 * u * Math.max(1, rows() / 20),
    }),
    fillText: (/** @type {string} */ text, /** @type {number} */ x, /** @type {number} */ y) => {
      loose.push(x % u, y % u)
      words.push({ text, x: x / u, y: y / u, fill: c.fillStyle, font: c.font })
    },
    fillRect: (/** @type {number[]} */ ...at) => {
      loose.push(...at.map((n) => n % u))
      const [x = 0, y = 0, w = 0, h = 0] = at.map((n) => n / u)
      for (let j = y; j < y + h; j++)
        for (let i = x; i < x + w; i++) cells.set(`${i},${j}`, c.fillStyle)
    },
    createLinearGradient: (/** @type {number[]} */ ...line) => {
      const stops = /** @type {[number, string][]} */ ([])
      return {
        line,
        stops,
        addColorStop: (/** @type {number} */ at, /** @type {string} */ colour) =>
          stops.push([at, colour]),
      }
    },
  })
  return {
    c,
    words,
    loose: () => loose.filter((n) => n !== 0),
    /** The cells from `x`, `y` as rows of letters. */
    seen: (/** @type {number[]} */ ...[x = 0, y = 0, w = 0, h = 0]) =>
      Array.from({ length: h }, (_, j) =>
        Array.from({ length: w }, (_, i) => cells.get(`${x + i},${y + j}`) ?? '.').join(''),
      ),
  }
}
/** @param {string} s */
const rows = (s) => s.trim().split(/\s+/)

describe('what the brush paints', () => {
  const PAPER = { fill: 'f', lit: 'w', lip: 'l' }

  it('paper: lit along the top and left, one line round it and two under, its corners cut', () => {
    const { c, seen } = canvas(3)
    brush(c, 3, LOOK).paper(2, 2, 6, 4, PAPER)
    expect(seen(0, 0, 10, 9)).toEqual(
      rows(`
        ..........
        ..kkkkkk..
        .kwwwwwwk.
        .kwffffLk.
        .kwffffLk.
        .kwLLLLLk.
        ..kkkkkk..
        ..kkkkkk..
        ..........`).map((r) => r.replaceAll('L', 'l')),
    )
  })

  it('paper takes a line of its own', () => {
    const { c, seen } = canvas(1)
    brush(c, 1, LOOK).paper(1, 1, 3, 3, { ...PAPER, line: 'c' })
    expect(seen(0, 0, 5, 6)).toEqual(rows('.ccc. cwwwc cwflc cwllc .ccc. .ccc.'))
  })

  it('a flat box: one colour, and one line round it', () => {
    const { c, seen } = canvas(2)
    brush(c, 2, LOOK).flat(1, 1, 3, 2, 'y')
    expect(seen(0, 0, 5, 4)).toEqual(rows('.kkk. kyyyk kyyyk .kkk.'))
  })

  it('a window: the frame lit from the top left, five pixels out and six below', () => {
    const { c, seen } = canvas(3)
    brush(c, 3, LOOK).win(5, 5, 3, 2, { fill: 'f', mid: 'm', lite: 'w', dark: 'd' })
    expect(seen(0, 0, 13, 13)).toEqual(
      rows(`
        ..kkkkkkkkk..
        .wwwwwwwwwk..
        kwmmmmmmmmmkk
        kwmmmmmmmmmdk
        kwmmdddddmmdk
        kwmmdfffdmmdk
        kwmmdfffdmmdk
        kwmmdddddmmdk
        kwmmmmmmmmmdk
        kkmmmmmmmmmdk
        ..kddddddddd.
        ..kkkkkkkkk..
        ..kkkkkkkkk..`),
    )
  })

  it('a plate: three bands, and two lines under it', () => {
    const { c, seen } = canvas(1)
    brush(c, 1, LOOK).plate(0, 0, 1, 12, { hi: 'h', mid: 'm', lo: 'o', line: 'd', lip: 'l' })
    expect(seen(0, 0, 1, 15).join('')).toBe('hhhmmmoooooodl.')
  })

  it('a picture drawn as letters, each at as many pixels as asked, and nothing for a dot', () => {
    const { c, seen } = canvas(3)
    const b = brush(c, 3, LOOK)
    const art = rows('.kk. kyyk .kKz')
    b.grid(art, { k: 'k', y: 'y', K: 'K' }, 1, 0)
    // A letter the palette lacks is nothing.
    expect(seen(0, 0, 6, 3)).toEqual(rows('..kk.. .kyyk. ..kK..'))
    b.grid(['ky'], { k: 'k', y: 'y' }, 10, 0, 2)
    expect(seen(10, 0, 5, 3)).toEqual(rows('kkyy. kkyy. .....'))
  })

  it('a strip repeats its picture and cuts the last one', () => {
    const { c, seen } = canvas(1)
    const b = brush(c, 1, LOOK)
    b.strip(rows('kkyy ykky'), { k: 'k', y: 'y' }, 1, 0, 10)
    expect(seen(0, 0, 13, 2)).toEqual(rows('.kkyykkyykk.. .ykkyykkyyk..'))
    b.strip([], {}, 0, 5, 10)
    b.strip(rows('kk'), { k: 'k' }, 0, 6, 0)
    expect(seen(0, 5, 12, 2)).toEqual(rows('............ ............'))
  })

  it('tiles are every other square, cut at the edges of their ground', () => {
    const { c, seen } = canvas(2)
    brush(c, 2, LOOK).tiles(1, 0, 5, 5, 2, 't')
    expect(seen(0, 0, 7, 6)).toEqual(rows('.tt..t. .tt..t. ...tt.. ...tt.. .tt..t. .......'))
  })
})

describe('where the brush puts a word', () => {
  it('by the top of its capitals, in the face and weight of its size', () => {
    const { c, words } = canvas(3)
    const b = brush(c, 3, LOOK)
    expect([10, 20, 40, 60].map(capital)).toEqual([7, 12, 24, 36])
    for (const o of [{}, { bold: false }, { rows: 20 }, { rows: 40, bold: true }, { rows: 60 }])
      b.word('Hi', 4, 5, 'w', o)
    const small = '"Toy Small", ui-monospace, monospace'
    expect(words.map((w) => [w.x, w.y, w.font])).toEqual([
      [4, 12, `800 30px ${small}`],
      [4, 12, `400 30px ${small}`],
      [4, 17, `400 60px "Toy Tall", ${small}`],
      [4, 29, `400 120px "Toy Tall", ${small}`],
      [4, 41, `400 180px "Toy Tall", ${small}`],
    ])
  })

  it('a word is as wide as its letters, without the empty column after the last', () => {
    const b = brush(canvas(3).c, 3, LOOK)
    expect(b.wide('Hi')).toBe(9)
    expect(b.wide('Hi', { rows: 20 })).toBe(9)
    expect(b.wide('Hi', { rows: 40 })).toBe(18)
    expect(b.wide('Hi', { rows: 60 })).toBe(27)
    expect(b.wide('')).toBe(0)
  })

  /** Where the word's copies in one colour stand from it, each once. @param {any[]} words */
  const spread = (words, /** @type {string} */ fill) => {
    const own = words.at(-1)
    const at = words.slice(0, -1).filter((w) => w.fill === fill)
    return [...new Set(at.map((w) => `${w.x - own.x},${w.y - own.y}`))]
  }

  it('a ring is ink on every side and one more pixel below; a shadow is one, down and right', () => {
    for (const ring of [1, 2]) {
      const { c, words } = canvas(2)
      brush(c, 2, LOOK).word('Hi', 9, 9, 'w', { ring, shadow: 's' })
      const at = spread(words, 'k')
      expect(at).toHaveLength((ring * 2 + 1) * (ring * 2 + 2))
      expect(at).toContain(`${-ring},${-ring}`)
      expect(at).toContain(`${ring},${ring + 1}`)
      expect(spread(words, 's')).toEqual(['1,1'])
      expect(words.at(-1)?.fill).toBe('w')
    }
  })

  it('metal is in flat bands counted from the top of the line, two rows over its capitals', () => {
    const { c, words } = canvas(3)
    const b = brush(c, 3, LOOK)
    const GOLD = ['a', 'b', 'c', 'd'].map((colour) => [colour, 4])
    b.metal('WIN', 9, 10, 40, GOLD)
    const { line, stops } = /** @type {any} */ (words.at(-1)).fill
    expect(line).toEqual([0, 6 * 3, 0, (6 + 40) * 3])
    // Each band starts where the last one stops, and the fourth goes on to the end of the em.
    const at = [0, 0.2, 0.2, 0.4, 0.4, 0.6, 0.6, 1]
    expect(stops).toEqual(at.map((n, i) => [n, 'abcd'[i >> 1]]))
    expect(spread(words, 'k')).toHaveLength(12)
    words.length = 0
    b.metal('WIN', 9, 10, 20, GOLD, 'r')
    expect(spread(words, 'r')).toHaveLength(9)
    expect(spread(words, 'r')).toContain('3,4')
    expect(spread(words, 'k')).toContain('4,5')
  })
})

describe('labels in rows', () => {
  const label = (/** @type {string} */ text) => ({ text, fill: 'y', ink: 'k' })
  const count = (/** @type {number} */ n) => label(`+${n}`)
  /** The labels drawn, and how far they reach. @param {string[]} texts @param {any} at */
  const lay = (texts, at) => {
    const { c, words } = canvas(3)
    const b = brush(c, 3, LOOK)
    b.labels(texts.map(label), at, count)
    return words.map((w) => ({
      text: w.text,
      x: w.x - 3,
      y: w.y - 8,
      right: w.x + 3 + b.wide(w.text),
    }))
  }

  it('go left to right, and on to the next row', () => {
    const at = lay(['one', 'two', 'three', 'four'], { x: 10, y: 20, w: 60, foot: 90 })
    expect(at.map((l) => [l.text, l.x, l.y])).toEqual([
      ['one', 10, 20],
      ['two', 34, 20],
      ['three', 10, 34],
      ['four', 44, 34],
    ])
  })

  it('stay inside their room, and count what is left out, whatever the room', () => {
    const texts = ['Rail', 'Magnet', 'Big wheels', 'Fan', 'A long upgrade', 'Oil', 'Horn', 'Tow']
    const seen = new Set()
    for (let n = 1; n <= texts.length; n++)
      for (let w = 76; w < 260; w += 7)
        for (const foot of [12, 25, 26, 40, 54, 80]) {
          const at = lay(texts.slice(0, n), { x: 0, y: 0, w, foot })
          const name = `${n} in ${w} by ${foot}`
          for (const l of at) {
            expect(l.right, name).toBeLessThanOrEqual(w)
            expect(l.y + 12, name).toBeLessThanOrEqual(foot)
          }
          const left = Number(/^\+(\d+)$/.exec(at.at(-1)?.text ?? '')?.[1] ?? 0)
          const drawn = left ? at.slice(0, -1) : at
          expect(
            drawn.map((l) => l.text),
            name,
          ).toEqual(texts.slice(0, n - left))
          seen.add(left)
        }
    expect(seen.size, 'some left out, and none').toBeGreaterThan(4)
  })
})

describe('a line broken in two', () => {
  const wide = (/** @type {string} */ t) => t.length

  it('is about even, and in no more lines than it was', () => {
    const text = 'is scrap, by the last one up'
    expect(wrap(text, 26, wide)).toEqual(['is scrap, by the last one', 'up'])
    const even = balance(text, 26, wide)
    expect(even).toHaveLength(2)
    expect(Math.min(...even.map(wide))).toBeGreaterThan(9)
    expect(balance('short', 26, wide)).toEqual(['short'])
    expect(wrap('', 26, wide)).toEqual([])
  })

  it('gives a word longer than the room a line of its own', () => {
    expect(balance('a verylongwordindeed b', 6, wide)).toEqual(['a', 'verylongwordindeed', 'b'])
  })
})

describe('the brush keeps the rules', () => {
  it('puts nothing between two pixels, wherever it is asked to', () => {
    const { c, loose, seen } = canvas(3)
    const b = brush(c, 3, LOOK)
    b.paper(1.5, 2.5, 6, 5, { fill: 'f', lit: 'w', lip: 'l' })
    b.win(20.4, 9.7, 9, 9, { fill: 'f', mid: 'm', lite: 'w', dark: 'd' })
    b.word('Hi', 4.5, 5.2, 'w', { ring: 1, shadow: 's', rows: 20 })
    b.metal('Hi', 40.5, 5.5, 60, [['a', 16]], 'r')
    b.tiles(0.5, 0.5, 9, 9, 4, 't')
    expect(loose()).toEqual([])
    // A box asked for at a half moves whole: its frame does not come apart.
    b.flat(50.5, 1.5, 3, 1, 'y')
    expect(seen(50, 1, 5, 3)).toEqual(rows('.kkk. kyyyk .kkk.'))
  })

  it('refuses a card pixel that is not a whole number of the canvas’s', () => {
    for (const u of [0, -1, 1.5, Number.NaN])
      expect(() => brush(canvas(1).c, u, LOOK), String(u)).toThrow(/whole number/)
  })

  it('turns smoothing off, so a small picture scaled up stays square', () => {
    const { c } = canvas(1)
    brush(c, 1, LOOK)
    expect(c.imageSmoothingEnabled).toBe(false)
  })

  it('names no colour and no face of its own', () => {
    const code = fs.readFileSync(FILE, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
    expect(code).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i)
    expect(code).not.toMatch(/Toy|Small"|Tall"/)
  })
})

describe('loadFaces', () => {
  /** @param {(font: string) => Promise<unknown[]>} load */
  const with_ = async (load) => {
    const g = /** @type {any} */ (globalThis)
    g.document = { fonts: { load } }
    try {
      return await loadFaces(LOOK)
    } finally {
      delete g.document
    }
  }

  it('asks for both weights of the small face and the tall one', async () => {
    /** @type {string[]} */
    const asked = []
    const all = await with_(async (font) => {
      asked.push(font)
      return [{}]
    })
    expect(all).toBe(true)
    expect(asked).toEqual(['400 10px "Toy Small"', '800 10px "Toy Small"', '400 20px "Toy Tall"'])
  })

  it('says when one is missing or fails, and never throws', async () => {
    expect(await with_(async (font) => (font.includes('Tall') ? [] : [{}]))).toBe(false)
    expect(await with_(async () => Promise.reject(new Error('offline')))).toBe(false)
  })
})
