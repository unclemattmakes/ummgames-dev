// @ts-check
/**
 * A places run in a real Chrome: two checkouts of a tiny WebGL game, each served by its own Vite
 * dev server, driven through two places on one trip. The draw counter, the frame times, the
 * stills and their diff, the table, and the command end to end.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { isSoftwareRenderer, webglRenderer } from '../../src/media/util.mjs'
import { decodePng } from '../../src/perf/pixels.mjs'
import { CPU_LAUNCH_ARGS, launchGpuChrome, runPlaces } from '../../src/perf/places.mjs'

const BIN = fileURLToPath(new URL('../../bin/umm-dev.mjs', import.meta.url))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-places-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

/**
 * A game that draws `draws` triangles a frame in `red`, and one more in the cellar.
 * @param {number} red 0 to 1
 */
const game = (
  red,
) => `<!doctype html><body style="margin:0"><canvas id="stage" width="64" height="48"></canvas><script type="module">
  const gl = document.getElementById('stage').getContext('webgl2', { preserveDrawingBuffer: false })
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s }
  const p = gl.createProgram()
  gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\\nin vec2 a; uniform vec2 o; void main() { gl_Position = vec4(a * 0.3 + o, 0.0, 1.0); }'))
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\\nprecision mediump float; out vec4 c; void main() { c = vec4(${red}, 0.5, 0.2, 1.0); }'))
  gl.linkProgram(p)
  gl.useProgram(p)
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 0, 1]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  const o = gl.getUniformLocation(p, 'o')
  let t = 0
  let rafs = 0
  requestAnimationFrame(() => { rafs++ })
  window.__game = {
    room: 'hall',
    get rafs() { return rafs },
    frame(dt) {
      t += dt
      gl.clearColor(0.1, 0.1, 0.1, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      const n = this.room === 'hall' ? 3 : 4
      for (let i = 0; i < n; i++) { gl.uniform2f(o, -0.6 + i * 0.4, Math.sin(t) * 0.1); gl.drawArrays(gl.TRIANGLES, 0, 3) }
    },
  }
</script></body>`

/** @param {string} dir @param {number} red */
function checkout(dir, red) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'index.html'), game(red))
  fs.writeFileSync(path.join(dir, 'package.json'), '{ "name": "my-game", "private": true }\n')
}

const base = path.join(tmp, 'base')
const here = path.join(tmp, 'here')
checkout(base, 0.9)
checkout(here, 0.3)

/** @type {import('../../src/perf/index.js').PlacesSpec} */
const spec = {
  query: '?fresh=1',
  canvas: '#stage',
  ready: () => /** @type {any} */ (window).__game !== undefined,
  frame: (dt) => /** @type {any} */ (window).__game.frame(dt),
  measure: { runs: 2, frames: 20, warmFrames: 2 },
  trips: [
    {
      places: ['hall', 'cellar'],
      async run(page, { visit, wanted }) {
        await visit('hall')
        if (!wanted('cellar')) return
        await page.evaluate(() => {
          const g = /** @type {any} */ (window).__game
          g.room = 'cellar'
        })
        await visit('cellar')
      },
    },
  ],
}

describe('a places run', () => {
  it('counts draws, times frames, and diffs one checkout against another', async () => {
    const out = path.join(tmp, 'out')
    /** @type {string[]} */
    const lines = []
    const report = await runPlaces(spec, {
      roots: [
        { name: 'before', dir: base },
        { name: 'after', dir: here },
      ],
      out,
      rounds: 2,
      width: 64,
      height: 48,
      cpu: 2,
      cwd: tmp,
      log: (l) => lines.push(l),
    })
    expect(report.errors).toEqual([])
    // The renderer once, plainly; a warm-up, then two rounds of two roots, two places each.
    expect(lines[0]).toBe(`renderer: ${report.gpu}`)
    expect(lines).toHaveLength(1 + 2 + 8)
    expect(lines[1]).toMatch(/^_warm r-1 hall/)
    expect(report.warnings).toEqual([])
    expect(report.results.before?.hall?.calls).toEqual([3, 3])
    expect(report.results.after?.cellar?.calls).toEqual([4, 4])
    expect(report.results.after?.hall?.ms).toHaveLength(4)
    for (const ms of report.results.after?.hall?.ms ?? []) expect(ms).toBeGreaterThan(0)
    expect([report.width, report.height, report.cpu]).toEqual([64, 48, 2])
    expect(report.gpu).not.toBe('')
    // The first round's stills, and the triangles' colour told apart.
    const still = decodePng(fs.readFileSync(path.join(out, 'before-r0-hall.png')))
    expect([still.width, still.height]).toEqual([64, 48])
    expect(report.diffs.map((d) => [d.place, d.root])).toEqual([
      ['hall', 'after'],
      ['cellar', 'after'],
    ])
    for (const d of report.diffs) expect('over' in d && d.over).toBeGreaterThan(0)
    expect(fs.existsSync(path.join(out, 'diff-before-after-cellar.png'))).toBe(true)
    expect(fs.readFileSync(path.join(out, 'table.md'), 'utf8')).toContain('| hall | 3 |')
    expect(JSON.parse(fs.readFileSync(path.join(out, 'results.json'), 'utf8'))).toEqual(
      report.results,
    )
  })

  it('runs from the command line, one root and one place, the page’s own frames stubbed', () => {
    fs.writeFileSync(
      path.join(tmp, 'places.mjs'),
      `export default {
  canvas: '#stage',
  ready: () => window.__game !== undefined,
  frame(dt) { window.__game.frame(dt) },
  measure: { runs: 1, frames: 10 },
  trips: [{ places: ['hall', 'cellar'], async run(page, { visit, wanted }) {
    if (await page.evaluate(() => window.__game.rafs) !== 0) throw new Error('a frame ran')
    await visit('hall')
    if (wanted('cellar')) throw new Error('the cellar was not asked for')
  } }],
}
`,
    )
    const r = spawnSync(
      process.execPath,
      [
        BIN,
        'perf',
        'places',
        'places.mjs',
        '--roots',
        'one=here',
        '--only',
        'hall',
        '--size',
        '64x48',
        '--out',
        'o',
      ],
      { cwd: tmp, encoding: 'utf8' },
    )
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
    expect(r.stdout).toMatch(/\| hall \| 3 \|/)
    expect(r.stdout).not.toMatch(/\| cellar/)
    expect(fs.existsSync(path.join(tmp, 'o', 'one-r0-hall.png'))).toBe(true)
  })
})

describe('launchGpuChrome, in a real Chrome', () => {
  it('draws in software when asked to, and only then', async () => {
    const browser = await launchGpuChrome({ cpu: true })
    try {
      expect(isSoftwareRenderer(await webglRenderer(await browser.newPage()))).toBe(true)
    } finally {
      await browser.close()
    }
    // The same browser, reached without asking: refused.
    await expect(launchGpuChrome({ args: CPU_LAUNCH_ARGS })).rejects.toThrow(/has no GPU/)
  }, 60_000)

  it('gives a browser on the GPU, or refuses on a machine with none', async () => {
    const browser = await launchGpuChrome().catch((e) => String(e))
    if (typeof browser === 'string') return expect(browser).toMatch(/has no GPU/)
    try {
      const renderer = await webglRenderer(await browser.newPage())
      expect(renderer).toBeTruthy()
      expect(isSoftwareRenderer(renderer)).toBe(false)
    } finally {
      await browser.close()
    }
  }, 60_000)
})
