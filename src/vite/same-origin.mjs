// @ts-check
/**
 * A dev server's write endpoints (a level editor's save, a tuning panel's, anything that writes a
 * file or starts a tool) answer only the server's own pages. Without this, any page open in
 * another tab could POST to `localhost` and overwrite a file: a cross-site `fetch` with a text
 * body needs no preflight, so the browser sends it and only hides the answer.
 *
 * A browser names the page that sent a request in `Origin`, and newer ones add `Sec-Fetch-Site`.
 * Either one naming another site is refused. A page's own requests pass whatever host it was
 * opened on (localhost, or the machine's LAN address), because the check compares `Origin` with
 * the request's own `Host`. A request with neither header is not from a browser page (curl, a
 * script), and passes. Vite's own `server.allowedHosts` check has already refused a `Host` it does
 * not know, which closes DNS rebinding; a server outside Vite must check `Host` itself.
 */

/**
 * Why a request is refused as cross-site, or null when it may write.
 * @param {import('node:http').IncomingHttpHeaders} headers
 * @returns {string | null}
 */
export function foreignRequest(headers) {
  const site = headers['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin' && site !== 'none')
    return `cross-site request (sec-fetch-site: ${site})`
  const origin = headers.origin
  if (origin === undefined) return null
  /** @type {string} */
  let host
  try {
    host = new URL(origin).host
  } catch {
    // `Origin: null` (a sandboxed frame, a file:// page) or junk.
    return `foreign origin ${origin}`
  }
  const own = headers.host
  if (!own || host.toLowerCase() !== own.toLowerCase()) return `foreign origin ${origin}`
  return null
}

/**
 * Answer 403 and return true when the request came from another site; else return false.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @returns {boolean}
 */
export function refuseForeign(req, res) {
  const why = foreignRequest(req.headers)
  if (!why) return false
  res.statusCode = 403
  res.setHeader('content-type', 'text/plain')
  res.end(`refused: ${why}`)
  return true
}
