/**
 * The ffmpeg half of `@ummgames/dev/sfx`: a tone encoded and decoded back keeps its pitch, its
 * length and its level, in one channel and two.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { decode, encode, inspect, pitch, RATE } from '../../src/sfx/index.mjs'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-dev-sfx-codec-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

const tone = Float32Array.from(
  { length: RATE },
  (_, i) => 0.5 * Math.sin((2 * Math.PI * 880 * i) / RATE),
)

describe('encode and decode', () => {
  it('round-trips a mono tone', () => {
    const out = path.join(tmp, 'a', 'tone.mp3')
    const bytes = encode([tone], { bitrate: '96k', out })
    expect(fs.readFileSync(out).equals(bytes)).toBe(true)
    const [x] = decode(out)
    const r = inspect([/** @type {Float32Array} */ (x)])
    expect(r.seconds).toBeGreaterThan(0.99)
    expect(r.seconds).toBeLessThan(1.1)
    expect(r.peakDb).toBeGreaterThan(-7)
    expect(r.peakDb).toBeLessThan(-5)
    expect(Math.abs(1200 * Math.log2(pitch(/** @type {Float32Array} */ (x)) / 880))).toBeLessThan(3)
  })

  it('keeps two channels apart', () => {
    const out = path.join(tmp, 'stereo.mp3')
    encode([tone, new Float32Array(RATE)], { bitrate: '128k', out })
    const [l, r] = decode(out, { channels: 2 })
    expect(inspect([/** @type {Float32Array} */ (l)]).peakDb).toBeGreaterThan(-8)
    expect(inspect([/** @type {Float32Array} */ (r)]).peakDb).toBeLessThan(-30)
  })
})
