import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { findScript, readRun } from '../../src/blender/run.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BIN = path.join(ROOT, 'bin/umm-dev.mjs')
const game = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-blender-'))
fs.writeFileSync(path.join(game, 'package.json'), '{}')
fs.mkdirSync(path.join(game, 'tools/blender'), { recursive: true })
fs.mkdirSync(path.join(game, 'art'))
fs.writeFileSync(path.join(game, 'tools/blender/build_art.py'), 'print("BUILT x.glb")\n')
fs.writeFileSync(path.join(game, 'art/other.py'), 'print("BUILT y.glb")\n')
afterAll(() => fs.rmSync(game, { recursive: true, force: true }))

/** @param {string[]} args @param {Record<string, string>} [env] */
const cli = (args, env = {}) =>
  spawnSync(process.execPath, [BIN, 'blender', ...args], {
    cwd: game,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  })

describe('readRun', () => {
  it('passes a run that reports a build, and keeps the table rows', () => {
    const r = readRun({
      status: 0,
      stdout:
        'Blender 5.1\r\nTABLE car   1200 tris  \r\nBUILT public/car.glb\r\nRENDER out/car.png\r\n',
    })
    expect(r).toEqual({
      ok: true,
      made: ['BUILT public/car.glb', 'RENDER out/car.png'],
      table: ['car   1200 tris'],
    })
  })

  it('fails a run that printed no BUILT or RENDER line, though Blender exited 0', () => {
    expect(readRun({ status: 0, stdout: 'Blender quit\n' }).ok).toBe(false)
    // The words must start a line: a script that only mentions a build has not made one.
    expect(readRun({ status: 0, stdout: 'not BUILT yet\n' }).ok).toBe(false)
  })

  it('fails a run with a traceback, on either stream, though it built something first', () => {
    const built = 'BUILT a.glb\n'
    expect(readRun({ status: 0, stdout: `${built}Traceback (most recent call last):\n` }).ok).toBe(
      false,
    )
    expect(
      readRun({ status: 0, stdout: built, stderr: 'Traceback (most recent call last):' }).ok,
    ).toBe(false)
  })

  it('fails a run Blender did not finish', () => {
    expect(readRun({ status: 1, stdout: 'BUILT a.glb\n' }).ok).toBe(false)
    expect(readRun({ status: null, stdout: 'BUILT a.glb\n' }).ok).toBe(false)
  })
})

describe('findScript', () => {
  it('takes a path from the root first, then a name under tools/blender', () => {
    expect(findScript(game, 'art/other.py')).toBe(path.join(game, 'art/other.py'))
    expect(findScript(game, 'build_art.py')).toBe(path.join(game, 'tools/blender/build_art.py'))
    expect(findScript(game, 'tools/blender/build_art.py')).toBe(
      path.join(game, 'tools/blender/build_art.py'),
    )
  })

  it('finds nothing for a missing script or a folder', () => {
    expect(findScript(game, 'nope.py')).toBe(null)
    expect(findScript(game, 'art')).toBe(null)
  })
})

describe('umm-dev blender', () => {
  it('asks for a script, exit 2', () => {
    const r = cli([])
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('name a script')
  })

  it('refuses a script that is not there, exit 2, before it looks for Blender', () => {
    const r = cli(['nope.py'], { BLENDER_EXE: path.join(game, 'no-blender.exe') })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('no such script: nope.py')
  })

  it('says where it looked when Blender is missing, exit 1', () => {
    const exe = path.join(game, 'no-blender.exe')
    const r = cli(['build_art.py'], { BLENDER_EXE: exe })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain(`no Blender at ${exe}`)
  })

  it('fails when the program it ran printed no build', () => {
    // Node stands in for a Blender that starts and quits without running the script: it refuses
    // the -b flag, so the run has a non-zero exit and no BUILT line.
    const r = cli(['build_art.py'], { BLENDER_EXE: process.execPath })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('Blender did not finish')
  })
})
