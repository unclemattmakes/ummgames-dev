# The CPU pool: test suites sharing one machine

Several sessions testing at once can ask for far more workers than the machine has threads. Left
alone, Vitest starts one worker per CPU thread, less one, for every suite. Two suites on a 12-thread
machine start 22 workers. Everything crawls, slow tests reach their time limits and read as
failures, and the desktop stops answering.

The pool shares the CPU instead. A suite books workers that are free, runs narrower when the
machine is busy, and hands them back when it ends. It is **linked**: it runs from
`node_modules/@ummgames/dev` and ships nothing in the game's build.

It is not a lock. The [GPU lease](agent.md#umm-dev-gpu) makes sessions take turns, because two
measurements at once spoil each other. Tests only get slower side by side, so here nobody queues for
longer than a minute.

## Quick start

A game whose `vitest.config.ts` uses `vitestConfig` has nothing to do. Run the tests as usual:

```
$ pnpm test
CPU pool: running on 4 workers (4 of 8 in use on this machine).
```

A config that does not use the preset adds one line, at the root of the config:

```ts
// vitest.config.ts
import { cpuPool } from '@ummgames/dev/vitest'
import { defineConfig } from 'vitest/config'

export default defineConfig({ test: { globalSetup: [cpuPool] } })
```

## `umm-dev cpu`

```
umm-dev cpu status [--json]
```

```
$ pnpm exec umm-dev cpu status
7 of 8 workers in use, at most 4 per suite, 3120 MB of memory free
  my-game/some-worktree (pid 4242): 4 of 11 asked, 3m
  other-game (pid 5150): 3 of 3 asked, 0m
```

| Option | Default | What it does |
|---|---|---|
| `--json` | off | Print the folder, the settings, the use and every run as JSON |

**Exit codes:** 0 printed; 64 usage.

## What a suite gets

The least of these, and never less than one:

- what it asks for: `maxWorkers` from the config or the command line, else the threads less one,
  and never more than its number of test files;
- its `share`;
- the slots that are free;
- what fits in memory: free memory less `keepFreeMb`, divided by `workerMb`.

**With fewer than two slots free** it waits up to `waitSeconds` for two, then starts with what there
is. With nothing free it starts with one worker, and the pool runs a little over its size, on
purpose. A suite that asks for one worker takes the last slot at once.

**The number is fixed once a suite starts.** Vitest cannot add workers to a run, so a suite that
started narrow stays narrow. That is why one suite may not take the whole pool, and why a suite
waits a little before it settles for one worker.

**A watcher** (`vitest` with no `run`) books nothing, since it sits idle between runs. It is held to
two workers. **A suite started by a suite** gets one.

**Priority.** Suites keep normal CPU priority. Below normal, a process on a full machine got a third
to a half of the work done that a normal one did beside it, which is enough to push a slow test past
its time limit. The threads left out of the pool are what keep the desktop answering.

## Settings

The numbers belong to the machine, not to a game, so they are not in `umm-dev.config.mjs`. Put the
ones to change in `settings.json` in the pool's folder. They are read at each booking, so running
sessions pick them up with their next suite.

```json
{ "slots": 8, "share": 4 }
```

| Key | Default | What it does |
|---|---|---|
| `slots` | the CPU's threads less 4, at least 2 | Workers for the whole machine |
| `share` | half of `slots` | The most one suite may have |
| `waitSeconds` | `60` | How long a suite waits for two slots before it starts with what is free |
| `keepFreeMb` | `512` | Memory left alone when working out what fits |
| `workerMb` | `350` | Memory one worker is taken to need. `0` ignores memory |

| Variable | What it does |
|---|---|
| `UMM_CPU_POOL=off` | Run one suite outside the pool, at Vitest's own width. For a machine with nothing else on it |
| `UMM_CPU_PRIORITY=below` | Run one suite below normal CPU priority. For a long run nobody is waiting for, with no tight time limits |
| `UMM_CPU_DIR` | Another pool folder, for the kit's own tests. Never set it in a session: a session with its own folder shares with nobody |

**On CI** the pool stays out of the way: it does nothing when `CI` is set and there is no
`~/.umm-dev` folder.

## File formats

`~/.umm-dev/cpu/`, one per machine:

| Path | What it is |
|---|---|
| `runs/<pid>.json` | One running suite: `name`, `workers`, `asked`, `since` (epoch ms), `root`. Its modified time is the last refresh |
| `lock/` | Exists for the milliseconds a suite takes to count and book |
| `settings.json` | This machine's numbers. Optional |
| `cpu-pool.log` | `TAKE`, `DONE` and `SWEEP` lines: workers, use, wait, free memory, how long a run took |

## How it works

`cpuPool` is a Vitest `globalSetup` file. Vitest runs it once it has found the test files and before
it starts a worker, and reads `maxWorkers` after it. So the pool sets the number however the suite
was started, and a command with nothing to run books nothing.

**A dead run gives its slots back.** An entry counts as dead when its pid is gone, or when it has not
been refreshed for two minutes; a running suite refreshes its own every ten seconds. The second rule
covers Windows giving a dead run's pid to another program. The next suite to look removes the entry.

**If the pool cannot be read**, the suite says so and runs on up to its share. The pool never fails a
test run.

**What it does not cover:** typechecks, lints and builds, which are short and mostly use one thread,
and browsers. A browser with no GPU draws WebGL on the CPU and can take most of a machine by itself:
see "Troubleshooting".

## Troubleshooting

| Message or symptom | Cause | Fix |
|---|---|---|
| `CPU pool: 7 of 8 workers are in use. Waiting up to 60s for two ...` | Other suites have the slots | Wait: it starts by itself |
| A suite is slow and says `running on 1 worker` | It started while the pool was full or memory was short | `umm-dev cpu status` shows which. Let it finish, or start it again once the others are done |
| A suite says nothing about the pool | Its kit is older than 0.33.0, or its config has no `cpuPool` | `pnpm update @ummgames/dev`, and see "Quick start" |
| The machine is full, but `cpu status` shows few workers | Often a `chrome-headless-shell` drawing WebGL in software. Playwright's bare `chromium.launch()` starts one, and it has no GPU even under the GPU lease | Open it with `launchGpuChrome` from `@ummgames/dev/perf` ([perf.md](perf.md#launchgpuchromeoptions)), which stops if it has no GPU |
| Shards add up to more than expected | `VITEST_MAX_WORKERS` is set, and overrides each shard's `--maxWorkers` | Unset it |

## For agents

- **Run suites plainly.** Do not pass `--maxWorkers` to be polite or to be fast: the pool decides.
- **Do not split a suite into shards to speed it up.** Each shard books for itself, so shards take
  slots from other sessions.
- **A slow run is not a hung run.** Check `umm-dev cpu status` before stopping one. Never stop another
  session's run.
- **Never set `UMM_CPU_POOL=off`** while other sessions are working.
- **Never delete files in the pool's folder.** Dead entries go by themselves.
