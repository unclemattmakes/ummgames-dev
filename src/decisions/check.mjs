// @ts-check
/**
 * Decision IDs that parallel sessions cannot both take.
 *
 * A counter ("the next D-number") needs one place that hands numbers out. Sessions on separate
 * branches, worktrees and uncommitted trees each see their own copy of the log, so two of them
 * take the same number and one renumbers later, through code, docs and commits. An ID made
 * from the date and a short slug (`D-2026-12-09-camera-hurry`) needs no look at the log, so
 * two sessions only meet when they pick the same words on the same day, and this check sees
 * that when the branches merge.
 *
 * The check reads the game's decision log and every text file git lists:
 * - a dated ID defined twice in the log fails;
 * - a malformed dated ID (bad date, capitals, more than five words) fails;
 * - a numbered entry (`D594`) after the log's first dated entry fails: numbers are frozen;
 * - a dated ID cited anywhere that the log does not define fails;
 * - a numbered ID defined twice is a warning: old clashes stay as they are, never renumbered.
 * A citation qualified with a repo (`other-game:D-2026-12-09-camera-hurry`) is another log's, and is
 * not checked here.
 */
import fs from 'node:fs'
import path from 'node:path'
import { globToRegExp, isText, listFiles, normalise, topLevel } from '../guard/git.mjs'

/** Where a game keeps its log, in the order looked, when the config names none. */
export const LOG_PLACES = ['docs/DECISIONS.md', 'DECISIONS.md', 'docs/plan/DECISIONS.md']
export const DEFAULT_PREFIX = 'D'
export const MAX_WORDS = 5
/** Files over this size are not scanned for citations. */
const MAX_BYTES = 8 << 20
/** Paths never scanned for citations, whatever git lists. */
const NOT_OURS = /(^|\/)node_modules\//

/**
 * @typedef {{ file: string, prefix: string }} Log
 * @typedef {{ file: string, line: number, id: string, message: string }} Problem
 * @typedef {{ id: string, line: number, dated: boolean }} Entry
 * @typedef {{
 *   logs: { file: string, prefix: string, dated: number, numbered: number, firstDated: string | null }[],
 *   cited: number,
 *   errors: Problem[],
 *   warnings: Problem[],
 * }} Report
 */

/** @param {string} s */
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Patterns for one prefix. `any` finds every dated-looking token, valid or not, with an optional
 * `repo:` qualifier in group 1 and the token in group 2.
 * @param {string} prefix
 */
export function patterns(prefix) {
  const p = esc(prefix)
  const dated = `${p}-\\d{4}-\\d{2}-\\d{2}[A-Za-z0-9_-]*`
  // A number not followed by "-<digit>", so D-2026-12-09 is never read as D-2026.
  const numbered = `${p}-?\\d+(?![\\d]|-\\d)`
  const lead = '^(?:#{1,6}\\s+|(?:[-*+]\\s+)?\\*\\*|\\|\\s*)'
  return {
    any: new RegExp(`(?<![\\w-])(?:([\\w][\\w.-]*):)?(${dated})`, 'g'),
    defDated: new RegExp(`${lead}(${dated})`),
    defNumbered: new RegExp(`${lead}(${numbered})(?![\\w])`),
  }
}

/**
 * Whether a dated ID is well formed: a real date, then one to five lowercase words of letters and
 * digits joined by single hyphens. Returns the reason it is not, or null.
 * @param {string} id
 * @param {string} prefix
 */
export function malformed(id, prefix) {
  const m = new RegExp(`^${esc(prefix)}-(\\d{4})-(\\d{2})-(\\d{2})(.*)$`).exec(id)
  if (!m) return 'not a dated ID'
  const [, y, mo, d, rest] = /** @type {string[]} */ (m)
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)))
  if (
    date.getUTCFullYear() !== Number(y) ||
    date.getUTCMonth() !== Number(mo) - 1 ||
    date.getUTCDate() !== Number(d)
  )
    return `${y}-${mo}-${d} is not a date`
  if (!rest || rest === '-') return 'no slug after the date'
  if (!/^(-[a-z0-9]+)+$/.test(rest ?? ''))
    return 'the slug must be lowercase letters and digits, words joined by single hyphens'
  const words = (rest ?? '').slice(1).split('-').length
  if (words > MAX_WORDS) return `the slug has ${words} words; ${MAX_WORDS} at most`
  return null
}

/**
 * The entries a log defines: an ID at the start of a heading, a bold lead (`**D12`, `- **D12`)
 * or a table row's first cell. Lines inside code fences are skipped.
 * @param {string} text
 * @param {string} prefix
 * @returns {Entry[]}
 */
export function entries(text, prefix) {
  const { defDated, defNumbered } = patterns(prefix)
  /** @type {Entry[]} */
  const out = []
  let fenced = false
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    const d = defDated.exec(line)
    if (d?.[1]) {
      out.push({ id: d[1].replace(/-+$/, ''), line: i + 1, dated: true })
      continue
    }
    const n = defNumbered.exec(line)
    if (n?.[1]) out.push({ id: n[1], line: i + 1, dated: false })
  }
  return out
}

/**
 * The logs to check: the config's, or the first of LOG_PLACES that exists, with prefix D.
 * @param {string} root
 * @param {Log[] | null | undefined} configured
 * @returns {Log[]}
 */
export function findLogs(root, configured) {
  if (configured && configured.length > 0)
    return configured.map((l) => ({
      file: normalise(l.file),
      prefix: l.prefix ?? DEFAULT_PREFIX,
    }))
  for (const place of LOG_PLACES)
    if (fs.existsSync(path.join(root, place))) return [{ file: place, prefix: DEFAULT_PREFIX }]
  return []
}

/**
 * Check every log and every citation in the tree.
 * @param {{ root: string, logs: Log[], exclude?: string[] }} opts
 * @returns {Report}
 */
export function checkDecisions({ root, logs, exclude = [] }) {
  /** @type {Problem[]} */
  const errors = []
  /** @type {Problem[]} */
  const warnings = []
  /** @type {Report['logs']} */
  const summary = []
  /** @type {Map<string, Set<string>>} prefix -> defined dated IDs */
  const defined = new Map()
  /** @type {Map<string, Map<string, string>>} prefix -> ID -> where first defined, across logs */
  const seenBy = new Map()

  for (const log of logs) {
    const abs = path.join(root, log.file)
    if (!fs.existsSync(abs)) {
      errors.push({ file: log.file, line: 0, id: '', message: 'the decision log does not exist' })
      continue
    }
    const list = entries(fs.readFileSync(abs, 'utf8'), log.prefix)
    const ids = defined.get(log.prefix) ?? new Set()
    defined.set(log.prefix, ids)
    const seen = seenBy.get(log.prefix) ?? new Map()
    seenBy.set(log.prefix, seen)
    /** @type {Entry | null} */
    let firstDated = null
    for (const e of list) {
      const at = { file: log.file, line: e.line, id: e.id }
      if (e.dated) {
        firstDated ??= e
        const why = malformed(e.id, log.prefix)
        if (why) errors.push({ ...at, message: `malformed ID: ${why}` })
      } else if (firstDated) {
        errors.push({
          ...at,
          message: `a numbered entry after dated IDs began (line ${firstDated.line}); give it a dated ID: umm-dev decisions id <words>`,
        })
      }
      const before = seen.get(e.id)
      if (before !== undefined) {
        const message = `defined twice (first at ${before})`
        if (e.dated) errors.push({ ...at, message: `${message}; add a word to one slug` })
        else warnings.push({ ...at, message: `${message}; numbers are frozen, so leave it` })
      } else seen.set(e.id, `${log.file}:${e.line}`)
      if (e.dated) ids.add(e.id)
    }
    summary.push({
      file: log.file,
      prefix: log.prefix,
      dated: list.filter((e) => e.dated).length,
      numbered: list.filter((e) => !e.dated).length,
      firstDated: firstDated?.id ?? null,
    })
  }

  const skip = exclude.map(globToRegExp)
  const git = topLevel(root)
  const files = listFiles([], root, git).map((f) =>
    // listFiles answers relative to the work tree's top, which may sit above the game's root.
    normalise(path.relative(root, path.join(git ?? root, f))),
  )
  let cited = 0
  const scan = [...defined.keys()].map((prefix) => ({ prefix, re: patterns(prefix).any }))
  for (const file of files) {
    // node_modules is skipped even where git would list it (a repo with no .gitignore): the
    // kit's own docs there cite example IDs.
    if (file.startsWith('../') || NOT_OURS.test(file) || skip.some((r) => r.test(file))) continue
    const abs = path.join(root, file)
    let size = 0
    try {
      size = fs.statSync(abs).size
    } catch {
      continue
    }
    if (size > MAX_BYTES || !isText(abs)) continue
    const text = fs.readFileSync(abs, 'utf8')
    for (const { prefix, re } of scan) {
      if (!text.includes(`${prefix}-`)) continue
      const ids = /** @type {Set<string>} */ (defined.get(prefix))
      const isLog = logs.some((l) => l.prefix === prefix && l.file === file)
      const defs = isLog ? new Set(entries(text, prefix).map((e) => `${e.line}:${e.id}`)) : null
      for (const [i, line] of text.split(/\r?\n/).entries()) {
        if (!line.includes(`${prefix}-`)) continue
        for (const m of line.matchAll(re)) {
          if (m[1]) continue // another repo's log
          const id = (m[2] ?? '').replace(/-+$/, '')
          if (defs?.has(`${i + 1}:${id}`)) continue
          cited++
          const at = { file, line: i + 1, id }
          const why = malformed(id, prefix)
          if (why) errors.push({ ...at, message: `malformed ID: ${why}` })
          else if (!ids.has(id))
            errors.push({ ...at, message: `cited, but the decision log does not define it` })
        }
      }
    }
  }
  return { logs: summary, cited, errors, warnings }
}

/**
 * A fresh dated ID from words: lowercased, joined by hyphens, today's local date.
 * @param {string[]} words
 * @param {{ prefix?: string, date?: Date | string }} [opts]
 */
export function makeId(words, { prefix = DEFAULT_PREFIX, date = new Date() } = {}) {
  const slug = words
    .join(' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const day =
    typeof date === 'string'
      ? date
      : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  return `${prefix}-${day}-${slug}`
}
