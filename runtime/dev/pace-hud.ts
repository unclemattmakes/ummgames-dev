/**
 * The readout for `runtime/sim/pacing.ts`: the beat, the last minute of heat (red) and staleness (amber),
 * what is being pressed, the calls so far, what is kept of the player, and a button to bring each kind of
 * answer now. A dev tool: import it lazily, behind a flag, so no player's build carries it.
 *
 * It imports nothing. `PaceReadout` is the part of a `Pace` it reads, so a game passes its pace as it is,
 * wherever it keeps either file.
 */

/** The calls a button can bring: `PaceCall` without the empty one. */
export type PaceKind = 'lift' | 'surge' | 'relief' | 'boost'

/** What the readout reads of a `Pace`. */
export interface PaceReadout {
  readonly phase: string
  readonly t: number
  readonly press: number
  readonly ease: number
  readonly heat: number
  readonly stale: number
  readonly lifts: number
  readonly surges: number
  readonly reliefs: number
  readonly boosts: number
  readonly form: number
  readonly bold: number
  readonly dry: number
  readonly refused: number
  readonly used: Readonly<Record<string, number>>
  readonly taste: Readonly<Record<string, number>>
}

const W = 240
const H = 56
const KINDS: readonly PaceKind[] = ['lift', 'surge', 'relief', 'boost']

export class PaceHud {
  private readonly text = document.createElement('div')
  private readonly draw: CanvasRenderingContext2D | null
  private readonly heat = new Float32Array(W)
  private readonly stale = new Float32Array(W)
  private at = 0
  private wait = 0

  constructor(root: HTMLElement, force: (call: PaceKind) => void) {
    const box = document.createElement('div')
    box.style.cssText =
      'position:absolute;left:12px;top:40%;width:240px;padding:8px;border-radius:8px;z-index:50;' +
      'background:rgba(22,27,42,.85);color:#e8eefc;font:600 12px/1.45 ui-monospace,monospace;' +
      'white-space:pre-line'
    const graph = document.createElement('canvas')
    graph.width = W
    graph.height = H
    graph.style.cssText = 'display:block;width:100%;margin:6px 0;background:#0c1020'
    this.draw = graph.getContext('2d')
    const row = document.createElement('div')
    row.style.cssText = 'display:flex;gap:6px;pointer-events:auto'
    for (const k of KINDS) {
      const b = document.createElement('button')
      b.textContent = k
      b.style.cssText =
        'flex:1;min-width:0;font:inherit;font-size:11px;padding:4px 0;cursor:pointer'
      // The press must not reach the game.
      b.addEventListener('pointerdown', (e) => e.stopPropagation())
      b.addEventListener('click', () => {
        force(k)
        b.blur()
      })
      row.appendChild(b)
    }
    box.append(this.text, graph, row)
    root.appendChild(box)
  }

  /** Once a frame in play: four samples a second, a minute across. No pace: it says so. */
  update(p: PaceReadout | null | undefined, dt: number): void {
    this.wait -= dt
    if (this.wait > 0) return
    this.wait = 0.25
    if (!p) {
      this.text.textContent = 'no pacing in this run'
      return
    }
    this.heat[this.at] = p.heat
    this.stale[this.at] = p.stale
    this.at = (this.at + 1) % W
    const last = Object.entries(p.used).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'none'
    const taste = Object.entries(p.taste)
      .map(([id, t]) => `${id} ${t > 0 ? '+' : ''}${t.toFixed(1)}`)
      .join(', ')
    this.text.textContent =
      `${p.phase} ${p.t.toFixed(0)} s\n` +
      `press ${p.press.toFixed(2)}  ease ${p.ease.toFixed(2)}\n` +
      `heat ${p.heat.toFixed(2)}  stale ${p.stale.toFixed(2)}\n` +
      `lifts ${p.lifts}  surges ${p.surges}  relief ${p.reliefs}  boosts ${p.boosts}\n` +
      `form ${p.form.toFixed(2)}  bold ${p.bold.toFixed(2)}  dry ${p.dry.toFixed(0)} s\n` +
      `refused ${p.refused}  last: ${last}\n` +
      `taste ${taste || 'none yet'}`
    const g = this.draw
    if (!g) return
    g.clearRect(0, 0, W, H)
    for (const [line, colour] of [
      [this.heat, '#ff4d5e'],
      [this.stale, '#ffc312'],
    ] as const) {
      g.strokeStyle = colour
      g.beginPath()
      for (let x = 0; x < W; x++) g.lineTo(x, H - 1 - (line[(this.at + x) % W] as number) * (H - 2))
      g.stroke()
    }
  }
}
