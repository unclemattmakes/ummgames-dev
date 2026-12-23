// @ts-check
/** The game's own Vite, for a tool that reads one of the game's modules under node. */
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * Vite from the game's own install, never the kit's: it must be the one that builds the game.
 * @param {string} root
 * @returns {Promise<any>}
 */
export async function gameVite(root) {
  const require = createRequire(path.join(root, 'package.json'))
  /** @type {string} */
  let entry
  try {
    entry = require.resolve('vite')
  } catch {
    try {
      // A vite with no entry for require: its package.json still resolves.
      entry = path.join(path.dirname(require.resolve('vite/package.json')), 'dist/node/index.js')
    } catch {
      throw new Error(`no vite in ${root}: this tool reads the game's code with the game's vite`)
    }
  }
  return import(/* @vite-ignore */ pathToFileURL(entry).href)
}

/**
 * A Vite that only loads modules: it watches nothing, serves nothing and opens no port.
 * @param {string} root
 * @param {Record<string, unknown>} [more] more of Vite's settings, such as `configFile: false`
 * @returns {Promise<any>}
 */
export async function moduleVite(root, more = {}) {
  const { createServer } = await gameVite(root)
  return createServer({
    root,
    appType: 'custom',
    logLevel: 'warn',
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    ...more,
  })
}
