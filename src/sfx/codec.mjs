// @ts-check
/**
 * Takes in and out of float samples, through ffmpeg on PATH (or the one named).
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RATE } from './signal.mjs'

/**
 * A file as `channels` channels (default 1) of float samples at `rate` (default 44100). ffmpeg
 * mixes or copies channels to the count asked.
 * @param {string} file
 * @param {{ channels?: number, rate?: number, ffmpeg?: string }} [options]
 * @returns {Float32Array[]}
 */
export function decode(file, { channels = 1, rate = RATE, ffmpeg = 'ffmpeg' } = {}) {
  const raw = execFileSync(
    ffmpeg,
    ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', String(channels), '-ar', String(rate), '-'],
    { maxBuffer: 1 << 30 },
  )
  const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
  if (channels === 1) return [all]
  const n = Math.floor(all.length / channels)
  const out = Array.from({ length: channels }, () => new Float32Array(n))
  for (let i = 0; i < n; i++)
    for (let c = 0; c < channels; c++)
      /** @type {Float32Array} */ (out[c])[i] = all[i * channels + c] ?? 0
  return out
}

/**
 * Channels of float samples encoded as an mp3 at `bitrate` (default `64k`), returned as bytes.
 * With `out`, the file is also written there.
 * @param {Float32Array[]} chans
 * @param {{ rate?: number, bitrate?: string, out?: string, ffmpeg?: string }} [options]
 */
export function encode(chans, { rate = RATE, bitrate = '64k', out, ffmpeg = 'ffmpeg' } = {}) {
  const k = chans.length
  const n = chans[0]?.length ?? 0
  const inter = new Float32Array(n * k)
  for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) inter[i * k + c] = chans[c]?.[i] ?? 0
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-dev-sfx-'))
  const tmp = path.join(dir, 'piece.mp3')
  try {
    execFileSync(
      ffmpeg,
      [
        '-y',
        '-v',
        'error',
        '-f',
        'f32le',
        '-ac',
        String(k),
        '-ar',
        String(rate),
        '-i',
        '-',
        '-b:a',
        bitrate,
        tmp,
      ],
      { input: Buffer.from(inter.buffer, inter.byteOffset, inter.byteLength) },
    )
    const bytes = fs.readFileSync(tmp)
    if (out) {
      fs.mkdirSync(path.dirname(out), { recursive: true })
      fs.writeFileSync(out, bytes)
    }
    return bytes
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
