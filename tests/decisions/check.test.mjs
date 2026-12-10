// @ts-check
/**
 * `umm-dev decisions` against temp git repos: each failure the check claims to catch, the
 * clashes it must leave alone, and `decisions id`.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { checkDecisions, entries, makeId, malformed } from '../../src/decisions/check.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BIN = path.join(ROOT, 'bin/umm-dev.mjs')
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'umm-dev-decisions-')))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

let n = 0
/**
 * A temp game repo holding the given files.
 * @param {Record<string, string>} files
 * @param {object} [decisions] the config's decisions section
 */
function repo(files, decisions) {
  const dir = path.join(tmp, `r${n++}`)
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'package.json'), '{}')
  if (decisions)
    fs.writeFileSync(
      path.join(dir, 'umm-dev.config.mjs'),
      `export default ${JSON.stringify({ decisions })}`,
    )
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), text)
  }
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  return dir
}

/** @param {string} cwd @param {string[]} args */
const cli = (cwd, ...args) =>
  spawnSync(process.execPath, [BIN, 'decisions', ...args], { cwd, encoding: 'utf8' })

const LOG = 'docs/DECISIONS.md'
const OLD = `# Decisions

| ID | Date | Decision |
|---|---|---|
| D1 | 2026-11-01 | First. |
| D2 | 2026-11-02 | Second, cites D1. |
`

describe('IDs', () => {
  it('accepts a date and one to five lowercase words', () => {
    expect(malformed('D-2026-12-09-camera', 'D')).toBeNull()
    expect(malformed('D-2026-12-09-camera-hurry-out-of-a', 'D')).toBeNull()
    expect(malformed('DEV-2026-12-09-tone-map', 'DEV')).toBeNull()
  })

  it('refuses a bad date, capitals, no slug, or six words', () => {
    expect(malformed('D-2026-02-30-camera', 'D')).toMatch(/not a date/)
    expect(malformed('D-2026-12-09-Camera', 'D')).toMatch(/lowercase/)
    expect(malformed('D-2026-12-09', 'D')).toMatch(/no slug/)
    expect(malformed('D-2026-12-09-a-b-c-d-e-f', 'D')).toMatch(/6 words/)
  })

  it('makes an ID from words and a date', () => {
    expect(makeId(['Camera', 'hurry!'], { date: '2026-12-09' })).toBe('D-2026-12-09-camera-hurry')
    expect(makeId(['tone map'], { prefix: 'DEV', date: new Date(2026, 0, 5) })).toBe(
      'DEV-2026-01-05-tone-map',
    )
  })

  it('reads headings, bold leads, list bold leads and table rows as entries, not prose or fences', () => {
    const text = [
      '## D-2026-12-09-heading',
      '**D-2026-12-09-bold (2026-12-09).** Body cites D-2026-12-09-heading.',
      '- **D7 (2026-11-22, taken on the rec).** Old style.',
      '| D-2026-12-09-row | 2026-12-09 | Row. |',
      'Prose about D-2026-12-09-prose is a citation.',
      '```',
      '## D-2026-12-09-fenced',
      '```',
    ].join('\n')
    expect(entries(text, 'D').map((e) => e.id)).toEqual([
      'D-2026-12-09-heading',
      'D-2026-12-09-bold',
      'D7',
      'D-2026-12-09-row',
    ])
  })
})

describe('check', () => {
  it('passes an old numbered log, and a dated entry cited from code', () => {
    const dir = repo({
      [LOG]: `${OLD}| D-2026-12-09-camera-hurry | 2026-12-09 | New. |\n`,
      'src/camera.ts': '// The camera hurries out of a block (D-2026-12-09-camera-hurry).\n',
    })
    const r = checkDecisions({ root: dir, logs: [{ file: LOG, prefix: 'D' }] })
    expect(r.errors).toEqual([])
    expect(r.cited).toBe(1)
  })

  it('fails two sessions that picked the same words on the same day', () => {
    const dir = repo({
      [LOG]: `${OLD}| D-2026-12-09-camera-hurry | 2026-12-09 | Mine. |\n| D-2026-12-09-camera-hurry | 2026-12-09 | Theirs. |\n`,
    })
    const r = checkDecisions({ root: dir, logs: [{ file: LOG, prefix: 'D' }] })
    expect(r.errors.map((e) => e.message)).toEqual([expect.stringMatching(/defined twice/)])
  })

  it('fails a numbered entry after dated IDs began', () => {
    const dir = repo({
      [LOG]: `${OLD}| D-2026-12-09-camera-hurry | 2026-12-09 | New. |\n| D3 | 2026-12-09 | From a stale branch. |\n`,
    })
    const r = checkDecisions({ root: dir, logs: [{ file: LOG, prefix: 'D' }] })
    expect(r.errors).toEqual([
      expect.objectContaining({
        id: 'D3',
        line: 8,
        message: expect.stringMatching(/numbered entry after dated IDs began \(line 7\)/),
      }),
    ])
  })

  it('warns, not fails, on an old numbered clash', () => {
    const dir = repo({ [LOG]: `${OLD}| D2 | 2026-11-02 | The other D2. |\n` })
    const r = checkDecisions({ root: dir, logs: [{ file: LOG, prefix: 'D' }] })
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual([expect.objectContaining({ id: 'D2' })])
  })

  it('fails a citation the log does not define, and a malformed one, in any text file', () => {
    const dir = repo({
      [LOG]: `${OLD}| D-2026-12-09-camera-hurry | 2026-12-09 | New. |\n`,
      'NEXT.md': 'Merged D-2026-12-09-camera-hury today.\n',
      'src/a.ts': '// see D-2026-13-01-moon\n',
    })
    const r = checkDecisions({ root: dir, logs: [{ file: LOG, prefix: 'D' }] })
    expect(r.errors.map((e) => `${e.file}:${e.line} ${e.id}`).sort()).toEqual([
      'NEXT.md:1 D-2026-12-09-camera-hury',
      'src/a.ts:1 D-2026-13-01-moon',
    ])
  })

  it("skips another repo's citations and excluded paths", () => {
    const dir = repo({
      [LOG]: `${OLD}| D-2026-12-09-camera-hurry | 2026-12-09 | After other-game:D-2026-12-01-their-call. |\n`,
      'vendor/client.ts': '// D-2026-11-30-not-ours\n',
    })
    const r = checkDecisions({
      root: dir,
      logs: [{ file: LOG, prefix: 'D' }],
      exclude: ['vendor/**'],
    })
    expect(r.errors).toEqual([])
  })

  it('never scans node_modules, even when git lists it (no .gitignore)', () => {
    const dir = repo({
      [LOG]: OLD,
      'node_modules/@ummgames/dev/docs/decisions.md': 'Cite D-2026-12-09-camera-hurry.\n',
      'nested/node_modules/pkg/a.md': 'D-2026-12-09-camera-hurry\n',
    })
    const r = checkDecisions({ root: dir, logs: [{ file: LOG, prefix: 'D' }] })
    expect(r.errors).toEqual([])
    expect(r.cited).toBe(0)
  })

  it('catches a clash across a log and its archive under one prefix', () => {
    const dir = repo({
      [LOG]: '| D-2026-12-09-camera-hurry | 2026-12-09 | Here. |\n',
      'docs/decisions/older.md': '| D-2026-12-09-camera-hurry | 2026-12-09 | Archive. |\n',
    })
    const r = checkDecisions({
      root: dir,
      logs: [
        { file: LOG, prefix: 'D' },
        { file: 'docs/decisions/older.md', prefix: 'D' },
      ],
    })
    expect(r.errors).toEqual([expect.objectContaining({ file: 'docs/decisions/older.md' })])
  })
})

describe('cli', () => {
  it('finds docs/DECISIONS.md, exits 1 on an error and 0 when clean', () => {
    const bad = repo({ [LOG]: OLD, 'a.md': 'D-2026-12-09-nowhere\n' })
    const r = cli(bad)
    expect(r.status).toBe(1)
    expect(r.stdout).toMatch(/a\.md:1: D-2026-12-09-nowhere cited/)
    expect(cli(repo({ [LOG]: OLD })).status).toBe(0)
  })

  it('uses the configured log and prefix, and id refuses a taken ID', () => {
    const dir = repo(
      { 'docs/DEVIATIONS.md': '## DEV-2026-12-09-tone-map\n' },
      { logs: [{ file: 'docs/DEVIATIONS.md', prefix: 'DEV' }] },
    )
    expect(cli(dir).status).toBe(0)
    const taken = cli(dir, 'id', 'tone', 'map', '--date', '2026-12-09')
    expect(taken.status).toBe(1)
    expect(taken.stderr).toMatch(/is taken/)
    const free = cli(dir, 'id', 'tone', 'curve', '--date', '2026-12-09')
    expect(free.stdout.trim()).toBe('DEV-2026-12-09-tone-curve')
  })

  it('exits 2 with no log', () => {
    expect(cli(repo({})).status).toBe(2)
  })
})
