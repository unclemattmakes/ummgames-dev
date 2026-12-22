# A pixel UI: one pixel, two faces, four finishes

This is the UI of a 16-bit console game, over a game of any kind. Every letter, picture, frame and
band is drawn in one UI pixel, `--px`, which is a whole number of the screen's own pixels, so nothing
is blurred or uneven. There are two faces drawn by hand, and four finishes: a gunmetal **gauge** for
what is glanced at, a three-band **key** for what is pressed, cream **paper** for what is read, and
**metal type** for the big words over the game.

The font builder is **linked** (`umm-dev pixel-font`). What ships in the game is **copied**, from
`runtime/ui/` ([runtime.md](runtime.md)):

| File | What it is |
|---|---|
| `pixel.ts` | Picks the UI's pixel for the window and keeps it on the page |
| `pixel-grid.ts` | Draws pictures written as rows of letters |
| `pixel-ui.css` | The type sizes and the finishes, as classes on `--px` |

**What stays in the game** is what makes it look like that game: the faces' names, the pictures and
their palette, the plate over a card and the strip along it, and any key colour past the three here.

## Quick start

1. Name the faces, in `umm-dev.config.mjs`:

   ```js
   export default defineConfig({ pixelFont: { family: 'Toy' } })
   ```

2. Build them, and copy the rest. The woff2 files are committed, so only a rebuild needs Python.

   ```sh
   python -m pip install fonttools brotli pillow
   pnpm exec umm-dev pixel-font --sheet captures/font.png
   pnpm exec umm-dev copy ui
   ```

   ```
   toy-small-400.woff2: 118 glyphs, 2180 bytes
   toy-small-800.woff2: 118 glyphs, 2192 bytes
   toy-tall.woff2: 58 glyphs, 1732 bytes
   font.png: the sheet
   written  src/ui/pixel-grid.ts  (from ui/pixel-grid.ts)
   written  src/ui/pixel-ui.css  (from ui/pixel-ui.css)
   written  src/ui/pixel.ts  (from ui/pixel.ts)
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
| Disabled | `disabled` | A flat plate of stone, no lip |
| Cannot be paid for yet | `px-key-poor` | Slate, its words in coral, its own colour along the top, a pixel lower, no lip. It still takes a press, and gives a pixel, so the game can say what is missing |
| Recharging | `px-key-wait`, with `--done` from 0 to 1 | Sunk and dark, and the key's own colour fills it from the left |

The last two are not ready, so neither lights nor rises under the pointer. A recharging key looks the same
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
5. **Record it.** `umm-dev drift` lists the three copies as `current`.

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
- **The test** (`tests/pixel/pixel-font.slow.test.mjs`) draws every finish at five screen scales and
  checks that each UI pixel is one flat square.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `umm-dev pixel-font: could not run python` | No Python on the PATH. | Install Python 3, or set `PYTHON_EXE`. |
| `needs fontTools: python -m pip install fonttools brotli` | That Python lacks a package. | Run the line it gives, with the same Python. |
| `'1' is 3 wide; a digit is 4, so a clock holds still` | A redrawn digit is another width. | Pad it with a column of dots. |
| `'ab' is not one character (a blank line inside a drawing?)` | A row was read as a character. | A drawing has no blank lines inside; an empty row is dots. |
| Letters are uneven, some strokes thicker | A font size that is not `--t1`, `--t2` or `--t3`, or the wrong face at one. | Set the size by its variable. |
| A word is soft along its top and foot | It is centred in a box with an odd number of pixels left over. | Change the box by one pixel. |
| A letter's left and right edges are slightly soft on Windows, whatever its size | The system smooths all type sideways. | Nothing: a page cannot turn it off. |
| Frames are half a pixel soft in a Playwright picture at a scale of 1.25 | `deviceScaleFactor` snaps boxes to CSS pixels first. A real screen does not. | Launch with `--force-device-scale-factor=1.25` and no viewport. |
| Frames inside a panel are thicker or thinner than its type | The panel sets `--px` but not the type sizes. | Use `px-zoom`, which sets both. |
| A metal word is a solid block | A rule of the game's sets `background` after it. | Set `--metal`, not `background`. |
| `px-metal` shows no ink round it | The ink is its own class. | Add `px-inked`. |

## For agents

- **Never put a game's trim in these files.** A plate, a strip, a picture or a fourth key colour goes
  in the game's own sheet.
- **Set a variable before you edit the copy.** An edited `pixel-ui.css` says `changed here` in drift
  for good.
- **Look at the sheet after drawing a letter,** in both weights: doubling fills gaps.
- **Commit the woff2 files** with the drawings that made them.
- **Never set a font size, a radius or a blur** on this UI. Read "The rules that keep it sharp" first.
