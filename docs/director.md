# Director: a documentary camera that films itself

A camera that films a living scene with nobody at the controls: a screensaver, an attract mode,
a spectator view, a broadcast of the AI playing. It cuts like a nature documentary, not a
security feed. Wide shots set the scene and hold longest, portraits hold long enough to meet a
character, action cuts faster. It fades through black between shots, cuts hard into a moment
worth seeing, follows a subject that dies down to where it lies, and moves no faster than a
diver swims.

| Piece | Kind | What it does |
|---|---|---|
| `runtime/director/director.ts` | copied | The editor: which shot next, for how long, and how to cut to it |
| `runtime/director/framing.ts` | copied | The camera operator: where the camera is for each shot, frame by frame |
| `runtime/director/rig.ts` | copied | Both on a three.js camera, once a frame: fades, limits, a subject for each shot |
| `runtime/director/stage.ts` | copied | What the game tells it: how to read a subject, the ground and the ceiling |
| `runtime/director/scale.ts` | copied | Every distance and speed, by name, and `size` and `pace` to set them to a scene |

It imports `three`, which the game must depend on. Copy the whole folder: its files import each
other.

## Quick start

1. Copy the folder:

   ```sh
   pnpm exec umm-dev copy director
   ```

2. Describe the game's world as a `Stage`: how to read one of its subjects, which are alive, and
   the ground and the ceiling.

   ```ts
   import type { Stage } from './director/stage'

   const stage: Stage<Creature> = {
     view: {
       alive: (c) => c.active && !c.dead,
       position: (c) => c.mesh.position,
       forward: (c, out) => out.copy(c.heading),
       goal: (c) => c.target?.position ?? null,
     },
     subjects: () => creatures.filter((c) => c.active && !c.dead),
     groundAt: (x, z) => terrainHeight(x, z),
     ceiling: SURFACE_Y,
   }
   ```

3. Give it the camera, and update it every frame. Draw `fade` as black over the picture.

   ```ts
   import { DirectedCamera } from './director/rig'

   const rig = new DirectedCamera(camera, { stage })
   function frame(dt: number) {
     rig.update(dt, scout.report())
     blackLayer.style.opacity = String(rig.fade)
   }
   ```

When it works, the first shot is a slow, high orbit of everything for 10 s, then a fade through
black to the next.

4. If the game's subjects are not about a unit long, or move much faster than a fish, set the
   scene's `size` and `pace` (see "Size and pace", below):

   ```ts
   const rig = new DirectedCamera(camera, { stage, size: 8, pace: 1.5 })
   ```

## `DirectedCamera(camera, options)`

`rig.ts`. Owns a `Director` and a `Framing`, and moves a `PerspectiveCamera`.

| Option | Value | Default | What it does |
|---|---|---|---|
| `stage` | `Stage<S>` | required | The game's world. See `stage.ts`, below. |
| `random` | `() => number` | `Math.random` | Every draw it makes: shot picks, lengths, orbits, fades. Pass a seeded one for a sequence that repeats. |
| `size` | number above 0 | `1` | How big the scene is: every distance, and every speed in units, is multiplied by it. See "Size and pace". |
| `pace` | number above 0 | `1` | How quick the camera is: every speed, turn and easing rate is multiplied by it. |
| `distances` | `Partial<Distances>` | none | Any distance by name, in the scene's units, used as given. |
| `speeds` | `Partial<Speeds>` | none | Any speed by name, used as given. |
| `keepClear` | units | `0.8` by `size` | The camera is pushed softly out of any subject nearer than this. `0` turns it off. The same as `distances.keepClear`. |
| `maxSpeed` | units a second | `0.5` by `size` and `pace` | Top speed of the camera between cuts. The same as `speeds.maxSpeed`. |
| `maxLookSpeed` | units a second | `1` by `size` and `pace` | Top speed of the point it looks at. |
| `maxTurn` | degrees a second | `30` by `pace` | Top turn. |

| Member | What it is |
|---|---|
| `update(dt, moment?)` | Once a frame. `moment` is the game's scout's report this frame, or null. |
| `reset()` | Back to the opening wide shot, eased from where the camera is. Call it when the rig takes the camera over and for a fresh scene. |
| `fade` | 0 clear to 1 black. Out in 0.3 to 0.5 s with the picture frozen, black for 0.1 to 0.2 s while the camera jumps, in over 0.4 to 0.7 s. |
| `shot` | The shot on screen: `type`, `duration`, `subject`, `transition`, `focus`, `priority`, `death`. |
| `speed`, `turn` | The camera's speed and turn last frame, for an overlay. A jump reads 0. |
| `scale` | The distances and speeds it works with, as the options made them: `scale.d.portrait`, `scale.v.maxSpeed`. |
| `director`, `framing` | The two parts, for a debug overlay (`director.debug()`). |

## `Director(options)`

`director.ts`. The editor. It holds no camera.

| Option | Value | Default | What it does |
|---|---|---|---|
| `view` | `alive` and `position` of a `SubjectView<S>` | required | How to tell a subject died in shot, and where. |
| `random` | `() => number` | `Math.random` | Shot picks and lengths. |

**The sequence.** Five phases in turn, ESTABLISHING, INTRODUCE, DEVELOP, CLIMAX, RESOLVE, then
round again. Each draws its count of shots afresh each time round: 2 or 3, 2 to 4, 3 to 5, 1 or 2,
2 or 3. The opening phase's first count is 2.

**The pick.** From the phase's pool (`POOLS`), never the last shot again. The candidates are
scored by how unlike the last they look (`LOOKS`: angle, size, motion, whether it follows a
subject), the one before last is marked down to 0.3 of its score, and one is drawn from the top
half.

**The length.** `DURATIONS[type].base`, 20% either way, kept between its `min` and `max`.

**A scout's moment.** A `Moment` with `moment: true` cuts the shot short, hard, to `shot` (a
chase follow if it names none) on `subject`:

| Excitement | Cuts when |
|---|---|
| `EPIC` | the shot has run 6 s (`MIN_SHOT_S`) |
| `HIGH` | the shot has run 6 s and is past half way |
| `MEDIUM`, `LOW` | never; the shot runs its length |

There are 3 s between one such cut and the next. `alert(moment)` is the same for a moment the
game raises out of band: priority 0.75 or more, 6 s in, 3 s since the last.

**A subject that dies in shot.** `shot.death` is set: `FOLLOW_DOWN` for 3 s, the camera drifting
down with the body, then `HOLD_BEAT` until 5.5 s, the camera still. Then the next shot.

**The shots.**

| Shot | Where the camera is |
|---|---|
| `ESTABLISHING_WIDE` | 5 above the middle of everything, orbiting at 5.5 |
| `LOOK_UP` | 2 below and 3 aside a subject, looking up past it at the light (underwater, Snell's window) |
| `HERO_PORTRAIT` | orbiting a subject at its eye level, 2.5 away, side on to it |
| `SIDE_TRACK` | square on to a subject's side, 2.8 away, tracking it |
| `GROUND_HIDE` | locked off on the ground near a subject, panning slowly across the life above |
| `MACRO_DETAIL` | 1.5 behind and a touch aside a subject, at its level |
| `SLOW_REVEAL` | 1 from a subject, pulling back at 0.35 a second to 6 |
| `FLY_THROUGH` | a dolly from one subject to another over the shot (no pool; a scout can call it) |
| `CHASE_FOLLOW` | behind, beside and above a subject, looking well ahead |
| `REACTION_CUT` | in front of a subject, 1.8 away, looking back at it |
| `EDGE_LOOK_IN` | low on the edge of everything, 6 out, looking up and in at about 75 degrees (no pool) |

## `Framing(stage, random?, scale?)`

`framing.ts`. `frame(shot, dt)` returns this frame's `position`, `lookAt`, the `smoothing` and
`lookSmoothing` rates the rig eases at, and `nonTracking` for a shot that looks at the scene
rather than a subject. The vectors are its own, overwritten by the next call. Every position is
kept `clearance` (0.3) over `groundAt` and under `ceiling` (`wideCeilingGap`, 0.5, for the wide
shot), and the target moves no faster than `targetSpeed` (0.5 a second) within a shot, its look
point `lookTargetSpeed` (0.8). `scale` takes the same `size`, `pace`, `distances` and `speeds` as
the rig, or a rig's `scale`.

## Size and pace

`scale.ts`. The defaults were tuned on fish about a unit long, filmed at a diver's pace. Two
numbers set them to another scene, and any one value can be set by name:

- **`size`** multiplies every distance, and every speed measured in units a second. Cars about 4
  units long take `size: 4`: every shot keeps its look and is four times as big, and the camera
  covers four times the ground in the same time. Distances with no name (a look's lead ahead of
  its subject, a small lift) scale with it too.
- **`pace`** multiplies every speed and turn, and the rig's easing rates. `pace: 2` is a camera
  twice as quick for fast subjects. Shot lengths and fades do not change.
- **`distances` and `speeds`** set one value by name, in the scene's units. A value given here is
  used as it is: `size` and `pace` do not multiply it.

| Distance | Default | What it is |
|---|---|---|
| `clearance` | 0.3 | Above the ground and below the ceiling |
| `wideRadius`, `wideHeight` | 5.5, 5 | The wide shot's orbit round the middle of everything, and its height above it |
| `wideCeilingGap` | 0.5 | The wide shot's gap below the ceiling |
| `portrait` | 2.5 | A hero portrait's orbit round its subject |
| `chaseBehind`, `chaseSide`, `chaseAbove` | 1.5, 1.8, 0.8 | A chase's place from its subject |
| `sideTrack` | 2.8 | A side track, square on to its subject |
| `hideScatter`, `hideHeight` | 4, 0.5 | A ground hide: up to this far either way from a subject, this high off the ground |
| `lookUpBelow`, `lookUpAside` | 2, 3 | A look up: below its subject, and up to this far aside |
| `revealFrom`, `revealTo` | 1, 6 | A slow reveal's start and end |
| `flyAside` | 3 | A fly-through's start and end, to the side of its subjects |
| `reaction` | 1.8 | A reaction cut, in front of its subject |
| `macroBehind`, `macroAside` | 1.5, 0.3 | A macro detail's place from its subject |
| `edge`, `edgeHeight` | 6, 0.6 | An edge look-in, out from the middle of everything and off the ground |
| `keepClear` | 0.8 | The camera is pushed out of any subject nearer than this |
| `cluster` | 10 | Subjects this near one another are a cluster, for a shot that needs a subject |

| Speed | Default | Scaled by | What it is |
|---|---|---|---|
| `maxSpeed`, `maxLookSpeed` | 0.5, 1 units/s | size, pace | The camera's top speed, and its look point's |
| `maxTurn` | 30 degrees/s | pace | The top turn |
| `targetSpeed`, `lookTargetSpeed` | 0.5, 0.8 units/s | size, pace | A shot's own target within the shot, and its look point |
| `reveal` | 0.35 units/s | size, pace | A slow reveal's pull back |
| `wideOrbit`, `portraitOrbit`, `revealOrbit` | 0.15, 0.08, 0.03 radians/s | pace | Orbits |
| `hidePan`, `edgeDrift` | 0.02, 0.01 radians/s | pace | A hide's pan and an edge's drift |

`scaleOf(options)` returns the values the rig and framing work with: `{ size, pace, d, v }`.
`DISTANCES` and `SPEEDS` are the defaults.

## `stage.ts`

| Field | What it is |
|---|---|
| `view.alive(s)` | Still worth filming. |
| `view.position(s)` | Where it is. Read every frame, never written. |
| `view.forward(s, out)` | Which way it faces, written into `out`. Only x and z are read. |
| `view.goal?(s)` | Where it is heading, or null. Shots lead toward it. |
| `subjects()` | Every subject alive now. Called a few times a frame. |
| `groundAt(x, z)` | The ground's height. |
| `ceiling` | The height the camera never rises past. `Infinity` for none. |

## Config

None. A game passes its options to the constructor.

## How it works

**The rig asks, then moves.** Each frame: a fade under way runs first (the picture holds while
it fades out); the director says whether to change shot; a new shot gets a subject if it needs
one (the nearest to the densest cluster, the subject with most others within 10, or any) and
either fades or cuts; otherwise the framing gives this frame's target and the rig eases toward
it, `1 - exp(-rate * dt)` of the way, with the rates capped at 1.5 and 1.2.

**Then the limits, in this order:** the push out of subjects, the camera's top speed, the look
point's, the top turn, and the look kept off straight up or down (where three's `lookAt` spins).
A subject outside the title-safe circle (40% of the shorter side from the middle) pulls the look
point toward it, harder the further out.

**Distances suit subjects about a unit long, at a diver's pace,** as they were tuned on fish. A
game with larger, smaller or faster subjects sets `size` and `pace` (see "Size and pace").

## Adopting it over a game's own camera

A game that has its own copy of these parts (an editor, an operator, a controller loop) can take
these instead. Its scout stays its own: map its report to a `Moment`. Shot names changed on the
way here: `SNELLS_WINDOW` is `LOOK_UP` and `KELP_EDGE` is `EDGE_LOOK_IN`. Three things behave
differently from the copy these came from: a scout's suggested shot is used (the copy read a
field the scout never set, so every cut-in was a chase); the wide shot looks at the middle of
everything, and the fallback sits beside it (the copy overwrote the middle with an offset before
using it); and a ground hide or edge shot starts its pan afresh each time.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| The camera sits still and black flashes every few seconds. | `subjects()` is empty, or `alive` is false for all of them, so each shot has nothing to follow. | Check `subjects()` returns the living subjects, not a pool with dead slots. |
| The camera goes through the floor. | `groundAt` is in another space from the camera, or the ground is a mesh the function does not describe. | Return the ground's height in world units at (x, z). |
| Every shot is too close or too far for the game's subjects. | The defaults suit subjects about a unit long. | Set `size` to the subjects' length in units; see "Size and pace". |
| The camera cannot keep up with fast subjects. | The defaults are a diver's pace. | Set `pace` above 1, or `speeds.maxSpeed` alone. |
| No fade shows. | `fade` is read but never drawn. | Draw black over the picture at `rig.fade` opacity each frame. |
| A test's shot sequence changes from run to run. | `random` defaults to `Math.random`. | Pass a seeded `random`. |

## For agents

- Copy the whole folder; `rig.ts` imports the other four.
- A new distance or speed goes in `DISTANCES` or `SPEEDS` in `scale.ts` and in the tables here,
  never as a bare number in a shot: `size` and `pace` must reach it.
- The game keeps its scout. Do not move one into the kit: what is worth filming is the game's.
- `tests/runtime/director.test.mjs` holds the sequence, the cut-ins, the death beat, the bounds,
  the speed and turn limits, the fades, and the scale (a tank ten times the size is framed ten
  times as far, and a rig's limits scale). Change a number in the code, and its row here.
