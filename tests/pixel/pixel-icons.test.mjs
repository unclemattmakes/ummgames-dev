/** `umm-dev pixel-icons`: the pure half. The drawing itself: pixel-icons.slow.test.mjs. */
import { describe, expect, it } from 'vitest'
import { handIcons, iconModule, iconSheet, letterOf } from '../../src/pixel/icons.mjs'

const { iconSvg } = await import(
  /* @vite-ignore */ new URL('../../runtime/ui/pixel-icon.ts', import.meta.url).href
)

const rows = (/** @type {number} */ n, c = 'x') => Array.from({ length: n }, () => c.repeat(n))

describe('pixel-icons', () => {
  it('gives a pixel to the layer that shows most of it', () => {
    expect(letterOf([0, 0, 0], 100, 12)).toBe('.')
    expect(letterOf([46, 0, 0], 100, 12)).toBe('.')
    expect(letterOf([46, 0, 0], 100, 16)).toBe('x')
    expect(letterOf([20, 30, 0], 100, 12)).toBe('a')
    expect(letterOf([20, 30, 40], 100, 12)).toBe('g')
  })

  it('reads icons drawn by hand, by their size, whatever the line endings', () => {
    const text = `gear\r\n${rows(12).join('\r\n')}\r\n\r\nfog\r\n${rows(16, 'a').join('\r\n')}\r\n`
    expect(handIcons(text, [12, 16])).toEqual({
      12: { gear: rows(12) },
      16: { fog: rows(16, 'a') },
    })
    expect(handIcons('', [12])).toEqual({ 12: {} })
  })

  it('says which hand drawing is wrong', () => {
    expect(() => handIcons(`gear\n${rows(11).join('\n')}`, [12])).toThrow(/gear has 11 rows/)
    const odd = rows(12)
    odd[3] = 'xxxbxxxxxxxx'
    expect(() => handIcons(`gear\n${odd.join('\n')}`, [12])).toThrow(/gear, row 4/)
  })

  it('writes one module, with quotes only where a name needs them', () => {
    const code = iconModule(
      { 12: { gear: ['x.', '.a'], 'medal-1': ['g'] }, 16: {} },
      'src/ui/icons.ts',
    )
    expect(code).toContain("  gear:\n    'x.|.a',")
    expect(code).toContain("  'medal-1':\n    'g',")
    expect(code).toContain('export const ICONS_16: Readonly<Record<string, string>> = {}')
    expect(iconSheet({ 12: { gear: ['x.', '.a'] } })).toContain('<br>gear')
  })

  it('draws one in the text’s colour, the accent and the ground', () => {
    const svg = iconSvg('x.|ag', { accent: 'gold', n: 2, cls: 'big' })
    expect(svg).toContain('class="px-icon big" viewBox="0 0 2 2"')
    expect(svg).toContain('style="--w:2;--n:2;--ico-accent:gold"')
    expect(svg.match(/fill="[^"]+"/g)).toEqual([
      'fill="currentColor"',
      'fill="var(--ico-a, currentColor)"',
      'fill="var(--ico-ground, #181828)"',
    ])
    expect(iconSvg('x')).toContain('style="--w:1"')
  })
})
