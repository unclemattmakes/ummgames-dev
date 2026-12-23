/**
 * runtime/ui/: the pixel's steps, the pictures drawn as letters, and what the style sheet promises
 * (docs/pixel-ui.md). What it looks like is tests/pixel/pixel-font.slow.test.mjs, in a browser.
 */
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'

/** @param {string} rel @returns {Promise<any>} */
const load = (rel) =>
  import(/* @vite-ignore */ new URL(`../../runtime/${rel}`, import.meta.url).href)

const { PANEL_PIXEL, panelZoom, pixelSize, setPixels } = await load('ui/pixel.ts')
const { grid, gridFaults, gridPaths, gridSvg, gridUrl, hangGrids } = await load('ui/pixel-grid.ts')
const read = (/** @type {string} */ f) =>
  fs.readFileSync(new URL(`../../runtime/ui/${f}`, import.meta.url), 'utf8')
const css = read('pixel-ui.css')

describe('pixelSize', () => {
  it('is these sizes on these screens', () => {
    for (const [w, h, dpr, px] of [
      [1280, 720, 1, 2],
      [1366, 768, 1, 2],
      [1920, 1080, 1, 3],
      [2560, 1440, 1, 4],
      [3840, 2160, 1, 6],
      [7680, 4320, 1, 6],
      [907, 510, 1, 2],
      [390, 844, 3, 4 / 3],
      [844, 390, 3, 4 / 3],
      [360, 740, 2, 1.5],
      [768, 1024, 2, 2],
    ])
      expect(pixelSize(w, h, dpr), `${w}x${h} at ${dpr}`).toBeCloseTo(px, 10)
  })

  it('is a whole number of screen pixels, readable, and never far from what fits', () => {
    for (const dpr of [1, 1.1, 1.25, 1.5, 1.75, 2, 2.625, 3, 4])
      for (let w = 280; w <= 4000; w += 61)
        for (let h = 200; h <= 2400; h += 73) {
          const px = pixelSize(w, h, dpr)
          const at = `${w}x${h} at ${dpr}: ${px}`
          expect(Math.abs(px * dpr - Math.round(px * dpr)), at).toBeLessThan(1e-9)
          expect(px, at).toBeGreaterThanOrEqual(1.3)
          expect(px, at).toBeLessThanOrEqual(6 + 0.5 / dpr)
        }
  })

  it('is the smallest for a window with no size yet', () => {
    expect(pixelSize(0, 0, 2)).toBe(1.5)
    expect(pixelSize(Number.NaN, 900, 1)).toBe(2)
  })

  it('never shrinks as a window grows', () => {
    for (const dpr of [1, 1.25, 2, 3]) {
      let was = 0
      for (let w = 640; w <= 4000; w += 10) {
        const px = pixelSize(w, (w * 9) / 16, dpr)
        expect(px).toBeGreaterThanOrEqual(was)
        was = px
      }
    }
  })
})

describe('panelZoom', () => {
  it('scales a panel up, never down, and the two multiply back to the pixel', () => {
    expect(PANEL_PIXEL).toBe(2)
    expect(panelZoom(3)).toEqual({ zoom: 1.5, inner: 2 })
    expect(panelZoom(1.5)).toEqual({ zoom: 1, inner: 1.5 })
    for (const px of [1.3, 1.6, 2, 2.4, 3, 6]) {
      const { zoom, inner } = panelZoom(px)
      expect(zoom * inner).toBeCloseTo(px, 10)
    }
  })
})

describe('setPixels', () => {
  /** A page just big enough: the window's size, its resize listeners and the root's style. */
  function page() {
    const set = /** @type {Record<string, string>} */ ({})
    const on = new Set()
    const g = /** @type {any} */ (globalThis)
    const names = ['innerWidth', 'innerHeight', 'devicePixelRatio', 'document']
    Object.assign(g, { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1 })
    g.document = {
      documentElement: {
        style: {
          setProperty: (/** @type {string} */ k, /** @type {string} */ v) => {
            set[k] = v
          },
        },
      },
    }
    g.addEventListener = (/** @type {string} */ _, /** @type {() => void} */ f) => on.add(f)
    g.removeEventListener = (/** @type {string} */ _, /** @type {() => void} */ f) => on.delete(f)
    return {
      set,
      on,
      resize(/** @type {number} */ w, /** @type {number} */ h) {
        Object.assign(g, { innerWidth: w, innerHeight: h })
        for (const f of on) /** @type {() => void} */ (f)()
      },
      done() {
        for (const n of [...names, 'addEventListener', 'removeEventListener']) delete g[n]
      },
    }
  }

  it('sets the variables now and on a resize, tells the game after, and stops', () => {
    const p = page()
    try {
      /** @type {unknown[]} */
      const told = []
      const stop = setPixels((/** @type {number[]} */ ...a) => told.push([...a, p.set['--px']]))
      expect(p.set).toEqual({ '--px': '2px', '--pz': '1', '--pi': '2px' })
      p.resize(1920, 1080)
      expect(p.set).toEqual({ '--px': '3px', '--pz': '1.5', '--pi': '2px' })
      expect(told).toEqual([
        [2, 640, 360, '2px'],
        [3, 640, 360, '3px'],
      ])
      stop()
      expect(p.on.size).toBe(0)
    } finally {
      p.done()
    }
  })
})

describe('pictures drawn as letters', () => {
  const PALETTE = { k: '#181828', K: '#f8f8f8', y: '#f8d028' }
  const GEM = grid(`
    .kk.
    kyyk
    .kK.`)

  /** Paint the paths' `M x y h n v1 h-n z` rectangles back into rows. */
  function painted(/** @type {string} */ markup, /** @type {number} */ w, /** @type {number} */ h) {
    const rows = Array.from({ length: h }, () => Array(w).fill('.'))
    const letter = Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [v, k]))
    for (const [, fill, d] of markup.matchAll(/<path fill="([^"]+)" d="([^"]+)"\/>/g))
      for (const [, x, y, n, back] of /** @type {string} */ (d).matchAll(
        /M(\d+) (\d+)h(\d+)v1h-(\d+)z/g,
      )) {
        expect(back).toBe(n)
        for (let i = 0; i < Number(n); i++) {
          const row = /** @type {string[]} */ (rows[Number(y)])
          expect(row[Number(x) + i], 'a pixel painted twice').toBe('.')
          row[Number(x) + i] = /** @type {string} */ (letter[/** @type {string} */ (fill)])
        }
      }
    return rows.map((r) => r.join(''))
  }

  it('reads an indented block as rows', () => {
    expect(GEM).toEqual(['.kk.', 'kyyk', '.kK.'])
  })

  it('paints every letter where it stands, capitals apart from small letters', () => {
    expect(painted(gridPaths(GEM, PALETTE), 4, 3)).toEqual(GEM)
    const wide = grid('kkKKyykk..kyky kkkkkkkkkkkkkk ..............')
    expect(painted(gridPaths(wide, PALETTE), 14, 3)).toEqual(wide)
  })

  it('draws one path a colour, and one rectangle a run', () => {
    expect(gridPaths(grid('kkkk kyyk'), PALETTE)).toBe(
      '<path fill="#181828" d="M0 0h4v1h-4zM0 1h1v1h-1zM3 1h1v1h-1z"/><path fill="#f8d028" d="M1 1h2v1h-2z"/>',
    )
  })

  it('carries its size to the page, and is hidden from a screen reader', () => {
    const svg = gridSvg(GEM, PALETTE)
    expect(svg).toContain('class="px-art"')
    expect(svg).toContain('viewBox="0 0 4 3"')
    expect(svg).toContain('style="--w:4;--h:3"')
    expect(svg).toContain('aria-hidden="true"')
    expect(gridSvg(GEM, PALETTE, 'ic')).toContain('class="ic"')
  })

  it('is a background that holds the same picture', () => {
    const url = gridUrl(GEM, PALETTE)
    const svg = decodeURIComponent(
      /** @type {RegExpExecArray} */ (/^url\("data:image\/svg\+xml,([^"]+)"\)$/.exec(url))[1] ?? '',
    )
    expect(svg).toContain('width="4" height="3"')
    expect(painted(svg, 4, 3)).toEqual(GEM)
  })

  it('hands each picture to the sheets by name', () => {
    /** @type {Record<string, string>} */
    const set = {}
    const style = {
      setProperty: (/** @type {string} */ k, /** @type {string} */ v) => {
        set[k] = v
      },
    }
    hangGrids({ style }, { gem: GEM, bar: grid('kk') }, PALETTE)
    expect(Object.keys(set)).toEqual(['--art-gem', '--art-bar'])
    expect(set['--art-gem']).toBe(gridUrl(GEM, PALETTE))
  })

  it('says what is wrong with a picture, and nothing of a good one', () => {
    expect(gridFaults(GEM, PALETTE)).toEqual([])
    expect(gridFaults(grid('kk kyk'), PALETTE)).toEqual(['row 1 is 3 wide, not 2'])
    expect(gridFaults(grid('kz k1'), PALETTE)).toEqual([
      '"z" is not in the palette',
      '"1" is not in the palette',
    ])
    expect(gridFaults([], PALETTE)).toEqual(['no rows'])
    // A name every object has is not a colour.
    expect(gridPaths(['k'], {})).toBe('')
  })
})

describe.each([
  ['pixel-ui.css', ['2px']],
  ['pixel-people.css', []],
])('%s', (file, lengths) => {
  const rules = read(file).replace(/\/\*[\s\S]*?\*\//g, '')

  it('uses only colours a 16-bit console could make', () => {
    const hexes = [...rules.matchAll(/#([0-9a-f]{3,8})\b/gi)].map((m) => m[1] ?? '')
    expect(hexes.length).toBeGreaterThan(5)
    for (const hex of hexes) {
      expect(hex).toHaveLength(6)
      for (const i of [0, 2, 4]) expect(Number.parseInt(hex.slice(i, i + 2), 16) % 8, hex).toBe(0)
    }
  })

  it('names no size but the UI pixel, and rounds, blurs and slants nothing', () => {
    // A length in screen pixels is only ever the starting value of --px.
    const bare = rules.replace(/url\("[^"]*"\)/g, '').match(/\b[\d.]+px\b/g) ?? []
    expect([...new Set(bare)]).toEqual(lengths)
    expect(rules).not.toMatch(/border-radius:\s*[^0;\s]|blur\(|italic|oblique/)
  })

  it('styles only its own classes, so a game loads it with nothing changed', () => {
    // A keyframe's steps are not selectors.
    const flat = rules.replace(/@keyframes [\w-]+ \{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '')
    const selectors = [...flat.matchAll(/([^{};]+)\{/g)]
      .map((m) => (m[1] ?? '').trim())
      .filter((s) => s && !s.startsWith('@'))
      // A comma inside brackets joins what one selector says; one outside starts the next.
      .flatMap((s) => s.split(/,(?![^(]*\))/))
      .map((s) => s.trim())
    expect(selectors.length).toBeGreaterThan(15)
    for (const s of selectors)
      expect(s).toMatch(
        /^(\.px-|:where\(:root(, \.px-zoom)?\)$|\[data-crew="[12]"\]( > \.px-crew)?$)/,
      )
  })

  it('stops every movement that never ends, for the system’s setting and for px-calm', () => {
    const [still = ''] = rules.match(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*$/) ?? []
    const moving = [...rules.matchAll(/([^{};]+)\{[^{}]*animation:[^;]*infinite/g)].map((m) =>
      (m[1] ?? '').trim(),
    )
    expect(moving.length).toBeGreaterThan(2)
    for (const s of moving) {
      // Someone's mood is on the same element as `px-person`, so the later rule there stops it.
      const by = /^\.px-(happy|plain|sad)$/.test(s) ? '.px-person' : s
      expect(still, s).toContain(by)
      expect(rules, s).toContain(`.px-calm ${by.replace('.px-happy ', '')}`)
    }
  })
})

describe('the keys', () => {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '')

  it('keeps every word on a key at 4.5 to 1, on each band it can stand on', () => {
    /** The declarations of a rule, by its selector. @param {string} selector */
    const rule = (selector) => {
      const body = rules.split(`\n${selector} {`)[1]?.split('}')[0] ?? ''
      return Object.fromEntries(
        [...body.matchAll(/([\w-]+):\s*([^;]+);/g)].map((m) => [m[1] ?? '', m[2] ?? '']),
      )
    }
    const light = (/** @type {string} */ hex) => {
      const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
        const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05
    }
    const contrast = (/** @type {string} */ a, /** @type {string} */ b) =>
      Math.max(light(a), light(b)) / Math.min(light(a), light(b))
    const key = rule('.px-key')
    const [white, char] = ['#f8f8f8', '#181828']
    for (const [
      name,
      set,
      word,
    ] of /** @type {[string, Record<string, string>, string | undefined][]} */ ([
      ['blue', key, white],
      ['go', { ...key, ...rule('.px-key-go') }, char],
      ['stop', { ...key, ...rule('.px-key-stop') }, white],
    ]))
      for (const band of ['--mid', '--lo', '--empty'])
        expect(contrast(word ?? '', set[band] ?? ''), `${name} ${band}`).toBeGreaterThan(4.5)
    for (const plate of ['.px-key:disabled:not(.px-key-wait)', '.px-key-poor']) {
      const { color = '', background = '' } = rule(plate)
      expect(contrast(color, background), plate).toBeGreaterThan(4.5)
    }
  })
})
