/** `umm-dev pixel-icons` on a small game: its own vite, and Chrome drawing in software. */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const KIT = fileURLToPath(new URL('../../', import.meta.url))
// Inside the kit, so the game finds a vite as a real one does.
fs.mkdirSync(path.join(KIT, 'node_modules/.tmp'), { recursive: true })
const game = fs.mkdtempSync(path.join(KIT, 'node_modules/.tmp/icons-'))
afterAll(() => fs.rmSync(game, { recursive: true, force: true }))

const put = (/** @type {string} */ f, /** @type {string} */ text) => {
  fs.mkdirSync(path.dirname(path.join(game, f)), { recursive: true })
  fs.writeFileSync(path.join(game, f), text)
}
put('package.json', '{"name":"my-game","type":"module"}')
put(
  'src/ui/icons.ts',
  `import { ICONS_12 } from './icons-pixel'
const ICONS: Record<string, string> = {
  dot: '<circle class="a f" cx="12" cy="12" r="6"/>',
  line: '<path d="M2 12h20"/>',
  coin: '<circle class="f" cx="12" cy="12" r="10"/><rect class="bg" stroke="none" x="8" y="8" width="8" height="8"/>',
  lost: '<path d="M2 2h1"/>',
}
export const DRAWINGS = ICONS
export const drawn = (id: string) => ICONS_12[id]
`,
)
put('art/icons.txt', `lost\n${Array.from({ length: 12 }, () => 'a'.repeat(12)).join('\n')}\n`)

const umm = (/** @type {string[]} */ ...args) =>
  spawnSync(process.execPath, [path.join(KIT, 'bin/umm-dev.mjs'), 'pixel-icons', ...args], {
    cwd: game,
    encoding: 'utf8',
  })

describe('pixel-icons', () => {
  it('draws each at every size, lays the hand drawings over, and gives the same file twice', () => {
    const first = umm('--hand', 'art/icons.txt', '--sheet', 'sheet.png')
    expect(first.stderr).toBe('')
    expect(first.stdout).toContain('icons-pixel.ts: 4 icons at 12, 16')
    const out = path.join(game, 'src/ui/icons-pixel.ts')
    const code = fs.readFileSync(out, 'utf8')
    const at = (/** @type {number} */ n, /** @type {string} */ id) =>
      new RegExp(`ICONS_${n}[^}]*? ${id}:\\s+'([^']+)'`).exec(code)?.[1]?.split('|') ?? []
    expect(at(12, 'line')).toHaveLength(12)
    // Half of a pixel above the middle and half below it, so two rows, with the ends left round.
    expect(at(12, 'line').filter((r) => r.includes('x'))).toEqual(['.xxxxxxxxxx.', '.xxxxxxxxxx.'])
    // A disc of the accent, even both ways.
    const dot = at(16, 'dot')
    expect(dot).toHaveLength(16)
    expect(dot.join('')).toMatch(/^[.a]+$/)
    expect([...dot].reverse()).toEqual(dot)
    expect(dot.map((r) => [...r].reverse().join(''))).toEqual(dot)
    // The ground shows through the coin.
    expect(
      at(12, 'coin')
        .slice(4, 8)
        .every((r) => r.slice(4, 8) === 'gggg'),
    ).toBe(true)
    expect(at(12, 'lost').join('')).toBe('a'.repeat(144))
    expect(at(16, 'lost').join('')).not.toContain('a')
    expect(fs.statSync(path.join(game, 'sheet.png')).size).toBeGreaterThan(500)
    expect(umm('--hand', 'art/icons.txt').status).toBe(0)
    expect(fs.readFileSync(out, 'utf8')).toBe(code)
  })

  it('says what is missing, and leaves no empty module behind', () => {
    const none = umm('--export', 'NOPE', '--out', 'src/ui/none.ts')
    expect(none.status).toBe(1)
    expect(none.stderr).toContain('exports no drawings as NOPE')
    expect(fs.existsSync(path.join(game, 'src/ui/none.ts'))).toBe(false)
    expect(umm('--sizes', '12,200').status).toBe(2)
  })
})
