# Known issues

Behaviour that is wrong or surprising in the current version, each with a workaround. **When a
fix lands, its line is deleted here, and the changelog says so.** An issue found in a game goes
here, or upstream as an issue, never into a local patch of `node_modules`.

## Media

| Issue | Workaround |
|---|---|
| `capture`'s default output is `test-results/capture`, which Playwright empties on every e2e run | Set `capture.out` (and each edit list's `clips`) to a folder of its own |
| `store --draft`: the check step checks the full-quality file, not `-draft.mp4`. A draft reads as `skipped`, or a stale final file gets checked | Check drafts by eye; run without `--draft` before trusting the report |
| `cut` does not check a shot against its clip's length, or `length` against the shots' total. It can print `15.00 s` for a file that runs 13.5 s | Trust the store check step, or `ffprobe`, for the real duration |
| `cut` prints `0.0 MB` against `maxMB` for small files | Cosmetic |
| `capture --compare` with two folders that do not exist prints `SAME footage` and exits 0 | Check the folder names first |
| `hold: 'assign'` without `debugGlobal` is not rejected: the clock never holds, and the message says `window.null` | Always set `debugGlobal` with `hold: 'assign'` |
| Under `store`, the hint for a missing shots file names `capture.shots`; the `no plate` hint leaves out `--file <store.shots>` | The store's shots come from `store.shots` |
| `store --steps preflight` prints `store done:` although it made nothing | Cosmetic |
| `loop` accepts `--edge 0` and any `--crf` | Use the defaults unless you need otherwise |

## Build

| Issue | Workaround |
|---|---|
| `headers({ immutableAssets: true })` does not name a hashed file that another `enforce: 'post'` plugin listed after it writes, so that file keeps the default revalidating cache | List `headers()` after that plugin |
| `licences`: the error suggests a fallback file even when the missing piece is the package's `license` field; an `include` entry that is not at `node_modules/<name>` gives a raw `ENOENT` (pnpm transitive dependencies) | Add the package as a direct dependency, or give it a fallback licence file |

## glTF

| Issue | Workaround |
|---|---|
| `gltf optimize` merges materials that differ only in name, so a loader that tells a glowing part by its material's name finds one of the two | Give them different values or different `extras`, or run the game's own passes over `createGltfIO()` |
| `gltf optimize` drops the UVs of a mesh whose material has no texture, so a game that puts a texture on in code has none to use | Run the game's own passes, with `prune({ keepAttributes: true })` |
| `gltf optimize` drops a material nothing uses even when it carries `extras` | Give it to a mesh |

## Pixel UI

| Issue | Workaround |
|---|---|

## Agent kit and guards

| Issue | Workaround |
|---|---|
| Usage errors exit 64 in `gpu`, `worktree` and `merge`, and 2 everywhere else | Read each command's exit-code table; in `gpu run`, 2 means it gave up waiting |
| A non-numeric `gpu run --wait-limit` or `gpu wait --timeout` waits forever | Pass whole numbers |
| `gpu run` starts its watchdog just after the command. Killed in those few milliseconds, it leaves the command's children running, and the lease goes to the queue after `gpu.staleGraceSeconds` | Check for a leftover command after a run killed the moment it started |
| A waiter reclaims a dead run's lease after `gpu.staleGraceSeconds` even if the watchdog has not finished killing its tree, because the holder names no watchdog | Keep `gpu.staleGraceSeconds` well above the second or two the watchdog takes |
| `guard em-dash --staged` passes everything when git's `diff.mnemonicPrefix` or `diff.noprefix` is set, and skips paths git quotes (non-ASCII) | Leave those settings off, or run `guard em-dash <paths>` |
| A config that fails to load makes `guard` exit 1, not 2 | Read the message: it names the config error |
| The merge driver without `%P` skips the markdown check, so it resolves any file | Always pass `%P`, as docs/agent.md shows |
| `worktree remove <relative path>` resolves the path under `worktree.dir`, not the working directory | Pass a name, or an absolute path |
| On a machine at 90% CPU or more, `pnpm check` times out in `tests/agent/gpu.test.mjs` (its own 15 s waits) and in other tests that spawn `umm-dev` (vitest's 5 s). `main` fails the same way | Run the check when the machine is quieter; `--testTimeout=60000` clears all but the gpu waits |

## Runtime, presets and audio

| Issue | Workaround |
|---|---|
| A merged copy cannot be re-stamped | Take the new version with `copy --force`, then re-apply the game's change (upgrading.md) |
| `copy` does not warn when a file of the same name already exists elsewhere in the game | `--dry-run` first, and search for the file name |
| The Playwright preset replaces any `projects` a game passes | Build the config, then replace or extend its `projects` before `defineConfig` ([presets.md](presets.md)) |
| The Playwright preset's `devCommand` defaults to `pnpm dev` | Under npm, pass `devCommand: 'npm run dev --'` |
| Installed with npm, `umm-dev help` fails with `Cannot find package 'typescript'`: listing the commands loads `making-of`, which imports its optional peer. pnpm installs the peer, so games on pnpm never see it. Found in 0.26.1 and 0.27.0 | Under npm, add `typescript` to the devDependencies, or run a command by name (`umm-dev steam --help`) |
| `loudness` does not convert a string from the config, and then says `--target needs a number` even with no flag given | Write numbers, not strings, in the `loudness` section |
| `loudness` reads any file with 4 or more channels as 5.1, so a quad file's 4th channel weighs 0 | Meter quad files as stereo pairs |
| `runtime/dev/palette.ts`: `destroy()` removes the tuner panel without calling its `close()`, so its 500 ms poll keeps running | Close the tuner before destroying the palette |
| `pnpm test:slow`: `tests/testing/fake-portal.slow.test.mjs` can time out in its 10 s setup hook while the other slow files run beside it | Run that file alone: `pnpm exec vitest run --project slow tests/testing/fake-portal.slow.test.mjs` |
