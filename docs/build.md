# Build plugins

`@ummgames/dev/vite` holds the build plugins every game's site build shares: the `_headers` file
Cloudflare Pages reads, a real `404.html`, the third-party licence notices, and the home-screen
icon and share card drawn from the game's SVG, and the loading splash's markup and portrait.
Reach for them when a game's site is served by Cloudflare Pages, when it ships dependencies
whose licences it must show, or when it shows the Uncle Matt Makes splash. Each plugin is
configured by its options and reads nothing else from the game.

**Linked.** These plugins run from `node_modules` at build time; only their output ships.

## Quick start

```js
// vite.config.mjs
import { defineConfig } from 'vite'
import { appIcon, headers, licences, notFoundPage } from '@ummgames/dev/vite'

export default defineConfig({
  plugins: [
    headers({ immutableAssets: true }),
    notFoundPage(),
    licences({ page: 'licences.html' }),
    appIcon({ svg: 'icon.svg', shareCard: true }),
  ],
})
```

`icon.svg` sits at the game's root, in the form `appIcon` reads:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" fill="#1d2330"/>
  <path fill="#f2b33d" d="M16 48 L32 12 L48 48 Z"/>
  <path fill="#e8e6e1" d="M26 40 h12 v4 h-12 z"/>
</svg>
```

```sh
pnpm exec vite build
```

**When it works,** the build lists the new files beside the game's own:

```
dist/_headers                      0.27 kB
dist/index.html                    0.45 kB │ gzip: 0.29 kB
dist/404.html                      0.94 kB │ gzip: 0.56 kB
dist/apple-touch-icon.png          1.35 kB
dist/licences.html                 1.64 kB │ gzip: 1.01 kB
dist/share-card.png                5.53 kB
dist/assets/index-yBffvZFW.js      4.62 kB │ gzip: 2.07 kB
```

`dist/_headers`:

```
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000
  X-Frame-Options: SAMEORIGIN
  Content-Security-Policy: frame-ancestors 'self'
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
/assets/index-yBffvZFW.js
  Cache-Control: public, max-age=31536000, immutable
```

`dist/index.html` gains `<link rel="apple-touch-icon" href="/apple-touch-icon.png">` at the end
of `<head>`, and `<meta name="darkreader-lock">` at the start of it.

**No config section.** None of these plugins reads `umm-dev.config.mjs`.

| Plugin | What it emits | Runs in |
|---|---|---|
| `headers()` | `_headers`, and Dark Reader's lock tag in each page's head | `vite build` |
| `notFoundPage()` | `404.html` | `vite build` |
| `licences()` | the `virtual:licences` module, and a licences page if asked | dev and build |
| `appIcon()` | `apple-touch-icon.png` and its `<link>`, and `share-card.png` if asked | dev and build |
| `devSplash()` | the splash's markup and stylesheet link in `index.html`, and `brand/uncle-matt-circle.webp` | dev and build |

## `headers(options)`: `_headers`

```ts
headers(options?: {
  immutableAssets?: boolean
  rules?: Record<string, Record<string, string>>
  framedBy?: string[]
  scripts?: boolean | { hosts?: string[]; wasm?: boolean; webAnalytics?: boolean; reportOnly?: boolean }
  darkReaderLock?: boolean
}): Plugin
```

Cloudflare reads a top-level `_headers` file and adds its headers to every static response that
matches, on Workers static assets as on Pages. Pages would send `nosniff` and a referrer policy on
its own; Workers static assets, where the game sites are, sends neither, so the set has both.

| Option | Type | Default | What it does |
|---|---|---|---|
| `immutableAssets` | `boolean` | `false` | Gives each hashed file the build writes under `build.assetsDir` its own year-long immutable cache rule, by name. Never a `/assets/*` pattern (below). |
| `rules` | `Record<string, Record<string, string>>` | `{}` | More path rules, written after the built-in ones. A `/*` entry joins the one `/*` rule (below). |
| `framedBy` | `string[]` | `[]` | Exact `https://` origins that may frame the site beside its own. |
| `scripts` | `boolean` or `ScriptOptions` | `false` | Send the script rule (below). `true` takes its defaults. |
| `darkReaderLock` | `boolean` | `true` | Put `<meta name="darkreader-lock">` in each page's head (below). |

The assets folder is Vite's `build.assetsDir` (default `assets`), read from the config.

**The security headers,** on `/*`:
- `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.
- `Strict-Transport-Security: max-age=31536000`, with no `includeSubDomains` and no `preload`.
- Framing by the site's own origin only: `X-Frame-Options: SAMEORIGIN` and
  `Content-Security-Policy: frame-ancestors 'self'`.
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`. Gamepads,
  fullscreen and the clipboard stay at the browser's default.

**Framed by another site of ours.** `framedBy: ['https://tv.ummgames.com']` lets that origin show
the site in an iframe, as a station airs a game. The `/*` rule then sends
`Content-Security-Policy: frame-ancestors 'self' https://tv.ummgames.com` and no `X-Frame-Options`,
which cannot name another origin; every browser that reads `frame-ancestors` prefers it anyway. Only
exact `https://` origins are taken: no path, no wildcard, no `http://`. Do not use it to keep one
`/*` rule of your own beside the kit's, since Cloudflare drops an earlier rule with the same pattern.

**The script rule.** `scripts: true` adds `script-src`, `object-src` and `base-uri` to the one
`Content-Security-Policy` on `/*`, after `frame-ancestors`:

```
Content-Security-Policy: frame-ancestors 'self'; script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com; object-src 'none'; base-uri 'self'
```

Script then runs only from the site's own files. An HTML injection cannot run script: inline
`<script>`, inline handlers such as `onload="..."`, `javascript:` links, `eval` and
`new Function` are all refused. What each source is for:
- `'self'`: the site's bundle, its chunks and its module workers (`new Worker(new URL(...))`).
- `'wasm-unsafe-eval'`: WebAssembly compiles. Rapier needs it, and so does three.js's meshopt
  decoder, which compiles as soon as it is imported. It allows wasm only, not `eval`.
- `https://static.cloudflareinsights.com`: Cloudflare's Web Analytics beacon. Cloudflare writes its
  `<script>` tag into every HTML page it proxies when Web Analytics is on, so the built HTML does
  not show it; the live page does.
- `object-src 'none'` and `base-uri 'self'`: no plugins, and no `<base>` that moves the site's
  relative script URLs to another host.

| `ScriptOptions` | Type | Default | What it does |
|---|---|---|---|
| `hosts` | `string[]` | `[]` | More exact `https://` origins scripts may load from, such as an SDK's. No path, no wildcard, no keyword. |
| `wasm` | `boolean` | `true` | `false` drops `'wasm-unsafe-eval'`, for a site with no WebAssembly. |
| `webAnalytics` | `boolean` | `true` | `false` drops the beacon's origin, for a site with Web Analytics off. |
| `reportOnly` | `boolean` | `false` | Send the rule as `Content-Security-Policy-Report-Only` instead. The browser logs each script it would refuse and runs it anyway; `frame-ancestors` stays enforced. |

**Off by default.** Every game takes the kit's `main`, so a default reaches every site on its next
update. A site that needs inline script, an inline handler, `eval` or a `blob:` worker breaks
under the rule, and the build cannot tell: Cloudflare adds the beacon at the edge, and a page may
build `new Function` at run time. Turn it on per site, after checking:
1. `vite build`, then serve `dist/` with the rule's header and play the game with the console
   open. Any `Refused to ...` line is a source the rule must name or the code must lose.
2. Or ship `scripts: { reportOnly: true }` first and read the live console, then drop
   `reportOnly`.

```js
// A site that loads an SDK from its host, and has no WebAssembly.
plugins: [headers({ scripts: { hosts: ['https://sdk.example.com'], wasm: false } })]
```

**Not covered:** `blob:` workers and inline script have no option, on purpose. Move a `blob:`
worker into its own file (`new Worker(new URL('./x.worker.ts', import.meta.url))`), and inline
script into a module. `connect-src`, `img-src` and `style-src` stay open: none of them stops
injected script, and a wrong one breaks the game.

**What the Worker answers itself.** `_headers` reaches only the static files. A page or API route
the site Worker's script answers goes out without these headers unless the script adds them: copy
`worker/security-headers.ts` ([runtime.md](runtime.md#security-headersts)), give its
`securityHeaders()` the same `framedBy`, `scripts` and `rules`, and wrap each response in
`withSecurityHeaders`. The kit's tests hold that file to this plugin's `/*` rules.

**For the site build only.** Leave `headers()` out of a portal build: the portal hosts the files
and sends its own headers, and `portalCheck` fails a build that carries a `_headers`
([portal.md](portal.md)). `target: 'portal'` and `frameAncestors`, removed in 0.2.0, still throw
when the config loads, so an old config fails rather than ships headers that refuse the frame.

**The cache rule.** `immutableAssets: true` writes one rule per hashed file the build wrote
under `assets/`, each `Cache-Control: public, max-age=31536000, immutable`. A hashed file has an
8-character content hash before its extension (`index-CGx80H_5.js`).

**Why one rule per file, not `/assets/*`.** Cloudflare puts `_headers` rules on a 404 as well as
on a file it serves, and no rule can match by status. A pattern rule therefore marks a missing
file's 404 immutable, and the browser keeps that 404 for a year. On 2026-12-05 a page loaded while
a deploy was reaching the edge: the new `index.html` asked for the new main script, the answer
was a 404 with the immutable header (most likely from an edge still on the old version, which has
no such file), and the page stayed blank until a forced reload. A rule that names a file is
written by the version that holds the file, so a name that version does not have matches no cache
rule. Its 404 gets the `/*` security headers and no long cache, and the next load asks again.

**At most 100 rules.** Cloudflare reads 100 `_headers` rules. `/*` and the game's own `rules`
come first, and the hashed files fill the rest: entry chunks first, then other scripts and
styles, then the rest, larger first. The files left over keep the default cache, which
revalidates with an ETag (a 304, no body), and the build warns with their names. A file under
`assets/` with no hash, such as one copied from `public/assets/`, keeps the default cache too.

**What a game must not do instead:** add `/assets/*` with a long `Cache-Control` to `rules`.
That brings the 404 back, so since 0.25.0 the config fails: a pattern rule over the assets
(`/*`, `/assets/*`, `/assets/:name`) whose `Cache-Control` says `immutable` or a `max-age` or
`s-maxage` over a day (86400) throws when the config loads. A day or less, a rule naming one file,
and patterns over other folders are the game's own call.

**One `/*` rule.** Cloudflare keeps one rule per pattern, so a second `/*` block would drop the
security headers. A game's `rules['/*']`, such as `{ 'X-Robots-Tag': 'noindex' }` on an unlisted
site, joins the kit's `/*` rule and takes none of the 100. Where it names a header the kit sends,
the game's value wins, as it did before 0.25.0; `framedBy` and `scripts` are the safer ways to
change the framing and script policy.

**Night mode kept off the page.** Brave's Night Mode on iPhone is the Dark Reader library. It
repaints the colours in a page's styles and leaves pictures and canvases alone, so a game's menus
and buttons turn brown and olive over an unchanged scene. Dark Reader leaves a page alone when its
head holds `<meta name="darkreader-lock">`, so `headers()` puts that tag first in the head of every
page Vite builds, and `notFoundPage()` writes it into its own. It is no header, but every site build
already calls `headers()`, so no game needs a line for it.
- A page that already has the tag gets no second one.
- Pages Vite does not build, such as an `.html` file in `public/` or a page a Worker answers, need
  the tag by hand. So does `notFoundPage({ html })`. `hasDarkReaderLock(html)` says whether a page has it.
- The page from `licences({ page })` goes without, on purpose: it is plain text, and night mode helps.
- The dev server's pages do not have it: try night mode on a build.
- `darkReaderLock: false` leaves it out, for a site that night mode suits.

**Left out on purpose:**
- **COOP and COEP.** They break cross-origin assets unless every host opts in.
- **The rest of a full Content-Security-Policy** (`default-src`, `connect-src`, `img-src`,
  `style-src`). A wrong policy breaks the game, and none of them stops injected script. The script
  rule is the part that does, and it is opt-in (above).

```js
plugins: [headers({ immutableAssets: true, rules: { '/levels/*': { 'Cache-Control': 'no-cache' } } })]
```

```
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000
  X-Frame-Options: SAMEORIGIN
  Content-Security-Policy: frame-ancestors 'self'
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
/assets/index-yBffvZFW.js
  Cache-Control: public, max-age=31536000, immutable
/assets/level-Cq3RmT0a.js
  Cache-Control: public, max-age=31536000, immutable
/levels/*
  Cache-Control: no-cache
```

## `notFoundPage(options)`: `404.html`

```ts
notFoundPage(options?: NotFoundOptions): Plugin
```

Without a top-level `404.html`, Pages answers any unknown path with status 200 and the game, so a
typo'd link looks like a working one and a crawler indexes every path as the game. This page is
plain HTML with no script, works in light and dark, and carries
`<meta name="robots" content="noindex" />`. It is emitted by the build, so a build with
`publicDir: false` has it too.

| Option | Type | Default | What it does |
|---|---|---|---|
| `title` | `string` | `'Not found'` | The tab's title. |
| `heading` | `string` | `'There is nothing at this address'` | The `<h1>`. |
| `message` | `string` | `'The link may have a typo in it, or the page has moved.'` | The line under it. |
| `homeHref` | `string` | `'/'` | Where the link goes. |
| `homeLabel` | `string` | `'Back to the game'` | The link's text. |
| `html` | `string` | none | A whole page of your own, used as given. The other options are then ignored. |

Every value but `html` is HTML-escaped.

```js
plugins: [notFoundPage({ homeLabel: 'Play the game' })]
```

```js
import fs from 'node:fs'
plugins: [notFoundPage({ html: fs.readFileSync('src/404.html', 'utf8') })]
```

## `licences(options)`: third-party notices

```ts
licences(options?: LicencesOptions): Plugin
```

The plugin reads the game's `package.json` `dependencies`, the packages that ship in the bundle
(devDependencies never do). For each one it collects, from `node_modules/<name>/`:
- the version;
- the `license` field;
- every `LICENSE`, `LICENCE`, `COPYING` and `NOTICE` file (bare, `.md` or `.txt`), licences first.

The game imports the list:

```js
import { LICENCES } from 'virtual:licences'
// [{ name: 'ms', version: '2.1.3', licence: 'MIT', text: 'The MIT License (MIT)...' }], sorted by name
```

| Option | Type | Default | What it does |
|---|---|---|---|
| `fallbackDir` | `string` | `'licences'` | The folder, relative to Vite's root, for licence files a package leaves out. |
| `include` | `string[]` | `[]` | Packages to list beyond `dependencies`. Each must be at `node_modules/<name>`. |
| `exclude` | `string[]` | `[]` | Dependencies to leave out, such as a types-only package. |
| `module` | `string` | `'virtual:licences'` | The virtual module's id. |
| `page` | `string` or `false` | `false` | Also emit the list as a static page with this file name, such as `licences.html`. |
| `pageTitle` | `string` | `'Licences'` | The page's `<title>` and `<h1>`. |
| `pageIntro` | `string` | none | A line of text above the list. |
| `text` | `string` or `false` | `false` | Also emit the list as plain text with this file name, such as `notices.txt`. Build only. |
| `textHeader` | `string` | none | The text file's first lines: the game's name and copyright. |
| `textIntro` | `string` | `'This game uses these packages.'` | The line after the header; `''` for none. |

**A notices file beside the game.** Some licences ask that their notice travel with every copy.
three.js's MIT licence is one: its notice is a comment in the source, and the minifier drops
it from the bundle. `text` writes every shipped package's notice into one plain file at the top of
the build, read from `node_modules` like the rest, so three.js's comes with it whenever `three`
is a dependency. Put the plugin in both builds, the site's and the portal's, so both ship it.

```js
// Both builds: notices.txt at the top of dist/ and of dist-portal/.
licences({ text: 'notices.txt', textHeader: 'My Game\nCopyright (c) 2026 My Studio. All rights reserved.' })
```

```
My Game
Copyright (c) 2026 My Studio. All rights reserved.

This game uses these packages.

------------------------------------------------------------------------
three 0.185.1 (MIT)

The MIT License

Copyright © 2010-2026 three.js authors
...
```

**Code copied from the kit** (`runtime/`, through `umm-dev copy`) ships too, under the kit's MIT
licence. The kit is a devDependency, so list it by hand: `include: ['@ummgames/dev']` adds its
`LICENSE`.

**A package with no licence file.** Add the text yourself as
`<fallbackDir>/<scope>-<name>.LICENSE`: `@scope/pkg` is `licences/scope-pkg.LICENSE`. A
dependency with neither a licence file nor a fallback fails the build, so a new dependency cannot
ship without its notice. So does a dependency with no `license` field, even with a fallback file.

**Types.** Declare the module once in the game:

```ts
declare module 'virtual:licences' {
  export const LICENCES: import('@ummgames/dev/vite').Licence[]
}
```

```js
plugins: [licences({ page: 'licences.html', pageIntro: 'This game uses these packages.' })]
```

```js
// Fallback notices kept in legal/, and a types-only dependency left out.
// legal/scope-pkg.LICENSE holds the text for @scope/pkg, whose tarball has none.
plugins: [licences({ fallbackDir: 'legal', exclude: ['@types/three'] })]
```

## `appIcon(options)`: the home-screen icon and the share card

```ts
appIcon(options: AppIconOptions): Plugin
```

The plugin draws `apple-touch-icon.png` (180 px) from the game's SVG at build time, so no PNG is
committed and the icons cannot drift. It:
- serves the icon from memory in dev, and redraws it when the SVG changes;
- emits it at the build's root;
- adds `<link rel="apple-touch-icon">` at the end of `<head>`. With `base: './'` the `href` is
  relative.

**The share card.** With `shareCard` set, the plugin also draws `share-card.png` at 1200 x 630:
the icon's ground over the whole card, the icon centred on it at 420 px. The plugin writes no
`og:image` tag. The game's own tag names the card, at an absolute URL:

```html
<meta property="og:image" content="https://<your site>/share-card.png" />
```

**What the SVG reader takes:**
- a square `viewBox` from `0 0`;
- exactly one `<rect>`, which is the ground;
- `<path>`s of straight lines (`M L H V Z`, absolute or relative), each with `fill="#rrggbb"`.

Anything else, such as a curve, an arc, a `<circle>`, a `<polygon>`, a `<g>` or a `transform`,
fails the build rather than drawing a wrong picture. Later paths paint over earlier ones.

| Option | Type | Default | What it does |
|---|---|---|---|
| `svg` | `string` | required | The icon's SVG, relative to Vite's root or absolute. |
| `fileName` | `string` | `'apple-touch-icon.png'` | The icon's file name. |
| `size` | `number` | `180` | The icon's size in px. |
| `link` | `boolean` | `true` | Add the `<link rel="apple-touch-icon">`. |
| `shareCard` | `boolean`, or `{ fileName?, width?, height?, mark? }` | `false` | Also draw the share card. `true` takes `share-card.png`, 1200, 630, 420. |

```js
plugins: [appIcon({ svg: 'icon.svg' })]
```

```js
// A square card for a client that crops square, under another name.
plugins: [appIcon({ svg: 'src/art/icon.svg', shareCard: { fileName: 'card.png', width: 800, height: 800, mark: 480 } })]
```

## `devSplash(options)`: the loading splash's page

```ts
devSplash(options?: DevSplashOptions): Plugin
```

The Uncle Matt Makes splash is two halves. `runtime/boot/dev-splash.ts` and `dev-splash.css`
are copied into the game (`umm-dev copy boot`) and drive markup already in the page. This plugin
writes that markup, so the game keeps no copy of it. It:
- puts the `#dev-splash` block first in `<body>`, with one sizer per word, built from the game's
  name. It is in the served HTML, so it is up from the first paint;
- links the game's copy of `dev-splash.css` at the end of `<head>`. It runs before Vite reads the
  page, so the stylesheet is bundled like the game's own;
- serves the brand portrait in dev, emits it in the build, and names it on the `<img>` as
  `data-src`, which the runtime loads. The kit carries the portrait, so the game does not.

The runtime reads its words from the sizers and its portrait from `data-src` when the game
passes neither, so the game names itself once, here. See
[runtime.md, adopting the splash](runtime.md#adopting-the-splash).

| Option | Type | Default | What it does |
|---|---|---|---|
| `game` | `string` | none | The game's name, typed just before the last word: `splashWords(game)`. |
| `words` | `string[]` | `SPLASH_WORDS` | The whole word list instead. Passing it with `game` throws. |
| `portrait` | `boolean` or `string` | `true` | `true`: the kit's portrait. A path, relative to Vite's root or absolute: the game's own image. `false`: no portrait and no `<img>`. |
| `portraitPath` | `string` | `'brand/<its file name>'` | Where the portrait is served and emitted, under the base. `brand/uncle-matt-circle.webp` for the kit's. |
| `css` | `string` or `false` | `'/src/boot/dev-splash.css'` | The href of the game's copy of the stylesheet, where `umm-dev copy boot` puts it. `false` links none. |
| `url` | `string` | none | A line under the bar, such as the label's site, each `.` in amber. |
| `note` | `string` | none | The game's own HTML under the lockup: what it is about, its controls. Written as given, unescaped, so it comes from the game's config, never from a player. Styled by `dev-splash.css` (below). |
| `loading` | `string` | none | A word over the bar, such as `Loading`, with dots that count up, so the bar does not read as another underline. |
| `page` | `string` | `'index.html'` | The page that gets the splash, relative to Vite's root. Other pages are left alone. |

**A page that has its own splash keeps it.** If the page already has an element with
`id="dev-splash"`, the plugin adds no markup; if it already names the stylesheet, it adds no link.
So a game with hand-written markup can add the plugin before deleting its own.

**A portrait in `public/` wins.** If the game keeps a file at `public/<portraitPath>`, the plugin
neither serves nor emits its own, and Vite serves and copies the game's.

```js
// vite.config.mjs
import { devSplash } from '@ummgames/dev/vite'

export default defineConfig({ plugins: [devSplash({ game: 'My Game', url: 'example.com' })] })
```

`dist/index.html` gains, first in `<body>`:

```html
<div id="dev-splash" role="status" aria-label="Uncle Matt Makes: Games. Loading.">
  <div class="dev-splash__lockup">
    <img class="dev-splash__portrait" alt="" width="384" height="384" decoding="async" data-src="/brand/uncle-matt-circle.webp" />
    <h1 class="dev-splash__mark">
      Uncle Matt Makes:
      <span class="dev-splash__blank" aria-hidden="true">
        <span class="dev-splash__sizer">stuff</span>
        …
        <span class="dev-splash__sizer">mistakes</span>
        <span class="dev-splash__sizer">My Game</span>
        <span class="dev-splash__sizer">Games</span>
        <span class="dev-splash__line"><span class="dev-splash__typed"></span><span class="dev-splash__caret"></span></span>
      </span>
      <span class="visually-hidden">Games</span>
    </h1>
  </div>
  <div class="dev-splash__bar" aria-hidden="true"><div class="dev-splash__fill"></div></div>
  <p class="dev-splash__url">example<span>.</span>com</p>
</div>
```

**A note** fades in just after the lockup, and the page keeps clear of the bar while it shows.
`dev-splash.css` styles what goes in it: `<p>` lines, `<kbd>` keycaps, and a
`<ul class="dev-splash__controls">` whose `<li>` items wrap between items, never inside one. Mark a
line `dev-splash__keys` to show it only with a mouse and keys, or `dev-splash__touch` to show it
only on a touch screen (`hover: none` and `pointer: coarse`); the page has no script yet, so a
gamepad can't be told apart. A game's copy of the stylesheet from before 0.13.0 has none of this:
copy it again.

```js
// What the game is, its controls by device, and "Loading" over the bar.
devSplash({
  game: 'My Game',
  loading: 'Loading',
  note: `<p>A robot who loves games.</p>
<ul class="dev-splash__controls dev-splash__keys"><li><kbd>Space</kbd> jump</li><li><kbd>Mouse</kbd> look</li></ul>
<ul class="dev-splash__controls dev-splash__touch"><li>Tap JUMP</li></ul>`,
})
```

```js
// The kit's words only, no portrait, the stylesheet linked by the page itself.
plugins: [devSplash({ portrait: false, css: false })]
```

## `refuseForeign(req, res)`: a dev server's write endpoints

A game's own dev plugins often write: an editor saves a level, a tuning panel saves its numbers,
a button starts a build. Any page open in another tab of the same browser can POST to
`localhost` too. A cross-site `fetch` with a text body needs no preflight, so the browser sends
it and only hides the answer, and the file is already written. Put `refuseForeign` first in every
handler that writes or starts something:

```ts
import { refuseForeign } from '@ummgames/dev/vite'

export function levelSave(): Plugin {
  return {
    name: 'level-save',
    configureServer(server) {
      server.middlewares.use('/__save-level', (req, res) => {
        if (refuseForeign(req, res)) return
        // read the body and write the file
      })
    },
  }
}
```

| Export | What it does |
|---|---|
| `foreignRequest(headers)` | Why the request is refused, such as `foreign origin https://evil.test` or `cross-site request (sec-fetch-site: cross-site)`; null when it may write. |
| `refuseForeign(req, res)` | Answers `403` with `refused: <why>` and returns true for a foreign request; returns false and writes nothing otherwise. |

**The rule.**
- `Sec-Fetch-Site` other than `same-origin` or `none` is refused.
- `Origin` whose host differs from the request's `Host`, case aside, is refused. So is
  `Origin: null` (a sandboxed frame, a `file://` page).
- A request with neither header passes: no browser page sent it (curl, a script, a test).
- The page's own requests pass on any host it was opened on (`localhost:5173`, or the machine's
  LAN address), because `Origin` is compared with `Host`, not with a list.

**`Host` is not checked here.** Vite's `server.allowedHosts` already refuses a `Host` it does not
know, which closes DNS rebinding. A server outside Vite checks `Host` itself first, as
`umm-dev questions` does.

## Helpers and constants

Each plugin's logic is exported for tests and scripts.

| Export | What it is |
|---|---|
| `securityHeaders()` | The `/*` headers, as name to value. |
| `headersFile(options?)` | The text of `_headers`. Takes `assetsDir`, and `immutableFiles`: the output paths to give a cache rule each. |
| `pickImmutable(bundle, assetsDir, room)` | The bundle's hashed files, best first: `{ files, left }`, `room` of them in `files`. |
| `hashedAsset(assetsDir?)` | The `RegExp` a hashed file name under `assetsDir` matches. |
| `unhashedUnderAssets(fileNames, assetsDir?)` | The names under `assetsDir` with no content hash. Deprecated: nothing in the kit uses it since 0.22.0; to be removed at the next breaking release. |
| `scriptPolicy(options?)` | The script rule's directives, as `scripts` writes them after `frame-ancestors`. |
| `HEADERS_FILE`, `HSTS`, `IMMUTABLE_CACHE`, `PERMISSIONS_POLICY`, `REFERRER_POLICY`, `WEB_ANALYTICS` | `'_headers'` and the header values above. |
| `MAX_HEADER_RULES` | `100`, the most rules Cloudflare reads from `_headers`. |
| `DARK_READER_LOCK`, `hasDarkReaderLock(html)` | Dark Reader's lock tag, and whether a page's HTML holds it outside any comment. |
| `notFoundHtml(options?)`, `NOT_FOUND_FILE` | The 404 page's text, and `'404.html'`. |
| `collectLicences(root, options?)` | The licence list for the game at `root`. Throws on a dependency with no notice. |
| `fallbackName(pkg)` | `@scope/name` to `scope-name.LICENSE`. |
| `licencesHtml(list, { title?, intro? })`, `LICENCES_MODULE` | The licences page's text, and `'virtual:licences'`. |
| `licencesText(list, { header?, intro? })` | The notices file's text. |
| `parseIconSvg(svg)`, `pathPoints(d)` | The SVG reader, and one path's points. |
| `rasterize(icon, size)`, `rasterizeCard(icon, width, height, mark)` | RGB pixels, row by row. |
| `appleTouchIconPng(svg, size?)`, `shareCardPng(svg, size?)` | The PNGs as `Buffer`s. |
| `encodePng(img, { level? })` | A minimal PNG encoder: 8-bit, no interlace. |
| `APPLE_TOUCH_ICON`, `APPLE_TOUCH_SIZE`, `SHARE_CARD`, `SHARE_CARD_SIZE` | `'apple-touch-icon.png'`, `180`, `'share-card.png'`, `{ width: 1200, height: 630, mark: 420 }`. |
| `splashWords(game, words?)` | The kit's words with `game` just before the last. The same rule as the runtime's. |
| `splashMarkup({ words?, portraitSrc?, url?, note?, loading? })` | The `#dev-splash` block. No `<img>` without `portraitSrc`. |
| `injectSplash(html, { words?, portraitSrc?, url?, note?, loading?, css? })` | The page with the link and the markup added, unless it has them. |
| `SPLASH_WORDS`, `SPLASH_PORTRAIT`, `SPLASH_PORTRAIT_FILE`, `SPLASH_CSS` | The kit's words (the runtime's), `'brand/uncle-matt-circle.webp'`, the portrait's path on disk, `'/src/boot/dev-splash.css'`. |

**Testing a D1 board.** `createD1(options?)` from `@ummgames/dev/testing` is a D1 binding over
`node:sqlite`, with the game's migrations applied. See [board.md](board.md#created1options-in-ummgamesdevtesting).

**Testing the built headers.** `headersFor(dist, pathname)` from `@ummgames/dev/testing` gives the
headers Cloudflare Pages would send for `pathname` from `dist/_headers`: every matching rule, in
order, with names lower-cased. It reads splats only, not placeholders, and gives `{}` when the
build has no `_headers`.

```js
import { headersFor } from '@ummgames/dev/testing'

expect(headersFor('dist', '/')['x-frame-options']).toBe('SAMEORIGIN')
expect(headersFor('dist', '/assets/index-CGx80H_5.js')['cache-control']).toContain('immutable')
expect(headersFor('dist', '/assets/nope.js')['cache-control']).toBeUndefined()
```

## How it works

- **`headers` and `notFoundPage`** emit one asset each in `generateBundle`, and do nothing in dev.
  `headers` builds its text once when the config loads, so a bad option throws before the build.
- **The cache rules** come from the bundle in `headers`' `generateBundle`, which runs after the
  other plugins' (`enforce: 'post'`), so their hashed files are named too. Files Vite copies from
  `public/` are not in the bundle and keep the default cache.
- **`licences`** reads `node_modules` once per config, the first time the module or the page is
  asked for. A dependency added while the dev server runs needs a restart.
- **`appIcon`** draws each PNG once and keeps it in memory. In dev it answers `<base><fileName>`
  and `/<fileName>` itself.
- **`devSplash`** changes the page in a `pre` `transformIndexHtml`, before Vite reads its links,
  in dev and build alike. In dev it answers `<base><portraitPath>` and `/<portraitPath>` from
  the file; in a build it emits the file in `generateBundle`. It checks the portrait exists when
  the config loads. Its word list is a copy of the runtime's, and a test keeps the two equal.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| A page stays blank after a deploy, and a forced reload fixes it; the script's 404 carries `immutable` | A `/assets/*` rule with a long `Cache-Control`, from a kit before 0.22.0 or the game's own `rules`, cached a 404 from the deploy window. | Take 0.22.0 and drop any `/assets/*` cache rule from `rules`. `curl -sI https://<site>/assets/nope.js` must show no `immutable`. |
| `_headers holds 100 rules, so <n> hashed files keep the default revalidating cache: ...` | The build wrote more hashed files than the rules left after `/*` and `rules`. | Nothing breaks: those files revalidate on each load. Fewer `rules`, or fewer, larger files, give them the long cache. |
| `headers: "<name>" is not a hashed file under assets/, so it cannot be cached immutable` | `headersFile({ immutableFiles })` got a name with no content hash, a pattern, or a leading `/`. | Pass output paths such as `assets/index-CGx80H_5.js`. |
| `headers: <n> rules, but Cloudflare reads only 100` | `rules` and `immutableFiles` together pass 100. | Give fewer. The plugin trims `immutableFiles` itself; this comes from `rules` alone, or from `headersFile`. |
| `headers: rule /assets/* caches for longer than a day (...)` | A pattern rule over the assets with `immutable` or a long `max-age`, which Cloudflare would put on a 404 too. | Drop the rule and pass `immutableAssets: true`, which names each hashed file. |
| `headers: headersFile ignores immutableAssets since 0.22.0` (a warning) | A game calls `headersFile({ immutableAssets })` itself, so its `_headers` has no cache rules. | Use the `headers()` plugin, or pass `immutableFiles`. |
| `headers: target was removed in 0.2.0; _headers is for the site build only` (or `frameAncestors`) | A config from before 0.2.0, for a build another origin frames. | Drop `headers()` from that build and write its `_headers` yourself. Keep `headers()` in the site build. |
| `headers: scripts.hosts takes exact https:// origins, not "<host>"` | A host with a path, a wildcard, `http://`, or a keyword such as `'unsafe-inline'`. | Name the exact origin. Inline script has no option: move it into a module. |
| `headers: scripts takes hosts, wasm, webAnalytics, reportOnly, not <name>` | An unknown option, often a typo. | Use one of the four. |
| The page is blank, and the console says `Refused to execute inline script` or `Refused to evaluate a string as JavaScript` | `scripts` is on and the page runs inline script, an inline handler, `eval` or `new Function`. | Move the script into a module, or the handler into the bundle. Turn `scripts` off until it is gone. |
| `Refused to create a worker from 'blob:...'` | A library builds its worker from a `blob:` URL. | Give the worker its own file, or leave `scripts` off. |
| `Refused to compile or instantiate WebAssembly module` | `scripts: { wasm: false }` on a site that compiles wasm. | Drop `wasm: false`. |
| `Refused to load the script 'https://static.cloudflareinsights.com/...'` | `webAnalytics: false` on a site Cloudflare adds the beacon to. | Drop `webAnalytics: false`, or turn Web Analytics off for the site. |
| The menus turn brown or olive in Brave on iPhone, and the scene does not | Night Mode is on, and the page has no `darkreader-lock` tag: a build from before 0.39.0, `darkReaderLock: false`, or a page Vite did not build. | Take 0.39.0 and deploy, or put the tag in that page's head. |
| `bad _headers text: "<text>"` | A rule's path, name or value is empty or holds a newline. | Fix the `rules` entry. |
| `<name> ships no licence file or no "license": add licences/<name>.LICENSE` | A dependency has no notice file, or no `license` field. | Add the fallback file. If the `license` field is what is missing, `exclude` it and list its notice yourself. |
| `ENOENT: no such file or directory, open '...node_modules/<name>/package.json'` | An `include` entry is not installed at `node_modules/<name>`, as with a transitive dependency under pnpm. | Make it a direct dependency, or leave it out. |
| `Cannot find module 'virtual:licences'` in `tsc` | The module has no declaration. | Add the `declare module` block above. |
| `app-icon: path command "C" is not a straight line ("<d>")` | A path has a curve or an arc. | Flatten it to straight lines. |
| `app-icon: a square viewBox from 0 0 is expected, got "0 0 64 32"` | The `viewBox` is not square, or does not start at `0 0`. | Make it square from `0 0`. |
| `app-icon: one <rect> (the ground) expected, found <n>` | No ground, or more than one `<rect>`. | Keep one `<rect>`; draw the rest as paths. |
| `app-icon: a fill must be #rrggbb, got #000` | A short, named or missing fill. | Write six hex digits. |
| `app-icon: "<g>" is not read here` | A group, circle, ellipse, polygon, polyline or transform. | Flatten it to paths. |
| `ENOENT ... icon.svg` | `svg` is not relative to Vite's root. | Fix the path, or pass an absolute one. |
| `dev-splash: no portrait at <path>` | `portrait` names a file that is not there. | Fix the path, or drop the option for the kit's. |
| `dev-splash: pass game or words, not both` | Both options are set. | Keep one. |
| Two splashes, or the game's name missing from the blank | The page still has its own `#dev-splash` (the plugin then adds none), or the game still passes its own `words`. | Delete the hand-written block and the `words` option. |
| The splash shows unstyled | `css` does not match where the game's copy of `dev-splash.css` is. | Pass `css` with the page's href for it, such as `'/src/ui/dev-splash.css'`. |
| The portrait never shows | The game passes `portraitUrl` to `startDevSplash`, or the runtime copy is from before 0.7.0 and does not read `data-src`. | Drop `portraitUrl`, or take the new copy (`umm-dev drift`). |

## For agents

- **Test the right build.** `headers`, `notFoundPage` and the icon files exist only in
  `vite build` output. Check `dist/`, never the dev server.
- **Never commit `apple-touch-icon.png`, `share-card.png`, `_headers` or `404.html`** to
  `public/`. The plugins make them, and the built file silently replaces a committed one, so an
  edit to it never ships. Change the plugin's options instead.
- **Never add a `/assets/*` cache rule** to `rules`. Cloudflare puts it on a 404 too.
- **After a deploy, check a missing asset:** `curl -sI https://<site>/assets/nope.js` shows the
  security headers and no `immutable`.
- **Add a dependency, add its notice.** If the build fails on a licence, add the fallback file the
  error names. Never `exclude` a package that ships in the bundle.
- **Keep the icon SVG in the reader's subset.** If an edit adds a curve or a group, flatten it;
  do not replace the plugin with a committed PNG.
- **Keep the splash in one place.** With `devSplash`, the game's name lives in its options only:
  no hand-written `#dev-splash` block, no word list in the game's code, no portrait in `public/`.
- **Turn `scripts` on only after the game boots under it** with the console open, from the built
  `dist/`, never the dev server: Vite's dev server runs inline script the rule would refuse. Never
  add a host to make a console error go away without knowing what loads from it.
- **Check your own work:** run `vite build`, then read `dist/_headers`, check `dist/404.html`
  exists, and check `dist/index.html` has one `apple-touch-icon` link.
