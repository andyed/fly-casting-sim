# Fly casting sim: rod and line models

The sim (`index.html`, `src/`) is a planar side view of one overhead cast: rod, fly line, leader and fly, driven by the caster's hand. This note records which published models it borrows from, which of its numbers are measured, derived or guessed, and where it is known to be wrong.

The standard cast is the cast the model plays at a given length of line. Numbers quoted for it at 9 m come from `essay/figures.json` (`scripts/figures.mjs`), from its record `casts/cast-5-level/9m.json` (`scripts/casts.mjs`: the plain stroke, then the range over fifteen strokes) or from `essay/lever.json` (`scripts/lever.mjs`). Every cast the repo has had keeps a permanent version id in `src/casts.js` and a figure and record under `casts/`; `casts/index.html` shows them. Numbers quoted for cast-0-scripted come from `essay/figures-old-cast.json` or `roadmap.toml`, and for cast-1-clean-loop from `essay/figures-cast-1.json`. `node scripts/check-numbers.mjs` checks the numbers in this note, the essay and the README against those files.

The repo also holds the essay (`essay/`), the cast versions page (`casts/`), and a page of control instructions for the sim (`controls/`).

## The models it draws on

- **Spolek (1986), "The mechanics of flycasting: the flyline"**, Am. J. Physics. An early mechanics of the line in flight: the moving loop between a stationary leg and a travelling leg.
- **Robson (1990), "The physics of fly casting"**, Am. J. Physics. The line as a chain of lumped masses. The sim's line is this kind of chain.
- **Gatti-Bono & Perkins (2002), "Physical and numerical modelling of the dynamic behavior of a fly line"**, J. Sound and Vibration; **(2003)**, "Comparison of numerical and analytical solutions for fly casting dynamics", Sports Engineering; **(2004)**, "Numerical model for the dynamics of a coupled fly line/fly rod system and experimental validation", J. Sound and Vibration. A tapered line under tension, bending, normal and tangential drag, and weight. The sim's split of air drag into normal and tangential parts follows this line of work. This summary has not been checked against the papers' full text.
- **Wang & Wereley (2011), "Analysis of fly fishing rod casting dynamics"**, Shock and Vibration 18(6). A nonlinear finite-element rod with a lumped-parameter line (after Robson) at its tip. Their simulations suggest that the rod's flexibility has to be modelled. (They build on Hendry and Hubbard's earlier rod model, which we haven't read.)
- **Ekander, Perkins & Richards (2025), "Development of a simulation model for fly casting and application to overhead casting"**, Sports Engineering 28, article 2. The fullest published model, and one this sim does not borrow from: rod, line, leader and fly as one continuous elastic body with the material's own damping, solved implicitly in time (generalized-α), with energies and the work done by drag, damping and the caster as outputs. Animations at [willmanco.se](https://www.willmanco.se/). This sim trades that rigour for speed: it runs in real time in a browser so it can be cast by hand.

The page draws the loop as a wave. Tension carries it: a transverse disturbance in a string under tension T with mass per length μ travels at √(T/μ). By geometry alone (a line that doesn't stretch, with a still rod leg), the loop moves at half the fly leg's speed. In the standard cast at 9 m the loop's speed over the fly leg's has a median of 0.52 in the second after the forward stop (the middle half of the frames run from 0.49 to 0.56), and over that second the loop covers 0.53 of the distance the fly leg does. The loop is located at a chain node, 15 cm from the next, so the frame-by-frame ratio is coarse. That half is kinematics for a line that does not stretch. The dynamic statement is that line of mass μ per metre feeding through the loop at speed v needs a tension T = μv² there, which makes the loop's speed along the line the transverse wave speed √(T/μ). Over the fifteen strokes the model's tension at the loop is 0.94 of μv² (median; middle half of frames 0.88 to 0.98), from `node scripts/loop-tension.mjs` (`essay/loop-tension.json`). The tension strip plots tension against position along the line and time, with the loop's position marked in white.

## What the sim computes

- **One particle chain**, butt to fly, stepped with XPBD (Macklin et al., "small steps"): distance constraints along the chain, angle constraints for bending, quadratic drag split into normal (C_n = 1.0) and tangential (C_t = 0.02) parts and applied semi-implicitly. Both coefficients are guesses.
- **The rod gets its own inner steps.** Held level, the rod sags 13.4 cm with one inner step per line step, 5.4 cm with 16 and 5.1 cm with 64, so the sag is still falling at 64. The cause is the damping term, whose softening of the static bend is proportional to the damping constant times the rod's time step; with damping at zero the rod's first mode is the same from 8 steps up (a convergence study outside the repo). The line's tension at the tip is passed to the rod as a force each step. `tests/cast.test.js` guards this convergence.
- **Rod damping is one constant**, `rodDamping` = 0.012 s, an XPBD bending damping proportional to stiffness. It is a guess and it is too high (see "What it gets wrong").
- **The line hand moves line through the tip.** The first segment past the tip stretches or shrinks as line feeds, and splits in two past 1.5 normal lengths or merges with the next below 0.5, so the chain keeps its resolution. Each node carries its distance from the fly line's front end, so mass and diameter follow the real taper as line comes and goes. Line beyond the 9.1 m head is thin running line (0.35 g/m, 0.9 mm).
  - *Strip* pulls line in at 1.5 m/s (reached in 0.08 s), down to 1 m out; the leader knot doesn't pass the tip-top.
  - *Shoot* lets go. The line between the line hand and the tip-top is a running line: one inextensible body with the real line's mass per metre, threaded from the hand through a stripping guide and a guide at each rod node, with capstan friction at each guide and its tension loading the rod there. The pull at the tip-top draws it out, up to 20 m, against that friction and the weight of the loose line it lifts.
  - *Hold* after a strip or a shoot sets the line's feed speed to zero in one solver step. A line let go while it is being pulled in keeps moving inward until tension turns it round.
  - With the rod at rest and the line hand open, slack line runs out: the belly outside the tip-top outweighs the running line inside, and the default has no friction that holds a resting line.

### The caster's hand

The hand is kinematic. It is a grip with a position and an angle, it has no arm behind it, and it follows its script whatever force the rod puts on it. `src/caster.js` builds the grip's path from what a caster would name: where the rod starts, how it lifts, where it stops, how far the hand travels and in what direction, and when the rod rotates. Rotation and hand travel have separate timing curves, so the rotation can come late in the stroke. Each stroke's speed rises to a late peak and falls to zero at the stop.

Four limits (hand speed 6 m/s, hand acceleration 60 m/s², rotation 600 °/s, rotational acceleration 16 000 °/s²) stretch a stroke's time when it asks for more. All four are guesses; the reasoning is beside each in `HUMAN_LIMITS`. At 9 m the standard cast stays inside them. At 10.5 m they stretch its fastest move by a factor of 1.07.

### The standard cast

The demo, the essay's figures and `scripts/figures.mjs` all play the standard cast (`src/standard.js`). Which registered version it is depends on the length of line (`STANDARD_PLAN`):

| Line out | Version | Why |
|---|---|---|
| under 5.25 m | cast-0-scripted | too little line for any searched stroke to do better |
| 5.25 to 10.5 m | cast-5-level, the level cast | searched for with the running line at 5.25, 6, 6.75, 7.5, 8.25, 8.625, 9, 9.75 and 10.5 m; every motion parameter interpolated linearly between, so 7.125 m is half way between the 6.75 and 7.5 m strokes |
| over 10.5 m | cast-6-high-back | no level cast was found there; this version was searched for 2 m of clearance behind the caster and launches its back cast 17 to 19° above level |

The level cast was found by a search over the hand's motion (`scripts/backcast-search.mjs --level --clear=1 --freeLift`), with the rod, line, drag and solver as shipped. The search held the trajectory to an overhead cast: a back cast launched between level and 20° above level, a forward cast in line with it, a back cast that has straightened before the forward stroke's force comes on, and nothing behind the caster below 1 m. It also held the pickup to one motion: the lift runs into the back cast with the rod's rotation never slowing. It rests on one search run of two.

At 9 m of line the stroke is:

- **Pickup**: the rod tip starts at the water with the line laid straight. The hand lifts 0.5 m in 0.76 s while the rod rises to 36°, and runs into the back cast with the rod's rotation never slowing: the rod is turning at 88 °/s as the lift ends and no slower at any point before the back stroke's peak.
- **Back cast**: 0.32 s, to a stop at 112° (90° is a vertical rod, so 22° past vertical), the hand travelling 41 cm on a path 5° above level.
- **Pause**: 0.92 s. The rod drifts 0.03°; the hand drifts 8 cm further back.
- **Forward cast**: 0.38 s through 57° of rotation to a stop at 55°, the hand travelling 57.5 cm along a path bowed 23 cm upward. Rotation peaks at 328 °/s, 76% of the way through the stroke.
- **Follow-through**: the rod is lowered to 12° over 0.8 s.

Result at 9 m, plain stroke (range over the fifteen strokes): the fly lands 10.98 m past the rod tip with line and leader 0.94 straight; loop 1.0 m tall (1.0 to 1.1 m); tip-path dip 8 cm (4 to 10 cm); no tail on the plain stroke and up to 4 cm on others; lowest line behind the caster after the forward stop 1.2 m (1.0 to 1.6 m). The full record is `casts/cast-5-level/9m.json`.

**The fifteen strokes.** `standardCast(t0, hand, { lineOut, power, pauseAdd })` takes `power` as a multiplier on the stroke's own power setting, where stroke time goes as 1/√power, and `pauseAdd` as seconds added to its pause. The essay's fifteen strokes are five multipliers (0.85, 0.92, 1, 1.08, 1.15), which make the strokes from 8% slower to 7% quicker, by three pause offsets (−0.08, 0, +0.08 s).

**Other versions.** cast-0-scripted is `overheadCast` in `src/stroke.js`: keyframes with rotation and travel on one timing curve, a 58° arc and 25 cm of hand travel at any line length, a pause of 0.25 + 0.05 × metres of line, and every move ending at rest. Its fly leg drops about 94 cm below its rod leg. cast-1-clean-loop is a stroke searched for its forward loop alone; its back cast sags to the water. `?cast=<id>` plays any version in the sim, and `node scripts/figures.mjs --cast=<id>` runs the essay's experiments on it.

### The line hand's options

| Option | What it does | Status of its value |
|---|---|---|
| `runningLine` (on) | The line from the line hand to the tip-top is one inextensible body threaded through a guide at each rod node, with the real line's mass per metre and capstan friction at each guide | a switch |
| `guideMu` = 0.15 | Friction coefficient, fly line on a guide ring | guessed |
| `stripGuide` = 0.75 m | Distance from the butt to the stripping guide | typical |
| `handLine` = 0.5 m | Line between the stripping guide and the line hand | guessed |
| `shotHang` = 1.0 m | Loose line hanging below the hand, lifted as it shoots | guessed |
| `guideStick` = 0 N | Force to break a resting line loose in the guides when it is let go | left at zero: any value would be a guess. About 0.03 N holds a line hanging from a still rod |
| `guideSlide` = 0 N | Constant drag on a let-go line while it slides | left at zero: any value would be a guess |
| `releaseCarry` (on) | Line let go while it is being pulled in keeps moving inward until tension turns it round | a switch |
| `stripStop` = 0 s | A hold after a strip slows the line to rest over this time; at 0 it stops in one step | chosen |
| `rig.haulAt(t)` | The line hand follows a speed profile (m/s against time) | set per experiment |
| `rig.release` | A timed let-go, or one that fires as the rod passes straight | set per experiment |
| `LUMP_LINE_HAND` (`?linehand=lump`) | The other line hand: the line behind the tip-top is one 2 g lump, a quarter of the tip tension is lost to guide friction with 0.02 N of drag, and a let-go zeroes the feed | guessed |

Left out of the running line: stretch inside the rod, the line's weight and centrifugal pull along the rod, the line hand's own position (it rides on the grip's axis), tangles and line slap. `scripts/haul-study.mjs` compares the two line hands on the standard cast, and `--friction-sweep` varies the two frictions left at zero.

## Numbers

Status words: **measured** (taken from a measurement of the real thing), **derived** (computed, fitted or searched from other numbers, as stated), **guessed** (picked with no measurement behind it), **typical** (a published or catalogue value for this class of tackle), **chosen** (a setting, with no claim to realism).

| Quantity | Value | Status |
|---|---|---|
| Rod | 9 ft (2.74 m), 25 cm grip, 12 bending segments | typical 9 ft 5-weight |
| Rod EI, tube profile (`?rod=tube`) | 48 N·m² at the butt, following diameter³ along a linear taper (11 mm to 2 mm), so ≈ 0.3 N·m² at the tip | derived for a graphite tube (11 mm OD, 1 mm wall, E ≈ 120 GPa); not a measured rod. The 2 mm tip is really solid, nearer 0.1 N·m² |
| Rod mass, tube profile | 35 g/m at the butt to 8 g/m at the tip (≈ 59 g in all) | typical |
| Rod result, tube profile | 4.9 cm static sag held level; first mode ≈ 3.2 Hz with no line | derived |
| Rod, the default (`ekander`) | mass from Ekander's measured sections (3.49, 7.81, 15.33 g from the tip; butt guessed); EI log-linear 0.04, 0.42, 2.9, 10.5, 30 N·m² at 0, 0.6, 1.2, 1.9, 2.49 m from the tip-top | derived: fitted to a measured rod |
| Rod result, default | 5.4 cm static sag held level; first mode ≈ 3.1 Hz with no line, by `scripts/figures.mjs` (zero crossings over 1 s at 1/120 s steps after a 0.5 m/s flick of the tip) | derived (test bounds: 2–10 cm, 2–5 Hz) |
| Rod damping, `rodDamping` | 0.012 s | guessed; too high |
| Fly line | weight-forward 5-weight: 1.06 g/m level belly, 1.8 m front taper from 0.4 g/m, so the first 30 ft weigh 140 grains (the AFTMA standard); diameter 1.15 mm to 0.8 mm | AFTMA standard; taper shape typical |
| Line out | starts at 9 m past the tip (`?line=` sets 3–18 m); strip and shoot move it between 1 and 20 m | chosen |
| Running line | 0.35 g/m, 0.9 mm, behind a 9.1 m head | typical |
| Shoot, running line | guide friction coefficient 0.15, 0.5 m of line from stripping guide to hand, 1.0 m of loose line lifted; break-loose force and sliding drag 0 | guessed |
| Shoot, lump option | 2 g of line set moving, 25% guide friction, 0.02 N drag | guessed |
| Strip | 1.5 m/s, reached in 0.08 s | guessed |
| Line stiffness | EA 300 N axial, EI 4×10⁻⁵ N·m² | guessed |
| Air drag on rod and line | C_n = 1.0 across the line, C_t = 0.02 along it; air density 1.2 kg/m³ | guessed (a smooth cylinder's order of magnitude; not measured on a fly line) |
| Water's hold, `waterDrag` | 25 /s on line lying on the water | guessed |
| Leader | 2.7 m nylon, 0.5 mm butt to 0.15 mm tippet, geometric taper (0.22 to 0.02 g/m) | typical 9 ft 5X |
| Fly | 0.1 g, C_d·A = 4×10⁻⁵ m² | guessed |
| Standard cast at 9 m, stops and arc | back stop 112°, forward stop 55°: 57° of forward rotation | derived: found by the search on the sim; not measured on a caster |
| Standard cast at 9 m, stroke time | back 0.32 s, forward 0.38 s | derived: found by the search |
| Standard cast, pause | 0.54, 0.54, 0.72, 0.72, 0.72, 0.89, 0.92, 0.86, 1.04 s at 5.25, 6, 6.75, 7.5, 8.25, 8.625, 9, 9.75, 10.5 m; linear between | derived: found by the search |
| Standard cast at 9 m, hand travel | 41 cm back, 57.5 cm forward, forward path bowed 23 cm | derived: found by the search |
| cast-0-scripted (`?cast=cast-0-scripted`) | arc 58°, stroke 0.32 s, pause 0.25 + 0.05 × metres, hand travel 25 cm | guessed |
| Hand limits | 6 m/s, 60 m/s², 600 °/s, 16 000 °/s² | guessed |
| Solver | 1/60 s frames, 48 line substeps, 16 rod steps per line step | chosen |

## The rod on a bench

Ekander measured a 9 ft 5-weight (ELN 5.0) on a bench: held level by the handle, weights hung from the tip-top ([willmanco.se, Verification fly rod](https://www.willmanco.se/verif_rod.htm)). `scripts/rod-bench.mjs` puts the model's rods on the same bench, at the sim's own solver settings (a 1/60 s frame and the default substeps; at these the damping term makes the rod slightly softer than its written stiffness, and this is the rod a caster sees).

| | Measured | Tube rod | Fitted rod |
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

The tube rod matches the first mode with a tip that is both too stiff (about 2.5 times, at the lightest load) and too heavy (about twice the mass in the top section); the two errors cancel. The fitted rod's tip angles read 4 to 6° shallow, probably because the model measures the angle across its last 21 cm segment. Section lengths aren't on Ekander's page; they are taken as 0.685 m, a four-piece 9 ft rod's.

`docs/rod-compare.svg` shows both rods on the bench and through a forward stroke of cast-0-scripted (`scripts/rod-compare.mjs`). On that cast's fifteen strokes the fitted rod's fly peaks at 34.1 m/s against the tube rod's 40.7 and lands 0.3 m farther on average (13.1 against 12.75 m past the hand, 12 of 15 strokes farther). `scripts/figures.mjs --cast=old` gives 33.6 m/s for the fitted rod on the same strokes; the two scripts differ and the cause is not known. The sim and the essay's figures use the fitted rod; `?rod=tube` casts the tube rod.

## Against published measurements

Løvoll and Borger's Tables 1 and 2 were read in full in the reprint attached to the FFI Fly Casting Mechanics Team's 2025 paper, and are transcribed in `essay/lever.json` beside the model's values (`node scripts/lever.mjs`). The other published values come from our notes on each source. Where a value was read from a graph, the row says so.

| Quantity | Standard cast at 9 m of line + 2.7 m leader: plain stroke (fifteen strokes) | Published | Source |
|---|---|---|---|
| Ideal rigid lever's peak speed, as a share of tip speed at rod-straight | 82% (76 to 88%) | 83 to 89% | Løvoll & Borger, four casts, 10 m of line and leader (Table 2) |
| Peak butt rotation to rod-straight | 0.128 s | 0.117 to 0.159 s | Løvoll & Borger (Table 1) |
| Deepest bend (minimum chord) to rod-straight | 0.088 s | 0.072 to 0.093 s | Løvoll & Borger (Table 1) |
| Rod-straight to full counterflex | 0.055 s | 0.048 to 0.060 s | Løvoll & Borger (Table 1) |
| Tip speed at rod-straight | 22.2 m/s (21.5 to 23.3) | 22 to 26 m/s | Løvoll & Borger (Table 1) |
| Tip speed at peak butt rotation | 13.4 m/s | 13 to 15 m/s | Løvoll & Borger (Table 1) |
| Tip speed at the deepest bend | 16.2 m/s | 18 to 20 m/s | Løvoll & Borger (Table 1) |
| Tip speed at full counterflex | 2.1 m/s | 5 to 7 m/s | Løvoll & Borger (Table 1) |
| Tip speed peak against rod-straight | 0.008 s before | 0.01 to 0.02 s before | Løvoll & Borger (stated) |
| Peak butt rotation | 328 °/s (302 to 344) | about 380 °/s (Løvoll & Borger, one cast, graph); 230 °/s at 7.6 m and 410 °/s at 12.2 m (Anderson, Perkins & Richards, stated) | as named |
| Butt's second pulse within 0.1 s of rod-straight | 46 °/s | about 160 °/s | Løvoll & Borger (one cast, graph) |
| Spacing of successive strokes (back stop to forward stop) | 1.30 s (1.20 to 1.41) | 1.10 s between strokes at 12.5 m (Ekander's simulated reference cast, stated); about 1.3 s between rotation peaks at 12.2 m (Anderson, Perkins & Richards, graph) | as named |
| Forward stroke starts before the back cast has straightened | 0.09 s (0.00 to 0.21 s before) | about 0.23 s before (Ekander's reference cast, graph) | as named |
| Loop height | 1.0 m (1.0 to 1.1 m) | about 40 cm at 12.2 m, robot replay of an expert's strokes (Anderson, Perkins & Richards, stated) | as named |

The model agrees with the films on the timing of the stop (peak rotation, deepest bend, counterflex). Its tip is fastest 0.008 s before rod-straight, against 0.01 to 0.02 s in the films. Its tip speed at rod-straight is at the bottom of the filmed range. Its rigid lever reaches a little less of the tip's speed than theirs. It misses on speed at the deepest bend and at counterflex, on the butt's motion after the stop, and on loop height.

## What it gets wrong

- **The back cast clears the water by little.** After the forward stop the lowest line behind the caster is 1.2 m above the water on the plain stroke and 1.0 m on the worst of the fifteen.
- **The forward stroke starts late.** It leads the back cast's straightening by 0.09 s, against about 0.23 s in Ekander's reference cast.
- **The tip is slow at the deepest bend and at counterflex.** See the table above.
- **The hand does not yield, and it stays stopped.** It has no arm and it does not give at the stop. After the stop the grip only begins its slow follow-through, where a filmed butt rotates again at about 160 °/s. A hand that gives would need the grip's reaction force and moment from `src/rodline.js` (the note at the bottom of `src/caster.js`).
- **The level cast covers 5.25 to 10.5 m only**, and rests on one search run of two. Above 10.5 m the standard cast is cast-6-high-back, and at 15 and 18 m the line does not lay out.
- **Rod damping is too high.** With no line the rod's damping ratio is 0.12 to 0.13 and it is nearly still after three cycles. Ekander's bench timing counted 30 cycles, which puts an upper bound on a real rod's damping, well below the model's, and gives no value. No measured decay rate for a graphite fly rod was found. The constant also softens the static bend, so the bench fit absorbed it, and lowering it means refitting the stiffness.
- **Counterflex does not grow as the stroke gets quicker.** With the forward stroke shortened from 0.49 s to 0.36 s the tip's deflection under load rises from 104 to 124 cm and counterflex falls from 69 to 58 cm. By rod-straight the line has taken most of the energy stored in the bend. On cast-0-scripted with no line on the rod, counterflex grows with stroke speed (70 to 114 cm).
- **The haul's effect rests on guessed friction.** Stripping at 3 m/s through the last 0.22 s of the forward stroke raises peak fly speed from 29.6 to 32.5 m/s, and with the same shoot the fly lands 0.05 m shorter than without the haul (−0.83 to +1.11 m; 7 of 15 strokes farther). A haul that builds to 3 m/s at the stop gains 0.24 m (−0.34 to +1.28 m, 10 of 15), and one carried through to rod-straight 0.10 m (−0.69 to +1.03 m, 9 of 15). Each of the three means is small against its spread across the fifteen strokes. With 0.02 N of constant drag on the let-go line the three give −0.38, +0.03 and −0.04 m; with 0.02 N only to break a resting line loose, +0.09, +0.39 and +0.24 m; with the guide friction coefficient doubled, −0.31, +0.04 and −0.07 m, and halved, +0.14, +0.40 and +0.23 m (`node scripts/haul-study.mjs --friction-sweep`; `essay/haul-sweep.json`). No measurement of either friction was found, so no gain is validated. On cast-0-scripted the same haul loses 0.59 m and on cast-1-clean-loop 1.61 m.
- **The best release is late, and slack line runs out.** Let go for 0.3 s, the fly lands farthest with the release 0.10 s after the forward stop (0.88 m farther on average, 14 of 15 strokes; 1.3 m shot) and 0.65 m farther at 0.15 s (14 of 15, 0.8 m shot). At 0.05 s it lands 0.15 m farther (7 of 15), and at the stop, 0.037 s before the rod is straight, 2.22 m shoots and the fly lands 0.09 m farther (7 of 15, from 1.76 m shorter to 1.66 m farther). Letting go 0.05 s before the stop lands 4.7 m short, and 0.1 s before collapses the cast (about 9 m short). From 0.25 to 0.40 s after, 0.2 to 0.3 m still shoots. Instructors put the best release at rod-straight, and the sweep's step is 0.05 s. With the rod at rest and the hand open, line runs out of the rod.
- **The stiffness sweep depends on the stroke.** On the standard cast at 9 m the nominal quarter rod lands the fly 0.17 m shorter than the model's rod, the half rod 0.06 m farther, twice as stiff 0.26 m shorter and four times as stiff 0.24 m shorter. On cast-1-clean-loop the quarter rod is 3.9 m short and the half rod 1.19 m short. The sweep measures how a stroke found on one rod carries to another more than it measures the rods.
- **The rod is softer than its table.** The damping term softens the static bend in proportion to the damping constant times the rod's time step. As shipped the rod delivers 0.89 to 0.93 of the stiffness written in its table, and the essay's nominal 0.25, 0.5, 2 and 4 times rods deliver about 0.27, 0.53, 1.83 and 3.12 times the model rod's stiffness (a convergence study outside the repo). The bench fit below holds only at 16 rod steps and this damping.
- **The fault definitions use cast-0-scripted.** `src/faults.js` and `faults/` define seventeen casting faults as departures from cast-0-scripted, not from the standard cast.

## Not modelled yet

The rear taper, wind, three dimensions (curve and reach casts, mends), the water's grip beyond a simple drag on line lying on it, line memory, a caster's arm, and friction that holds a resting line in the guides.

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
