# Fly casting sim: rod and line models

The sim (`index.html`, `src/`) is a planar side view of one overhead cast: rod, fly line, leader and fly, driven by the caster's hand. This note records which published models it borrows from, and which of its numbers are measured, typical or guessed.

## The models it draws on

- **Spolek (1986), "The mechanics of flycasting: the flyline"**, Am. J. Physics. An early mechanics of the line in flight: the moving loop between a stationary leg and a travelling leg.
- **Robson (1990), "The physics of fly casting"**, Am. J. Physics. Relaxes Spolek's assumptions; the line is a chain of lumped masses joined by massless hinges. The sim's line is this kind of chain.
- **Gatti-Bono & Perkins (2002), "Physical and numerical modelling of the dynamic behavior of a fly line"**, J. Sound and Vibration; **(2003)**, "Comparison of numerical and analytical solutions for fly casting dynamics", Sports Engineering; **(2004)**, "Numerical model for the dynamics of a coupled fly line/fly rod system and experimental validation", J. Sound and Vibration. The line is a tapered elastica under tension, bending, normal and tangential drag, and weight. The loop is a **nonlinear propagating wave**: a stationary rod leg, a travelling fly leg, and a turn between them that runs out along the line. Analytical and numerical solutions agree while enough line is still travelling.
- **Wang & Wereley (2011), "Analysis of fly fishing rod casting dynamics"**, Shock and Vibration 18(6). A nonlinear finite-element rod with a lumped-parameter line (after Robson) at its tip. Their simulations suggest that the rod's flexibility has to be modelled. (They build on Hendry and Hubbard's earlier rod model, which we haven't read.)
- **Ekander, Perkins & Richards (2025), "Development of a simulation model for fly casting and application to overhead casting"**, Sports Engineering 28, article 2. The fullest published model, and not one this sim borrows from: rod, line, leader and fly as one continuous elastic body with the material's own damping, solved implicitly in time (generalized-α), with energies and the work done by drag, damping and the caster as outputs. Animations at [willmanco.se](https://www.willmanco.se/). This sim trades that rigour for speed: it runs in real time in a browser so it can be cast by hand.

The wave reading is the one the page draws. Tension carries the loop: a transverse disturbance in a string under tension T with mass per length μ travels at √(T/μ). By geometry alone (a line that doesn't stretch, with a still rod leg), the loop moves at half the fly leg's speed. The readout shows the loop's speed beside the fly leg's speed so the two can be compared. In one forward cast of the sim the ratio has a median of 0.54 (the middle half of the frames run from 0.49 to 0.56). The tension strip plots tension against position along the line and time, so a pulse running down the line shows as a diagonal, and the loop's position is marked in white.

## What the sim computes

- **One particle chain**, butt to fly, stepped with XPBD (Macklin et al., "small steps"): distance constraints along the chain, angle constraints for bending, quadratic drag split into normal (C_n = 1.0) and tangential (C_t = 0.02) parts and applied semi-implicitly.
- **The rod gets its own inner steps.** A tapered blank is far stiffer than a fly line, and one constraint pass per step under-converges a stiff chain. Held level, the rod sags 13.4 cm with one inner step per line step, 5.4 cm with 16 and 5.1 cm with 64, so 16 is close to converged but the sag is still creeping down. The line's tension at the tip is passed to the rod as a force each step. `tests/cast.test.js` guards this convergence.
- **The line hand moves line through the tip.** The first segment past the tip stretches or shrinks as line feeds, and splits in two past 1.5 normal lengths or merges with the next below 0.5, so the chain keeps its resolution. Each node carries its distance from the fly line's front end, so mass and diameter follow the real taper as line comes and goes. Line beyond the 9.1 m head is thin running line (0.35 g/m, 0.9 mm).
  - *Strip* pulls line in at 1.5 m/s (reached in 0.08 s), down to 1 m out; the leader knot doesn't pass the tip-top.
  - *Shoot* lets go: tension at the tip, less a quarter lost to guide friction and 0.02 N of drag, accelerates the line behind the tip (taken as 2 g) outward, up to 20 m out. The line can't push back in.
  - Timing matters, as in real casting. Over fifteen strokes (five strengths, three pause lengths), letting go anywhere from the forward stop to 0.1 s after it and pinching 0.3 s later shoots 1 to 1.5 m and lands the fly 1.7 m farther on average; all 45 strokes gain at least 0.6 m. Letting go 0.05 s before the stop lands short on 14 of 15 strokes, and 0.1 s before collapses the cast on every stroke (8.0 m short on average); from 0.2 s after, almost nothing shoots. `scripts/figures.mjs` has the runs.
  - A haul (stripping at 3 m/s through the last 0.22 s of the forward stroke) raises the fly's peak speed from 33 to 36 m/s, but with the same shoot the fly lands 1.3 m shorter than without it, on all fifteen strokes (with the original rod: 38 to 44 m/s, 2.1 m shorter). Casters say a haul adds distance, so the shoot model (one 2 g lump of line behind the tip) is the likely culprit. That needs tuning against real casts.
- **The hand is kinematic.** The grip is held, and the rest follows. Strokes are shaped so the rod speeds up through the stroke and stops with zero velocity.

## Numbers

| Quantity | Value | Status |
|---|---|---|
| Rod | 9 ft (2.74 m), 25 cm grip, 12 bending segments | typical 9 ft 5-weight |
| Rod EI, original (`?rod=tube`) | 48 N·m² at the butt, following diameter³ along a linear taper (11 mm to 2 mm), so ≈ 0.3 N·m² at the tip | computed for a graphite tube (11 mm OD, 1 mm wall, E ≈ 120 GPa); not a measured rod. The 2 mm tip is really solid, nearer 0.1 N·m² |
| Rod mass, original | 35 g/m at the butt to 8 g/m at the tip (≈ 59 g in all) | typical |
| Rod result, original | 4.9 cm static sag held level; first mode ≈ 3.2 Hz with no line | computed |
| Rod, the default (`ekander`) | mass from Ekander's measured sections (3.49, 7.81, 15.33 g from the tip; butt guessed); EI log-linear 0.04, 0.42, 2.9, 10.5, 30 N·m² at 0, 0.6, 1.2, 1.9, 2.49 m from the tip-top | fitted to a measured rod |
| Rod result, default | 5.4 cm static sag held level; first mode ≈ 3.1 Hz with no line | computed (test bounds: 2–10 cm, 2–5 Hz) |
| Fly line | weight-forward 5-weight: 1.06 g/m level belly, 1.8 m front taper from 0.4 g/m, so the first 30 ft weigh 140 grains (the AFTMA standard); diameter 1.15 mm to 0.8 mm | AFTMA standard; taper shape typical |
| Line out | starts at 9 m past the tip (`?line=` sets 3–18 m); strip and shoot move it between 1 and 20 m | chosen |
| Running line | 0.35 g/m, 0.9 mm, behind a 9.1 m head | typical |
| Shoot | 2 g of line set moving, 25% guide friction, 0.02 N drag | guessed |
| Line stiffness | EA 300 N axial, EI 4×10⁻⁵ N·m² | rough |
| Leader | 2.7 m nylon, 0.5 mm butt to 0.15 mm tippet, geometric taper (0.22 to 0.02 g/m) | typical 9 ft 5X |
| Fly | 0.1 g, C_d·A = 4×10⁻⁵ m² | rough |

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

The original rod matched the first mode by coincidence: its tip is both too stiff (about 2.5 times, at the lightest load) and too heavy (about twice the mass in the top section). The fitted rod's tip angles read 4 to 6° shallow, probably because the model measures the angle across its last 21 cm segment. Section lengths aren't on Ekander's page; they are taken as 0.685 m, a four-piece 9 ft rod's.

Over the essay's fifteen strokes, with the same hand motion, the fitted rod's fly peaks at 34.1 m/s against 40.7 and lands 0.3 m farther on average (13.1 against 12.75 m past the hand, 12 of 15 strokes farther), with a narrower spread. Its tip hooks back at the stop and dips just after it. `docs/rod-compare.svg` shows both rods on the bench and through a forward stroke (`scripts/rod-compare.mjs`). The sim and the essay's figures use the fitted rod since 2026-12-04; `?rod=tube` casts the original.

## Not modelled yet

Line running through the guides as its own body (the shoot treats it as one lumped mass), the rear taper, a haul that pays off in distance, wind, three dimensions (curve and reach casts, mends), the water's grip beyond a simple drag on line lying on it, and line memory.

## Sources

- [Spolek 1986, American Journal of Physics](https://doi.org/10.1119/1.14425)
- [Gatti-Bono & Perkins 2002 (Semantic Scholar)](https://www.semanticscholar.org/paper/PHYSICAL-AND-NUMERICAL-MODELLING-OF-THE-DYNAMIC-OF-Gatti-Bono-Perkins/84d80bdc9df445e361c4aaca154251baf4f8e52c)
- [Gatti-Bono & Perkins 2003, Sports Engineering](https://link.springer.com/article/10.1007/BF02859893)
- [Gatti-Bono & Perkins 2004, Journal of Sound and Vibration](https://doi.org/10.1016/S0022-460X(03)00419-X)
- [Robson 1990 (Semantic Scholar)](https://www.semanticscholar.org/paper/The-physics-of-fly-casting-Robson/bcd3cbfd1b0b603fd1b9624b0c66b3938d102bf2)
- [Ekander, Perkins & Richards 2025, Sports Engineering](https://doi.org/10.1007/s12283-024-00482-4)
- [Wang & Wereley 2011, Shock and Vibration](https://doi.org/10.1155/2011/859054)
- [Macklin, Müller & Chentanez 2016, XPBD](https://doi.org/10.1145/2994258.2994272)
- [Macklin et al. 2019, Small steps in physics simulation](https://doi.org/10.1145/3309486.3340247)
- [Anderson, Perkins & Richards 2006, Quantitative understanding of the fly casting stroke through measurements and robotic casting, Sports Engineering](https://link.springer.com/content/pdf/10.1007/BF02844862.pdf)
