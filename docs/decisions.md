# Decision IDs

`umm-dev decisions` gives each entry in a game's decision log an ID that two sessions cannot both
take, and checks that the log and every citation of it agree. Reach for it in any game where more
than one agent session writes to the log at once. It is **linked**: it runs from
`node_modules/@ummgames/dev`. Settings are the game's `decisions` section of
`umm-dev.config.mjs`, and most games need none.

**Why not the next number.** A counter (`D594` after `D593`) needs one place that hands numbers
out. Parallel sessions do not have one: each reads its own copy of the log, on its own branch, in
its own worktree, sometimes uncommitted. Two of them take the same number, and one renumbers
later through code comments, docs, copied files and commit messages, which cannot be changed.
Checking harder does not fix it. A sweep of the work tree cannot see another branch, a sweep of
the refs cannot see another checkout's uncommitted log, and clashes happened with both sessions
following the procedure.

An ID made from the date and a short slug needs no look at the log, so the clash cannot happen.
Two sessions only meet if they pick the same words on the same day. This check sees that when the
branches merge.

## Quick start

Take an ID for a new entry:

```sh
pnpm exec umm-dev decisions id camera hurry
```

```
D-2026-12-09-camera-hurry
```

Write the entry with the ID at the start of the line, in the log's own style:

```md
| D-2026-12-09-camera-hurry | 2026-12-09 | The camera hurries out of a block when only late. |
```

Cite it anywhere as the bare ID: `// The camera hurries out (D-2026-12-09-camera-hurry).` Then add
the check to the game's `pnpm check`, so a clash or a dangling citation fails before it lands:

```json
"check": "tsc --noEmit && biome check . && umm-dev decisions && vitest run"
```

A clean run ends with one line per log and a total:

```
docs/DECISIONS.md: 593 numbered, 1 dated, dated since D-2026-12-09-camera-hurry
4 citations; 0 errors, 0 warnings
```

## `umm-dev decisions`

```
umm-dev decisions [check] [--json]
umm-dev decisions id <words...> [--log <file>] [--date <YYYY-MM-DD>]
```

| Subcommand or option | Default | What it does |
|---|---|---|
| `check` | the default | Reads the log and every text file git lists (tracked and untracked, minus ignored). Fails on the four errors below. |
| `id <words...>` | | Prints a new ID from today's local date and the words, lowercased and joined by hyphens. Fails if the log already defines it. |
| `--json` | off | `check`: prints one JSON object, `{ logs, cited, errors, warnings }`. |
| `--log <file>` | the first log | `id`: which log's prefix to use, when `decisions.logs` names more than one. |
| `--date <YYYY-MM-DD>` | today | `id`: use this date instead. |

**Errors** (exit 1):
- a dated ID defined twice, in one log or across logs with the same prefix;
- a malformed dated ID: not a real date, capitals or other characters in the slug, or more than
  five words;
- a numbered entry (`D594`) after the log's first dated entry, because numbers are frozen once
  dated IDs begin;
- a dated ID cited in any text file that no log defines.

**Warnings** (exit 0): a numbered ID defined twice. Old clashes stay as they are. Renumbering
them would break the citations and commits that already point at them.

| Exit | Meaning |
|---|---|
| 0 | clean, or warnings only; `id` printed a free ID |
| 1 | errors; `id`: the ID is taken |
| 2 | usage, or no decision log found |

## Config: `decisions`

| Key | Default | What it does |
|---|---|---|
| `logs` | `null` | The logs to check, as `[{ file, prefix }]`, paths from the game root. `null` uses the first of `docs/DECISIONS.md`, `DECISIONS.md` and `docs/plan/DECISIONS.md` that exists, with prefix `D`. List archive files too, under the same prefix, so a clash across them is seen. A second ledger gets its own prefix: `{ file: 'docs/DEVIATIONS.md', prefix: 'DEV' }`. |
| `logs[].prefix` | `'D'` | The IDs' prefix: `D` gives `D-2026-12-09-camera-hurry`. |
| `exclude` | `[]` | Globs (`*`, `?`, `**`, from the game root) never scanned for citations, such as a client copied from another repo. |

## File formats

**An ID** is `<prefix>-<YYYY-MM-DD>-<slug>`. The slug is one to five words of lowercase letters
and digits, joined by single hyphens. Two to four words is the aim: short enough for a code
comment, long enough to say what the entry is about. The date is the day the entry was written.

**An entry** is a line that starts with its ID in one of these forms:
- a heading: `## D-2026-12-09-camera-hurry`;
- a bold lead: `**D-2026-12-09-camera-hurry (2026-12-09).** ...`, also as a list item, `- **D-...`;
- a table row's first cell: `| D-2026-12-09-camera-hurry | ...`.

Any other mention of an ID is a citation, in the log or anywhere else. Lines inside code fences
are not entries.

**A citation of another repo's log** puts the repo in front: `other-game:D-2026-12-09-their-call`.
The check skips it, since that log is not here. A bare `D-...` always means this repo's log.

**Examples in docs** that should not be checked use a placeholder the pattern cannot match, such
as `D-YYYY-MM-DD-slug`.

**Moving to dated IDs.** Nothing to set up. Old numbered entries stay as they are, and their
citations keep working. The next entry gets a dated ID, and from that line on the log takes no
new numbers. A line near the top of the log saying so helps a reader:
`From 2026-12-09, new entries take dated IDs (umm-dev decisions id <words>). D1 to D593 keep their numbers.`

## How it works

The check finds entries by their position at the start of a line, so it reads tables, headings
and bold-led lists alike. It then reads every text file git lists, under 8 MB, for tokens shaped
like `<prefix>-<4 digits>-<2>-<2>...`, and checks each one against the entries. It never reads
`node_modules`, even in a repo with no `.gitignore`, where git lists it as untracked. It does not read
old numbered citations (`D12`): in code, `D12` is too often something else (a 3D type, a key, a
cell). Since dated IDs never need renumbering, there is nothing about old numbers left to check
except their clashes, which it reports as warnings.

`id` reads only the log, never other branches: the ID is unique by its words, not by a look
around.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `defined twice; add a word to one slug` | Two sessions picked the same words on the same day, and both landed. | Add a word to the newer entry's slug and to its citations, in the same commit. |
| `a numbered entry after dated IDs began` | A branch cut before the switch added a `D594`. | Give it a dated ID with `umm-dev decisions id`, and update its citations. |
| `cited, but the decision log does not define it` | A typo, or the entry lives on a branch not yet merged. | Fix the spelling, or merge the branch that defines it first. |
| `malformed ID: the slug must be lowercase...` | Capitals, underscores or a double hyphen. | Use `umm-dev decisions id`, which writes the slug for you. |
| `no decision log` | The log is somewhere else. | Set `decisions.logs`. |
| An ID broken across two lines | A line wrap at a hyphen. | Keep each ID on one line. |

## For agents

- Take an ID with `umm-dev decisions id <two to four words>` and write the entry with it. Never
  count to the next number, and never look on other branches for a free one: the ID is free by
  its words.
- Never renumber an old entry, even a clashing one. Old numbers and their citations stay.
- Cite the bare ID in code, docs and commits. Put the repo in front only for another repo's log.
- Run `umm-dev decisions` before committing a log entry or a citation. Its errors are real: fix
  them, do not exclude them.
- When a merge reports `defined twice`, the entry that landed second takes the extra word.
