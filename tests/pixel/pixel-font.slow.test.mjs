/**
 * The pixel UI in a real browser: `umm-dev pixel-font` builds the faces (Python with fonttools and
 * brotli), and runtime/ui/ draws with them on the screens a game meets. The promise held here is the
 * one that matters: at every size and pixel ratio, each UI pixel is one flat square of the screen's,
 * so no letter, band, rim or picture is blurred or uneven.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchChromium } from '../../src/media/util.mjs'
import { decodePng } from '../../src/perf/pixels.mjs'

const BIN = fileURLToPath(new URL('../../bin/umm-dev.mjs', import.meta.url))
const ORIGIN = 'http://pixel.test'
const runtime = (/** @type {string} */ f) =>
  fs.readFileSync(new URL(`../../runtime/ui/${f}`, import.meta.url), 'utf8')
const js = (/** @type {string} */ f) =>
  ts.transpileModule(runtime(f), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText

const PAGE = `<!doctype html><html class="px-calm"><link rel="stylesheet" href="/pixel-ui.css"><link rel="stylesheet" href="/pixel-people.css"><style>
@font-face { font-family: 'Toy Small'; font-weight: 100 500; src: url(/toy-small-400.woff2) }
@font-face { font-family: 'Toy Small'; font-weight: 600 900; src: url(/toy-small-800.woff2) }
@font-face { font-family: 'Toy Tall'; font-weight: 100 900; src: url(/toy-tall.woff2) }
:root { --f1: 'Toy Small'; --f2: 'Toy Tall'; background: #506070 }
body { margin: 0 }
#hud > * { position: absolute; box-sizing: border-box; left: calc(var(--px) * var(--x)); top: calc(var(--px) * var(--y)); width: calc(var(--px) * var(--wide)); height: calc(var(--px) * var(--high)); padding: calc(var(--px) * 4) calc(var(--px) * 6) }
</style><body><div id="hud" class="px-type">
<div class="px-gauge px-gauge-riveted" style="--x:6;--y:6;--wide:90;--high:22">Order 3 of 13</div>
<div class="px-gauge" style="--x:104;--y:6;--wide:60;--high:60"><b>Drum 1,234</b></div>
<button class="px-key px-type" style="--x:6;--y:36;--wide:40;--high:18">Shake</button>
<button class="px-key px-key-go px-type" style="--x:52;--y:36;--wide:44;--high:20">More</button>
<button class="px-key px-key-stop px-type" style="--x:6;--y:62;--wide:40;--high:24">Shut</button>
<button class="px-key px-type" disabled style="--x:52;--y:62;--wide:44;--high:18">Shut</button>
<div class="px-paper" style="--x:6;--y:94;--wide:70;--high:20">Cream paper</div>
<div class="px-paper px-paper-raised" style="--x:86;--y:94;--wide:76;--high:24">A whole sheet</div>
<div class="px-metal px-inked" style="--x:6;--y:124;--wide:150;--high:26">JACKPOT 42</div>
<div class="px-metal px-metal-steel px-metal-big px-inked" style="--x:6;--y:150;--wide:150;--high:42">0:42</div>
<div class="px-outlined" style="--x:120;--y:122;--wide:60;--high:20">Words</div>
<button class="px-key px-key-poor px-type" style="--x:6;--y:198;--wide:40;--high:18">Poor</button>
<button class="px-key px-key-wait px-type" style="--done:.6;--x:52;--y:198;--wide:41;--high:18">Wait</button>
<button class="px-key px-key-go px-key-wait px-type" disabled style="--done:.33;--x:99;--y:198;--wide:44;--high:18">Wait</button>
<div id="gem" class="art" style="--x:120;--y:72;--wide:20;--high:18"></div>
<button class="px-key px-key-picked px-type" style="--x:8;--y:228;--wide:40;--high:18">Pick</button>
<div class="px-tile" style="--x:58;--y:228;--wide:56;--high:20">Monday</div>
<div class="px-tile px-tile-on" style="--x:120;--y:228;--wide:56;--high:20">Today</div>
<div class="px-bar" style="--done:.43;--x:6;--y:256;--wide:61;--high:6"></div>
<div class="px-cap" style="--x:74;--y:254;--wide:30;--high:20">Go</div>
<div class="px-mark" style="right:auto;--x:112;--y:256;--wide:9;--high:10;padding:0">!</div>
<div class="px-say" style="--x:136;--y:256;--wide:46;--high:20">Hello</div>
<div id="one" class="art" style="--x:6;--y:272;--wide:22;--high:22;padding:0"></div>
<div id="two" class="art" style="--n:2;--x:40;--y:280;--wide:44;--high:44;padding:0"></div>
<div id="card" class="px-paper" style="--x:100;--y:316;--wide:80;--high:14"></div>
</div><script type="module">
import { setPixels } from '/pixel.js'
import { grid, gridSvg } from '/pixel-grid.js'
import { lookOf, personSvg, SPANNER } from '/pixel-people.js'
import { crew, fitCrew, hopLetters, podium } from '/pixel-crew.js'
import * as pixelBrush from '/pixel-brush.js'
setPixels()
Object.assign(window, { pixelBrush, crew, fitCrew, hopLetters, lookOf, personSvg, podium })
document.querySelector('#one').innerHTML = personSvg({ look: lookOf(1), mood: 'plain', hat: 'goggles', held: SPANNER })
document.querySelector('#two').innerHTML = personSvg({ look: lookOf(2), mood: 'sad', hat: 'helmet' })
document.querySelector('#card').innerHTML = crew(podium([3, 4, 5].map((n) => personSvg({ look: lookOf(n), hat: 'cap' }))))
document.querySelector('#card').dataset.crew = 1
document.querySelector('#gem').innerHTML = gridSvg(grid('.kkkk. kyyyyk kywyyk .kyyk. ..kk..'), { k: '#181828', y: '#f8d028', w: '#f8f8f8' })
await Promise.all(['400 20px "Toy Small"', '800 20px "Toy Small"', '40px "Toy Tall"'].map((f) => document.fonts.load(f)))
window.ready = true
</script></body>`

/** A browser dithers a gradient by a level or two, inside a flat band too. */
const SLACK = 4
/** The part of the page that is drawn on, in UI pixels. */
const [WIDE, HIGH] = [190, 336]

const game = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-pixel-ui-'))
const fonts = path.join(game, 'src/ui/fonts')
/** @param {string[]} args */
const build = (...args) =>
  spawnSync(process.execPath, [BIN, 'pixel-font', ...args], { cwd: game, encoding: 'utf8' })
/** @type {import('playwright').Browser} */
let browser

beforeAll(async () => {
  fs.writeFileSync(path.join(game, 'package.json'), '{"name":"my-game"}')
  fs.writeFileSync(
    path.join(game, 'umm-dev.config.mjs'),
    "export default { pixelFont: { family: 'Toy' } }\n",
  )
  const res = build()
  expect(res.stderr).toBe('')
  expect(res.status).toBe(0)
  browser = await launchChromium(await import('playwright'), { headless: true }, () => {})
  // A Python start and a browser start: past the default 10 s on a busy machine.
}, 60_000)
afterAll(async () => {
  await browser?.close()
  fs.rmSync(game, { recursive: true, force: true })
})

/** @param {import('playwright').BrowserContext} context */
async function open(context) {
  const page = await context.newPage()
  await page.route(`${ORIGIN}/**`, (route) => {
    const name = new URL(route.request().url()).pathname.slice(1)
    if (!name) return route.fulfill({ contentType: 'text/html', body: PAGE })
    if (name.endsWith('.css'))
      return route.fulfill({ contentType: 'text/css', body: runtime(name) })
    if (name.endsWith('.js'))
      return route.fulfill({
        contentType: 'text/javascript',
        // A browser needs the file's whole name, which a game's bundler finds for itself.
        body: js(name.replace('.js', '.ts')).replace(/from '\.\/([\w-]+)'/g, "from '/$1.js'"),
      })
    if (name.endsWith('.woff2'))
      return route.fulfill({ contentType: 'font/woff2', path: path.join(fonts, name) })
    return route.fulfill({ status: 404, body: '' })
  })
  await page.goto(ORIGIN)
  await page.waitForFunction('window.ready')
  return page
}

/**
 * The page on a screen of `dpr` pixels to one, `n` of them to a UI pixel. The scale is the browser's
 * own, as a real screen's is: Playwright's `deviceScaleFactor` snaps boxes to CSS pixels first, and
 * so blurs what a screen at 1.25 does not. Two pictures: the finishes alone, and with their words.
 * @param {number} dpr @param {number} n
 */
async function shots(dpr, n) {
  const px = n / dpr
  const size = [WIDE * px + 40, HIGH * px + 200].map(Math.ceil)
  const own = await launchChromium(
    await import('playwright'),
    {
      headless: true,
      args: [
        '--disable-lcd-text',
        `--force-device-scale-factor=${dpr}`,
        `--window-size=${size.join(',')}`,
      ],
    },
    () => {},
  )
  try {
    const page = await open(await own.newContext({ viewport: null }))
    const seen = await page.evaluate((v) => {
      document.documentElement.style.setProperty('--px', `${v}px`)
      return [devicePixelRatio, innerWidth / v, innerHeight / v]
    }, px)
    expect(seen[0]).toBe(dpr)
    expect(seen[1]).toBeGreaterThanOrEqual(WIDE)
    expect(seen[2]).toBeGreaterThanOrEqual(HIGH)
    // Straight from the browser: Playwright's own screenshot sets a scale first.
    const cdp = await page.context().newCDPSession(page)
    const shoot = async (/** @type {string} */ name) => {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
      const png = Buffer.from(data, 'base64')
      if (process.env.PIXEL_UI_SHOTS)
        fs.writeFileSync(
          path.join(process.env.PIXEL_UI_SHOTS, `pixel-ui-${dpr}-${n}-${name}.png`),
          png,
        )
      return decodePng(png)
    }
    const words = await shoot('words')
    await page.evaluate(() => {
      for (const e of document.querySelectorAll('#hud > :not(.art, #card)')) e.textContent = ''
    })
    return { words, bare: await shoot('bare') }
  } finally {
    await own.close()
  }
}

/**
 * The UI pixels that are not one flat square of the screen's. `down` looks only down each column:
 * Windows softens the left and right edge of every letter by part of a screen pixel, whatever the page
 * says, so a letter is held to its rows.
 * @param {import('../../src/perf/pixels.mjs').Rgba} shot @param {number} n @param {boolean} down
 */
function unevenIn({ width, data }, n, down) {
  const uneven = []
  for (let y = 0; y < HIGH; y++)
    for (let x = 0; x < WIDE; x++) {
      let off = 0
      for (let i = 0; i < n * n * 4; i++) {
        if (i % 4 === 3) continue
        const [col, row, c] = [(i >> 2) % n, Math.floor((i >> 2) / n), i % 4]
        const at = (y * n * width + x * n) * 4 + c
        const here = data[at + (row * width + col) * 4] ?? 0
        off = Math.max(off, Math.abs(here - (data[down ? at + col * 4 : at] ?? 0)))
      }
      if (off > SLACK) uneven.push(`${x},${y}: ${off}`)
    }
  return uneven
}

describe('the pixel UI on a screen', () => {
  for (const [dpr, n] of /** @type {const} */ ([
    [1, 2],
    [1, 3],
    [1.25, 3],
    [1.5, 3],
    [3, 4],
  ]))
    it.concurrent(`is whole at ${dpr} screen pixels to one, ${n} to a UI pixel`, async ({
      expect,
    }) => {
      const { words, bare } = await shots(dpr, n)
      expect(unevenIn(bare, n, false)).toEqual([])
      expect(unevenIn(words, n, true)).toEqual([])
      const colours = new Set()
      for (let i = 0; i < words.data.length; i += 4)
        colours.add(words.data.subarray(i, i + 3).join(' '))
      expect(colours.size, 'something is drawn').toBeGreaterThan(20)
    })

  it('a key goes down a pixel, and a zoomed panel has its own pixel and sizes', async () => {
    const page = await open(await browser.newContext({ viewport: { width: 1920, height: 1080 } }))
    const key = page.locator('.px-key').first()
    const up = await key.boundingBox()
    await key.hover()
    await page.mouse.down()
    const down = await key.boundingBox()
    await page.mouse.up()
    expect((down?.y ?? 0) - (up?.y ?? 0)).toBe(3)
    const sizes = await page.evaluate(() => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div class="px-zoom px-type"><i id="in" style="display:block;width:calc(var(--px) * 10);height:1px"></i></div>',
      )
      const inner = /** @type {HTMLElement} */ (document.querySelector('#in'))
      const s = getComputedStyle(/** @type {HTMLElement} */ (inner.parentElement))
      return [s.getPropertyValue('--px').trim(), s.fontSize, inner.getBoundingClientRect().width]
    })
    // The page's pixel is 3; inside, it is 2, drawn half as big again.
    expect(sizes).toEqual(['2px', '20px', 30])
    await page.close()
  })

  it('a key that is not ready keeps its own frame under the pointer', async () => {
    const page = await open(await browser.newContext({ viewport: { width: 1920, height: 1080 } }))
    for (const [name, gives] of /** @type {const} */ ([
      ['.px-key-poor', 3],
      ['.px-key-wait', 0],
    ])) {
      const key = page.locator(name).first()
      const look = () =>
        key.evaluate((e) => {
          const { boxShadow, background } = getComputedStyle(e)
          return { boxShadow, background }
        })
      const [rest, up] = [await look(), await key.boundingBox()]
      await key.hover()
      expect(await look(), `${name} hovered`).toEqual(rest)
      expect(await key.boundingBox()).toEqual(up)
      await page.mouse.down()
      expect(await look(), `${name} pressed`).toEqual(rest)
      expect(((await key.boundingBox())?.y ?? 0) - (up?.y ?? 0), name).toBe(gives)
      await page.mouse.up()
    }
    await page.close()
  })

  it('a crew takes the room there is, and stands still for a player who asked for that', async () => {
    const page = await open(await browser.newContext({ viewport: { width: 1280, height: 720 } }))
    const sizes = await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      document.body.innerHTML = '<div id="on" class="px-paper"></div>'
      const card = /** @type {HTMLElement} */ (document.querySelector('#on'))
      card.innerHTML = `${w.crew(w.personSvg({ look: w.lookOf(1) }).repeat(4))}<b class="px-hop">Job done!</b>`
      w.hopLetters(card)
      const at = (/** @type {number} */ top, /** @type {number} */ wide) => {
        card.style.cssText = `position:absolute;height:60px;left:20px;top:${top}px;width:${wide}px`
        const n = w.fitCrew(card)
        const who = card.querySelector('.px-person')?.getBoundingClientRect()
        return [n, card.dataset.crew, who?.width, Math.round(top - (who?.bottom ?? 0))]
      }
      return {
        // Room for two to one, for one, for none, and a card too narrow for four at two to one.
        at: [at(200, 500), at(80, 500), at(20, 500), at(200, 250)],
        title: card.querySelector('.px-hop')?.getAttribute('aria-label'),
      }
    })
    expect(sizes.at).toEqual([
      [2, '2', 88, 2],
      [1, '1', 44, 2],
      [0, '0', 0, 20],
      [1, '1', 44, 2],
    ])
    expect(sizes.title).toBe('Job done!')
    const moving = () =>
      page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)
    expect(await moving(), 'px-calm').toBe(0)
    await page.evaluate(() => document.documentElement.classList.remove('px-calm'))
    expect(await moving()).toBeGreaterThan(8)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expect(await moving(), 'the system’s setting').toBe(0)
    await page.close()
  })

  it('the gunmetal is four pixels by 48, five dithered steps from light to dark', async () => {
    const url = /url\("(data:image\/png;base64,[^"]+)"\)/.exec(runtime('pixel-ui.css'))?.[1] ?? ''
    const page = await open(await browser.newContext())
    const got = await page.evaluate(async (src) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'))
      g.drawImage(img, 0, 0)
      return { w: c.width, h: c.height, data: [...g.getImageData(0, 0, c.width, c.height).data] }
    }, url)
    await page.close()
    expect([got.w, got.h]).toEqual([4, 48])
    const STEPS = ['80 96 112', '72 80 96', '64 72 80', '48 64 72', '40 48 56']
    // The rule that drew it: an ordered dither between the step above and the step below.
    const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
    for (let y = 0; y < 48; y++)
      for (let x = 0; x < 4; x++) {
        const t = (y / 47) * 4
        const over = (t % 1) * 16 > (BAYER[(y % 4) * 4 + x] ?? 0) + 0.5 ? 1 : 0
        const at = (y * 4 + x) * 4
        expect(got.data.slice(at, at + 3).join(' '), `${x},${y}`).toBe(
          STEPS[Math.min(4, Math.floor(t) + over)],
        )
      }
  })
})

describe('the brush', () => {
  /** A game's own window, as its sheet would draw it: `win` is this on a canvas. */
  const WINDOW = `background: #f8f0e0; box-shadow: 0 0 0 var(--px) #203888,
    0 0 0 calc(var(--px) * 3) #4880e0,
    calc(var(--px) * -1) calc(var(--px) * -1) 0 calc(var(--px) * 3) #a0d0f8,
    var(--px) var(--px) 0 calc(var(--px) * 3) #203888,
    0 calc(var(--px) * -2) 0 calc(var(--px) * 3) var(--ui-ink),
    0 calc(var(--px) * 3) 0 calc(var(--px) * 3) var(--ui-ink),
    calc(var(--px) * -2) 0 0 calc(var(--px) * 3) var(--ui-ink),
    calc(var(--px) * 2) 0 0 calc(var(--px) * 3) var(--ui-ink)`
  /** Its width and height in UI pixels: the page's half, and the canvas's under it. */
  const [W, H] = [200, 118]

  it('draws on a canvas what the page draws, pixel for pixel', async () => {
    const n = 3
    const own = await launchChromium(
      await import('playwright'),
      { headless: true, args: ['--disable-lcd-text'] },
      () => {},
    )
    try {
      const page = await open(
        await own.newContext({ viewport: { width: W * n, height: H * 2 * n } }),
      )
      const faces = await page.evaluate(
        async ({ n, W, H, WINDOW }) => {
          document.documentElement.style.setProperty('--px', `${n}px`)
          const at = (/** @type {number[]} */ ...[x = 0, y = 0, w = 0, h = 0]) =>
            `padding:0;white-space:nowrap;--x:${x};--y:${y};--wide:${w};--high:${h}`
          const hud = /** @type {HTMLElement} */ (document.querySelector('#hud'))
          hud.innerHTML = `
            <div class="px-paper" style="${at(6, 6, 80, 16)}"></div>
            <div style="${at(100, 8, 90, 24)};${WINDOW}"></div>
            <div style="${at(12, 9, 70, 10)};color:var(--ui-char)">Order 3 of 13, gj</div>
            <div class="px-outlined" style="${at(8, 30, 80, 10)}"><b>Bold words, +250</b></div>
            <div class="px-tall px-outlined" style="${at(8, 48, 104, 16)}">Tall words 42</div>
            <div class="px-metal px-inked" style="${at(118, 48, 76, 16)}">Jackpot 7</div>
            <div class="px-metal px-metal-steel px-metal-big px-inked" style="${at(8, 74, 180, 32)}">12:34 Win!</div>
            <canvas width="${W * n}" height="${H * n}" style="padding:0;left:0;top:${H * n}px;width:${W * n}px;height:${H * n}px"></canvas>`
          const { brush, capital, loadFaces } = /** @type {any} */ (window).pixelBrush
          const page = getComputedStyle(document.documentElement)
          const v = (/** @type {string} */ name) => page.getPropertyValue(name).trim()
          const look = { small: 'Toy Small', tall: 'Toy Tall', ink: v('--ui-ink') }
          const faces = [await loadFaces(look), await loadFaces({ ...look, tall: 'Toy Tal' })]
          const canvas = /** @type {HTMLCanvasElement} */ (hud.querySelector('canvas'))
          const b = brush(canvas.getContext('2d'), n, look)
          b.box(0, 0, W, H, '#506070')
          b.paper(6, 6, 80, 16, {
            fill: v('--ui-paper'),
            lit: v('--ui-white'),
            lip: v('--ui-paper-lip'),
            line: v('--ui-char'),
          })
          b.win(100, 8, 90, 24, {
            fill: '#f8f0e0',
            mid: '#4880e0',
            lite: '#a0d0f8',
            dark: '#203888',
          })
          // A line of the small face is 10 rows with its capitals on the second; the tall one's is 16, on the third.
          b.word('Order 3 of 13, gj', 12, 10, v('--ui-char'), { bold: false })
          b.word('Bold words, +250', 8, 31, v('--ui-white'), { ring: 1 })
          b.word('Tall words 42', 8, 50, v('--ui-white'), { rows: 20, ring: 1 })
          const gold = ['#f8f8f0', '#f8e838', '#f8b000', '#d06000'].map((c) => [c, 4])
          b.metal('Jackpot 7', 118, 50, 20, gold)
          const steel = [
            ['#f8f8f8', 7],
            ['#c8d8e8', 4],
            ['#90a0b0', 5],
          ]
          b.metal('12:34 Win!', 8, 78, 40, steel)
          // Drawn by the processor, as a card's canvas should be: a GPU softens type this big on every side.
          // A capital stands where it is put and is as high as \`capital\` says, in every size.
          const high = [10, 20, 40, 60].map((rows) => {
            const own = document.createElement('canvas')
            own.width = 100 * n
            own.height = 60 * n
            const c = /** @type {CanvasRenderingContext2D} */ (
              own.getContext('2d', { willReadFrequently: true })
            )
            brush(c, n, look).word('H', 5, 9, '#f8f8f8', { rows })
            const { data } = c.getImageData(0, 0, own.width, own.height)
            const lit = []
            for (let y = 0; y < own.height; y++) {
              const row = data.subarray(y * own.width * 4, (y + 1) * own.width * 4)
              if (row.some((v) => v > 0)) lit.push(y)
            }
            return [(lit[0] ?? 0) / n, lit.length / n, capital(rows)]
          })
          return { faces, high }
        },
        { n, W, H, WINDOW },
      )
      expect(faces.faces, 'a face whose name is wrong is missing').toEqual([true, false])
      expect(faces.high).toEqual([
        [9, 7, 7],
        [9, 12, 12],
        [9, 24, 24],
        [9, 36, 36],
      ])
      const png = await page.screenshot()
      if (process.env.PIXEL_UI_SHOTS)
        fs.writeFileSync(path.join(process.env.PIXEL_UI_SHOTS, 'pixel-brush.png'), png)
      const { width, data } = decodePng(png)
      // The middle of each UI pixel: Windows softens a letter's left and right edges by part of a screen one.
      const at = (/** @type {number} */ x, /** @type {number} */ y) => {
        const i = ((y * n + 1) * width + x * n + 1) * 4
        return [...data.subarray(i, i + 3)]
      }
      const off = []
      const colours = new Set()
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const [page, canvas] = [at(x, y), at(x, y + H)]
          colours.add(canvas.join(' '))
          if (page.some((v, i) => Math.abs(v - (canvas[i] ?? 0)) > SLACK))
            off.push(`${x},${y}: ${page} on the page, ${canvas} on the canvas`)
        }
      expect(off).toEqual([])
      expect(colours.size, 'something is drawn').toBeGreaterThan(12)
    } finally {
      await own.close()
    }
  })
})

describe('umm-dev pixel-font', () => {
  it('builds the same bytes again, and lays a game’s own drawings over the kit’s', () => {
    const files = ['toy-small-400.woff2', 'toy-small-800.woff2', 'toy-tall.woff2']
    const bytes = (/** @type {string} */ dir) =>
      files.map((f) => fs.readFileSync(path.join(game, dir, f)).toString('base64'))
    const first = bytes('src/ui/fonts')
    expect(build('--out', 'again').status).toBe(0)
    expect(bytes('again')).toEqual(first)

    // A new sign goes in both weights of the small face; the tall one is untouched.
    fs.writeFileSync(path.join(game, 'own.txt'), '♥\n.#.#.\n#####\n#####\n.###.\n..#..\n')
    const res = build('--out', 'own', '--small', 'own.txt')
    expect(res.status).toBe(0)
    const own = bytes('own')
    expect(own.map((b, i) => b === first[i])).toEqual([false, false, true])
  })

  it('names the drawing that is wrong', () => {
    for (const [text, why] of [
      ['a\n##\n#\n', /'a' is uneven/],
      ['a\n#x\n##\n', /not # or \./],
      ['1\n#\n#\n', /a digit is 4/],
      ['ab\n##\n', /not one character/],
      [`♥\n${'#\n'.repeat(10)}`, /'♥' is 10 rows, and 9 fit/],
    ]) {
      fs.writeFileSync(path.join(game, 'bad.txt'), /** @type {string} */ (text))
      const res = build('--out', 'bad', '--small', 'bad.txt')
      expect(res.status, String(why)).toBe(1)
      expect(res.stderr).toMatch(/** @type {RegExp} */ (why))
    }
    expect(build('--small', 'not-there.txt').status).toBe(1)
  })
})
