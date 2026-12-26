// Session tapes in the Worker: `POST /tape` takes one piece of a run's tape (tape-chunk.ts), checks
// it and keeps it as one JSON object in the stats bucket, at `chunkKey`, with the site its origin
// matched. Like the play stats' handler (worker.ts) it keeps no IP and no user agent, and takes
// pieces only from the origins in `sites`.
//
// SERVER-SAFE: web platform only. Imports batch.ts (the site rules), worker.ts (the bucket's
// type) and tape-chunk.ts.
//
// A game's stats Worker sends `TAPE_PATH` here and everything else to `statsWorker`:
//
//   const stats = statsWorker({ name, spec, sites })
//   const tapes = tapeWorker({ sites, head })
//   export default {
//     fetch: (req: Request, env: StatsEnv) =>
//       new URL(req.url).pathname === TAPE_PATH ? tapes.fetch(req, env) : stats.fetch(req, env),
//   }

import { type SiteRule, siteOf } from './batch'
import { CHUNK_MAX_BYTES, chunkKey, parseChunk, type StoredChunk } from './tape-chunk'
import type { StatsBucket } from './worker'

export interface TapeWorkerOptions<H> {
  /** The origins it takes pieces from; any other gets a 403. */
  readonly sites: readonly SiteRule[]
  /**
   * The game's check of how a run was set up: what it keeps of the first piece's `head`, or null
   * to refuse the piece. Return only the fields you checked.
   */
  readonly head: (raw: unknown) => H | null
  /** The clock, for tests. */
  readonly now?: () => Date
}

/** The path a game's stats Worker gives to `tapeWorker`. */
export const TAPE_PATH = '/tape'

const cors = (origin: string): Record<string, string> => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
})

/**
 * The handler for `TAPE_PATH`. It does not look at the path: the game's Worker routes to it.
 * Answers: an origin not in `sites` 403; OPTIONS 204 with CORS; a method other than POST 405; a
 * body over `CHUNK_MAX_BYTES` 413; not JSON or refused by `parseChunk` 400 with the reason; a
 * kept piece 204. It stores the rebuilt piece plus `at` and `site`, and nothing else.
 */
export function tapeWorker<H>(o: TapeWorkerOptions<H>): {
  fetch(req: Request, env: { STATS: StatsBucket }): Promise<Response>
} {
  const now = o.now ?? (() => new Date())
  return {
    async fetch(req, env) {
      const origin = req.headers.get('Origin')
      const site = siteOf(origin, o.sites)
      if (!site || !origin) return new Response('origin not allowed', { status: 403 })
      if (req.method === 'OPTIONS')
        return new Response(null, { status: 204, headers: cors(origin) })
      if (req.method !== 'POST') return new Response('method not allowed', { status: 405 })
      const reply = (status: number, text?: string) =>
        new Response(text ?? null, { status, headers: cors(origin) })
      if (Number(req.headers.get('Content-Length') ?? 0) > CHUNK_MAX_BYTES)
        return reply(413, 'too big')
      // Counted in bytes: a sender may leave the length out, and a character can be three of them.
      const body = await req.arrayBuffer()
      if (body.byteLength > CHUNK_MAX_BYTES) return reply(413, 'too big')
      const text = new TextDecoder().decode(body)
      let json: unknown
      try {
        json = JSON.parse(text)
      } catch {
        return reply(400, 'not json')
      }
      const chunk = parseChunk(json, o.head)
      if (typeof chunk === 'string') return reply(400, chunk)
      const at = now()
      const stored: StoredChunk<H> = { ...chunk, at: at.toISOString(), site }
      await env.STATS.put(chunkKey(chunk, at), JSON.stringify(stored), {
        httpMetadata: { contentType: 'application/json' },
      })
      return reply(204)
    },
  }
}
