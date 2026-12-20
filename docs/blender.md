# Blender: one headless run

`umm-dev blender` runs one Python script in headless Blender and fails unless the script says
what it made. It is the step behind a game's `pnpm blender`: art built from a script, with no hand
in Blender's window. It is **linked**: it runs from `node_modules`, and no game keeps a copy.

## Quick start

In the game's `package.json`:

```json
"scripts": { "blender": "umm-dev blender" }
```

Then:

```sh
pnpm blender build_art.py
```

When it works, it prints what the script reported and exits 0:

```
BUILT public/models/car.glb
RENDER captures/art/car.png
```

## `umm-dev blender`

```
umm-dev blender <script.py> [--] [args...]
```

- **The script** is a path from the game's root, or a bare name under `tools/blender/`. The root
  is the nearest folder at or above the working directory that holds a `package.json`.
- **The run** is `blender -b --factory-startup --python <script> -- <args>`, from the game's
  root. The factory settings keep a machine's own add-ons and preferences out of the build.
- **The args** go to the script after Blender's own `--`. Read them in Python with
  `sys.argv[sys.argv.index('--') + 1:]`. Put a `--` before args that hold `--help` or `-h`, or
  the command prints its own help.
- **Blender** is `BLENDER_EXE`, or else the default install path of Blender 5.1 on Windows.

## What a script prints

A script reports on lines of its own, each starting with one of these words:

| Line | Meaning |
|---|---|
| `BUILT <path>` | a file it wrote |
| `RENDER <path>` | a preview still it rendered |
| `TABLE <text>` | a row of a table to show, a triangle count for example |

The command prints the `TABLE` rows first, then the `BUILT` and `RENDER` lines. Everything else
Blender printed is dropped when the run works.

## When it fails

Blender exits 0 after a Python error, so the exit code alone proves nothing. The command fails,
and prints all of Blender's output, in three cases:

- Blender exited non-zero.
- The output holds a Python traceback.
- The script printed no `BUILT` or `RENDER` line.

So a script that died half way is never taken for one that worked. Exit codes: 0 the script
reported a build; 1 it did not, or Blender failed or is missing; 2 usage, or no such script.

## Rendering and the GPU

A script that renders takes the GPU. Wrap it in the lease ([agent.md](agent.md)), so parallel
sessions do not measure frames against it:

```sh
pnpm exec umm-dev gpu run --name art-preview -- pnpm blender build_art.py
```

## Moving a game off its own runner

Games used to carry a copy of this as `tools/blender/run.mjs`. To move one: point the `blender`
script at `umm-dev blender`, delete the copy, and change any mention of
`node tools/blender/run.mjs` to `pnpm blender`. The script paths and the lines a script prints
are the same.
