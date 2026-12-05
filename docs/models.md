# Fly casting sim: rod and line models

The sim (`index.html`, `src/`) is a planar side view of one overhead cast: rod, fly line, leader and fly, driven by the caster's hand. This note records which published models it borrows from, which of its numbers are measured, derived or guessed, and where it is known to be wrong.

Numbers quoted for the standard cast come from `essay/figures.json` (`scripts/figures.mjs`) or from `runCaster(standardOptions(9))` in `src/caster-run.js`. Numbers quoted for "the earlier cast" come from `essay/figures-old-cast.json` or from the notes in `roadmap.toml`. `node scripts/figures-compare.mjs` prints the two figures files side by side.

The repo also holds the essay (`essay/`), a technical reference page with the equations as implemented (`reference/`), and a page of control instructions for the sim (`controls/`).

## The models it draws on

- **Spolek (1986), "The mechanics of flycasting: the flyline"**, Am. J. Physics. An early mechanics of the line in flight: the moving loop between a stationary leg and a travelling leg.
- **Robson (1990), "The physics of fly casting"**, Am. J. Physics. The line as a chain of lumped masses. The sim's line is this kind of chain.
- **Gatti-Bono & Perkins (2002), "Physical and numerical modelling of the dynamic behavior of a fly line"**, J. Sound and Vibration; **(2003)**, "Comparison of numerical and analytical solutions for fly casting dynamics", Sports Engineering; **(2004)**, "Numerical model for the dynamics of a coupled fly line/fly rod system and experimental validation", J. Sound and Vibration. A tapered line under tension, bending, normal and tangential drag, and weight. The sim's split of air drag into normal and tangential parts follows this line of work. This summary has not been checked against the papers' full text.
- **Wang & Wereley (2011), "Analysis of fly fishing rod casting dynamics"**, Shock and Vibration 18(6). A nonlinear finite-element rod with a lumped-parameter line (after Robson) at its tip. Their simulations suggest that the rod's flexibility has to be modelled. (They build on Hendry and Hubbard's earlier rod model, which we haven't read.)
- **Ekander, Perkins & Richards (2025), "Development of a simulation model for fly casting and application to overhead casting"**, Sports Engineering 28, article 2. The fullest published model, and one this sim does not borrow from: rod, line, leader and fly as one continuous elastic body with the material's own damping, solved implicitly in time (generalized-α), with energies and the work done by drag, damping and the caster as outputs. Animations at [willmanco.se](https://www.willmanco.se/). This sim trades that rigour for speed: it runs in real time in a browser so it can be cast by hand.

The page draws the loop as a wave. Tension carries it: a transverse disturbance in a string under tension T with mass per length μ travels at √(T/μ). By geometry alone (a line that doesn't stretch, with a still rod leg), the loop moves at half the fly leg's speed. In the standard cast the loop's speed over the fly leg's has a median of 0.47 in the second after the forward stop (the middle half of the frames run from 0.40 to 0.65), and over that second the loop covers 0.56 of the distance the fly leg does. The loop is located at a chain node, 15 cm from the next, so the frame-by-frame ratio is coarse. The tension strip plots tension against position along the line and time, with the loop's position marked in white.

## What the sim computes

- **One particle chain**, butt to fly, stepped with XPBD (Macklin et al., "small steps"): distance constraints along the chain, angle constraints for bending, quadratic drag split into normal (C_n = 1.0) and tangential (C_t = 0.02) parts and applied semi-implicitly. Both coefficients are guesses.
- **The rod gets its own inner steps.** Held level, the rod sags 13.4 cm with one inner step per line step, 5.4 cm with 16 and 5.1 cm with 64, so the sag is still falling at 64. The cause is the damping term, whose softening of the static bend is proportional to the damping constant times the rod's time step; with damping at zero the rod's first mode is the same from 8 steps up (a convergence study, not yet in the repo). The line's tension at the tip is passed to the rod as a force each step. `tests/cast.test.js` guards this convergence.
- **Rod damping is one constant**, `rodDamping` = 0.012 s, an XPBD bending damping proportional to stiffness. It is a guess and it is too high (see "What it gets wrong").
- **The line hand moves line through the tip.** The first segment past the tip stretches or shrinks as line feeds, and splits in two past 1.5 normal lengths or merges with the next below 0.5, so the chain keeps its resolution. Each node carries its distance from the fly line's front end, so mass and diameter follow the real taper as line comes and goes. Line beyond the 9.1 m head is thin running line (0.35 g/m, 0.9 mm).
  - *Strip* pulls line in at 1.5 m/s (reached in 0.08 s), down to 1 m out; the leader knot doesn't pass the tip-top.
  - *Shoot* lets go: tension at the tip, less a quarter lost to guide friction and 0.02 N of drag, accelerates the line behind the tip (taken as one 2 g lump) outward, up to 20 m out. The line can't push back in.
  - *Hold* after a strip or a shoot sets the line's feed speed to zero in one solver step.

### The caster's hand

The hand is kinematic. It is a grip with a position and an angle, it has no arm behind it, and it follows its script whatever force the rod puts on it. `src/caster.js` builds the grip's path from what a caster would name: where the rod starts, how it lifts, where it stops, how far the hand travels and in what direction, and when the rod turns over. Rotation and hand travel have separate timing curves, so the turn-over can come late in the stroke. Each stroke's speed rises to a late peak and falls to zero at the stop.

Four limits (hand speed 6 m/s, hand acceleration 60 m/s², rotation 600 °/s, rotational acceleration 16 000 °/s²) stretch a stroke's time when it asks for more. All four are guesses; the reasoning is beside each in `HUMAN_LIMITS`. At 9 m the standard cast stays inside them. At 12 m they stretch its fastest move by a factor of 1.19.

### The standard cast

The demo, the essay's figures and `scripts/figures.mjs` all cast one stroke, the standard cast (`src/standard.js`). It was found by a search (`scripts/caster-reference.mjs`) over fifteen parameters of the hand's motion, with the rod, line, drag and solver as shipped. The search scored a cast as clean when the back cast had turned over before the power came on, the fly leg never dropped below the rod leg, the tip path dipped a few centimetres at most, the loop stayed under about a metre and the line laid out at least 0.9 straight, over a 3 × 3 family of strokes (power × 0.85 to × 1.15, pause ± 0.08 s). `tests/standard.test.js` and `tests/caster.test.js` guard those measures.

At 9 m of line the stroke is:

- **Pickup**: the rod tip starts at the water with the line laid straight. The hand lifts 0.5 m in 0.6 s while the rod rises to 15°, and runs into the back cast without a stop.
- **Back cast**: 0.55 s, to a stop at 114° (90° is a vertical rod, so 24° past vertical), the hand travelling 0.52 m back and up along 149°.
- **Pause**: 1.17 s, during which the rod drifts 8° further back and the hand 5 cm.
- **Forward cast**: 0.57 s through 61° of rotation to a stop at 61°, the hand travelling 0.57 m along a path bowed 17 cm upward. Rotation starts 17% of the way into the stroke and peaks at 344 °/s, 85% of the way through.
- **Follow-through**: the rod is lowered to 12° over 0.8 s.

Result: the fly lands 10.93 m past the rod tip with line and leader 0.93 straight; peak fly speed 28.4 m/s; loop 0.9 m tall; tip path dip 3 cm; no tail.

**Line length rule.** Presets exist at 6, 7.5, 9, 10.5 and 12 m of line, each found by the same search. Between two presets every motion parameter is interpolated linearly. From 12 m up the 12 m stroke is used as it is. Below 5.25 m the earlier keyframed cast is used, because with so little line the 6 m stroke lays the line out no better. Half way between presets the line lays out 0.88 to 0.94 straight with no tail (`tests/standard.test.js`).

**Power and pause.** `standardCast(t0, hand, { lineOut, power, pauseAdd })` takes `power` as a multiplier on the preset's own power (stroke time goes as 1/√power) and `pauseAdd` as seconds added to its pause. The essay's fifteen strokes are five powers (0.85, 0.92, 1, 1.08, 1.15) by three pause offsets (−0.08, 0, +0.08 s).

**The earlier cast** is `overheadCast` in `src/stroke.js`, unchanged: keyframes with rotation and travel on one timing curve, a 58° arc and 25 cm of hand travel at any line length, a pause of 0.25 + 0.05 × metres of line, and every move ending at rest. Its fly leg dropped about 94 cm below its rod leg. `?cast=old` plays it in the sim, and `node scripts/figures.mjs --cast=old` reruns the essay's experiments on it.

### Opt-in line-hand and running-line options

All are off by default, and off in every essay figure. With them off the sim's line hand behaves as described above.

| Option | What it does | Status of its value |
|---|---|---|
| `stripStop` (s) | A hold after a strip slows the line to rest over this time instead of stopping it in one step | no default value; chosen per experiment |
| `releaseCarry` | Line let go while it is being pulled in keeps moving inward until tension turns it round | a switch |
| `rig.haulAt(t)` | The line hand follows a speed profile (m/s against time) | set per experiment |
| `rig.release` | A timed let-go, or one that fires as the rod passes straight | set per experiment |
| `runningLine` | The line from the line hand to the tip-top is one inextensible body threaded through a guide at each rod node, with the real line's mass per metre and capstan friction at each guide | a switch |
| `guideMu` = 0.15 | Friction coefficient, fly line on a guide ring | guessed |
| `stripGuide` = 0.75 m | Distance from the butt to the stripping guide | typical |
| `handLine` = 0.5 m | Line between the stripping guide and the line hand | guessed |
| `shotHang` = 1.0 m | Loose line hanging below the hand, lifted as it shoots | guessed |

Left out of the running line: stretch inside the rod, the line's weight and centrifugal pull along the rod, the line hand's own position (it rides on the grip's axis), tangles and line slap. `scripts/haul-study.mjs` compares the two line models; it still casts the earlier stroke.

## Numbers

Status words: **measured** (taken from a measurement of the real thing), **derived** (computed, fitted or searched from other numbers, as stated), **guessed** (picked with no measurement behind it), **typical** (a published or catalogue value for this class of tackle), **chosen** (a setting, with no claim to realism).

| Quantity | Value | Status |
|---|---|---|
| Rod | 9 ft (2.74 m), 25 cm grip, 12 bending segments | typical 9 ft 5-weight |
| Rod EI, original (`?rod=tube`) | 48 N·m² at the butt, following diameter³ along a linear taper (11 mm to 2 mm), so ≈ 0.3 N·m² at the tip | derived for a graphite tube (11 mm OD, 1 mm wall, E ≈ 120 GPa); not a measured rod. The 2 mm tip is really solid, nearer 0.1 N·m² |
| Rod mass, original | 35 g/m at the butt to 8 g/m at the tip (≈ 59 g in all) | typical |
| Rod result, original | 4.9 cm static sag held level; first mode ≈ 3.2 Hz with no line | derived |
| Rod, the default (`ekander`) | mass from Ekander's measured sections (3.49, 7.81, 15.33 g from the tip; butt guessed); EI log-linear 0.04, 0.42, 2.9, 10.5, 30 N·m² at 0, 0.6, 1.2, 1.9, 2.49 m from the tip-top | derived: fitted to a measured rod |
| Rod result, default | 5.4 cm static sag held level; first mode ≈ 3.1 Hz with no line, by `scripts/figures.mjs` (zero crossings over 1 s at 1/120 s steps after a 0.5 m/s flick of the tip) | derived (test bounds: 2–10 cm, 2–5 Hz) |
| Rod damping, `rodDamping` | 0.012 s | guessed; too high |
| Fly line | weight-forward 5-weight: 1.06 g/m level belly, 1.8 m front taper from 0.4 g/m, so the first 30 ft weigh 140 grains (the AFTMA standard); diameter 1.15 mm to 0.8 mm | AFTMA standard; taper shape typical |
| Line out | starts at 9 m past the tip (`?line=` sets 3–18 m); strip and shoot move it between 1 and 20 m | chosen |
| Running line | 0.35 g/m, 0.9 mm, behind a 9.1 m head | typical |
| Shoot | 2 g of line set moving, 25% guide friction, 0.02 N drag | guessed |
| Strip | 1.5 m/s, reached in 0.08 s | guessed |
| Line stiffness | EA 300 N axial, EI 4×10⁻⁵ N·m² | guessed |
| Air drag on rod and line | C_n = 1.0 across the line, C_t = 0.02 along it; air density 1.2 kg/m³ | guessed (a smooth cylinder's order of magnitude; not measured on a fly line) |
| Water's hold, `waterDrag` | 25 /s on line lying on the water | guessed |
| Leader | 2.7 m nylon, 0.5 mm butt to 0.15 mm tippet, geometric taper (0.22 to 0.02 g/m) | typical 9 ft 5X |
| Fly | 0.1 g, C_d·A = 4×10⁻⁵ m² | guessed |
| Standard cast, stops and arc (9 m) | back stop 114°, forward stop 61°, 8° of drift: 61° of forward rotation | derived: found by the search on the sim; not measured on a caster |
| Standard cast, stroke time (9 m) | back 0.55 s, forward 0.57 s (0.32 s ÷ √power, power 0.32) | derived: found by the search |
| Standard cast, pause | 1.02, 1.14, 1.17, 1.27, 1.41 s at 6, 7.5, 9, 10.5, 12 m; linear between | derived: found by the search; longer than published casts |
| Standard cast, hand travel (9 m) | 0.52 m back, 0.57 m forward, forward path bowed 17 cm | derived: found by the search |
| Earlier cast (`?cast=old`) | arc 58°, stroke 0.32 s, pause 0.25 + 0.05 × metres, hand travel 25 cm | guessed |
| Hand limits | 6 m/s, 60 m/s², 600 °/s, 16 000 °/s² | guessed |
| Solver | 1/60 s frames, 48 line substeps, 16 rod steps per line step | chosen |

## The rod on a bench

Ekander measured a 9 ft 5-weight (ELN 5.0) on a bench: held level by the handle, weights hung from the tip-top ([willmanco.se, Verification fly rod](https://www.willmanco.se/verif_rod.htm)). `scripts/rod-bench.mjs` puts the model's rods on the same bench, at the sim's own solver settings (a 1/60 s frame and the default substeps; with one constraint pass per substep the rod is slightly softer than a fully converged one, and this is the rod a caster sees).

| | Measured | Original rod | Fitted rod |
|---|---|---|---|
| Tip drop, 25 g | 304 mm | 119 mm | 309 mm |
| Tip drop, 66.8 g | 650 mm | 309 mm | 651 mm |
| Tip drop, 110.8 g | 861 mm | 488 mm | 860 mm |
| Tip drop, 139.1 g | 960 mm | 590 mm | 955 mm |
| Tip angle, 25 / 139.1 g | 31° / 78° | 8° / 34° | 27° / 73° |
| Top section alone, 20.39 g | 85.3 mm | 13.9 mm | 84.9 mm |
| First clamped mode | 3.17 Hz | 3.18 Hz | 3.22 Hz |

The fitted rod's agreement with the bench is agreement on the quantities its stiffness was fitted to. It shows the fit converged and is not an independent test.

The first-mode row is `scripts/rod-bench.mjs`'s own count: zero crossings over 2 s at 1/240 s steps after a 0.3 m/s flick. `scripts/figures.mjs` counts over 1 s at 1/120 s steps and gets 3.1 Hz for the fitted rod. The two are the same rod timed two ways.

The original rod matched the first mode by coincidence: its tip is both too stiff (about 2.5 times, at the lightest load) and too heavy (about twice the mass in the top section). The fitted rod's tip angles read 4 to 6° shallow, probably because the model measures the angle across its last 21 cm segment. Section lengths aren't on Ekander's page; they are taken as 0.685 m, a four-piece 9 ft rod's.

`docs/rod-compare.svg` shows both rods on the bench and through a forward stroke of the earlier cast (`scripts/rod-compare.mjs`). On that cast's fifteen strokes the fitted rod's fly peaked at 34.1 m/s against the original's 40.7 and landed 0.3 m farther on average (13.1 against 12.75 m past the hand, 12 of 15 strokes farther). `scripts/figures.mjs --cast=old` gives 33.4 m/s for the fitted rod on the same strokes; the two scripts have not been reconciled. The comparison has not been rerun on the standard cast. The sim and the essay's figures use the fitted rod; `?rod=tube` casts the original.

## Against published measurements

Løvoll and Borger's Tables 1 and 2 were read in full in the reprint attached to the FFI Fly Casting Mechanics Team's 2025 paper, and are transcribed in `essay/lever.json` beside the model's values (`node scripts/lever.mjs`). The other published values come from our notes on each source. Where a value was read from a graph, the row says so.

| Quantity | Standard cast, 9 m of line + 2.7 m leader | Published | Source |
|---|---|---|---|
| Ideal rigid lever's peak speed, as a share of tip speed at rod-straight | 88% (82 to 94% over the fifteen strokes) | 83 to 89% | Løvoll & Borger, four casts, 10 m of line and leader (Table 2) |
| Peak butt rotation to rod-straight | 0.13 s | 0.117 to 0.159 s | Løvoll & Borger (Table 1) |
| Deepest bend (minimum chord) to rod-straight | 0.09 s | 0.072 to 0.093 s | Løvoll & Borger (Table 1) |
| Rod-straight to full counterflex | 0.05 s | 0.048 to 0.060 s | Løvoll & Borger (Table 1) |
| Tip speed at full counterflex | under 2 m/s | 5 to 7 m/s | Løvoll & Borger (Table 1) |
| Tip speed peak against rod-straight | 0.003 s before | 0.01 to 0.02 s before | Løvoll & Borger (stated) |
| Tip speed at rod-straight | 19.7 m/s | 22 to 26 m/s | Løvoll & Borger (Table 1) |
| Peak butt rotation | 344 °/s | about 380 °/s at about 10 m (Løvoll & Borger, graph); 230 °/s at 7.6 m and 410 °/s at 12.2 m (Anderson, Perkins & Richards, stated); about 310 °/s at 12.5 m (Ekander's replay of a measured cast, graph) | as named |
| Back stop to forward stop | 1.74 s | 1.10 s at 12.5 m (Ekander, stated); about 1.1 s at 7.6 m and about 1.3 s at 12.2 m (Anderson, Perkins & Richards, graph) | as named |
| Forward stroke starts, against back-cast turnover | 0.12 s after | about 0.23 s before (Ekander's replay, graph) | as named |
| Loop height | 0.9 m (0.8 to 1.0 m over the fifteen strokes) | about 20 cm at 7.6 m, about 40 cm at 12.2 m, robot replay of an expert's strokes (Anderson, Perkins & Richards, stated) | as named |

The model agrees with the films on the lever's share of tip speed and on the timing of the stop: peak rotation, deepest bend and counterflex. It misses on speed. The tip is slow at rod-straight and at every earlier event, it has nearly stopped at full counterflex where filmed tips are still moving, the cycle is too slow and the loop too tall.

## What it gets wrong

- **The standard cast is slow.** See the table above. Its pause is as long as the sim's back cast takes to unroll. The likeliest cause is the line's air drag, whose coefficients are guesses; this is to be checked against 240 fps video.
- **The standard cast is narrow in power.** At 0.7 of its power the fly leg drops 8 cm below the rod leg; at 1.3 times the line lands 0.86 straight.
- **The back cast runs low.** The fly comes within 10 cm of the water behind the caster, and touches it when the pause is 0.08 s longer.
- **The hand does not yield.** It has no arm and it does not give at the stop. A hand that gives would need the grip's reaction force and moment from `src/rodline.js` (the note at the bottom of `src/caster.js`).
- **Rod damping is too high.** With no line the rod's damping ratio is 0.12 to 0.13 and it is nearly still after three cycles. Ekander's bench timing counted 30 cycles, which puts an upper bound on a real rod's damping, well below the model's, and gives no value. No measured decay rate for a graphite fly rod was found. The constant also softens the static bend, so the bench fit absorbed it, and lowering it means refitting the stiffness.
- **Counterflex does not grow with power.** From 0.6 to 2 times the standard power the tip's deflection under load rises from 89 to 127 cm and counterflex falls from 58 to 43 cm. By rod-straight the line has taken most of the energy stored in the bend. On the earlier cast with no line on the rod, counterflex grew with power (70 to 114 cm).
- **A haul loses distance at 9 m.** Stripping at 3 m/s through the last 0.22 s of the forward stroke raises peak fly speed from 28.0 to 31.5 m/s, and with the same shoot the fly lands 2.0 m shorter than without the haul (1 of 15 strokes farther). About 0.3 m is line pulled in and not shot back; the rest is a layout that falls from 0.93 to 0.78 straight. The cause is not established. On the earlier cast the loss was 1.3 m, the running-line model cut it to 0.6 m, and at 12 m of line, where that cast failed without a haul (0.35 straight), the haul gained 4.5 to 4.9 m on 15 of 15 strokes and left the line 0.62 to 0.70 straight. None of that has been rerun on the standard cast.
- **Little line shoots.** Letting go 0.05 or 0.10 s after the forward stop, for 0.3 s, shoots 0.5 or 0.4 m and lands the fly 0.43 or 0.36 m farther on average (13 or 14 of 15 strokes). Letting go at the stop, about 0.04 s before the rod is straight, shoots 1.4 m and lands 1.12 m shorter (4 of 15 farther). Letting go 0.05 s before the stop lands 5.6 m short, and 0.1 s before collapses the cast (9.5 m short). From 0.2 s after, almost nothing shoots.
- **Nothing lays out past about 12 m of line.** The 12 m stroke is reused beyond 12 m, and at 15 and 18 m the line does not lay out.
- **The rod is softer than its table.** The damping term softens the static bend in proportion to the damping constant times the rod's time step. As shipped the rod delivers 0.89 to 0.93 of the stiffness written in its table, and the essay's nominal 0.25, 0.5, 2 and 4 times rods deliver about 0.27, 0.53, 1.83 and 3.12 times the model rod's stiffness (a convergence study, not yet in the repo). The bench fit below holds only at 16 rod steps and this damping.
- **Fault runs are out of date.** `src/faults.js` and `faults/` define seventeen casting faults as departures from the earlier cast. They are being redone as departures from the standard cast.

## Not modelled yet

The rear taper, wind, three dimensions (curve and reach casts, mends), the water's grip beyond a simple drag on line lying on it, line memory, a caster's arm, and a haul that adds distance to a cast that already lays out. The running line through the guides exists as an option and is off by default.

## Sources

- [Spolek 1986, American Journal of Physics](https://doi.org/10.1119/1.14425)
- [Robson 1990, American Journal of Physics](https://doi.org/10.1119/1.16191)
- [Gatti-Bono & Perkins 2002, Journal of Sound and Vibration](https://doi.org/10.1006/jsvi.2001.4180)
- [Gatti-Bono & Perkins 2003, Sports Engineering](https://doi.org/10.1007/BF02859893)
- [Gatti-Bono & Perkins 2004, Journal of Sound and Vibration](https://doi.org/10.1016/S0022-460X(03)00419-X)
- [Wang & Wereley 2011, Shock and Vibration](https://doi.org/10.1155/2011/859054)
- [Ekander, Perkins & Richards 2025, Sports Engineering](https://doi.org/10.1007/s12283-024-00482-4)
- [Ekander, Verification fly rod](https://www.willmanco.se/verif_rod.htm): the bench measurements the rod is fitted to.
- [Ekander, 50 ft overhead reference cast](http://www.willmanco.se/50ft_oh_ref.htm): a simulated stroke matched to a measured cast by B. Richards. Half cycle stated; the start of the next stroke and the peak rotation read from graphs.
- [FFI Fly Casting Mechanics Team, "Is a Fly Rod Primarily a Spring or a Lever?", The Loop, Fall 2025](https://content.osgnetworks.tv/flyfisherman/content/photos/Loop-spring-lever.pdf), with reprints of Mosser & Buchman, "The Dynamics of a Flycast" (The Flyfisher, Fall 1980) and Løvoll & Borger. Read in full.
- [Løvoll & Borger, The Rod & The Cast (2006)](https://www.sexyloops.com/articles/rodcast.shtml): 500 fps video of four casts. Tables 1 and 2 read in the FFI reprint; values from its figures read by eye.
- [Field, "Rewriting Fly Rod Loading", Fly Fisherman, 2026](https://www.flyfisherman.com/editorial/rewriting-rod-loading-biblio/558310): what the bend is for, ranked.
- [Anderson, Perkins & Richards 2006, Quantitative understanding of the fly casting stroke through measurements and robotic casting, Sports Engineering 9, 97–106](https://doi.org/10.1007/BF02844862): rate-gyro records of an expert's strokes. Peak rotation and loop size stated; cycle time and rebound read from graphs.
- Kyte & Moran, "Fly Casting: Substance & Style", American Angler 2000 (FFF reprint 2008): rod-butt rotation of 78° on a 35 ft cast and 133° at about 90 ft, seven expert casters. `src/caster.js` offers this as one rule for scaling the arc with line length; the standard cast does not use it.
- [Arden, Shooting line, Sexyloops](https://www.sexyloops.com/flycasting/tshootline.shtml): the instructors' release rule (at rod-straight, never during the stroke). Read in summary.
- [Macklin, Müller & Chentanez 2016, XPBD](https://doi.org/10.1145/2994258.2994272)
- [Macklin et al. 2019, Small steps in physics simulation](https://doi.org/10.1145/3309486.3340247)
