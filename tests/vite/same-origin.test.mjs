// @ts-check
/**
 * A dev server's write endpoints answer only its own pages: another site's page in the same
 * browser must not be able to write a file through them.
 */
import { describe, expect, it } from 'vitest'
import { foreignRequest, refuseForeign } from '../../src/vite/index.mjs'

const host = 'localhost:5173'

describe('foreignRequest', () => {
  it("passes the dev server's own pages, on any host it was opened on", () => {
    expect(foreignRequest({ host, origin: 'http://localhost:5173' })).toBeNull()
    expect(foreignRequest({ host: 'LOCALHOST:5173', origin: 'http://localhost:5173' })).toBeNull()
    expect(
      foreignRequest({ host: '192.168.1.20:5173', origin: 'http://192.168.1.20:5173' }),
    ).toBeNull()
    expect(
      foreignRequest({ host, origin: 'http://localhost:5173', 'sec-fetch-site': 'same-origin' }),
    ).toBeNull()
    expect(foreignRequest({ host, 'sec-fetch-site': 'none' })).toBeNull()
  })

  it('passes a request no browser page sent (no Origin, no Sec-Fetch-Site)', () => {
    expect(foreignRequest({ host })).toBeNull()
  })

  it('refuses another site, another port, a null origin and a cross-site fetch', () => {
    expect(foreignRequest({ host, origin: 'https://evil.test' })).toMatch(/foreign origin/)
    expect(foreignRequest({ host, origin: 'http://localhost:5174' })).toMatch(/foreign origin/)
    expect(foreignRequest({ host, origin: 'null' })).toMatch(/foreign origin/)
    expect(foreignRequest({ origin: 'http://localhost:5173' })).toMatch(/foreign origin/)
    expect(foreignRequest({ host, 'sec-fetch-site': 'cross-site' })).toMatch(/cross-site/)
    expect(foreignRequest({ host, 'sec-fetch-site': 'same-site' })).toMatch(/cross-site/)
  })
})

/** A response double that records what was sent. */
function response() {
  return {
    statusCode: 200,
    body: /** @type {string | null} */ (null),
    /** @type {Record<string, string>} */
    headers: {},
    setHeader(/** @type {string} */ k, /** @type {string} */ v) {
      this.headers[k] = v
    },
    end(/** @type {string | undefined} */ b) {
      this.body = b ?? ''
    },
  }
}

describe('refuseForeign', () => {
  it('answers 403 with the reason for a foreign page', () => {
    const res = response()
    const req = { headers: { host, origin: 'https://evil.test' } }
    expect(refuseForeign(/** @type {any} */ (req), /** @type {any} */ (res))).toBe(true)
    expect(res.statusCode).toBe(403)
    expect(res.body).toBe('refused: foreign origin https://evil.test')
  })

  it('writes nothing for the page itself', () => {
    const res = response()
    const req = { headers: { host, origin: 'http://localhost:5173' } }
    expect(refuseForeign(/** @type {any} */ (req), /** @type {any} */ (res))).toBe(false)
    expect(res.statusCode).toBe(200)
    expect(res.body).toBeNull()
  })
})
