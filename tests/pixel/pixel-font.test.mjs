/**
 * `umm-dev pixel-font`: its settings, its arguments and how it fails. The build itself needs Python
 * with fonttools: pixel-font.slow.test.mjs.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { fontArgs, PIXEL_FONT_DEFAULTS, pythonExe, slugOf } from '../../src/pixel/font.mjs'
import { holdStates, peopleScript, specimen } from '../../src/pixel/specimen.mjs'

const BIN = fileURLToPath(new URL('../../bin/umm-dev.mjs', import.meta.url))
const game = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-pixel-font-'))
fs.writeFileSync(path.join(game, 'package.json'), '{"name":"my-game"}')
afterAll(() => fs.rmSync(game, { recursive: true, force: true }))

/** @param {string[]} args @param {Record<string, string>} [env] */
const umm = (args, env = {}) =>
  spawnSync(process.execPath, [BIN, 'pixel-font', ...args], {
    cwd: game,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  })

describe('pixel-font', () => {
  it('names files after the family', () => {
    expect(slugOf('Toy')).toBe('toy')
    expect(slugOf('Toy Box 2!')).toBe('toy-box-2')
    expect(() => slugOf('★')).toThrow(/letter or a digit/)
  })

  it('hands over absolute paths, and only the drawings the game has', () => {
    const root = path.resolve('/game')
    expect(fontArgs({ root, ...PIXEL_FONT_DEFAULTS })).toEqual([
      '--family=Pixel',
      '--slug=pixel',
      `--out=${path.join(root, 'src/ui/fonts')}`,
    ])
    expect(
      fontArgs({
        root,
        family: 'Toy',
        out: 'fonts',
        bold: 'art/b.txt',
        sheet: 's.png',
        text: ['-1'],
      }),
    ).toEqual([
      '--family=Toy',
      '--slug=toy',
      `--out=${path.join(root, 'fonts')}`,
      `--bold=${path.join(root, 'art/b.txt')}`,
      `--sheet=${path.join(root, 's.png')}`,
      '--text=-1',
    ])
  })

  it('runs the Python it is told to', () => {
    expect(pythonExe({}, 'win32')).toBe('python')
    expect(pythonExe({}, 'linux')).toBe('python3')
    expect(pythonExe({ PYTHON_EXE: '/opt/py' }, 'linux')).toBe('/opt/py')
  })

  it('writes a page with the kit’s own rules, each held state answering to a class too', () => {
    const css = fs.readFileSync(new URL('../../runtime/ui/pixel-ui.css', import.meta.url), 'utf8')
    const held = holdStates(css)
    // The held copy keeps the rest of the selector: a held poor key is left alone as a real one is.
    const rest = ':not(:disabled, .px-key-poor, .px-key-wait)'
    for (const [state, name] of [
      ['hover', 'is-hover'],
      ['active', 'is-active'],
    ])
      expect(held).toContain(`.px-key:${state}${rest},\n.px-key.${name}${rest} {`)
    expect(held).toContain('.px-key-poor.is-active:not(:disabled) {')
    expect(held).toContain('.px-key.is-focus {')
    expect(held.length).toBeGreaterThan(css.length)
    expect(() => holdStates('.px-key {}')).toThrow(/no rule \.px-key:hover/)
    const font = Buffer.from('font')
    const page = specimen({ css, family: 'Toy', fonts: { small: font, bold: font, tall: font } })
    // Every class the sheet has is on the page, so a new one cannot be left off it.
    const classes = new Set([...css.matchAll(/^\s*\.(px-[\w-]+)/gm)].map((m) => m[1] ?? ''))
    const body = page.slice(page.indexOf('<body'))
    for (const c of classes)
      if (!['px-art', 'px-icon', 'px-calm'].includes(c))
        expect(body, c).toMatch(new RegExp(`\\b${c}\\b`))
    expect(page).not.toMatch(/(src|href)="|url\((?!"data:)/)
  })

  it('draws the little people on that page with the kit’s own code, as one plain script', () => {
    const read = (/** @type {string} */ f) =>
      fs.readFileSync(new URL(`../../runtime/ui/${f}`, import.meta.url), 'utf8')
    const font = Buffer.from('font')
    const fonts = { small: font, bold: font, tall: font }
    const css = read('pixel-ui.css')
    const page = specimen({ css, people: read('pixel-people.css'), family: 'Toy', fonts })
    const script = peopleScript()
    expect(script).not.toMatch(/^\s*(import|export|interface) /m)
    expect(page).toContain(script)
    expect(() => new Function(script)).not.toThrow()
    expect(page).toContain('id="people"')
    expect(specimen({ css, family: 'Toy', fonts })).not.toContain('id="people"')
  })

  it('says what is missing without Python, and exits 2 on a mistyped option', () => {
    const none = umm([], { PYTHON_EXE: path.join(game, 'no-python') })
    expect(none.status).toBe(1)
    expect(none.stderr).toContain('PYTHON_EXE')
    const typo = umm(['--famly', 'Toy'])
    expect(typo.status).toBe(2)
    expect(typo.stderr).toContain('usage: umm-dev pixel-font')
  })
})
