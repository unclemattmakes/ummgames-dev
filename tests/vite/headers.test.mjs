// @ts-check
import { afterAll, describe, expect, it, vi } from 'vitest'
import { headersFor } from '../../src/testing/index.mjs'
import {
  DARK_READER_LOCK,
  hasDarkReaderLock,
  hashedAsset,
  headers,
  headersFile,
  IMMUTABLE_CACHE,
  MAX_HEADER_RULES,
  notFoundPage,
  pickImmutable,
  scriptPolicy,
  securityHeaders,
  unhashedUnderAssets,
} from '../../src/vite/index.mjs'
import { buildFixture, cleanUp } from './build-fixture.mjs'

afterAll(cleanUp)

/** One header's value for `/*` in a `_headers` text. */
const header = (/** @type {string} */ text, /** @type {string} */ name) =>
  new RegExp(`^/\\*\\n(?:  .*\\n)*?  ${name}: (.*)$`, 'm').exec(text)?.[1]

describe('the header policy', () => {
  it('locks the build to its own origin', () => {
    const h = securityHeaders()
    expect(h['X-Frame-Options']).toBe('SAMEORIGIN')
    expect(h['Content-Security-Policy']).toBe("frame-ancestors 'self'")
    expect(h['Strict-Transport-Security']).toBe('max-age=31536000')
    expect(h['Permissions-Policy']).toContain('camera=()')
  })

  it('sends nosniff and a referrer policy itself, which Workers static assets do not', () => {
    const h = securityHeaders()
    expect(h['X-Content-Type-Options']).toBe('nosniff')
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
  })
})

describe('headersFile', () => {
  it('writes the security rule for every path, then one cache rule per file, then any more', () => {
    const text = headersFile({
      immutableFiles: ['assets/index-CmsxLgAy.js', 'assets/level-a_b-c1d2.js'],
      rules: { '/levels/*': { 'Cache-Control': 'no-cache' } },
    })
    expect(text).toBe(
      [
        '/*',
        '  X-Content-Type-Options: nosniff',
        '  Referrer-Policy: strict-origin-when-cross-origin',
        '  Strict-Transport-Security: max-age=31536000',
        '  X-Frame-Options: SAMEORIGIN',
        "  Content-Security-Policy: frame-ancestors 'self'",
        '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()',
        '/assets/index-CmsxLgAy.js',
        `  Cache-Control: ${IMMUTABLE_CACHE}`,
        '/assets/level-a_b-c1d2.js',
        `  Cache-Control: ${IMMUTABLE_CACHE}`,
        '/levels/*',
        '  Cache-Control: no-cache',
        '',
      ].join('\n'),
    )
    expect(headersFile()).not.toContain('Cache-Control')
    expect(() => headersFile({ rules: { '/x': { A: 'b\nC: d' } } })).toThrow(/bad _headers text/)
  })

  it('never writes a pattern cache rule, which Cloudflare would put on a 404 too', () => {
    // 2026-12-05: `/assets/*` cached a deploy-time 404 of the main script for a year.
    expect(headersFile({ immutableAssets: true })).not.toContain('Cache-Control')
    expect(headersFile({ immutableAssets: true })).not.toContain('/assets/*')
    for (const bad of [
      'assets/hero.glb',
      'assets/*',
      'static/a-12345678.js',
      '/assets/a-12345678.js',
    ]) {
      expect(() => headersFile({ immutableFiles: [bad] }), bad).toThrow(/not a hashed file/)
    }
    expect(
      headersFile({ immutableFiles: ['static/a-12345678.js'], assetsDir: 'static' }),
    ).toContain('/static/a-12345678.js\n')
  })

  it("folds a game's own /* rule into the one /* rule, beside the security headers", () => {
    // Cloudflare keeps one rule per pattern, so a second `/*` would drop the security headers.
    const text = headersFile({
      framedBy: ['https://tv.example.com'],
      rules: { '/*': { 'X-Robots-Tag': 'noindex' }, '/levels/*': { 'Cache-Control': 'no-cache' } },
    })
    expect(text.match(/^\/\*$/gm)).toHaveLength(1)
    expect(header(text, 'X-Robots-Tag')).toBe('noindex')
    expect(header(text, 'X-Content-Type-Options')).toBe('nosniff')
    expect(header(text, 'Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://tv.example.com",
    )
    expect(text).toContain('/levels/*\n  Cache-Control: no-cache\n')
    // Where it names a kit header, the game's value wins, in the kit header's place.
    const own = headersFile({ rules: { '/*': { 'X-Frame-Options': 'DENY' } } })
    expect(own.match(/X-Frame-Options/g)).toHaveLength(1)
    expect(header(own, 'X-Frame-Options')).toBe('DENY')
  })

  it('refuses a long cache on a pattern over the assets, which would cache a 404', () => {
    for (const [pattern, cache] of [
      ['/assets/*', IMMUTABLE_CACHE],
      ['/assets/*', 'public, max-age=604800'],
      ['/assets/:name', 'public, s-maxage=31536000'],
      ['/*', 'public, max-age=60, immutable'],
    ]) {
      expect(
        () => headersFile({ rules: { [pattern]: { 'cache-control': cache } } }),
        `${pattern} ${cache}`,
      ).toThrow(/caches for longer than a day/)
    }
    // A day or less, another folder, or a rule naming one file is the game's own call.
    expect(() =>
      headersFile({
        rules: {
          '/assets/*': { 'Cache-Control': 'public, max-age=86400' },
          '/levels/*': { 'Cache-Control': IMMUTABLE_CACHE },
          '/assets/a-12345678.js': { 'Cache-Control': IMMUTABLE_CACHE },
        },
      }),
    ).not.toThrow()
    expect(() =>
      headersFile({
        assetsDir: 'static',
        rules: { '/static/*': { 'Cache-Control': IMMUTABLE_CACHE } },
      }),
    ).toThrow(/longer than a day/)
  })

  it('warns when headersFile is given immutableAssets, which only the plugin reads', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(headersFile({ immutableAssets: true })).not.toContain('Cache-Control')
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/ignores immutableAssets/))
      warn.mockClear()
      headersFile({ immutableAssets: false })
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it("holds to Cloudflare's 100 rules", () => {
    const files = (/** @type {number} */ n) =>
      Array.from({ length: n }, (_, i) => `assets/f${i}-${String(i).padStart(8, '0')}.js`)
    expect(MAX_HEADER_RULES).toBe(100)
    expect(() => headersFile({ immutableFiles: files(99) })).not.toThrow()
    expect(() => headersFile({ immutableFiles: files(100) })).toThrow(/101 rules/)
    expect(() =>
      headersFile({ immutableFiles: files(98), rules: { '/a': { A: 'b' }, '/c': { C: 'd' } } }),
    ).toThrow(/101 rules/)
    // A game's `/*` joins the kit's, so it takes no rule of its own.
    expect(() =>
      headersFile({ immutableFiles: files(99), rules: { '/*': { 'X-Robots-Tag': 'noindex' } } }),
    ).not.toThrow()
  })

  it('picks entry chunks first, then scripts and styles, then the rest by size', () => {
    const bundle = {
      'assets/big-AAAAAAAA.glb': {
        fileName: 'assets/big-AAAAAAAA.glb',
        type: 'asset',
        source: new Uint8Array(900),
      },
      'assets/small-BBBBBBBB.png': {
        fileName: 'assets/small-BBBBBBBB.png',
        type: 'asset',
        source: new Uint8Array(9),
      },
      'assets/lazy-CCCCCCCC.js': {
        fileName: 'assets/lazy-CCCCCCCC.js',
        type: 'chunk',
        isEntry: false,
        code: 'x',
      },
      'assets/index-DDDDDDDD.css': {
        fileName: 'assets/index-DDDDDDDD.css',
        type: 'asset',
        source: 'a{}',
      },
      'assets/index-EEEEEEEE.js': {
        fileName: 'assets/index-EEEEEEEE.js',
        type: 'chunk',
        isEntry: true,
        code: 'y',
      },
      'assets/stable.txt': { fileName: 'assets/stable.txt', type: 'asset', source: 'z' },
      'index.html': { fileName: 'index.html', type: 'asset', source: '<p>' },
    }
    expect(pickImmutable(bundle, 'assets', 10)).toEqual({
      files: [
        'assets/index-EEEEEEEE.js',
        'assets/index-DDDDDDDD.css',
        'assets/lazy-CCCCCCCC.js',
        'assets/big-AAAAAAAA.glb',
        'assets/small-BBBBBBBB.png',
      ],
      left: [],
    })
    expect(pickImmutable(bundle, 'assets', 2)).toEqual({
      files: ['assets/index-EEEEEEEE.js', 'assets/index-DDDDDDDD.css'],
      left: ['assets/lazy-CCCCCCCC.js', 'assets/big-AAAAAAAA.glb', 'assets/small-BBBBBBBB.png'],
    })
    expect(pickImmutable(bundle, 'assets', -1).files).toEqual([])
  })

  it('lets a named origin frame the site, and only an exact https origin', () => {
    const text = headersFile({ framedBy: ['https://tv.ummgames.com'] })
    expect(header(text, 'Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://tv.ummgames.com",
    )
    expect(text).not.toContain('X-Frame-Options')
    expect(header(text, 'Strict-Transport-Security')).toBe('max-age=31536000')
    expect(header(headersFile({ framedBy: [] }), 'X-Frame-Options')).toBe('SAMEORIGIN')
    for (const bad of [
      'http://tv.ummgames.com',
      'https://*.ummgames.com',
      'https://tv.ummgames.com/',
      'https://tv.ummgames.com/x',
      "'self'",
      'https://tv.ummgames.com https://evil.example',
    ]) {
      expect(() => headersFile({ framedBy: [bad] }), bad).toThrow(/framedBy/)
    }
  })

  it('knows a hashed name from a stable one', () => {
    expect(hashedAsset().test('assets/index-CmsxLgAy.js')).toBe(true)
    expect(hashedAsset().test('assets/index-a_b-c1d2.css')).toBe(true)
    expect(unhashedUnderAssets(['assets/hero.glb', 'assets/a-12345678.js', 'index.html'])).toEqual([
      'assets/hero.glb',
    ])
    expect(unhashedUnderAssets(['static/x.png'], 'static')).toEqual(['static/x.png'])
  })
})

describe('the headers plugin', () => {
  it('caches each built file immutable by name, and a missing one not at all', async () => {
    const { out, files, read } = await buildFixture({
      publicDir: false,
      plugins: [headers({ immutableAssets: true }), notFoundPage()],
    })
    const text = read('_headers')
    expect(header(text, 'X-Frame-Options')).toBe('SAMEORIGIN')
    expect(header(text, 'Content-Security-Policy')).toBe("frame-ancestors 'self'")
    expect(text).not.toContain('/assets/*')
    const built = files.filter((f) => f.startsWith('assets/'))
    expect(built.length).toBeGreaterThanOrEqual(2) // the entry and the lazy chunk
    for (const f of built) expect(headersFor(out, `/${f}`)['cache-control']).toBe(IMMUTABLE_CACHE)
    // A name this build did not write, as when a page asks a not-yet-updated edge for the new
    // version's script: the 404 gets the security headers and no long cache.
    const missing = headersFor(out, '/assets/index-Zz9Zz9Zz.js')
    expect(missing['cache-control']).toBeUndefined()
    expect(missing['x-content-type-options']).toBe('nosniff')
    expect(missing['strict-transport-security']).toBe('max-age=31536000')
  })

  it('leaves files copied from public/assets at the default cache, and builds', async () => {
    const { out, files } = await buildFixture({
      publicDir: 'public',
      plugins: [headers({ immutableAssets: true })],
    })
    expect(files).toContain('assets/hero.txt')
    expect(headersFor(out, '/assets/hero.txt')['cache-control']).toBeUndefined()
  })

  it("folds a game's /* rule in, so every path keeps the security headers", async () => {
    const { out, read } = await buildFixture({
      publicDir: false,
      plugins: [headers({ immutableAssets: true, rules: { '/*': { 'X-Robots-Tag': 'noindex' } } })],
    })
    expect(read('_headers').match(/^\/\*$/gm)).toHaveLength(1)
    for (const path of ['/', '/assets/index-Zz9Zz9Zz.js']) {
      expect(headersFor(out, path)['x-robots-tag'], path).toBe('noindex')
      expect(headersFor(out, path)['x-content-type-options'], path).toBe('nosniff')
    }
  })

  it('refuses an /assets/* cache rule when the config is made', () => {
    expect(() =>
      headers({
        immutableAssets: true,
        rules: { '/assets/*': { 'Cache-Control': IMMUTABLE_CACHE } },
      }),
    ).toThrow(/caches for longer than a day/)
  })

  it('rejects the removed portal options when the config is made, not after a build', () => {
    // @ts-expect-error: removed in 0.2.0
    expect(() => headers({ target: 'portal' })).toThrow(/target was removed in 0\.2\.0/)
    // @ts-expect-error: removed in 0.2.0
    expect(() => headers({ frameAncestors: ['https://a.example'] })).toThrow(/frameAncestors/)
  })
})

describe("Dark Reader's lock tag", () => {
  /** @param {string} html */
  const locks = (html) => html.match(/<meta[^>]*darkreader-lock[^>]*>/g) ?? []

  it('is in the head of the page as built, before any style or script', async () => {
    const { read } = await buildFixture({ plugins: [headers(), notFoundPage()] })
    for (const page of ['index.html', '404.html']) {
      const html = read(page)
      expect(locks(html), page).toEqual([DARK_READER_LOCK])
      const at = html.indexOf(DARK_READER_LOCK)
      expect(at, page).toBeGreaterThan(html.indexOf('<head>'))
      expect(html.slice(0, at), page).not.toMatch(/<(style|script|link|body)\b/)
    }
  })

  it('does not come from the fixture itself, and stays out when a site says so', async () => {
    const plain = await buildFixture({ plugins: [] })
    expect(locks(plain.read('index.html'))).toEqual([])
    const off = await buildFixture({ plugins: [headers({ darkReaderLock: false })] })
    expect(locks(off.read('index.html'))).toEqual([])
    expect(header(off.read('_headers'), 'X-Frame-Options')).toBe('SAMEORIGIN')
  })

  it('is not added to a page that has its own', async () => {
    const own = {
      name: 'own-lock',
      transformIndexHtml: {
        order: /** @type {const} */ ('pre'),
        handler: (/** @type {string} */ html) =>
          html.replace('</head>', '<meta content="" name="darkreader-lock" /></head>'),
      },
    }
    const { read } = await buildFixture({ plugins: [own, headers()] })
    expect(locks(read('index.html'))).toHaveLength(1)
  })

  it('counts a tag in any form, but not one in a comment', () => {
    expect(hasDarkReaderLock(DARK_READER_LOCK)).toBe(true)
    expect(hasDarkReaderLock("<META content='' name='darkreader-lock' />")).toBe(true)
    expect(hasDarkReaderLock('<meta name=darkreader-lock>')).toBe(true)
    expect(hasDarkReaderLock(`<!-- ${DARK_READER_LOCK} -->`)).toBe(false)
    expect(hasDarkReaderLock('<meta name="darkreader">')).toBe(false)
  })
})

describe('the script rule', () => {
  const RULE = "script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com"
  const TAIL = "object-src 'none'; base-uri 'self'"

  it('is off unless a site asks for it', () => {
    expect(header(headersFile(), 'Content-Security-Policy')).toBe("frame-ancestors 'self'")
    expect(header(headersFile({ scripts: false }), 'Content-Security-Policy')).toBe(
      "frame-ancestors 'self'",
    )
    expect(headersFile()).not.toContain('Report-Only')
  })

  it('joins frame-ancestors in the one policy: own scripts, wasm and the analytics beacon', () => {
    expect(scriptPolicy()).toBe(`${RULE}; ${TAIL}`)
    expect(header(headersFile({ scripts: true }), 'Content-Security-Policy')).toBe(
      `frame-ancestors 'self'; ${RULE}; ${TAIL}`,
    )
    const framed = headersFile({ scripts: true, framedBy: ['https://tv.example.com'] })
    expect(header(framed, 'Content-Security-Policy')).toBe(
      `frame-ancestors 'self' https://tv.example.com; ${RULE}; ${TAIL}`,
    )
    expect(framed.match(/Content-Security-Policy/g)).toHaveLength(1)
  })

  it('takes more hosts, and drops wasm or the beacon on request', () => {
    expect(
      scriptPolicy({ hosts: ['https://sdk.example.com', 'https://cdn.example.org:8443'] }),
    ).toBe(
      "script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com https://sdk.example.com https://cdn.example.org:8443; " +
        TAIL,
    )
    expect(scriptPolicy({ wasm: false, webAnalytics: false })).toBe(`script-src 'self'; ${TAIL}`)
  })

  it('can report without enforcing, beside the enforced frame-ancestors', () => {
    const text = headersFile({ scripts: { reportOnly: true } })
    expect(header(text, 'Content-Security-Policy')).toBe("frame-ancestors 'self'")
    expect(header(text, 'Content-Security-Policy-Report-Only')).toBe(`${RULE}; ${TAIL}`)
  })

  it('takes only exact https origins and known options', () => {
    for (const bad of [
      'http://sdk.example.com',
      'https://*.example.com',
      'https://sdk.example.com/',
      "'unsafe-inline'",
      "'unsafe-eval'",
      'https://a.example.com https://b.example.com',
      'data:',
      'blob:',
    ]) {
      expect(() => headersFile({ scripts: { hosts: [bad] } }), bad).toThrow(/scripts\.hosts/)
    }
    // @ts-expect-error: not an option
    expect(() => headersFile({ scripts: { inline: true } })).toThrow(/scripts takes/)
    // @ts-expect-error: not an option
    expect(() => headers({ scripts: 'strict' })).toThrow(/scripts takes/)
  })

  it('reaches the built _headers', async () => {
    const { read } = await buildFixture({
      publicDir: false,
      plugins: [headers({ scripts: { hosts: ['https://sdk.example.com'] } })],
    })
    expect(header(read('_headers'), 'Content-Security-Policy')).toBe(
      `frame-ancestors 'self'; ${RULE} https://sdk.example.com; ${TAIL}`,
    )
  })
})
