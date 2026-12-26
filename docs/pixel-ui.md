# A pixel UI: one pixel, two faces, four finishes, and people

This is the UI of a 16-bit console game, over a game of any kind. Every letter, picture, frame and
band is drawn in one UI pixel, `--px`, which is a whole number of the screen's own pixels, so nothing
is blurred or uneven. There are two faces drawn by hand, and four finishes: a gunmetal **gauge** for
what is glanced at, a three-band **key** for what is pressed, cream **paper** for what is read, and
**metal type** for the big words over the game. Little people stand on top of a card and cheer, wait or
slump with what it says.

The font builder and the icon tool are **linked** (`umm-dev pixel-font`, `umm-dev pixel-icons`). What
ships in the game is **copied**, from `runtime/ui/` ([runtime.md](runtime.md)):

| File | What it is |
|---|---|
| `pixel.ts` | Picks the UI's pixel for the window and keeps it on the page |
| `pixel-grid.ts` | Draws pictures written as rows of letters |
| `pixel-ui.css` | The type sizes and the finishes, as classes on `--px` |
| `pixel-icon.ts` | Draws an icon from `umm-dev pixel-icons`, in the text's colour with an accent |
| `pixel-people.ts` | Little people from letters: a mood, a hat, a thing in the hand, a look for every seed, a portrait |
| `pixel-crew.ts` | Where they stand: on a card, on a podium, beside a bubble. Also a title that hops in, and confetti |
| `pixel-people.css` | The size and the movement of both |
| `pixel-line.ts` | A map's roads, a route and its marks, on a grid of squares |
| `pixel-round.ts` | Touch sticks and thumb buttons, round, in square pixels |
| `pixelate.ts` | Brings a smooth drawing made to order down to pixels, in the page |
| `pixel-brush.ts` | Draws the type, the paper, a window and pictures on a canvas, for a share card or a clip |

Take only what the game uses: `pixel.ts`, `pixel-grid.ts` and `pixel-ui.css` are enough for a first
screen. `pixel-icon.ts`, `pixel-people.ts`, `pixel-round.ts` and `pixel-brush.ts` need `pixel-grid.ts`
beside them, and `pixel-crew.ts` needs `pixel-people.ts`.

**What stays in the game** is what makes it look like that game: the faces' names, the pictures and
their palette, the plate over a card and the strip along it, the hats, and any key colour past the three
here.

## Quick start

1. Name the faces, in `umm-dev.config.mjs`:

   ```js
   export default defineConfig({ pixelFont: { family: 'Toy' } })
   ```

2. Build them, and copy the rest. The woff2 files are committed, so only a rebuild needs Python.

   ```sh
   python -m pip install fonttools brotli pillow
   pnpm exec umm-dev pixel-font --sheet captures/font.png
   for f in pixel.ts pixel-grid.ts pixel-ui.css; do pnpm exec umm-dev copy ui/$f; done
   ```

   ```
   toy-small-400.woff2: 118 glyphs, 2180 bytes
   toy-small-800.woff2: 118 glyphs, 2192 bytes
   toy-tall.woff2: 58 glyphs, 1732 bytes
   font.png: the sheet
   written  src/ui/pixel.ts  (from ui/pixel.ts)
   written  src/ui/pixel-grid.ts  (from ui/pixel-grid.ts)
   written  src/ui/pixel-ui.css  (from ui/pixel-ui.css)
   ```

3. Name the faces in the game's own sheet, and load that sheet after `pixel-ui.css`:

   ```css
   @font-face {
     font-family: "Toy Small";
     font-weight: 100 500;
     font-display: block;
     src: url("./fonts/toy-small-400.woff2") format("woff2");
   }
   @font-face {
     font-family: "Toy Small";
     font-weight: 600 900;
     font-display: block;
     src: url("./fonts/toy-small-800.woff2") format("woff2");
   }
   @font-face {
     font-family: "Toy Tall";
     font-weight: 100 900;
     font-display: block;
     src: url("./fonts/toy-tall.woff2") format("woff2");
   }
   :root {
     --f1: "Toy Small", ui-monospace, monospace;
     --f2: "Toy Tall", ui-monospace, monospace;
   }
   ```

4. Set the pixel before the HUD is built, and use the classes:

   ```ts
   import './ui/pixel-ui.css'
   import './ui/hud.css'
   import { setPixels } from './ui/pixel'

   setPixels()
   ```

   ```html
   <div id="hud" class="px-type">
     <div class="px-gauge px-gauge-riveted">Order 3 of 13</div>
     <button class="px-key px-key-go">Start</button>
     <div class="px-metal px-inked">Jackpot</div>
   </div>
   ```

## The rules that keep it sharp

- **Three sizes of type and no other.** The small face at `--t1`, the tall face at `--t2` or `--t3`.
  At any other size a drawn pixel falls between the screen's.
- **Every length is a whole number of `--px`.** In an element at `--t1`, 0.1em is one pixel. At
  `--t2`, 0.05em is.
- **A centred word needs an even number of pixels left over.** A line of the small face is 10
  pixels, so a key 18 or 20 high centres it on the grid, and one 19 high puts it half a pixel off.
- **Nothing is rounded, slanted, blurred or softly shaded.** A corner is cut by a pixel, not curved.
- **Every colour is a multiple of 8 a channel,** as a console with five bits a channel had.
- **A picture is drawn at one UI pixel to a letter.** To make it bigger, draw it bigger.
- **Move by whole pixels.** `translate: 0 var(--px)` is sharp at rest. A scale or a slide in flight
  is soft while it moves, and that is fine.

## `umm-dev pixel-font`

```
umm-dev pixel-font [--family <name>] [--out <dir>] [--small <file>] [--bold <file>]
                   [--tall <file>] [--sheet <png> [--text <words>]] [--specimen <html>]
```

It writes `<name>-small-400.woff2`, `<name>-small-800.woff2` and `<name>-tall.woff2`, about 6 KB
in all. The same drawings give the same bytes.

| Option | Value | Default | What it does |
|---|---|---|---|
| `--family` | a name | `pixelFont.family` | What the faces are called: `Toy` gives `Toy Small` and `Toy Tall`, in files that start `toy-`. |
| `--out` | a folder | `pixelFont.out` | Where the files go. |
| `--small` | a drawings file | `pixelFont.small` | Laid over the kit's small face: the same character replaces the kit's, a new one is added. |
| `--bold` | a drawings file | `pixelFont.bold` | The same, over the small face's bold. |
| `--tall` | a drawings file | `pixelFont.tall` | The same, over the tall face. |
| `--sheet` | a PNG path | | Also draw every face on one picture, three screen pixels to a drawn one. Needs Pillow. |
| `--text` | words | two usual lines | A line for the sheet in place of the usual ones. May be given again. |
| `--specimen` | a page | | Also write one HTML page with both faces, every finish and every state of a key, over a pale ground and a busy dark one. It opens from the disk; `?px=3` draws it at another size. |
| `-h`, `--help` | | | Print the usage. |

Paths are from the game's root. `PYTHON_EXE` names the Python to run; the default is `python` on
Windows and `python3` elsewhere.

| Code | When |
|---|---|
| 0 | The three files are written. |
| 1 | A drawing is wrong, or Python or a package is missing. The line says which. |
| 2 | A usage error, or a family with no letter or digit in it. |

### Drawing a letter

```
♥
.#.#.
#####
#####
.###.
..#..

```

A drawing is the character on a line of its own, its rows, then a blank line. `#` is ink and `.` is
nothing. The first row is the top of a capital.

| Face | Capital | Small letter | Under the line | Digits |
|---|---|---|---|---|
| Small | 7 rows | 5 rows | up to 2 | 4 wide |
| Tall | 12 rows | the capital | up to 4 | 8 wide |

- **A row may stop early.** Leave out the empty rows at the foot, never the ones at the top.
- **Digits are one width,** so a clock or a count holds still. The build refuses any other.
- **Bold is each pixel doubled,** which widens a letter by one. A letter whose strokes stand a pixel
  apart fills in, so the kit draws the bold of m, w, M, W and `# … " & @ % * °` by hand
  (`small-bold.txt`). If a game redraws one of those in `--small`, its bold is doubled again until the
  game draws that too.
- **Keep only the game's own letters in the file.** Never copy the kit's drawings into a game.

## `umm-dev pixel-icons`

Puts a game's line icons on a pixel grid, so one set of drawings serves and none is drawn twice.

```sh
pnpm exec umm-dev pixel-icons --sheet captures/icons.png
```

```
icons-pixel.ts: 130 icons at 12, 16
icons.png: the sheet
```

| Option | Value | Default | What it does |
|---|---|---|---|
| `--from` | a module | `pixelIcons.from` | Holds the drawings. |
| `--export` | a name | `pixelIcons.export` | What it exports them as. |
| `--out` | a file | `pixelIcons.out` | The module to write. |
| `--sizes` | `12,16` | `pixelIcons.sizes` | The grids, in pixels a side, 8 to 32. |
| `--hand` | a file | `pixelIcons.hand` | Icons drawn by hand, in place of what a small grid makes of the drawing. |
| `--sheet` | a png | none | Every icon on one picture, to look at. |

It needs the game's own Vite, to read the module, and Playwright with Chrome, to draw the SVG. It draws in
software, so it needs no GPU lease, and gives the same file on every machine.

**The drawings** are SVG elements by name, on a grid of 24 units. A shape is a line two units thick in the
text's colour. Its class changes that:

| Class | The shape is |
|---|---|
| none | a line in the text's colour |
| `f` | filled |
| `a` | in the accent |
| `bg`, `bgs`, `bgl` | in the ground's colour: filled, drawn and filled, or drawn. It cuts a hole |

```ts
import { ICONS_12 } from './icons-pixel'
import { iconSvg } from './pixel-icon'

export const DRAWINGS: Record<string, string> = {
  coin: '<circle cx="12" cy="12" r="9"/><path class="a" d="M12 7v10"/>',
}
export const icon = (id: string, accent?: string) => iconSvg(ICONS_12[id] ?? '', { accent })
```

That module imports the one the tool writes, so on the first run the tool writes an empty one first.

**An icon drawn by hand** is its name on a line, its rows, then a blank line. `x` is the text's colour,
`a` the accent, `g` the ground's, and `.` nothing. Its size is the number of rows, so the same name can be
there once for each grid.

`iconSvg(drawn, { accent, n, cls })` gives the markup, sized by `.px-icon`; `n` draws a pixel of it as
`n` UI pixels. An accent left out comes from `--ico-accent` on the page. A bright accent is lost on paper, so
set `--ico-mix: 60%` there: the rest of it turns brown.

## `runtime/ui/pixel.ts`

**Exports:** `setPixels(each?)`, `pixelSize(w, h, dpr?)`, `panelZoom(px)`, `PANEL_PIXEL` (2).

`pixelSize` reads the window as a 640 by 360 picture, or one 384 wide when it is held upright, and
rounds to whole screen pixels. It is never under 1.3 CSS pixels, where the small face stops being
read, and stops growing at 6.

| Screen | `--px` | Screen pixels |
|---|---|---|
| 1280 by 720 | 2 | 2 |
| 1920 by 1080 | 3 | 3 |
| 2560 by 1440 | 4 | 4 |
| 1536 by 864, at 1.25 | 2.4 | 3 |
| 390 by 844, at 3 | 1.33 | 4 |

`setPixels` sets three variables on the page, now and on every resize, and returns a function that
stops it:

| Variable | What it is |
|---|---|
| `--px` | The UI's pixel. |
| `--pz` | How much a panel laid out for a pixel of 2 is scaled up. Never under 1. |
| `--pi` | The pixel inside such a panel. `--pi` times `--pz` is `--px`. |

`each(px, wide, high)` runs after them, each time, with the window's size in UI pixels. Hang the
game's own rules on it:

```ts
setPixels((px, wide, high) => {
  const root = document.documentElement
  root.toggleAttribute('data-tight', wide < 600)
  root.toggleAttribute('data-short', high < 300)
})
```

**Rules in UI pixels, not in a media query.** A media query measures CSS pixels, and `--px` changes
under it. An attribute set here says what fits.

## `runtime/ui/pixel-grid.ts`

**Exports:** `grid(block)`, `gridSvg(rows, palette, cls?)`, `gridUrl(rows, palette)`,
`hangGrids(root, pictures, palette)`, `gridPaths(rows, palette)`, `gridFaults(rows, palette)`,
`gridWidth(rows)`, and the types `Grid` and `Palette`.

```ts
import { grid, gridSvg, hangGrids } from './pixel-grid'

export const PALETTE = { k: '#181828', l: '#f8f098', y: '#f8d028', o: '#f0a000' }
export const ART = {
  coin: grid(`
    ..kkkk..
    .kllyyk.
    klyyyyok
    klyyyyok
    .kyyook.
    ..kkkk..`),
}
button.innerHTML = gridSvg(ART.coin, PALETTE)      // an inline picture, sized by .px-art
hangGrids(hud, { coin: ART.coin }, PALETTE)        // var(--art-coin), for a background
```

| Function | Gives |
|---|---|
| `grid` | The rows of a picture written as one indented block. |
| `gridSvg` | Markup, with its size in `--w` and `--h` for `.px-art`. `cls` names another class; that class must set the size. |
| `gridUrl` | A CSS `url(...)`. |
| `hangGrids` | Each picture's `url(...)` as `--art-<name>` on an element. |
| `gridFaults` | What is wrong with a picture, in words: uneven rows, a letter not in the palette. |

**Letters are the palette, and capitals are their own letters.** A dot is nothing. A letter the
palette lacks draws nothing, so hold the pictures in a test:

```ts
for (const [name, rows] of Object.entries(ART))
  test(name, () => expect(gridFaults(rows, PALETTE)).toEqual([]))
```

**To recolour a picture,** pass another palette: `gridSvg(ART.coin, { ...PALETTE, y: '#c8d8e8' })`.

## `runtime/ui/pixel-people.ts`

**Exports:** `personSvg(person)`, `personRows(person, up)`, `lookOf(seed)`, `pickOf(seed, salt, n)`,
`portraitRows(portrait)`, `peoplePalette(look)`, `shade(hex, k?)`, the drawings `SPANNER`, `SKINS`, `HAIRS`,
`COATS` and `HAIR_STYLES`, the sizes `PERSON` and `PORTRAIT`, and the types `Person`, `Look`, `Mood`, `Hat`,
`Held`, `Portrait`, `Pinned` and `HairStyle`.

```ts
import { lookOf, personSvg, SPANNER } from './pixel-people'

personSvg({ look: { skin: '#e8b890', hair: '#583820', coat: '#305888', hat: '#f8d028' }, hat: 'cap' })
personSvg({ look: lookOf(player.seed), mood: 'sad' })
personSvg({ look: lookOf(7), mood: 'plain', hat: 'goggles', held: SPANNER })
```

| Part | What there is |
|---|---|
| `mood` | `happy` hops with its arms up (what you get), `plain` breathes, `sad` slumps with a tear |
| `hat` | `none` (hair, what you get), `cap`, `helmet` with a stripe, `goggles`, or a drawing of the game's own |
| `held` | `SPANNER`, or a drawing for the raised hand and one for the hand at the side |
| `look` | Skin, hair and coat, and a hat's colour. The shades are worked out |

**A person for every seed.** `lookOf(seed)` gives one of 216 people, always the same one for a seed: a
player's own face from a number in the save, a rival's from its place in a list. Put the game's own coat
or hat over it: `{ ...lookOf(seed), coat: TEAM[i] }`. For a feature of the game's own, `pickOf(seed, 6, n)`
picks one of `n`; 3, 4 and 5 are the look's.

**A hat of the game's own** is a `Grid` 22 wide and at most 8 high, whose last row is the brow. `c`, `C` and
`l` are the hat's colour, its shade and its light. The other letters are `k` ink, `w` white, `y` gold,
`n` steel, `g` glass, `e` and `E` red cloth, `x` and `z` black cloth.

**A portrait** is a head and shoulders, 22 by 24, for a licence or a scoreboard:
`gridSvg(portraitRows({ look, hair: 'bun' }), peoplePalette(look))`. `pinned` lays a badge or a pair of
shades over it.

## `runtime/ui/pixel-crew.ts`

**Exports:** `crew(people, { cls, confetti })`, `podium(order)`, `bubble(words, { right, cls })`,
`confetti(n?)`, `fitCrew(card)`, `crewSize(room, px, steps?)`, `hopLetters(root)`.

```ts
card.innerHTML = `${crew(personSvg(driver) + personSvg(friend), { confetti: won })}
  <h2 class="px-hop">Job done!</h2>`
hopLetters(card)
fitCrew(card) // once the card is on the page, and again on a resize
```

| Function | Gives |
|---|---|
| `crew` | People standing on the card's top edge: the card's first child, and out of the layout. |
| `podium` | The first three on their steps, the winner in the middle, and a fourth beside them. Put it in a `crew`. |
| `bubble` | Words with a tail toward whoever says them. |
| `fitCrew` | Sets `data-crew` on the card from the room over it: twice the size, once, or hidden. |
| `hopLetters` | Splits each `px-hop` into letters that hop in one after another. A screen reader still gets the words. |

The card needs `position: relative`, room over it, and no `overflow: hidden`.

**A card drawn again should not cheer again.** Put `px-again` on it when its markup is replaced in place,
after a purchase say: the people go on, and the title and the confetti stay where they landed.

## `runtime/ui/pixel-people.css`

Load it after `pixel-ui.css`. `--n` on a person is how many UI pixels each of theirs takes, and `--late` starts
one after another. `px-calm` on the page, or the system's own setting for less movement, holds everyone still
and leaves the confetti out.

## `runtime/ui/pixel-line.ts`

**Exports:** `cellsOf(points, { wide, closed, dash, cells })`, `cellPath(squares, cells?)`,
`markPath(n, cells?)`, `markAt(x, y, n, cells?)`, `CELLS` (50), and the types `Point` and `LineOptions`.

A line's stroke has soft edges at any angle, so a map drawn with one is the only smooth thing on the
screen. This gives a filled path of whole squares. Points run from 0 to 100, as in an SVG with
`viewBox="0 0 100 100"`:

```ts
const road = cellsOf(track, { wide: 3, closed: true })
map.innerHTML = `<path class="road" d="${cellPath(road)}"/><path class="car" d="${markPath(5)}"/>`
car.setAttribute('transform', markAt(x, y, 5)) // each frame: it moves a square at a time
```

Draw the map at a whole number of UI pixels to a square: 50 squares at `calc(var(--px) * 50)` or 100.

## `runtime/ui/pixel-round.ts`

**Exports:** `hangRounds(px, rounds, root?)`, `discRows(n)`, `ringRows(n, dashes?)`, and the types `Disc`,
`Ring` and `Round`.

A thumb needs a button of a size in centimetres, and a UI pixel is a different size on each screen. So each
round control is drawn for the pixel in force, in as many squares as fill it:

```ts
setPixels((px) =>
  hangRounds(px, {
    fire: { size: 84, disc: { ink: '#101020', light: '#f8a0a0', face: '#d02840', shade: '#a01838' } },
    stick: { size: 128, ring: { line: '#f8f8f8', ink: '#101020' } },
  }),
)
```

It sets `--art-fire`, a picture, and `--art-fire-w`, its size in whole UI pixels:
`background: var(--art-fire) center / var(--art-fire-w) no-repeat`.

## `runtime/ui/pixelate.ts`

**Exports:** `putPixels(at, svg, w, h, cls)`, `pixelate(svg, w, h)`, `commonest(from, w, h)`.

For a drawing no tool can make ahead: a bubble whose tail points at someone on the screen, a badge in a
player's own colours. `putPixels(el, svg, 60, 24, 'bubble')` puts a canvas 60 by 24 inside `el`, each pixel
the colour most of it had, never a mix. Show it at `calc(var(--px) * 60)` with `image-rendering: pixelated`.
It keeps the last 60 it made.

## `runtime/ui/pixel-brush.ts`

**Exports:** `brush(context, u, look)`, `loadFaces(look)`, `capital(rows)`, `wrap(text, room, wide)`,
`balance(text, room, wide)`, and the types `Look`, `Rows`, `TallRows`, `Type`, `Paper`, `Frame`, `Plate`,
`Metal`, `Label` and `Brush`.

A recording of the game's canvas does not see the page, and neither does a picture saved from one. So a share
card and a clip's titles draw the UI again, with this. The game passes its faces, its colours and its
pictures; the file has none.

```ts
import { balance, brush, type Frame, loadFaces, type Metal, type Paper } from './pixel-brush'

const LOOK = { small: 'Toy Small', tall: 'Toy Tall', ink: '#101020' }
const PAPER: Paper = { fill: '#f8f0e0', lit: '#f8f8f8', lip: '#c8b898', line: '#181828' }
const WINDOW: Frame = { fill: '#f8f0e0', mid: '#4880e0', lite: '#a0d0f8', dark: '#203888' }
const GOLD: Metal = [['#f8f8f0', 4], ['#f8e838', 4], ['#f8b000', 4], ['#d06000', 4]]

canvas.width = 1200
canvas.height = 630
await loadFaces(LOOK)
const c = canvas.getContext('2d', { willReadFrequently: true })
const b = brush(c, 3, LOOK) // 400 by 210 card pixels, three of the canvas's to each
b.box(0, 0, 400, 210, '#3070c0')
b.metal('Jackpot', 14, 20, 40, GOLD)
b.win(14, 60, 200, 60, WINDOW)
const lines = balance(what, 180, (line) => b.wide(line))
lines.forEach((line, i) => b.word(line, 24, 70 + i * 10, '#181828'))
b.paper(14, 140, b.wide('Order 3') + 12, 15, PAPER)
b.word('Order 3', 20, 144, '#181828')
```

**Everything is in card pixels,** `u` of the canvas's own to each, and `u` is a whole number: `brush` throws on
any other. A place that comes out at a half is moved to a whole one, the same way for each part of a box.

**A word is placed by the top of its capitals,** at `rows` to a line. Centre one in a box `h` high at
`y + (h - capital(rows)) / 2`.

| `rows` | Face | On the page | Capital |
|---|---|---|---|
| 10 | small, bold unless `bold: false` | `--t1` | 7 rows |
| 20 | tall | `--t2` | 12 rows |
| 40 | tall | `--t3` | 24 rows |
| 60 | tall, for one big word | none | 36 rows |

| Call | Draws |
|---|---|
| `box(x, y, w, h, fill)` | A box of one colour. |
| `word(text, x, y, fill, type?)` | A word. `ring` is how many pixels of ink go round it, with one more below; 1 is `px-outlined`. `shadow` is a colour for one shadow, down and right. |
| `wide(text, type?)` | Nothing. It gives a word's width, without the empty column after its last letter. |
| `metal(text, x, y, rows, bands, foot?)` | `px-metal` with `px-inked`, in the tall face. A band is a colour and how many rows of it, of the 16 in a line at 20: a row is 0.05em of `--metal`. `foot` is a colour for a solid foot under the word. |
| `paper(x, y, w, h, paper)` | `px-paper`. |
| `flat(x, y, w, h, fill)` | One colour with a line of ink round it. |
| `inked(x, y, w, h, foot?, line?)` | Only the ink, for a box the game fills itself. `foot` is how much more of it is below. |
| `win(x, y, w, h, frame)` | A sheet in a frame of three shades, which reaches five pixels outside it and six below. |
| `plate(x, y, w, h, plate)` | The three bands across a window's top, and two lines under them. |
| `grid(rows, palette, x, y, k?)` | A picture from `pixel-grid.ts`, `k` card pixels to a letter. |
| `strip(rows, palette, x, y, w)` | A picture over and over along a width: a game's own stripe. |
| `tiles(x, y, w, h, size, fill)` | Every other square of a ground. |
| `labels(items, { x, y, w, foot }, rest)` | Words on flat boxes, in rows. Where the room runs out, `rest(n)` makes the label that counts the `n` left. |

**Load the faces first.** A canvas that draws before they arrive uses another font and says nothing.
`loadFaces` gives false when one is missing or its name is wrong.

**Ask for `willReadFrequently` on a card that is drawn once and saved.** The processor draws it then. A GPU
softens type of about 160 to 320 of the canvas's pixels on every side: `rows` 60 at a `u` of 3 is 180.

**Keep the colours in one module of the game,** and hold them to the sheet in a test, since the page reads the
one and the picture the other:

```ts
const token = (name: string) => new RegExp(`${name}: (#[0-9a-f]{6});`).exec(sheet)?.[1]
expect(PAPER.fill).toBe(token('--ui-paper'))
```

## `runtime/ui/pixel-ui.css`

| Class | For |
|---|---|
| `px-type` | The HUD's root: the small face at `--t1`, and no slanted or smeared copy of a letter. |
| `px-tall` | A heading or number: the tall face at `--t2`. |
| `px-art` | A picture from `gridSvg`. |
| `px-zoom` | A panel scaled up whole on a bigger screen, with its own `--px` and type sizes. |
| `px-gauge` | Gunmetal, a dark line inside, a steel rim, ink round it. Add `px-gauge-riveted` for a rivet in each corner. |
| `px-key` | A raised key, blue. Add `px-key-go` (yellow, the way on, one a screen) or `px-key-stop` (red). "A key's states" is below. |
| `px-paper` | Cream paper with one line round it. Add `px-paper-raised` for a line two thick and a hard drop. |
| `px-metal` | Gold metal type in the tall face at `--t2`. Add `px-metal-big` for `--t3`, `px-metal-steel` or `px-metal-hot` for another metal. |
| `px-inked` | Ink round metal, on the metal or on what holds it. |
| `px-outlined` | Ink round plain words. Cheaper than `px-inked`, which is a filter. |
| `px-icon` | An icon from `iconSvg`. |
| `px-tile` | A row or a card of its own on paper, sunk a pixel. Add `px-tile-on` for the one that matters now. |
| `px-bar` | How far along, with `--done` from 0 to 1. `--hi`, `--mid` and `--lo` colour it. |
| `px-cap` | A key of the keyboard or a pad's button, in a line of help. |
| `px-point` | An arrow bobbing over the one key worth pressing. |
| `px-mark` | A red badge on a key's corner: `!`, or a count. |
| `px-veil` | The game behind a card, dimmed every other pixel. `px-veil-lit` lightens it, for a win. |
| `px-calm` | On the page: nothing moves. The system's own setting for less movement does the same. |

**A frame reaches outside its box.** A gauge and a raised paper by 2 pixels, a key and a paper by 1
(2 at the foot, and at the top under the pointer), a key's focus ring and a raised paper's drop by 4. Leave a gap for it.

### A key's states

Each differs from the others in shape as well as shade, so none is told by colour alone. To see them
together, run `umm-dev pixel-font --specimen captures/pixel-ui.html` and open the page.

| State | How it comes | How it looks |
|---|---|---|
| Rest | | Three bands, lit along the top and left, a lip along the foot |
| Hover | the pointer | A pixel taller at the top, which is lit two deep; two bands |
| Pressed | the press | Down a pixel, no lip, shaded along its top |
| Focus | the keyboard | A white ring between two of ink, so it shows on any ground |
| Picked | `px-key-picked`, where the game moves the choice itself, by a pad | The same ring, turning from white to sky and back |
| Disabled | `disabled` | A flat plate of stone, no lip |
| Cannot be paid for yet | `px-key-poor` | Slate, its words in coral, its own colour along the top, a pixel lower, no lip. It still takes a press, and gives a pixel, so the game can say what is missing |
| Recharging | `px-key-wait`, with `--done` from 0 to 1 | Sunk and dark, and the key's own colour fills it from the left |

The last two rows are not ready, so neither lights nor rises under the pointer. A recharging key looks the same
with `disabled` or without.

`px-key-wait` draws its fill in `::before`, and moves it by `transform` only, a whole UI pixel at a time.
It clips what is inside it, so hang a badge that sticks out of the key on the key's parent. In a browser
with no `round()` in CSS the fill's edge may fall inside a pixel.

**Keep a word at 4.5 to 1.** A word stands on the middle band, so a colour of the game's own needs that
against `--mid`, `--lo` and `--empty`. White on a sky blue does not have it.

**Set words with no box in bold.** `px-outlined` fills the gap between two letters of the regular
weight with ink, so a long line of it reads as a dark strip on a pale ground.

**The finishes set no size.** Padding, width and height are the game's.

**Change a colour** by setting its variable in the game's sheet. These are on the page:

| Variable | Default | What it is |
|---|---|---|
| `--ui-ink` | `#101020` | The line round a gauge, a key and a word |
| `--ui-white` | `#f8f8f8` | Type on a gauge or a key, and the paper's lit edge |
| `--ui-char` | `#181828` | Type on paper, and the line round it |
| `--ui-paper`, `--ui-paper-lip` | `#f8f0e0`, `#c8b898` | The paper, and its shaded edge |
| `--ui-tile` | `#e0d8c8` | A tile on the paper |
| `--ui-rim`, `--ui-well` | `#8898a8`, `#182028` | A gauge's rim, and the line inside it |
| `--f1`, `--f2` | `ui-monospace, monospace` | The two faces |

And these are on the element:

```css
/* A key of the game's own colour: three bands, the lit edge, the shaded foot, the word's shadow, and
   what is behind the fill while it recharges. */
.magnet {
  --hi: #a870f0;
  --mid: #8040d0;
  --lo: #6828b0;
  --lite: #e0c8f8;
  --lip: #381070;
  --word: #280858;
  --empty: #381070;
}
/* A metal of its own. A line is 0.8em, and 0.05em is a row of it. */
.frost {
  --metal: #f8f8f8 0 0.2em, #a0e8f8 0.2em 0.5em, #3878b8 0.5em;
}
```

**The plate is the game's.** A card's yellow plate, with the game's own strip along its foot, is a few
lines over a picture of its own:

```css
.head {
  background:
    var(--art-strip) 0 100% / calc(var(--px) * 8) calc(var(--px) * 4) repeat-x,
    linear-gradient(#f8f080 0 20%, #f8d820 20% 56%, #f8b800 56%);
  color: var(--ui-char);
}
```

## Moving a game off its own copies

A game that copied these by hand moves in this order, one commit a step. Look at every screen after
each.

1. **The font.** Set `pixelFont.family` to the name the game uses, so the files and the
   `@font-face` rules keep theirs. Diff the game's drawings against the kit's
   (`node_modules/@ummgames/dev/src/pixel/`), keep only the letters that differ in a file of the
   game's own, and name it in `pixelFont.small`, `bold` or `tall`. Run `umm-dev pixel-font`, look at
   the `--sheet`, then delete the game's builder and both drawings.
2. **The pixel.** `umm-dev copy ui/pixel.ts --to <the game's file> --force`. Whatever else the old
   file did on a resize goes in the function passed to `setPixels`.
3. **The pictures.** `umm-dev copy ui/pixel-grid.ts`. Keep the game's pictures and palette, and swap
   its path, markup and background code for `gridSvg` and `hangGrids`.
4. **The finishes.** `umm-dev copy ui/pixel-ui.css`, and load it first. Take one finish at a time:
   add the class in the markup, delete the game's rule, compare the screen with the specimen page. Keep the game's colours by
   setting the variables above. Delete the gunmetal picture and its script last.
   A game with many sheets of its own puts them in a cascade layer under this one, so no old
   selector beats a finish however long it is:

   ```css
   @layer layout, kit;
   @import "./hud.css" layer(layout);
   @import "./pixel-ui.css" layer(kit);
   @import "./livery.css";
   ```

   What the game wants to win, its own colours for a key, stays in a sheet with no layer. An
   `!important` in a layer beats one outside it, so take those out first.
5. **The icons.** If the game has a set of line drawings, name it in `pixelIcons` and run
   `umm-dev pixel-icons`. Move drawings the game made by hand into a file for `pixelIcons.hand`.
6. **The people and the rest,** if the game has its own. Keep its hats and its coats, as drawings passed to
   `personSvg`.
7. **The pictures that leave the page.** If the game draws a card on a canvas, `umm-dev copy ui/pixel-brush.ts`
   and swap its own box, word and frame code for the brush. Save the card before and after and compare them. A
   copy that places words by the baseline takes `capital(rows)` off each `y`.
8. **Record it.** `umm-dev drift` lists every copy as `current`.

A game that names the pixel something else, and sets it on its HUD's root, adds `--px: var(--p)`
there, and its own `--t1`, `--t2` and `--t3` beside it: the ones here are worked out on the page.

## Config: `pixelFont`

| Key | Default | What it is |
|---|---|---|
| `family` | `'Pixel'` | The name in front of `Small` and `Tall`, and of the files. |
| `out` | `'src/ui/fonts'` | The folder the three files go to. |
| `small` | `''` | The game's drawings laid over the small face. Empty: none. |
| `bold` | `''` | The game's drawings laid over its bold. |
| `tall` | `''` | The game's drawings laid over the tall face. |

## Config: `pixelIcons`

| Key | Default | What it is |
|---|---|---|
| `from` | `'src/ui/icons.ts'` | The module that holds the drawings. |
| `export` | `'DRAWINGS'` | What it exports them as. |
| `out` | `'src/ui/icons-pixel.ts'` | The module to write. |
| `sizes` | `[12, 16]` | The grids, in pixels a side, from 8 to 32. |
| `hand` | `''` | The file of icons drawn by hand. Empty: none. |

## How it works

- **The font.** `src/pixel/font.py` turns each row's run of ink into a rectangle and joins equal runs
  down the rows. The small face's em is 10 drawn pixels and the tall one's is 20, so at `--t1`,
  `--t2` and `--t3` a drawn pixel is one, one and two UI pixels. The capital sits in the middle of
  the em, so a line box centres a word by eye. The font's date is fixed, so a rebuild with the same
  drawings changes no file.
- **The finishes are classes, not variables.** A variable made of `--px` is worked out on the element
  that sets it, and what inherits it gets that size. A panel with `px-zoom` has a pixel of its own, so
  a frame kept in a variable on the page would be the wrong size inside it.
- **Every rule is one class,** and the page's variables are set at no weight at all (`:where`). Any
  rule of the game's that loads later wins.
- **A key's bands** sit at 28% and 70% of its height, rounded to `--px` where the browser can round in
  a gradient. Elsewhere a band's edge may fall inside a UI pixel, still on the screen's own.
- **An icon's pixel** is sampled 12 by 12. It belongs to the layer that shows on most of its samples, and to
  nothing when under about half is covered. The canvas is read back by the processor, not the GPU: a GPU's
  edges gave 77 of 260 icons a different pixel.
- **A person** is a hat, a face, a body and two arms laid over one sheet of letters, so any hat goes with
  any mood. The second frame, the arms up, is drawn for a `happy` one only.
- **People take no room.** They are placed over the card's top edge, so a card is laid out the same with
  them and without, and `fitCrew` only picks a size.
- **The brush draws a word with the canvas's own type,** so any script a player's name is in still shows. Its ink
  is the word again, once for each place, and metal is a gradient with hard stops.
- **The tests** (`tests/pixel/pixel-font.slow.test.mjs`) draw every finish and the people at five screen
  scales and check that each UI pixel is one flat square. Another draws the paper, a window, the words and the
  metal twice, by the sheet and by the brush, and holds the two pictures together pixel for pixel.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `umm-dev pixel-font: could not run python` | No Python on the PATH. | Install Python 3, or set `PYTHON_EXE`. |
| `needs fontTools: python -m pip install fonttools brotli` | That Python lacks a package. | Run the line it gives, with the same Python. |
| `'1' is 3 wide; a digit is 4, so a clock holds still` | A redrawn digit is another width. | Pad it with a column of dots. |
| `'ab' is not one character (a blank line inside a drawing?)` | A row was read as a character. | A drawing has no blank lines inside; an empty row is dots. |
| Letters are uneven, some strokes thicker | A font size that is not `--t1`, `--t2` or `--t3`, or the wrong face at one. | Set the size by its variable. |
| A word is soft along its top and foot | It is centred in a box with an odd number of pixels left over. | Change the box by one pixel. |
| A letter's left and right edges are slightly soft on Windows, whatever its size | The system smooths all type sideways. | Nothing: a page cannot turn it off, and nor can a canvas. |
| A big word on a canvas is soft on every side | It is 160 to 320 of the canvas's pixels, and a GPU drew it. | `getContext('2d', { willReadFrequently: true })`. |
| A card's words are in the wrong font | It was drawn before the faces arrived, or a name is wrong. | `await loadFaces(look)`, and check that it gives true. |
| A small picture put on the card with `drawImage` is smoothed | The canvas's width was set after `brush` turned smoothing off, and that turns it on again. | Size the canvas first. |
| Frames are half a pixel soft in a Playwright picture at a scale of 1.25 | `deviceScaleFactor` snaps boxes to CSS pixels first. A real screen does not. | Launch with `--force-device-scale-factor=1.25` and no viewport. |
| Frames inside a panel are thicker or thinner than its type | The panel sets `--px` but not the type sizes. | Use `px-zoom`, which sets both. |
| A metal word is a solid block | A rule of the game's sets `background` after it. | Set `--metal`, not `background`. |
| `px-metal` shows no ink round it | The ink is its own class. | Add `px-inked`. |
| No one stands on the card | `fitCrew` was not called, the card clips, or there is no room over it (`data-crew="0"`). | Call it once the card is on the page. Take `overflow: hidden` off the card. |
| `… exports no drawings as DRAWINGS` | The export has another name. | Set `pixelIcons.export`. |
| An icon is lost at 12 pixels | The drawing is finer than the grid. | Draw that one by hand (`pixelIcons.hand`). |
| An icon's accent is hard to see on paper | It is a bright colour on a pale one. | Set `--ico-mix` on the paper, and back to `100%` on a dark plate inside it. |

## For agents

- **Never put a game's trim in these files.** A plate, a strip, a picture or a fourth key colour goes
  in the game's own sheet.
- **Set a variable before you edit the copy.** An edited `pixel-ui.css` says `changed here` in drift
  for good.
- **Look at the sheet after drawing a letter,** in both weights: doubling fills gaps.
- **Commit the woff2 files** with the drawings that made them, and `icons-pixel.ts` with its own.
- **Never reorder `SKINS`, `HAIRS` or `COATS`** in a copy, or change a salt: a seed in a save is a person the
  player knows.
- **Never edit `icons-pixel.ts`.** Change the drawing, or draw the icon by hand in the file for that.
- **Never set a font size, a radius or a blur** on this UI. Read "The rules that keep it sharp" first.
