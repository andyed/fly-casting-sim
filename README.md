# Fly casting sim

A side-view simulation of a fly cast: a bending 9 ft rod, a weight-forward 5-weight line, a leader and a fly, driven by the caster's hand. The line is coloured by its tension, and a strip under the scene plots tension against position and time, so the loop shows up as what it is: a wave running out along the line.

It runs in the browser on a 2D canvas, with no dependencies and no build step.

**Read the essay: [The Loop Is a Wave](https://mindbendingpixels.com/fly-casting/essay/)** · **[Cast it in your browser](https://mindbendingpixels.com/fly-casting/)**

[![The same rod and line model in a 3D river: an overhead cast, a shoal bass that takes the fly and jumps twice, then the bass landed and released](media/river-scene.gif)](media/river-scene.mp4)

The same rod and line, in 3D: a scripted scene on a model of Georgia's Flint River at Flat Shoals. The rod, line, fly and fight run on this sim's model; the caster, the fish and the river bed are posed or generated. [As video, 720p](media/river-scene.mp4).

- **The sim** (`index.html`): cast with a drag or the arrow keys, strip and shoot line.
- **The essay** (`essay/`): *The Loop Is a Wave*, an illustrated walk through what the model gets right, which of its numbers are measured and which are guessed, and what it still gets wrong. Its live figures run the same code as the sim.
- **The model notes** (`docs/models.md`): the published models it draws on and a table of every parameter with its status.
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
| `D` | Demo: an overhead cast with a short shoot |
| `S` | Slow motion (quarter speed) |
| `R` | Lay the line back out |

Where the fly touches down, a tick on the water gives the distance from the caster's feet. The last few landings stay as shorter ticks, so casts can be compared; `R` clears them.

`?line=<metres>` sets the fly line out past the rod tip (3 to 18, default 9). `?slow=1` starts at quarter speed. `?rod=tube` casts the original computed rod instead of the one fitted to a measured 9 ft 5-weight ([model notes](docs/models.md#the-rod-on-a-bench)).

## The model

One particle chain runs from the butt of the rod to the fly, stepped with XPBD and small steps.

- **Rod**: 12 bending segments, with masses and stiffness fitted to a measured 9 ft 5-weight (EI about 30 N·m² above the grip to 0.04 at the tip-top; [the bench](docs/models.md#the-rod-on-a-bench)). `?rod=tube` casts the original computed rod. It takes 16 inner steps per line step, because a stiff chain under-converges otherwise.
- **Line**: a near-inextensible tapered chain with separate normal and tangential air drag, after Robson's lumped-mass line and Gatti-Bono and Perkins's tapered line. The first 30 ft weigh 140 grains, the AFTMA 5-weight standard.
- **Line hand**: strip pulls line in through the tip; shoot lets the line's tension pull more out. Segments split and merge at the tip so the chain keeps its resolution.
- **Hand**: kinematic. The grip is held and everything else follows.

The distance constraints' multipliers give each segment's tension, which is what the tension view draws.

Not modelled yet: line running through the guides as its own body, the rear taper, a haul that pays off in distance, wind, the third dimension (curve and reach casts, mends), and line memory. `docs/models.md` has the detail, including where the model disagrees with what casters report.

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

| File | What it holds |
|---|---|
| `src/rodline.js` | The rig, its defaults, the solver step, loop finding |
| `src/stroke.js` | Scripted strokes (overhead cast, false casts) and the drag servo |
| `src/scene.js` | Side-view canvas drawing shared by the essay's figures |
| `src/main.js` | The sim page: input, readout, tension strip |

## Tests and figures

```bash
npm test
```

Six tests guard the rod's static sag and first mode, a full overhead cast, and the strip, hold and shoot behaviour of the line hand.

```bash
npm run figures
```

Reruns every comparison in the essay on fixed 1/60 s frames and rewrites `essay/figures.json`. The run is deterministic and takes a few minutes.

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

## License

Code: MIT (see `LICENSE`). The essay's text and figures: CC BY 4.0 (see `essay/LICENSE.md`).
