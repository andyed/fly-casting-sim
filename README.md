# Fly casting sim

A side-view simulation of a fly cast: a bending 9 ft rod, a weight-forward 5-weight line, a leader and a fly, driven by the caster's hand. The line is coloured by its tension, and a strip under the scene plots tension against position and time, so the loop shows up as what it is: a wave running out along the line.

It runs in the browser on a 2D canvas, with no dependencies and no build step.

## ▶ [Cast it in your browser at mindbendingpixels.com/fly-casting](https://mindbendingpixels.com/fly-casting/)

[![The simulator mid forward cast: the caster, the rod bent under load and the loop unrolling to the right; below it the tension strip, peak speeds and a film strip of the cast's key moments](media/sim.jpg)](https://mindbendingpixels.com/fly-casting/)

**[Design a stroke](https://mindbendingpixels.com/fly-casting/design)**: draw the hand's path, shape the arm's speed and the wrist's rotation with handles, or start from a menu of casts and casting faults, then cast it and see where the fly lands.

[![The stroke designer: the cast above, and below it the hand path plotted to scale with the rod drawn along it, Bezier handles, the wrist marker and the stop angle, beside a form of the stroke's numbers](media/designer.jpg)](https://mindbendingpixels.com/fly-casting/design)

**Read the essay: [The Loop Acts Like a Wave](https://mindbendingpixels.com/fly-casting/essay/)**

[![The same rod and line model in a 3D river: an overhead cast, a shoal bass that takes the fly and jumps twice, then the bass landed and released](media/river-scene.gif)](media/river-scene.mp4)

The same rod and line, in 3D: a scripted scene on a model of Georgia's Flint River at Flat Shoals. The rod, line, fly and fight run on this sim's model; the caster, the fish and the river bed are posed or generated. [As video, 720p](media/river-scene.mp4).

- **The sim** (`index.html`): cast with a drag or the arrow keys, strip and shoot line, or watch the standard cast.
- **The stroke designer** (`design.html`): choose Back or Forward to edit the hand path, hand speed and rod rotation for that stroke. Each plot resets independently. The back stroke starts after the lift, or from a straight airborne line with False cast on. The standard drift and pause follow the new back stop. Cast plays both strokes and reports each peak tip speed and the landing. The address keeps both edits. Links with only a forward stroke use the standard back cast.
- **The essay** (`essay/`): *The Loop Acts Like a Wave*, five results from the model with live figures, each marked as physics or as a choice we made. Its figures run the same code as the sim.
- **The model notes** (`docs/models.md`): the published models it draws on, the standard cast, a table of parameters marked measured, derived or guessed, a comparison with published timing, and a list of what the model gets wrong.
- **The cast versions** (`casts/`): every cast the model ships, each with a strobe figure and a record of its measures; `src/casts.js` is the registry.
- **The controls page** (`controls/`): how to cast the sim by hand.
- **What's new** (`CHANGELOG.md`, and `changelog/` on the site): what has been added, newest first. `node scripts/changelog.mjs` writes the page from the file.
- **The technical reference** (`reference/`): what the model computes, each equation and parameter linked to the lines that implement it; `scripts/check-reference.mjs` checks the links.
- **The casting faults** (`faults/`): faults a casting instructor would name, each as a change to the caster's motion, with a drawing, a comparison clip and whether the model reproduces it.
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

`?line=<metres>` sets the fly line out past the rod tip (3 to 18, default 9). `?slow=1` starts at quarter speed. `?rod=tube` casts a second rod profile, computed for a graphite tube, in place of the one fitted to a measured 9 ft 5-weight ([model notes](docs/models.md#the-rod-on-a-bench)). `?cast=<id>` makes Demo play any registered cast version instead of the standard cast (`?cast=cast-0-scripted` is the keyframed cast; [the cast versions page](casts/index.html) lists them); the arrow keys and the drag are the same either way. `?linehand=lump` casts with the one-lump line hand in place of the running line.

## The model

One particle chain runs from the butt of the rod to the fly, stepped with XPBD and small steps.

- **Rod**: 12 bending segments, with masses and stiffness fitted to a measured 9 ft 5-weight (EI about 30 N·m² above the grip to 0.04 at the tip-top; [the bench](docs/models.md#the-rod-on-a-bench)). `?rod=tube` casts a computed tube rod. It takes 16 inner steps per line step; its damping term softens it by an amount that depends on that step count, so the stiffness fit holds at 16.
- **Line**: a near-inextensible tapered chain with separate normal and tangential air drag, after Robson's lumped-mass line and Gatti-Bono and Perkins's tapered line. The first 30 ft weigh 140 grains, the AFTMA 5-weight standard.
- **Line hand**: strip pulls line in through the tip; shoot lets the line's tension pull more out. The line between the hand and the tip-top is a running line: fly line with its real mass, threaded through a guide at each rod node, with friction at the guides and its tension loading the rod. Its friction values are guesses. `?linehand=lump` (`LUMP_LINE_HAND`) selects a simpler line hand, one 2 g lump behind the tip-top. Segments split and merge at the tip so the chain keeps its resolution.
- **Hand**: kinematic. It is a grip with a position and an angle and no arm, and it does not yield to the rod.
- **The standard cast** (`src/standard.js`): the cast the model plays at a given length of line. From 5.25 to 10.5 m it is the level cast (cast-5-level), found by searching the hand's motion with the rod, line and drag untouched, held to a back cast near level that stays more than 1 m above the water behind the caster and to a lift that runs into the back cast with the rod's rotation never slowing. At 9 m the line lands 0.94 straight, the tip passes straight at 22.2 m/s (filmed casts: 22 to 26) and successive strokes are 1.30 s apart. Above 10.5 m it is cast-6-high-back and below 5.25 m the keyframed cast, `overheadCast`.

The distance constraints' multipliers give each segment's tension, which is what the tension view draws.

Known to be wrong: the back cast clears the water by little over 1 m, the forward stroke starts late against it, the tip is slow at the rod's deepest bend, rod damping is several times too high, a haul's effect on the 9 m cast is small and changes sign with the guessed friction in the guides, the best release comes later than instructors teach, slack line runs out of a rod at rest, and nothing lays out at 15 m of line. Not modelled yet: a caster's arm, the rear taper, wind, the third dimension (curve and reach casts, mends), and line memory. Air drag on the line, guide friction, rod damping and the hand's limits are guesses. `docs/models.md` has the detail and the numbers.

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

That is the keyframed cast (cast-0-scripted), which needs no set-up. The standard cast starts with the rod tip at the water, so the line is laid out from its start pose first:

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
console.log('fly lands', (rig.x[rig.n - 1] - rig.x[rig.tip]).toFixed(2), 'm past the tip'); // 10.98
```

| File | What it holds |
|---|---|
| `src/rodline.js` | The rig, its defaults, the solver step, the line hand and running line, loop finding |
| `src/standard.js` | The standard cast: which version plays at which length of line, interpolation between presets, the start pose |
| `src/casts.js` | The registry of every cast version, by permanent id |
| `src/caster.js` | The caster's grip path in a caster's terms (stops, travel, timing, limits) and each version's presets |
| `src/caster-run.js` | One cast with the caster, measured: back cast, loop, tail, layout, and Løvoll and Borger's events against rod-straight |
| `src/stroke.js` | The keyframed strokes of cast-0-scripted (overhead cast, false casts) and the drag servo |
| `src/measure.js` | Loop geometry, tail drop and tip-path measures |
| `src/faults.js` | Casting faults as changes to cast-0-scripted's motion |
| `src/scene.js` | Side-view canvas drawing shared by the essay's figures |
| `src/main.js` | The sim page: input, readout, tension strip |

## Tests and figures

```bash
npm test
```

A hundred and thirty-one tests in sixteen files. They guard the rod's static sag, first mode and bench fit; the standard cast (which version plays at which length, its measures at its presets and between them, that it is deterministic, and that it is the cast `essay/figures.json` was made with); the registry of cast versions against the records in `casts/`; the caster's grip path and its limits; the scripted overhead cast; the strip, hold, shoot, haul and running-line behaviour of the line hand; the fault definitions; the numbers on the technical reference page; that the change log page matches `CHANGELOG.md`; the detector that finds each cast's key moments for the film strip; the stroke designer's curves, paths and presets; the drag, mouse and voice controls; the pickup from the rod tip at the water; and the measured-cast fixture (its curves against the article's table, and the hand tracking's clock and angle checks).

```bash
npm run figures                        # the standard cast -> essay/figures.json
node scripts/figures.mjs --cast=<id>   # any cast version -> essay/figures-cast-<n>.json (cast-0-scripted: figures-old-cast.json)
node scripts/casts.mjs                 # every version's strobe figure and record -> casts/
node scripts/lever.mjs                 # section 3's event table and curves -> essay/lever.json
node scripts/loop-tension.mjs          # section 2's tension at the loop against mu v^2 -> essay/loop-tension.json
node scripts/check-numbers.mjs         # the numbers quoted in the essay, the model notes and this file, against all of the above
node scripts/figures-compare.mjs A B   # the essay's quoted numbers for two figures files, side by side
```

`figures.mjs` reruns every comparison in the essay on fixed 1/60 s frames. The run is deterministic and takes a few minutes. After the standard cast changes, run the first four in that order and then `check-numbers.mjs`: each line it fails is a sentence whose number has moved.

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
