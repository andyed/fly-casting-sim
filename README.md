# Fly casting sim

A side-view simulation of a fly cast: a bending 9 ft rod, a weight-forward 5-weight line, a leader and a fly, driven by the caster's hand. The line is coloured by its tension, and a strip under the scene plots tension against position and time, so the loop shows up as what it is: a wave running out along the line.

It runs in the browser on a 2D canvas, with no dependencies and no build step.

**Read the essay: [The Loop Is a Wave](https://mindbendingpixels.com/fly-casting/essay/)** · **[Cast it in your browser](https://mindbendingpixels.com/fly-casting/)**

[![The same rod and line model in a 3D river: an overhead cast, a shoal bass that takes the fly and jumps twice, then the bass landed and released](media/river-scene.gif)](media/river-scene.mp4)

The same rod and line, in 3D: a scripted scene on a model of Georgia's Flint River at Flat Shoals. The rod, line, fly and fight run on this sim's model; the caster, the fish and the river bed are posed or generated. [As video, 720p](media/river-scene.mp4).

- **The sim** (`index.html`): cast with a drag or the arrow keys, strip and shoot line, or watch the standard cast.
- **The essay** (`essay/`): *The Loop Is a Wave*, five results from the model with live figures, each marked as physics or as a choice we made. Its figures run the same code as the sim.
- **The model notes** (`docs/models.md`): the published models it draws on, the standard cast, a table of parameters marked measured, derived or guessed, a comparison with published timing, and a list of what the model gets wrong.
- **The technical reference** (`reference/`): the equations as implemented, every parameter, the validation and the known limits, one level below the essay.
- **The controls page** (`controls/`): how to cast the sim by hand.
- The [project roadmap](roadmap.toml) tracks planned experiments.

## Run it

```bash
npm start
```

Then open http://127.0.0.1:5198/ for the sim and http://127.0.0.1:5198/essay/ for the essay. Any static file server works; the pages only need to be served over http so the ES modules load.

| Control | Action |
|---|---|
| Drag left / right | Swing the rod back and forward |
| `←` `→` `↓` | One back-cast, forward-cast or lowering stroke |
| `↑` (hold) | Strip line in |
| `Space` (hold) | Shoot: let go of the line |
| `D` | Demo: the standard cast with a short shoot |
| `S` | Slow motion (quarter speed) |
| `R` | Lay the line back out |

Where the fly touches down, a tick on the water gives the distance from the caster's feet. The last few landings stay as shorter ticks, so casts can be compared; `R` clears them.

`?line=<metres>` sets the fly line out past the rod tip (3 to 18, default 9). `?slow=1` starts at quarter speed. `?rod=tube` casts the original computed rod instead of the one fitted to a measured 9 ft 5-weight ([model notes](docs/models.md#the-rod-on-a-bench)). `?cast=old` makes Demo play the earlier keyframed cast instead of the standard cast; the arrow keys and the drag are the same either way.

## The model

One particle chain runs from the butt of the rod to the fly, stepped with XPBD and small steps.

- **Rod**: 12 bending segments, with masses and stiffness fitted to a measured 9 ft 5-weight (EI about 30 N·m² above the grip to 0.04 at the tip-top; [the bench](docs/models.md#the-rod-on-a-bench)). `?rod=tube` casts the original computed rod. It takes 16 inner steps per line step; its damping term softens it by an amount that depends on that step count, so the stiffness fit holds at 16.
- **Line**: a near-inextensible tapered chain with separate normal and tangential air drag, after Robson's lumped-mass line and Gatti-Bono and Perkins's tapered line. The first 30 ft weigh 140 grains, the AFTMA 5-weight standard.
- **Line hand**: strip pulls line in through the tip; shoot lets the line's tension pull more out, against one 2 g lump of line and a guessed guide friction. Segments split and merge at the tip so the chain keeps its resolution. A running line threaded through the guides, a line hand that slows to rest, and a release as the rod passes straight are options, off by default.
- **Hand**: kinematic. It is a grip with a position and an angle and no arm, and it does not yield to the rod.
- **The standard cast** (`src/standard.js`): one overhead cast, found by searching the hand's motion for a clean cast with the rod, line and drag untouched. Presets at 6, 7.5, 9, 10.5 and 12 m of line, interpolated between. It is clean (no tailing loop, the line laid out 0.93 straight at 9 m) and slower than measured casts: 1.74 s from back stop to forward stop against 1.1 to 1.3 s published. The earlier keyframed cast, which tailed, is still there as `overheadCast`.

The distance constraints' multipliers give each segment's tension, which is what the tension view draws.

Known to be wrong: the cast's timing is slow, rod damping is several times too high, a haul loses distance on the 9 m cast, little line shoots, and nothing lays out past about 12 m of line. Not modelled yet: a caster's arm, the rear taper, wind, the third dimension (curve and reach casts, mends), line memory, and a haul that adds distance to a cast that already lays out. Air drag on the line, guide friction, rod damping and the hand's limits are guesses. `docs/models.md` has the detail and the numbers.

## Use the model in your own code

`src/rodline.js` and `src/stroke.js` have no DOM dependencies and run in Node.

```js
import { makeRig, step, lineOutOf } from './src/rodline.js';
import { overheadCast } from './src/stroke.js';

const rig = makeRig({ lineOut: 9 });
const cast = overheadCast(0.5, { ...rig.hand }, { lineOut: lineOutOf(rig) });
while (rig.time < cast.end + 1.5) step(rig, 1 / 60, cast.at);
console.log('fly lands at', rig.x[rig.n - 1].toFixed(2), 'm');
```

That is the earlier keyframed cast, which needs no set-up. The standard cast starts with the rod tip at the water, so the line is laid out from its start pose first:

```js
import { makeRig, step, layOut, lineOutOf } from './src/rodline.js';
import { standardCast, standardStart } from './src/standard.js';

const rig = makeRig({ lineOut: 9 });
const start = standardStart(rig.o.hand, 9);
rig.hand = { ...start };
layOut(rig);
for (let f = 0; f < 90; f++) step(rig, 1 / 60, () => start);
const t0 = rig.time + 0.05;
const cast = standardCast(t0, rig.o.hand, { lineOut: lineOutOf(rig) });
while (rig.time < cast.end + 1.5) step(rig, 1 / 60, (t) => (t < t0 ? start : cast.at(t)));
console.log('fly lands', (rig.x[rig.n - 1] - rig.x[rig.tip]).toFixed(2), 'm past the tip'); // 10.93
```

| File | What it holds |
|---|---|
| `src/rodline.js` | The rig, its defaults, the solver step, the line hand and running line, loop finding |
| `src/standard.js` | The standard cast for any length of line: presets, interpolation, the start pose |
| `src/caster.js` | The caster's grip path in a caster's terms (stops, travel, timing, limits) and the reference presets |
| `src/caster-run.js` | One cast with the caster, measured: timing against rod-straight, loop, tail, layout |
| `src/stroke.js` | The earlier keyframed strokes (overhead cast, false casts) and the drag servo |
| `src/measure.js` | Loop geometry, tail drop and tip-path measures |
| `src/faults.js` | Casting faults as changes to the earlier cast's motion; being re-based on the standard cast |
| `src/scene.js` | Side-view canvas drawing shared by the essay's figures |
| `src/main.js` | The sim page: input, readout, tension strip |

## Tests and figures

```bash
npm test
```

Fifty-three tests in six files. They guard the rod's static sag, first mode and bench fit; the standard cast (clean at its presets and between them, deterministic, and the same cast `essay/figures.json` was made with); the caster's grip path and its limits; the earlier overhead cast; the strip, hold, shoot, haul and running-line behaviour of the line hand; and the fault definitions.

```bash
npm run figures                      # the standard cast  -> essay/figures.json
node scripts/figures.mjs --cast=old  # the earlier cast   -> essay/figures-old-cast.json
node scripts/figures-compare.mjs     # the essay's quoted numbers for both, side by side
```

`figures.mjs` reruns every comparison in the essay on fixed 1/60 s frames. The run is deterministic and takes a few minutes. `figures-compare.mjs` reads the two JSON files and prints a table; it runs no casts.

## Sources

- Spolek, G. A. (1986). The mechanics of flycasting: the flyline. *American Journal of Physics*, 54(9). [doi:10.1119/1.14425](https://doi.org/10.1119/1.14425)
- Robson, J. M. (1990). The physics of fly casting. *American Journal of Physics*, 58(3). [doi:10.1119/1.16191](https://doi.org/10.1119/1.16191)
- Ekander, H., Perkins, N. C., & Richards, B. W. (2025). Development of a simulation model for fly casting and application to overhead casting. *Sports Engineering*, 28, 2. [doi:10.1007/s12283-024-00482-4](https://doi.org/10.1007/s12283-024-00482-4). The fullest published model of rod and line; this sim is a lighter, real-time one.
- Gatti-Bono, C., & Perkins, N. C. (2002). Physical and numerical modelling of the dynamic behavior of a fly line. *Journal of Sound and Vibration*, 255(3). [doi:10.1006/jsvi.2001.4180](https://doi.org/10.1006/jsvi.2001.4180)
- Gatti-Bono, C., & Perkins, N. C. (2003). Comparison of numerical and analytical solutions for fly casting dynamics. *Sports Engineering*, 6(3). [doi:10.1007/BF02859893](https://doi.org/10.1007/BF02859893)
- Gatti-Bono, C., & Perkins, N. C. (2004). Numerical model for the dynamics of a coupled fly line/fly rod system and experimental validation. *Journal of Sound and Vibration*, 272(3–5). [doi:10.1016/S0022-460X(03)00419-X](https://doi.org/10.1016/S0022-460X(03)00419-X)
- Wang, G., & Wereley, N. M. (2011). Analysis of fly fishing rod casting dynamics. *Shock and Vibration*, 18(6). [doi:10.1155/2011/859054](https://doi.org/10.1155/2011/859054)
- Macklin, M., Müller, M., & Chentanez, N. (2016). XPBD: position-based simulation of compliant constrained dynamics. [doi:10.1145/2994258.2994272](https://doi.org/10.1145/2994258.2994272)
- Macklin, M., et al. (2019). Small steps in physics simulation. [doi:10.1145/3309486.3340247](https://doi.org/10.1145/3309486.3340247)
- Ekander, H. Verification fly rod. [willmanco.se/verif_rod.htm](https://www.willmanco.se/verif_rod.htm). The bench measurements the rod is fitted to.

The published timing measurements the model is compared with (Løvoll & Borger; Anderson, Perkins & Richards; Ekander's reference cast) are listed in [`docs/models.md`](docs/models.md#sources).

## License

Code: MIT (see `LICENSE`). The essay's text and figures: CC BY 4.0 (see `essay/LICENSE.md`).
