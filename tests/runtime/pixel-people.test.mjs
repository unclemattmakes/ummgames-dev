/**
 * runtime/ui/: the little people, where they stand, lines on a grid, round controls and drawings brought
 * down to pixels (docs/pixel-ui.md). What they look like on a page is tests/pixel/pixel-font.slow.test.mjs.
 */
import { describe, expect, it } from 'vitest'

/** @param {string} rel @returns {Promise<any>} */
const load = (rel) =>
  import(/* @vite-ignore */ new URL(`../../runtime/${rel}`, import.meta.url).href)

const people = await load('ui/pixel-people.ts')
const { bubble, confetti, crew, crewSize, podium } = await load('ui/pixel-crew.ts')
const { cellPath, cellsOf, CELLS, markAt, markPath } = await load('ui/pixel-line.ts')
const { discRows, hangRounds, ringRows } = await load('ui/pixel-round.ts')
const { commonest } = await load('ui/pixelate.ts')
const { gridFaults } = await load('ui/pixel-grid.ts')

const LOOK = { skin: '#f0d0b0', hair: '#583820', coat: '#305888' }
const MOODS = ['happy', 'plain', 'sad']
const HATS = ['none', 'cap', 'helmet', 'goggles']

describe('the little people', () => {
  it('are whole pictures in every mood, hat and frame, in colours they have', () => {
    const palette = people.peoplePalette(LOOK)
    const seen = new Set()
    for (const hat of HATS)
      for (const mood of MOODS)
        for (const held of [undefined, people.SPANNER])
          for (const up of [false, true]) {
            const rows = people.personRows({ hat, mood, held }, up)
            expect(gridFaults(rows, palette), `${hat} ${mood}`).toEqual([])
            expect([rows.length, rows[0].length]).toEqual([people.PERSON, people.PERSON])
            seen.add(rows.join())
          }
    // Each is its own drawing, but that a cheer with its arms down is a plain face.
    expect(seen.size).toBe(HATS.length * 2 * (MOODS.length * 2 - 1))
  })

  it('have an arms-up frame only for a cheer', () => {
    const svg = (/** @type {string} */ mood) => people.personSvg({ look: LOOK, mood, cls: 'me' })
    expect(svg('happy')).toContain('class="px-up"')
    for (const mood of ['plain', 'sad']) expect(svg(mood)).not.toContain('px-up')
    expect(svg('sad')).toContain('class="px-person px-sad me"')
    expect(svg('sad')).toContain('aria-hidden="true"')
  })

  it('wear a game’s own hat, its last row on the brow, whatever its height', () => {
    const row = `${'.'.repeat(5)}${'k'.repeat(12)}${'.'.repeat(5)}`
    for (const high of [1, 6, 8]) {
      const rows = people.personRows({ hat: Array(high).fill(row), mood: 'plain' }, false)
      expect(rows.findIndex((/** @type {string} */ r) => r.includes('k'))).toBe(8 - high)
      expect(rows[7]).toBe(row)
    }
  })

  it('are drawn in colours a 16-bit console could make, each darker where it is shaded', () => {
    const light = (/** @type {string} */ hex) =>
      [1, 3, 5].reduce((n, i) => n + Number.parseInt(hex.slice(i, i + 2), 16), 0)
    for (const hex of ['#f8f8f8', '#f0d0b0', '#784830', '#3b7dd8', '#080808']) {
      const down = people.shade(hex)
      expect(down).toMatch(/^#[0-9a-f]{6}$/)
      for (const i of [1, 3, 5]) expect(Number.parseInt(down.slice(i, i + 2), 16) % 8).toBe(0)
      expect(light(down)).toBeLessThanOrEqual(light(hex))
    }
    const all = [...people.SKINS, ...people.HAIRS, ...people.COATS]
    for (const hex of [...all, ...Object.values(people.peoplePalette(LOOK))])
      for (const i of [1, 3, 5]) expect(Number.parseInt(hex.slice(i, i + 2), 16) % 8, hex).toBe(0)
  })

  it('keep the eyes to be seen on every skin', () => {
    const light = (/** @type {string} */ hex) => {
      const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
        const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05
    }
    const ink = light(people.peoplePalette(LOOK).k)
    for (const skin of people.SKINS) expect(light(skin) / ink, skin).toBeGreaterThan(2)
  })

  it('look the same for a seed for good, and differ from each other', () => {
    // A save's seed is a person the player knows: these never change.
    expect([0, 1, 2, 7, 123456].map(people.lookOf)).toMatchInlineSnapshot(`
      [
        {
          "coat": "#786830",
          "hair": "#d8b058",
          "skin": "#905838",
        },
        {
          "coat": "#786830",
          "hair": "#889098",
          "skin": "#f0d0b0",
        },
        {
          "coat": "#305888",
          "hair": "#583820",
          "skin": "#c89060",
        },
        {
          "coat": "#884830",
          "hair": "#301820",
          "skin": "#784830",
        },
        {
          "coat": "#704078",
          "hair": "#583820",
          "skin": "#784830",
        },
      ]
    `)
    const all = new Set(
      Array.from({ length: 300 }, (_, i) => JSON.stringify(people.lookOf(i * 7919))),
    )
    expect(all.size).toBeGreaterThan(140)
  })
})

describe('a portrait', () => {
  it('is whole in every hair and hat, and each is its own', () => {
    const palette = people.peoplePalette(LOOK)
    const seen = new Set()
    for (const hair of people.HAIR_STYLES)
      for (const hat of HATS) {
        const rows = people.portraitRows({ look: LOOK, hair, hat })
        expect(gridFaults(rows, palette)).toEqual([])
        expect([rows.length, rows[0].length]).toEqual([people.PORTRAIT.h, people.PORTRAIT.w])
        seen.add(rows.join())
      }
    // A bun is under a hat, so it is short hair there.
    expect(seen.size).toBe(people.HAIR_STYLES.length * HATS.length - 3)
  })

  it('takes what is pinned on it, and shades hide the eyes', () => {
    const plain = people.portraitRows({ look: LOOK })
    const eyes = plain[12]
    expect(eyes[7] + eyes[14]).toBe('kk')
    const shaded = people.portraitRows({
      look: LOOK,
      pinned: [{ x: 0, y: 0, rows: ['y'], eyes: false }],
    })
    expect(shaded[0][0]).toBe('y')
    expect(shaded[12][7] + shaded[12][14]).toBe('ss')
  })
})

describe('on a card', () => {
  it('stand twice the size, once, or not at all, by the room over it', () => {
    expect([20, 60, 110].map((room) => crewSize(room, 2))).toEqual([0, 1, 2])
    expect(crewSize(110, 2, true), 'a step needs room too').toBe(1)
    expect(crewSize(53, 2)).toBe(0)
    expect(crewSize(54, 2)).toBe(1)
  })

  it('stand in the podium’s order, with no step for nobody', () => {
    const at = (/** @type {string} */ html) =>
      [...html.matchAll(/px-step-(\d)">(\w)/g)].map((m) => `${m[1]}${m[2]}`)
    expect(at(podium(['a', 'b', 'c', 'd']))).toEqual(['2b', '1a', '3c', '4d'])
    expect(at(podium(['a', undefined, 'c']))).toEqual(['1a', '3c'])
    // The one beside the steps stands on none.
    expect(podium(['a', 'b', 'c', 'd']).match(/<i>/g)).toHaveLength(3)
  })

  it('are hidden from a screen reader, and have confetti only for a win', () => {
    expect(crew('x')).toBe('<div class="px-crew" aria-hidden="true">x</div>')
    expect(crew('x', { cls: 'a', confetti: true })).toContain('class="px-crew a"')
    expect(crew('x', { confetti: true })).toContain('px-confetti')
    expect(confetti(5).match(/<i /g)).toHaveLength(5)
    expect(bubble('Hi', { right: true })).toBe('<span class="px-say px-say-right">Hi</span>')
  })
})

describe('lines on a grid', () => {
  const has = (/** @type {Set<number>} */ on, /** @type {number} */ x, /** @type {number} */ y) =>
    on.has(y * CELLS + x)
  const line = [
    { x: 10, y: 50 },
    { x: 90, y: 50 },
  ]

  it('cover their brush from end to end with no gap', () => {
    const on = cellsOf(line, { wide: 3 })
    for (let x = 5; x <= 45; x++)
      for (const y of [24, 25, 26]) expect(has(on, x, y), `${x},${y}`).toBe(true)
    expect(has(on, 25, 23)).toBe(false)
    expect(has(on, 25, 27)).toBe(false)
  })

  it('have gaps when dashed, come back when closed, and stay on the map', () => {
    expect(cellsOf(line, { dash: 2 }).size).toBeLessThan(cellsOf(line).size)
    const box = [
      { x: 10, y: 10 },
      { x: 90, y: 10 },
      { x: 90, y: 90 },
      { x: 10, y: 90 },
    ]
    expect(has(cellsOf(box), 5, 25)).toBe(false)
    expect(has(cellsOf(box, { closed: true }), 5, 25)).toBe(true)
    const off = [
      { x: -20, y: 0 },
      { x: 130, y: 0 },
    ]
    for (const c of cellsOf(off, { wide: 3 })) expect(c >= 0 && c < CELLS * CELLS).toBe(true)
  })

  it('are a rectangle a run', () => {
    expect(cellPath(new Set([0, 1, 2]))).toBe('M0 0h6v2h-6z')
    expect(cellPath(new Set([0, 3]), 4)).toBe('M0 0h25v25h-25zM75 0h25v25h-25z')
  })

  it('and a mark stands on the grid, its corners cut', () => {
    // An odd mark's middle is the middle of a square, an even one's a line between two.
    expect(markAt(50.3, 49.8, 5)).toBe('translate(51 49)')
    expect(markAt(50.3, 49.8, 4)).toBe('translate(50 50)')
    expect(markPath(3)).toBe('M-1 -3H1V-1H3V1H1V3H-1V1H-3V-1H-1z')
  })
})

describe('round controls', () => {
  it('are round, inked all round, lit above and shaded below', () => {
    for (const n of [29, 42, 56, 63]) {
      const rows = discRows(n)
      const mid = Math.floor(n / 2)
      expect(gridFaults(rows, { k: '', l: '', f: '', d: '' })).toEqual([])
      expect(rows[0][0]).toBe('.')
      expect(rows[0][mid] + rows[n - 1][mid] + rows[mid][0] + rows[mid][n - 1]).toBe('kkkk')
      expect(rows[2][mid] + rows[mid][mid] + rows[n - 3][mid]).toBe('lfd')
    }
  })

  it('a whole ring has no gap, a dashed one has, and ink is round the line', () => {
    const lit = (/** @type {number} */ dashes) =>
      ringRows(74, dashes).join('').split('l').length - 1
    expect(lit(12) / lit(0)).toBeGreaterThan(0.5)
    expect(lit(12) / lit(0)).toBeLessThan(0.7)
    expect(ringRows(74)[37][37]).toBe('.')
    expect(ringRows(74)[37].slice(0, 5)).toBe('kllk.')
  })

  it('are as big as a thumb needs at every pixel, in whole squares', () => {
    /** @type {Record<string, string>} */
    const set = {}
    const root = {
      style: {
        setProperty: (/** @type {string} */ k, /** @type {string} */ v) => {
          set[k] = v
        },
      },
    }
    const disc = { ink: '#101020', light: '#f8f8f8', face: '#c0c8d0', shade: '#788898' }
    for (const px of [4 / 3, 1.5, 2, 3]) {
      hangRounds(
        px,
        { fire: { size: 84, disc }, rim: { size: 128, ring: { line: '#f8f8f8', ink: '#101020' } } },
        root,
      )
      const wide = Number.parseFloat(set['--art-fire-w'] ?? '')
      expect(wide).toBeLessThanOrEqual(84)
      expect(wide).toBeGreaterThan(84 - px)
      expect(decodeURIComponent(set['--art-fire'] ?? '')).toContain(
        `viewBox="0 0 ${Math.round(wide / px)} ${Math.round(wide / px)}"`,
      )
      expect(set['--art-rim']).toMatch(/^url\(/)
    }
  })
})

describe('a drawing brought down to pixels', () => {
  /** One block of 4 by 4 samples. @param {number[][]} samples */
  const block = (samples) =>
    new Uint8ClampedArray(
      Array.from({ length: 16 }, (_, i) => samples[i % samples.length] ?? []).flat(),
    )
  it('takes the colour most of a pixel had, never a mix, at five bits a channel', () => {
    const [red, blue, none] = [
      [250, 10, 10, 255],
      [10, 10, 250, 255],
      [0, 0, 0, 0],
    ]
    expect([...commonest(block([red, red, blue]), 1, 1)]).toEqual([248, 8, 8, 255])
    expect([...commonest(block([none, none, blue]), 1, 1)]).toEqual([0, 0, 0, 0])
  })
})
