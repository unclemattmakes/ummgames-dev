// @ts-check
/**
 * One page with every piece of the pixel UI on it: both faces, the finishes, each state of a key and the
 * little people, over a pale ground and a busy dark one. `umm-dev pixel-font --specimen <html>` writes it
 * in the game's own faces, with the fonts and the sheets inside, so it opens from the disk.
 */
import fs from 'node:fs'
import * as nodeModule from 'node:module'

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

/** The runtime files the people are drawn with, each after what it imports. */
const PEOPLE = ['pixel-grid.ts', 'pixel-people.ts', 'pixel-crew.ts']

/**
 * Those files as one script for the page, so it shows the kit's own drawings and not a copy of them.
 * Node will not load TypeScript from inside `node_modules`, but it will take the types out of a string
 * (from 22.13). An older Node gets a page with no people.
 * @returns {string}
 */
export function peopleScript() {
  const strip = /** @type {{ stripTypeScriptTypes?: (code: string) => string }} */ (nodeModule)
    .stripTypeScriptTypes
  if (!strip) return ''
  // It says it is experimental on every run, which is nothing a game's person can act on.
  const warn = process.emitWarning
  process.emitWarning = () => {}
  try {
    return PEOPLE.map((f) =>
      strip(fs.readFileSync(new URL(`../../runtime/ui/${f}`, import.meta.url), 'utf8'))
        .replace(/^import [^;]*?from '[^']+'\s*$/gm, '')
        .replace(/^export /gm, ''),
    ).join('\n')
  } finally {
    process.emitWarning = warn
  }
}

/** @param {string} s */
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** Each state's name, its class, and what else the button carries. */
const STATES = [
  ['Rest', '', ''],
  ['Hover', 'is-hover', ''],
  ['Pressed', 'is-active', ''],
  ['Focus', 'is-focus', ''],
  ['Picked', 'px-key-picked', ''],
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
  return `<div class="keys" style="--cols:${states.length + 1}"><i></i>${heads}\n${rows.join('\n')}</div>`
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

const SMALLER = `<div class="px-paper px-paper-raised box sheet">
<div class="px-tile box">Monday <b>4,850</b></div>
<div class="px-tile px-tile-on box">Today, the one that matters</div>
<div class="px-bar" style="--done:.62"></div>
<div class="px-bar" style="--done:.3;--hi:#b0f0a0;--mid:#70d070;--lo:#48b058"></div>
<div>Press <b class="px-cap">Space</b> or <b class="px-cap">A</b></div>
<div class="row"><button class="px-key px-type px-point">This one</button>
<button class="px-key px-type">Shop<i class="px-mark">!</i></button></div>
</div>
<div class="row veils"><div class="px-veil"></div><div class="px-veil-lit"></div></div>`

/** Every mood, hat and place to stand. The script fills it. */
const FOLK = `<div class="row" id="moods"></div>
<div class="row" id="crowd"></div>
<div class="row cards">
<div class="px-paper px-paper-raised box card" data-crew="1" data-who="team"><b class="px-tall px-hop">Job done!</b></div>
<div class="px-paper px-paper-raised box card" data-crew="2" data-who="podium"><b class="px-tall px-hop">First place!</b></div>
<div class="px-paper px-paper-raised box card" data-crew="2" data-who="talk"><b class="px-tall">Between jobs</b></div>
</div>`
const FOLK_SCRIPT = `
const LOOK = (n, more) => ({ ...lookOf(n), ...more })
const put = (id, html) => { document.getElementById(id).innerHTML = html }
const hats = ['none', 'cap', 'helmet', 'goggles']
put('moods', hats.flatMap((hat, i) => ['happy', 'plain', 'sad'].map((mood) =>
  personSvg({ look: LOOK(i + 3, { hat: ['#f8d020', '#f8d020', '#e04050', '#40a060'][i] }), hat, mood, held: hat === 'goggles' ? SPANNER : undefined }))).join(''))
put('crowd', Array.from({ length: 24 }, (_, i) => {
  const rows = portraitRows({ look: lookOf(i), hair: HAIR_STYLES[pickOf(i, 6, 4)], hat: i % 6 === 5 ? 'cap' : 'none' })
  return gridSvg(rows, peoplePalette(lookOf(i)))
}).join(''))
const on = {
  team: crew(personSvg({ look: LOOK(3), hat: 'cap' }) + [1, 2, 5].map((n) => personSvg({ look: LOOK(n) })).join('')),
  podium: crew(podium([personSvg({ look: LOOK(3), hat: 'cap' }), ...['#e04050', '#3078d8'].map((c, i) => personSvg({ look: { ...LOOK(i), hat: c, coat: c, trousers: '#f0f0f0' }, hat: 'helmet' })), personSvg({ look: LOOK(9), mood: 'sad' })]), { confetti: true }),
  talk: crew(personSvg({ look: LOOK(3), hat: 'cap', mood: 'plain' }) + bubble('<b>Buy a motor!</b><br>They are faster', { right: true }) + personSvg({ look: LOOK(4), hat: 'goggles', mood: 'plain', held: SPANNER })),
}
for (const card of document.querySelectorAll('[data-who]')) card.insertAdjacentHTML('afterbegin', on[card.dataset.who])
hopLetters(document)
`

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
.keys { display: grid; grid-template-columns: repeat(var(--cols), calc(var(--px) * 42)); gap: calc(var(--px) * 12) calc(var(--px) * 8); align-items: center; }
.keys + .keys { margin-top: calc(var(--px) * 16); }
.keys button { height: calc(var(--px) * 18); padding: 0; font-weight: 800; }
.keys i { font-style: normal; }
.sheet { display: grid; gap: calc(var(--px) * 7); width: calc(var(--px) * 170); }
.sheet .px-bar { height: calc(var(--px) * 6); }
.sheet .px-cap { padding: calc(var(--px) * 1) calc(var(--px) * 4); }
.sheet .row { margin: calc(var(--px) * 6) 0 0; }
.sheet button { position: relative; padding: calc(var(--px) * 4) calc(var(--px) * 8); }
.px-mark { font-style: normal; }
.veils { margin-top: calc(var(--px) * 14); }
.veils div { width: calc(var(--px) * 90); height: calc(var(--px) * 30); }
.cards { gap: calc(var(--px) * 20); }
.card { width: calc(var(--px) * 230); margin-top: calc(var(--px) * 60); }`

/**
 * @param {{ css: string, people?: string, family: string, fonts: { small: Buffer, bold: Buffer, tall: Buffer } }} p
 * `css` is pixel-ui.css and `people` pixel-people.css: without it, or on an old Node, there are none.
 * @returns {string} the page
 */
export function specimen({ css, people, family, fonts }) {
  const script = people ? peopleScript() : ''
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
${script ? people : ''}
:root { --f1: "${family} Small", monospace; --f2: "${family} Tall", monospace; }
${LAYOUT}
</style>
<body class="px-type">
${both('keys', keys(STATES) + keys(PAIRS))}
${both('finishes', FINISHES + SMALLER)}
${script ? `<section id="people" class="pale">\n${FOLK}\n</section>` : ''}
${both('type', TYPE)}
<section id="sizes" class="pale">
${SIZES}
</section>
<script>
// ?px=3 draws the page at another size of pixel, in CSS pixels.
const px = Number(new URLSearchParams(location.search).get('px'))
if (px) document.documentElement.style.setProperty('--px', px + 'px')
</script>
${script ? `<script type="module">\n${script}${FOLK_SCRIPT}</script>` : ''}
</body>
</html>
`
}
