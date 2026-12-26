// @ts-check
/**
 * Cloudflare's `_headers` file: security headers on every path, and a year-long cache on hashed
 * output. Workers static assets and Pages both read it.
 *
 * - **`nosniff` and a referrer policy.** Pages sends these by default, but Workers static assets,
 *   where every game site is served, sends neither. A site went without them until 2026-11-08.
 *
 * - **Strict-Transport-Security**, one year. No `includeSubDomains` or `preload`: both bind
 *   hostnames a game does not own the list of.
 * - **Framing.** The build may be framed by its own origin only: `X-Frame-Options: SAMEORIGIN`
 *   and CSP `frame-ancestors 'self'`. A CSP holding only `frame-ancestors` restricts nothing else.
 *   `framedBy` names other exact origins that may frame the site too, such as a station that airs
 *   it; then `X-Frame-Options` is left out, because it cannot name another origin.
 * - **Permissions-Policy** denying what a game never asks for: camera, microphone, geolocation,
 *   payment, USB. Gamepads, fullscreen and the clipboard stay at the browser's default.
 *
 * - **A script rule, when a site turns it on** (`scripts`). `script-src` allows the site's own
 *   files, WebAssembly and Cloudflare's Web Analytics beacon, which Cloudflare writes into every
 *   page it proxies; `object-src 'none'` and `base-uri 'self'` close the other ways in. Inline
 *   script, inline handlers (`onload="..."`), `eval` and `blob:` workers stop running, so an
 *   HTML injection cannot run script. Off by default: many sites take the kit's `main`, and a
 *   page that needs any of those goes blank. `reportOnly` sends it as Report-Only first.
 *
 * Left out on purpose: COOP and COEP (they break cross-origin assets unless every host opts in)
 * and the rest of a full Content-Security-Policy (`connect-src`, `img-src`, `style-src`: a
 * wrong one is a broken game, and none of them stops injected script).
 *
 * The cache rule names each hashed file the build wrote, one rule per file, never `/assets/*`.
 * Cloudflare applies `_headers` to a 404 as well, so a pattern rule caches a missing file's 404
 * for a year. That happened on 2026-12-05: a page loaded while a deploy reached the edge got a
 * 404 for its main script, marked immutable, and stayed blank until a forced reload. A file
 * named in its own rule exists in the version that wrote the rule, so a name the build did not
 * write matches no cache rule and keeps Cloudflare's revalidating default.
 *
 * Cloudflare reads at most 100 rules. The `/*` rule and the game's own come first; the hashed
 * files fill the rest, entry chunks first, then scripts and styles, then the rest by size. The
 * files left over keep the default cache, which revalidates with an ETag.
 *
 * There is one `/*` rule. A game's own `rules['/*']` joins it, because Cloudflare keeps only one
 * rule for a pattern, so a second `/*` would drop the security headers. Where the game's rule
 * names a header the kit sends, the game's value wins, as it always has. A game's own pattern rule under `assets/` (or `/*`) with a cache longer than a day is
 * refused, for the 404 above.
 *
 * The plugin also puts Dark Reader's lock tag in each page's head (`night-mode.mjs`). It is no
 * header, but it is the same kind of thing: what every deployed page must say. It rides here because
 * every site build already calls `headers()`, so no game has to add a line, or can forget one.
 */
import { hasDarkReaderLock } from './night-mode.mjs'

export const HEADERS_FILE = '_headers'
/** The most rules Cloudflare reads from `_headers`, on Workers static assets as on Pages. */
export const MAX_HEADER_RULES = 100
export const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable'
export const HSTS = 'max-age=31536000'
export const REFERRER_POLICY = 'strict-origin-when-cross-origin'
export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
/** Where Cloudflare's Web Analytics beacon loads from. Cloudflare adds its tag to proxied pages. */
export const WEB_ANALYTICS = 'https://static.cloudflareinsights.com'
/** The longest cache, in seconds, a game's own pattern rule over the assets may ask for. */
const MAX_PATTERN_CACHE = 86400

/**
 * Header name to value for every path of the build.
 * @returns {Record<string, string>}
 */
export function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': REFERRER_POLICY,
    'Strict-Transport-Security': HSTS,
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': "frame-ancestors 'self'",
    'Permissions-Policy': PERMISSIONS_POLICY,
  }
}

/**
 * @typedef {object} HeadersOptions
 * @property {boolean} [immutableAssets] The plugin's switch: cache each hashed file the build
 *   writes under `assetsDir` for a year, by name. `headersFile` reads `immutableFiles` instead.
 * @property {readonly string[]} [immutableFiles] Output paths such as `assets/index-AbCd_-12.js`,
 *   each given its own year-long immutable rule. Each must carry a content hash.
 * @property {string} [assetsDir] Default `assets`, Vite's `build.assetsDir`.
 * @property {Readonly<Record<string, Readonly<Record<string, string>>>>} [rules]
 *   More rules, path pattern to headers, after the built-in ones. A `/*` entry joins the one `/*`
 *   rule, and its value wins where it names a header the kit sends.
 * @property {readonly string[]} [framedBy] Exact `https://` origins that may frame the site, beside
 *   its own.
 * @property {boolean | ScriptOptions} [scripts] Send the script rule. Default false.
 * @property {boolean} [darkReaderLock] The plugin's switch: put `<meta name="darkreader-lock">` in
 *   each page's head, so a browser's night mode leaves the colours alone. Default true.
 */

/**
 * @typedef {object} ScriptOptions
 * @property {readonly string[]} [hosts] More exact `https://` origins scripts may load from.
 * @property {boolean} [wasm] Allow WebAssembly (`'wasm-unsafe-eval'`). Default true.
 * @property {boolean} [webAnalytics] Allow Cloudflare's Web Analytics beacon. Default true.
 * @property {boolean} [reportOnly] Send the rule as `Content-Security-Policy-Report-Only`, so the
 *   browser logs what it would block and blocks nothing. Default false.
 */

/** `https://host` or `https://host:port`, nothing more: no path, no wildcard, no scheme but https. */
const ORIGIN =
  /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:\d{1,5})?$/

const SCRIPT_KEYS = ['hosts', 'wasm', 'webAnalytics', 'reportOnly']

/**
 * The script rule's directives: `script-src`, `object-src 'none'` and `base-uri 'self'`.
 * @param {ScriptOptions} [options]
 * @returns {string}
 */
export function scriptPolicy(options = {}) {
  const extra = Object.keys(options).filter((k) => !SCRIPT_KEYS.includes(k))
  if (extra.length > 0) {
    throw new Error(`headers: scripts takes ${SCRIPT_KEYS.join(', ')}, not ${extra.join(', ')}`)
  }
  const { hosts = [], wasm = true, webAnalytics = true } = options
  for (const host of hosts) {
    if (!ORIGIN.test(host)) {
      throw new Error(
        `headers: scripts.hosts takes exact https:// origins, not ${JSON.stringify(host)}`,
      )
    }
  }
  const src = ["'self'"]
  if (wasm) src.push("'wasm-unsafe-eval'")
  if (webAnalytics) src.push(WEB_ANALYTICS)
  src.push(...hosts)
  return `script-src ${src.join(' ')}; object-src 'none'; base-uri 'self'`
}

/**
 * `scripts` as options, or null when the rule is off.
 * @param {unknown} scripts
 * @returns {ScriptOptions | null}
 */
function scriptOptions(scripts) {
  if (scripts === undefined || scripts === false) return null
  if (scripts === true) return {}
  if (typeof scripts === 'object' && scripts !== null && !Array.isArray(scripts)) return scripts
  throw new Error(`headers: scripts takes true, false or { ${SCRIPT_KEYS.join(', ')} }`)
}

/**
 * The `/*` headers, with `framedBy` and the script rule folded in. The script rule joins
 * `frame-ancestors` in the one policy, or follows it as a Report-Only header.
 * @param {readonly string[]} framedBy
 * @param {unknown} scripts
 * @returns {Record<string, string>}
 */
function siteHeaders(framedBy, scripts) {
  for (const origin of framedBy) {
    if (!ORIGIN.test(origin)) {
      throw new Error(
        `headers: framedBy takes exact https:// origins, not ${JSON.stringify(origin)}`,
      )
    }
  }
  const script = scriptOptions(scripts)
  const policy = script ? scriptPolicy(script) : ''
  /** @type {Record<string, string>} */
  const out = {}
  for (const [name, value] of Object.entries(securityHeaders())) {
    if (name === 'X-Frame-Options' && framedBy.length > 0) continue
    if (name !== 'Content-Security-Policy') {
      out[name] = value
      continue
    }
    const frame = ["frame-ancestors 'self'", ...framedBy].join(' ')
    out[name] = policy && !script?.reportOnly ? `${frame}; ${policy}` : frame
    if (policy && script?.reportOnly) out['Content-Security-Policy-Report-Only'] = policy
  }
  return out
}

/**
 * Throw on a game's pattern rule over the assets (`/*`, `/assets/*`, `/assets/:name`) that caches
 * for longer than a day. Cloudflare puts `_headers` rules on a 404 too, so such a rule caches a
 * missing file's 404: the 2026-12-05 blank page.
 * @param {string} pattern
 * @param {Readonly<Record<string, string>>} h
 * @param {string} assetsDir
 */
function refuseLongPatternCache(pattern, h, assetsDir) {
  const wild = /\*|\/:/.test(pattern)
  if (!wild || !(pattern === '/*' || pattern.startsWith(`/${assetsDir}/`))) return
  for (const [name, value] of Object.entries(h)) {
    if (name.toLowerCase() !== 'cache-control') continue
    const ages = [...value.matchAll(/(?:s-maxage|max-age)=(\d+)/gi)].map((m) => Number(m[1]))
    if (/immutable/i.test(value) || ages.some((age) => age > MAX_PATTERN_CACHE)) {
      throw new Error(
        `headers: rule ${pattern} caches for longer than a day (${value}); Cloudflare puts it on a 404 too, so a missing file's 404 would be cached. Drop the rule and pass immutableAssets: true, which names each hashed file`,
      )
    }
  }
}

/**
 * How many rules a game's `rules` add: a `/*` entry joins the kit's own.
 * @param {Readonly<Record<string, unknown>>} rules
 */
function extraRuleCount(rules) {
  return Object.keys(rules).filter((pattern) => pattern !== '/*').length
}

/**
 * The text of `_headers`.
 * @param {HeadersOptions} [options]
 * @returns {string}
 */
export function headersFile(options = {}) {
  for (const gone of ['target', 'frameAncestors']) {
    // Ignoring it would quietly refuse the framing the game asked for.
    if (gone in options) {
      throw new Error(`headers: ${gone} was removed in 0.2.0; _headers is for the site build only`)
    }
  }
  const {
    immutableAssets = false,
    immutableFiles = [],
    assetsDir = 'assets',
    rules = {},
    framedBy = [],
    scripts = false,
  } = options
  if (immutableAssets) {
    // Since 0.22.0 only the plugin reads it. A throw would fail a game that calls headersFile
    // itself, so say so loudly instead.
    console.warn(
      'headers: headersFile ignores immutableAssets since 0.22.0, so this _headers caches nothing for a year. Use the headers() plugin, or pass immutableFiles.',
    )
  }
  const hashed = hashedAsset(assetsDir)
  for (const name of immutableFiles) {
    if (!hashed.test(name)) {
      throw new Error(
        `headers: ${JSON.stringify(name)} is not a hashed file under ${assetsDir}/, so it cannot be cached immutable`,
      )
    }
  }
  for (const [pattern, h] of Object.entries(rules)) refuseLongPatternCache(pattern, h, assetsDir)
  const count = 1 + immutableFiles.length + extraRuleCount(rules)
  if (count > MAX_HEADER_RULES) {
    throw new Error(
      `headers: ${count} rules, but Cloudflare reads only ${MAX_HEADER_RULES}; give fewer immutableFiles or rules`,
    )
  }
  const block = (/** @type {string} */ pattern, /** @type {Record<string, string>} */ h) => {
    clean(pattern)
    const lines = Object.entries(h).map(([k, v]) => `  ${clean(k)}: ${clean(v)}\n`)
    return `${pattern}\n${lines.join('')}`
  }
  // A game's `/*` joins the one `/*` rule and wins where it names the same header, as
  // runtime/worker/security-headers.ts does for what the Worker answers.
  const sections = [block('/*', { ...siteHeaders(framedBy, scripts), ...(rules['/*'] ?? {}) })]
  for (const name of immutableFiles) {
    sections.push(block(`/${name}`, { 'Cache-Control': IMMUTABLE_CACHE }))
  }
  for (const [pattern, h] of Object.entries(rules)) {
    if (pattern !== '/*') sections.push(block(pattern, { ...h }))
  }
  return sections.join('')
}

/**
 * The hashed files to cache immutable, best first, and how many rules are left for them.
 * Entry chunks first (the page is blank without them), then other scripts and styles, then the
 * rest; larger first within each, then by name, so the order is the same on every build.
 * @param {Readonly<Record<string, { fileName: string, type: string, isEntry?: boolean, code?: string, source?: string | Uint8Array }>>} bundle
 * @param {string} assetsDir
 * @param {number} room
 * @returns {{ files: string[], left: string[] }}
 */
export function pickImmutable(bundle, assetsDir, room) {
  const hashed = hashedAsset(assetsDir)
  const rank = (/** @type {(typeof bundle)[string]} */ f) =>
    f.type === 'chunk' && f.isEntry ? 0 : /\.(m?js|css)$/.test(f.fileName) ? 1 : 2
  const size = (/** @type {(typeof bundle)[string]} */ f) => (f.code ?? f.source ?? '').length
  const all = Object.values(bundle)
    .filter((f) => hashed.test(f.fileName))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        size(b) - size(a) ||
        (a.fileName < b.fileName ? -1 : a.fileName > b.fileName ? 1 : 0),
    )
    .map((f) => f.fileName)
  const n = Math.max(0, room)
  return { files: all.slice(0, n), left: all.slice(n) }
}

/** @param {string} s */
function clean(s) {
  if (/[\r\n]/.test(s) || s.trim() === '')
    throw new Error(`bad _headers text: ${JSON.stringify(s)}`)
  return s
}

/**
 * `name-AbCd_-12.js` under `assetsDir`: a name ending in an 8-character content hash.
 * @param {string} [assetsDir]
 */
export function hashedAsset(assetsDir = 'assets') {
  const dir = assetsDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${dir}/.+-[\\w-]{8}\\.[\\w.]+$`)
}

/**
 * Names in a bundle that sit under `assetsDir` without a content hash.
 * @deprecated Nothing in the kit calls it since 0.22.0, which dropped the build check it served:
 *   the kit no longer guards `assets/` with it. To be removed at the next breaking release.
 * @param {readonly string[]} fileNames
 * @param {string} [assetsDir]
 * @returns {string[]}
 */
export function unhashedUnderAssets(fileNames, assetsDir = 'assets') {
  const re = hashedAsset(assetsDir)
  return fileNames.filter((n) => n.startsWith(`${assetsDir}/`) && !re.test(n))
}

/**
 * Emit `_headers` at the top of the build output, and lock each page's colours. Nothing in dev.
 * @param {Omit<HeadersOptions, 'assetsDir' | 'immutableFiles'>} [options] `assetsDir` comes from
 *   Vite's config, and the immutable files from the bundle.
 * @returns {import('vite').Plugin}
 */
export function headers(options = {}) {
  let assetsDir = 'assets'
  // The plugin's own switch, which headersFile reads as immutableFiles.
  const { immutableAssets, darkReaderLock = true, ...fileOptions } = options
  // Fail at config time, not after a whole build.
  headersFile(fileOptions)
  return {
    name: 'umm:headers',
    apply: 'build',
    // After the other plugins' `generateBundle`, so their hashed files are in the bundle.
    enforce: 'post',
    configResolved(config) {
      assetsDir = config.build.assetsDir
    },
    generateBundle(_options, bundle) {
      /** @type {string[]} */
      let immutableFiles = []
      if (immutableAssets) {
        const room = MAX_HEADER_RULES - 1 - extraRuleCount(options.rules ?? {})
        const { files, left } = pickImmutable(bundle, assetsDir, room)
        immutableFiles = files
        if (left.length > 0) {
          this.warn(
            `_headers holds ${MAX_HEADER_RULES} rules, so ${left.length} hashed files keep the default revalidating cache: ${left.join(', ')}`,
          )
        }
      }
      this.emitFile({
        type: 'asset',
        fileName: HEADERS_FILE,
        source: headersFile({ ...fileOptions, assetsDir, immutableFiles }),
      })
    },
    transformIndexHtml(html) {
      if (!darkReaderLock || hasDarkReaderLock(html)) return []
      return [{ tag: 'meta', attrs: { name: 'darkreader-lock' }, injectTo: 'head-prepend' }]
    },
  }
}
