// @ts-check
/**
 * One page with every piece of the pixel UI on it: both faces, the finishes, and each state of a key,
 * over a pale ground and a busy dark one. `umm-dev pixel-font --specimen <html>` writes it in the
 * game's own faces, with the fonts and the sheet inside, so it opens from the disk.
 */

/** The states a pointer or a keyboard gives a key, as classes, so a still page can show them. */
const HELD = { ':hover': '.is-hover', ':active': '.is-active', ':focus-visible': '.is-focus' }

/**
 * The sheet with each held state's own rule also answering to a class: the page shows the kit's rule,
 * not a copy that could drift from it.
 * @param {string} css
 */
export function holdStates(css) {
  for (const [state, held] of Object.entries(HELD)) {
    if (!css.includes(`.px-key${state}`))
      throw new Error(`pixel-ui.css has no rule .px-key${state}`)
    // The rest of the selector is kept, so a held key wins and loses to the same rules as a real one.
    css = css.replace(/^\s*(\.px-key[^{},]*(?:\([^)]*\))?) \{/gm, (rule, selector) =>
      selector.includes(state) ? `${selector},\n${selector.replace(state, held)} {` : rule,
    )
  }
  return css
}

/** @param {string} s */
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** Each state's name, its class, and what else the button carries. */
const STATES = [
  ['Rest', '', ''],
  ['Hover', 'is-hover', ''],
  ['Pressed', 'is-active', ''],
  ['Focus', 'is-focus', ''],
  ['Disabled', '', 'disabled'],
  ['Poor', 'px-key-poor', ''],
  ['Wait', 'px-key-wait', 'style="--done:.6"'],
]
/** Two states at once: a key that is not ready keeps its own frame under the pointer. */
const PAIRS = [
  ['Poor<br>hover', 'px-key-poor is-hover', ''],
  ['Poor<br>pressed', 'px-key-poor is-active', ''],
  ['Poor<br>focus', 'px-key-poor is-focus', ''],
  ['Wait<br>hover', 'px-key-wait is-hover', 'style="--done:.3"'],
  ['Wait<br>pressed', 'px-key-wait is-active', 'style="--done:.3"'],
  ['Wait<br>focus', 'px-key-wait is-focus', 'style="--done:.8"'],
  ['Wait<br>disabled', 'px-key-wait', 'style="--done:.8" disabled'],
]
const KINDS = [
  ['Shake', ''],
  ['Start', 'px-key-go'],
  ['Close', 'px-key-stop'],
]

const keys = (/** @type {string[][]} */ states) => {
  const heads = states.map(([name]) => `<i class="px-outlined">${name}</i>`).join('')
  const rows = KINDS.map(([word, kind]) => {
    const row = states.map(
      ([, state, attr]) =>
        `<button class="px-key px-type ${kind} ${state}" ${attr}>${word}</button>`,
    )
    return `<i class="px-outlined">${kind.slice(7) || 'key'}</i>${row.join('')}`
  })
  return `<div class="keys"><i></i>${heads}\n${rows.join('\n')}</div>`
}

const FINISHES = `<div class="row">
<div class="px-gauge box">Order 3 of 13</div>
<div class="px-gauge px-gauge-riveted box"><b>1,234,567</b></div>
<div class="px-gauge px-gauge-riveted box"><b>Vault</b><br>Level 12<br>Opens in<br>4:59</div>
<div class="px-paper box">A sheet of cream paper.<br><b>Bold on paper</b></div>
<div class="px-paper px-paper-raised box">A whole screen's sheet,<br>raised off the game.</div>
</div>
<div class="row">
<div class="px-metal px-inked">Jackpot 42</div>
<div class="px-metal px-metal-steel px-inked">1,234,567</div>
<div class="px-metal px-metal-hot px-inked">Hurry! 0:09</div>
</div>
<div class="row">
<div class="px-metal px-metal-big px-inked">Win!</div>
<div class="px-metal px-metal-big px-metal-steel px-inked">0:42</div>
<div class="px-metal px-metal-big px-metal-hot px-inked">Last</div>
</div>
<div class="row">
<div class="px-outlined">Words with ink all round, and no box: +250</div>
<div class="px-outlined"><b>Bold words, +250</b></div>
<div class="px-tall px-outlined">Tall words</div>
</div>`

const SMALL = [
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  'abcdefghijklmnopqrstuvwxyz',
  '0123456789 .,:;!? \'" + - / ( ) $ % & # @ * × ° …',
  '→ ← ↑ ↓ ★ ◆ ▲ ▼ ■ ● ○ ✓ · • – \u2014',
  'The band needs a drum: 3 of 13 found, 50% off.',
  "Wait… you've won #1! Illness, millimetre, Warm mammoth.",
]
const TALL = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', '0123456789 .,:!?\'"+/$%&()#', 'Wave 12: 4,850 won!']

const lines = (/** @type {readonly string[]} */ all) => all.map(esc).join('<br>')
const TYPE = `<p>${lines(SMALL)}</p>
<p><b>${lines(SMALL)}</b></p>
<p class="px-tall">${lines(TALL)}</p>`

const SIZES = [1, 2, 3, 4]
  .map(
    (n) =>
      `<p class="px-zoom" style="--pi:${n}px">${n}: Order 3 of 13, <b>Wait… #1</b> <span class="px-tall">Wave 12</span></p>`,
  )
  .join('\n')

const LAYOUT = `body { margin: 0; }
section { padding: calc(var(--px) * 12); overflow: hidden; }
.pale { background: #c8e0f0; color: var(--ui-char); }
/* A busy game behind the HUD: hard-edged, dark, and in more than one hue. */
.busy {
  color: var(--ui-white);
  background:
    repeating-linear-gradient(90deg, #0000 0 calc(var(--px) * 13), #583828 0 calc(var(--px) * 19), #0000 0 calc(var(--px) * 31)),
    repeating-linear-gradient(0deg, #0000 0 calc(var(--px) * 9), #284838 0 calc(var(--px) * 14), #0000 0 calc(var(--px) * 23)),
    repeating-linear-gradient(90deg, #202838 0 calc(var(--px) * 7), #383048 0 calc(var(--px) * 17));
}
p { margin: 0 0 1em; line-height: 1.4; white-space: nowrap; }
p.px-tall { line-height: 1; }
.row { display: flex; flex-wrap: wrap; align-items: flex-start; gap: calc(var(--px) * 14); margin-bottom: calc(var(--px) * 14); }
.box { padding: calc(var(--px) * 5) calc(var(--px) * 7); line-height: 1.2; }
.keys { display: grid; grid-template-columns: repeat(8, calc(var(--px) * 42)); gap: calc(var(--px) * 12) calc(var(--px) * 8); align-items: center; }
.keys + .keys { margin-top: calc(var(--px) * 16); }
.keys button { height: calc(var(--px) * 18); padding: 0; font-weight: 800; }
.keys i { font-style: normal; }`

/**
 * @param {{ css: string, family: string, fonts: { small: Buffer, bold: Buffer, tall: Buffer } }} p
 * @returns {string} the page
 */
export function specimen({ css, family, fonts }) {
  /** @param {string} name @param {string} weight @param {Buffer} file */
  const face = (name, weight, file) => {
    const src = `url("data:font/woff2;base64,${file.toString('base64')}") format("woff2")`
    return `@font-face { font-family: "${name}"; font-weight: ${weight}; src: ${src}; }`
  }
  const both = (/** @type {string} */ id, /** @type {string} */ html) =>
    ['pale', 'busy']
      .map((g) => `<section id="${id}-${g}" class="${g}">\n${html}\n</section>`)
      .join('\n')
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>${esc(family)}: the pixel UI</title>
<style>
${face(`${family} Small`, '100 500', fonts.small)}
${face(`${family} Small`, '600 900', fonts.bold)}
${face(`${family} Tall`, '100 900', fonts.tall)}
${holdStates(css)}
:root { --f1: "${family} Small", monospace; --f2: "${family} Tall", monospace; }
${LAYOUT}
</style>
<body class="px-type">
${both('keys', keys(STATES) + keys(PAIRS))}
${both('finishes', FINISHES)}
${both('type', TYPE)}
<section id="sizes" class="pale">
${SIZES}
</section>
<script>
// ?px=3 draws the page at another size of pixel, in CSS pixels.
const px = Number(new URLSearchParams(location.search).get('px'))
if (px) document.documentElement.style.setProperty('--px', px + 'px')
</script>
</body>
</html>
`
}
