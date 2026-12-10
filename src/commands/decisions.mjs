// @ts-check
/**
 * `umm-dev decisions [check] [--json]`
 * `umm-dev decisions id <words...> [--log <file>] [--date <YYYY-MM-DD>]`
 *
 * Decision IDs made from the date and a slug, so parallel sessions never take the same one, and
 * a check that the log and every citation agree. See docs/decisions.md.
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { loadConfig } from '../config.mjs'
import {
  checkDecisions,
  entries,
  findLogs,
  MAX_WORDS,
  makeId,
  malformed,
} from '../decisions/check.mjs'

export const describe = 'dated decision IDs, and a check that the log and its citations agree'

const HELP = `usage: umm-dev decisions [check] [--json]
       umm-dev decisions id <words...> [--log <file>] [--date <YYYY-MM-DD>]

  check   (the default) read the decision log and every text file git lists. Fails on:
          a dated ID defined twice in the log; a malformed dated ID; a numbered entry
          (D594) after the log's first dated entry; a dated ID cited but not defined.
          A numbered ID defined twice is a warning: old numbers are frozen.
          A citation with a repo in front (other-game:D-2026-12-09-slug) is skipped.
  id      print a new ID from today's date and the words: decisions id camera hurry
          gives D-2026-12-09-camera-hurry. Fails if the log already defines it.

  --json  check: one JSON object { logs, cited, errors, warnings }
  --log   id: which log's prefix to use, when decisions.logs names more than one
  --date  id: use this date instead of today's (local time)

The log is decisions.logs in umm-dev.config.mjs, or the first of docs/DECISIONS.md,
DECISIONS.md and docs/plan/DECISIONS.md, with prefix D. A slug is 1 to ${MAX_WORDS} words.

exit: 0 clean (warnings allowed); 1 errors, or id taken; 2 usage or no log found`

/**
 * @param {string[]} argv
 * @param {{ cwd: string }} ctx
 */
export async function run(argv, ctx) {
  /** @type {{ values: { json?: boolean, log?: string, date?: string, help?: boolean }, positionals: string[] }} */
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        json: { type: 'boolean' },
        log: { type: 'string' },
        date: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (e) {
    console.error(`umm-dev decisions: ${e instanceof Error ? e.message : e}\n\n${HELP}`)
    return 2
  }
  const { values, positionals } = parsed
  if (values.help) {
    console.log(HELP)
    return 0
  }
  const [sub = 'check', ...words] = positionals
  if (sub !== 'check' && sub !== 'id') {
    console.error(`umm-dev decisions: no subcommand "${sub}"\n\n${HELP}`)
    return 2
  }
  const cfg = await loadConfig('decisions', { logs: null, exclude: [] }, ctx.cwd)
  const logs = findLogs(
    cfg.root,
    /** @type {import('../decisions/check.mjs').Log[] | null} */ (cfg.logs),
  )
  if (logs.length === 0) {
    console.error(
      'umm-dev decisions: no decision log (looked for docs/DECISIONS.md, DECISIONS.md, docs/plan/DECISIONS.md; set decisions.logs)',
    )
    return 2
  }

  if (sub === 'id') {
    if (words.length === 0) {
      console.error(`umm-dev decisions id: give the slug's words\n\n${HELP}`)
      return 2
    }
    const want = values.log?.replace(/\\/g, '/')
    const log = want ? logs.find((l) => l.file === want) : logs[0]
    if (!log) {
      console.error(`umm-dev decisions id: --log ${values.log} is not in decisions.logs`)
      return 2
    }
    if (values.date && !/^\d{4}-\d{2}-\d{2}$/.test(values.date)) {
      console.error('umm-dev decisions id: --date takes YYYY-MM-DD')
      return 2
    }
    const id = makeId(words, { prefix: log.prefix, date: values.date ?? new Date() })
    const why = malformed(id, log.prefix)
    if (why) {
      console.error(`umm-dev decisions id: ${id}: ${why}`)
      return 2
    }
    const abs = path.join(cfg.root, log.file)
    const taken = fs.existsSync(abs)
      ? entries(fs.readFileSync(abs, 'utf8'), log.prefix).find((e) => e.id === id)
      : undefined
    if (taken) {
      console.error(`umm-dev decisions id: ${id} is taken (${log.file}:${taken.line}); add a word`)
      return 1
    }
    console.log(id)
    return 0
  }

  if (words.length > 0) {
    console.error(`umm-dev decisions check: takes no paths\n\n${HELP}`)
    return 2
  }
  const report = checkDecisions({
    root: cfg.root,
    logs,
    exclude: /** @type {string[]} */ (cfg.exclude),
  })
  if (values.json) {
    console.log(JSON.stringify(report, null, 2))
    return report.errors.length > 0 ? 1 : 0
  }
  for (const w of report.warnings) console.log(`warning ${w.file}:${w.line}: ${w.id} ${w.message}`)
  for (const e of report.errors) console.log(`${e.file}:${e.line}: ${e.id} ${e.message}`)
  for (const l of report.logs) {
    const since = l.firstDated ? `, dated since ${l.firstDated}` : ', no dated IDs yet'
    console.log(`${l.file}: ${l.numbered} numbered, ${l.dated} dated${since}`)
  }
  console.log(
    `${report.cited} citations; ${report.errors.length} errors, ${report.warnings.length} warnings`,
  )
  return report.errors.length > 0 ? 1 : 0
}
