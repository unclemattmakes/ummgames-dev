// @ts-check
/**
 * The pure half of `@ummgames/dev/sfx`: what a game's sound tools do to a take once it is float
 * samples. Peak, onset, trim and peak-match for a one-shot; single hits sliced out of a take of
 * several; the pitch of a tuned take; the beat of a music take and a seamless loop baked from it
 * on the bar; a sting cut where its sound ends. No ffmpeg, no files: a test feeds known signals.
 *
 * A channel is a Float32Array. A function that takes `chans` takes one Float32Array per channel,
 * all the same length.
 */

/** Rate every function here assumes unless given one: 44100. */
export const RATE = 44100

/** @param {ArrayLike<number>} x */
export function peakOf(x) {
  let p = 0
  for (let i = 0; i < x.length; i++) {
    const v = Math.abs(x[i] ?? 0)
    if (v > p) p = v
  }
  return p
}

/** dBFS of a linear gain, floored at -180 for silence. @param {number} g */
export const dbOf = (g) => 20 * Math.log10(Math.max(1e-9, g))

/** The channels mixed to one, by their mean. @param {Float32Array[]} chans */
export function mono(chans) {
  if (chans.length === 1) return /** @type {Float32Array} */ (chans[0])
  const n = chans[0]?.length ?? 0
  const out = new Float32Array(n)
  for (const c of chans) for (let i = 0; i < n; i++) out[i] += (c[i] ?? 0) / chans.length
  return out
}

/**
 * A take's peak in dBFS (the largest sample over every channel), its onset (seconds to the first
 * sample over `onsetDb`, default -40 dBFS) and its length in seconds.
 * @param {Float32Array[]} chans
 * @param {{ rate?: number, onsetDb?: number }} [options]
 */
export function inspect(chans, { rate = RATE, onsetDb = -40 } = {}) {
  const thr = 10 ** (onsetDb / 20)
  const n = chans[0]?.length ?? 0
  let first = n
  let peak = 0
  for (const c of chans)
    for (let i = 0; i < n; i++) {
      const v = Math.abs(c[i] ?? 0)
      if (v > peak) peak = v
      if (v > thr && i < first) first = i
    }
  return { peakDb: dbOf(peak), onset: first / rate, seconds: n / rate }
}

/**
 * Copies of `chans` scaled together so the loudest sample over all of them sits at `db` dBFS.
 * Silence comes back unchanged.
 * @param {Float32Array[]} chans
 * @param {number} [db] default -1
 */
export function peakMatch(chans, db = -1) {
  const p = Math.max(...chans.map(peakOf))
  if (p < 1e-6) return chans.map((c) => c.slice())
  const g = 10 ** (db / 20) / p
  return chans.map((c) => c.map((v) => v * g))
}

/**
 * A copy of `x` faded `inS` seconds in, and over its last `outShare` (0 to 1) out on a square
 * curve, so a cut never clicks.
 * @param {Float32Array} x
 * @param {number} inS
 * @param {number} outShare
 * @param {{ rate?: number }} [options]
 */
export function fade(x, inS, outShare, { rate = RATE } = {}) {
  const n = x.length
  const fi = Math.round(inS * rate)
  const fo = Math.round(n * outShare)
  const y = x.slice()
  for (let i = 0; i < fi && i < n; i++) y[i] = (y[i] ?? 0) * (i / fi)
  for (let i = 0; i < fo; i++) y[n - 1 - i] = (y[n - 1 - i] ?? 0) * (i / fo) ** 2
  return y
}

/**
 * A one-shot from its first sound to where its tail dies: from the first sample within `headDb`
 * (default 45) of the peak, less `pre` seconds (default 0.001), to the last sample within
 * `tailDb` (default 55) of it; faded 1 ms in and over its last tenth out. The head never counts
 * a sample under -50 dBFS, so a quiet take's hiss is not its start. Every channel is cut at the
 * same samples. Returns the channels and where the cut starts, in seconds.
 * @param {Float32Array[]} chans
 * @param {{ rate?: number, headDb?: number, tailDb?: number, pre?: number }} [options]
 */
export function trim(chans, { rate = RATE, headDb = 45, tailDb = 55, pre = 0.001 } = {}) {
  const x = mono(chans)
  const p = peakOf(x)
  const head = Math.max(10 ** (-50 / 20), p * 10 ** (-headDb / 20))
  const tail = p * 10 ** (-tailDb / 20)
  let a = 0
  while (a < x.length && Math.abs(x[a] ?? 0) < head) a++
  let b = x.length - 1
  while (b > a && Math.abs(x[b] ?? 0) < tail) b--
  if (a >= x.length) return { out: chans.map(() => new Float32Array(0)), from: 0 }
  const from = Math.max(0, a - Math.round(pre * rate))
  return {
    out: chans.map((c) => fade(c.slice(from, b + 1), 0.001, 0.1, { rate })),
    from: from / rate,
  }
}

/**
 * Single hits cut out of a take that has several (a take of one coin is often a little jingle; a
 * game wants one clink a call). An onset is a 5 ms hop whose energy is four times the mean of the
 * three hops before it and over a hundredth of the loudest hop, at least 40 ms after the last
 * onset. Each hit starts 1.5 ms before its onset and runs to the next onset or `max` seconds,
 * faded 1.5 ms in and over its last 45% out. A hit under 30 ms, or one whose peak is under a fifth
 * (14 dB) of the take's (a rattle between hits), is left out. At most `most` hits (default 5).
 * @param {Float32Array} x one channel
 * @param {number} max the longest hit, seconds
 * @param {{ rate?: number, most?: number }} [options]
 * @returns {{ hit: Float32Array, at: number }[]} each hit and where it starts, in seconds
 */
export function slice(x, max, { rate = RATE, most = 5 } = {}) {
  const hop = Math.round(rate * 0.005)
  const hops = Math.floor(x.length / hop)
  const e = new Float32Array(hops)
  for (let h = 0; h < hops; h++) {
    let s = 0
    for (let i = h * hop; i < (h + 1) * hop; i++) s += (x[i] ?? 0) ** 2
    e[h] = s / hop
  }
  let top = 0
  for (const v of e) if (v > top) top = v
  /** @type {number[]} */
  const on = []
  const gap = Math.round(0.04 / 0.005)
  for (let h = 3; h < hops; h++) {
    const before = ((e[h - 1] ?? 0) + (e[h - 2] ?? 0) + (e[h - 3] ?? 0)) / 3
    const v = e[h] ?? 0
    const last = on.at(-1)
    if (v > top * 0.01 && v > before * 4 && (last === undefined || h - last >= gap)) on.push(h)
  }
  if (!on.length) on.push(0)
  const lead = Math.round(rate * 0.0015)
  const loudest = peakOf(x)
  /** @type {{ hit: Float32Array, at: number }[]} */
  const out = []
  for (let k = 0; k < on.length && out.length < most; k++) {
    const a = Math.max(0, (on[k] ?? 0) * hop - lead)
    const nextOn = on[k + 1]
    const next = nextOn === undefined ? x.length : nextOn * hop - lead
    const b = Math.min(next, a + Math.round(max * rate), x.length)
    if (b - a < rate * 0.03) continue
    const piece = x.slice(a, b)
    if (peakOf(piece) < loudest * 0.2) continue
    out.push({ hit: fade(piece, 0.0015, 0.45, { rate }), at: a / rate })
  }
  return out
}

/**
 * Goertzel power of `f` Hz over the first `n` samples of `x`.
 * @param {ArrayLike<number>} x @param {number} f @param {number} n @param {number} rate
 */
function goertzel(x, f, n, rate) {
  const c = 2 * Math.cos((2 * Math.PI * f) / rate)
  let s1 = 0
  let s2 = 0
  for (let i = 0; i < n; i++) {
    const s0 = (x[i] ?? 0) + c * s1 - s2
    s2 = s1
    s1 = s0
  }
  return s1 * s1 + s2 * s2 - c * s1 * s2
}

/**
 * The strongest pitch in the first `window` seconds (default 0.4) of a tuned take, in Hz. The
 * window is Hann-shaped, then scanned by the Goertzel filter from MIDI `low` (default 60, C4) to
 * `high` (default 108, C8) in steps of half a bin (1.25 Hz in 0.4 s), and the best step refined
 * to a twentieth of a bin, under a cent from C4 up. A struck bar's strongest partial is its note;
 * for a sound whose fundamental is weak, lower `high` or read the result as a partial.
 *
 * Probing only the semitones, unwindowed, is wrong: a note a few cents off a semitone can sit in
 * a null of that semitone's response, and a sidelobe elsewhere wins.
 * @param {Float32Array} x one channel
 * @param {{ rate?: number, window?: number, low?: number, high?: number }} [options]
 */
export function pitch(x, { rate = RATE, window = 0.4, low = 60, high = 108 } = {}) {
  const n = Math.min(x.length, Math.round(rate * window))
  if (n < 2) return 0
  const w = new Float64Array(n)
  for (let i = 0; i < n; i++)
    w[i] = (x[i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)))
  const bin = rate / n
  const lo = 440 * 2 ** ((low - 69) / 12)
  const hi = 440 * 2 ** ((high - 69) / 12)
  let best = lo
  let bestP = -1
  for (let f = lo; f <= hi; f += bin / 2) {
    const p = goertzel(w, f, n, rate)
    if (p > bestP) {
      bestP = p
      best = f
    }
  }
  let fine = best
  for (let k = -10; k <= 10; k++) {
    const f = best + (k * bin) / 20
    const p = goertzel(w, f, n, rate)
    if (p > bestP) {
      bestP = p
      fine = f
    }
  }
  return fine
}

/** Onset hops a second: 100 (10 ms hops). */
export const ONSET_HOPS = 100

/**
 * Onset strength in 10 ms hops: how much the log energy, over every channel, rises from one hop to
 * the next (0 where it falls).
 * @param {Float32Array[]} chans
 * @param {{ rate?: number }} [options]
 */
export function onsets(chans, { rate = RATE } = {}) {
  const hop = rate / ONSET_HOPS
  const n = chans[0]?.length ?? 0
  const hops = Math.floor(n / hop)
  const e = new Float32Array(hops)
  for (let h = 0; h < hops; h++) {
    let s = 0
    const a = Math.round(h * hop)
    const b = Math.round((h + 1) * hop)
    for (const c of chans) for (let i = a; i < b; i++) s += (c[i] ?? 0) ** 2
    e[h] = Math.log1p(s * 100)
  }
  const o = new Float32Array(hops)
  for (let h = 1; h < hops; h++) o[h] = Math.max(0, (e[h] ?? 0) - (e[h - 1] ?? 0))
  return o
}

/** `o` read between hops, by a straight line. @param {Float32Array} o @param {number} t */
function at(o, t) {
  const i = Math.floor(t)
  const f = t - i
  return (o[i] ?? 0) * (1 - f) + (o[i + 1] ?? 0) * f
}

/**
 * The beat a take plays and where its bars start, from onset strengths (`onsets`). A music
 * model's tempo drifts from what it was asked, so a loop is cut on the beat it played.
 *
 * 1. The beat: the lag, within `spread` (default 0.08) of the asked `bpm`, whose
 *    autocorrelation over one to four beats is strongest, in steps of a twentieth of a hop.
 * 2. The grid: the phase in the first beat after `from` seconds (default 1) that the beat lines
 *    up best with.
 * 3. The fit: the strongest onset within a fifth of a beat of each grid line, a straight line
 *    fitted through them (weighted by strength), the lines more than a tenth of a beat off it
 *    dropped, and fitted again. Over a minute of music this pins the beat to well under a
 *    millisecond, where a lag counted in whole 10 ms hops can be 1 BPM out, enough to put a long
 *    loop's seam a beat off.
 * 4. The bar: of the first `beats` (default 4) beats, the one whose every `beats`th beat is
 *    strongest, the downbeat.
 * @param {Float32Array} o onset strengths, ONSET_HOPS a second
 * @param {number} bpm the tempo asked for
 * @param {{ from?: number, spread?: number, beats?: number }} [options]
 * @returns {{ beat: number, start: number, bpm: number }} seconds a beat, seconds to the first downbeat, beats a minute
 */
export function tempo(o, bpm, { from = 1, spread = 0.08, beats = 4 } = {}) {
  const want = (60 * ONSET_HOPS) / bpm
  let lag = want
  let bestScore = -1
  for (let l = want * (1 - spread); l <= want * (1 + spread); l += 0.05) {
    let s = 0
    for (let h = 0; h + l * 4 < o.length; h++) {
      const v = o[h] ?? 0
      if (v > 0) for (let m = 1; m <= 4; m++) s += v * at(o, h + m * l)
    }
    if (s > bestScore) {
      bestScore = s
      lag = l
    }
  }
  const p0 = from * ONSET_HOPS
  let phase = p0
  let phaseScore = -1
  for (let p = p0; p < p0 + lag; p += 0.25) {
    let s = 0
    for (let k = 0; p + k * lag < o.length; k++) s += at(o, p + k * lag)
    if (s > phaseScore) {
      phaseScore = s
      phase = p
    }
  }
  // Fit a line through the onsets nearest the grid, twice, the second time without the stragglers.
  let a = phase
  let b = lag
  for (let pass = 0; pass < 2; pass++) {
    /** @type {{ k: number, t: number, w: number }[]} */
    const pts = []
    for (let k = 0; a + k * b < o.length - 1; k++) {
      const q = a + k * b
      const lo = Math.max(1, Math.ceil(q - b * 0.2))
      const hi = Math.min(o.length - 2, Math.floor(q + b * 0.2))
      let arg = -1
      let top = 0
      for (let h = lo; h <= hi; h++)
        if ((o[h] ?? 0) > top) {
          top = o[h] ?? 0
          arg = h
        }
      if (arg < 0) continue
      const l = o[arg - 1] ?? 0
      const r = o[arg + 1] ?? 0
      const t = (arg * top + (arg - 1) * l + (arg + 1) * r) / (top + l + r)
      if (pass === 1 && Math.abs(t - q) > b * 0.1) continue
      pts.push({ k, t, w: top })
    }
    if (pts.length < 8) break
    let sw = 0
    let sk = 0
    let st = 0
    let skk = 0
    let skt = 0
    for (const { k, t, w } of pts) {
      sw += w
      sk += w * k
      st += w * t
      skk += w * k * k
      skt += w * k * t
    }
    const d = sw * skk - sk * sk
    if (d <= 0) break
    b = (sw * skt - sk * st) / d
    a = (st - b * sk) / sw
  }
  // Bring the grid back to the first beat after `from`, then pick the downbeat.
  while (a - b >= p0) a -= b
  while (a < p0) a += b
  let down = a
  let downScore = -1
  for (let j = 0; j < beats; j++) {
    let s = 0
    for (let k = 0; a + (j + k * beats) * b < o.length; k++) s += at(o, a + (j + k * beats) * b)
    if (s > downScore) {
      downScore = s
      down = a + j * b
    }
  }
  const beat = b / ONSET_HOPS
  return { beat, start: down / ONSET_HOPS, bpm: 60 / beat }
}

/**
 * A seamless loop baked from a long music take: from the first downbeat on the grid `tempo` finds
 * past `from` seconds (default 1, past an intro), a whole number of bars of `beats` beats
 * (default 4) that leaves the last `tail` seconds (default 4, where an ending would be) unused.
 * The bar after the loop's end is laid over its first bar with an equal-power crossfade, so the
 * seam is the music running on. Throws when the take is too short for one bar and the crossfade.
 * @param {Float32Array[]} chans
 * @param {number} bpm the tempo asked for
 * @param {{ rate?: number, from?: number, tail?: number, beats?: number, spread?: number }} [options]
 */
export function bakeLoop(
  chans,
  bpm,
  { rate = RATE, from = 1, tail = 4, beats = 4, spread = 0.08 } = {},
) {
  const t = tempo(onsets(chans, { rate }), bpm, { from, spread, beats })
  const bar = t.beat * beats
  const total = (chans[0]?.length ?? 0) / rate
  const bars = Math.floor((total - t.start - tail - bar) / bar)
  if (bars < 1)
    throw new Error(
      `bakeLoop: ${total.toFixed(2)} s is too short for a bar at ${t.bpm.toFixed(1)} BPM`,
    )
  const s0 = Math.round(t.start * rate)
  const len = Math.round(bars * bar * rate)
  const x = Math.round(bar * rate)
  const out = chans.map((c) => {
    const d = new Float32Array(len)
    for (let i = 0; i < len; i++) d[i] = c[s0 + i] ?? 0
    for (let i = 0; i < x; i++) {
      const u = (i / x) * (Math.PI / 2)
      d[i] = (c[s0 + i] ?? 0) * Math.sin(u) + (c[s0 + len + i] ?? 0) * Math.cos(u)
    }
    return d
  })
  return { out, seconds: len / rate, bpm: t.bpm, bars, start: t.start }
}

/**
 * A sting cut where its sound ends: scanning back in `window`-second windows (default 0.05) for
 * the last one with a sample over `floor` (default 0.003, about -50 dBFS), kept to two windows past
 * its start, and faded out over the last `fadeS` seconds (default 0.08) so it never clicks.
 * @param {Float32Array[]} chans
 * @param {{ rate?: number, window?: number, floor?: number, fadeS?: number }} [options]
 */
export function trimSting(chans, { rate = RATE, window = 0.05, floor = 0.003, fadeS = 0.08 } = {}) {
  const n = chans[0]?.length ?? 0
  const win = Math.round(rate * window)
  let end = n
  for (let i = n - win; i > 0; i -= win) {
    let peak = 0
    for (const c of chans)
      for (let j = i; j < i + win; j++) peak = Math.max(peak, Math.abs(c[j] ?? 0))
    if (peak > floor) {
      end = Math.min(n, i + win * 2)
      break
    }
  }
  const f = Math.min(end, Math.round(rate * fadeS))
  const out = chans.map((c) => {
    const d = c.slice(0, end)
    for (let i = 0; i < f; i++) d[end - 1 - i] = (d[end - 1 - i] ?? 0) * (i / f)
    return d
  })
  return { out, seconds: end / rate }
}

/**
 * A take of `n` to play, other than `last` when there is a choice: the same rule as the runtime
 * player (`runtime/audio/samples.ts`), here so a tool can preview a run of picks.
 * @param {number} n @param {number} last @param {() => number} [rand]
 */
export function nextTake(n, last, rand = Math.random) {
  if (n <= 1) return 0
  const i = Math.floor(rand() * (n - 1)) % (n - 1)
  return i >= last && last >= 0 ? i + 1 : i
}
