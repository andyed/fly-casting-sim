# What's new

Newest first. The web page at `changelog/` is generated from this file by `node scripts/changelog.mjs`.

## 5 December 2026

### The cast

- The standard cast is a level overhead cast. With 9 m (30 ft) of line the back cast leaves 13° above level, the forward cast goes out level, and the two are 14° off a straight line. The fly leg stays more than 1 m above the water behind the caster on all fifteen test strokes.
- Its timing sits beside published casts: 1.31 s from back stop to forward stop, and the rod tip passes straight at 22.1 m/s, where Løvoll and Borger filmed 22 to 26 m/s.
- The level cast plays from 5.25 to 10.5 m of line. Longer lines play a cast with a higher back cast.
- [Cast versions](casts/) draws each cast the model ships as a strobe figure, the rod and line at a dozen instants, with its measures beside the published ones. Any of them plays in the sim with `?cast=<id>`.

### Casting faults

- [Twenty-three casting faults on video](faults/videos.html). Each clip shows the standard cast above and the fault below, from the same camera, with the hand's path and the line's tension. Each has a verdict on whether the model reproduces it, and [drawings with numbers](faults/).
- Creep, a narrow casting arc and a short pause all make the model's loop tail. Creep followed by a punched stroke deepens the dip in the tip's path from 7.5 to 29 cm.
- Four are open problems the model does not reproduce: power applied too early (the model opens the loop to 2 m and does not tail), a back cast aimed low, a fixed casting arc with more line carried, and a haul that is too hard and too late.

### The essay

- Section 3 of [the essay](essay/) is "A fly rod is a lever that bends". It sets the model's forward stroke beside the four casts Løvoll and Borger filmed at 500 frames a second, event by event. A rigid lever moved as the model's grip is moved reaches 80% of the bending rod's tip speed at rod-straight; in the filmed casts it reached 83 to 89%.
- The essay opens with the standard cast's own measures and what is wrong with it.
- A script checks every number the essay quotes against the data it was generated from.

### New pages

- [Technical reference](reference/): what the model computes, with each equation and parameter linked to the lines of code that implement it.
- [Controls](controls/): how to cast the sim by hand, and how to read the screen.
- [Shot list](shot-list/): what to film at 240 frames a second so real casts can be set beside the model's.

### The sim

- Slow motion redraws on every frame.
- Demo starts from the same laid-out line every time, so two demos are the same cast.
- A tick on the water marks where the fly touches down, with its distance from the caster's feet.
- A film strip under the scene shows each cast's key moments as small pictures: back stop, straight behind, peak rotation, deepest bend, rod straight, counterflex, the loop in flight, turnover and touchdown. It works for casts made by hand as well as the demo. Select a frame to hold that instant in the scene.
- The tension view and the film strip can each be shown or hidden, and the panel resized.
- On a phone the scene follows the cast, in portrait and in landscape.
- The foot of the page links to every page here.

### Worth a caster's eye

1. Does the standard cast read as an overhead cast? Behind the caster the fly leg comes through a little over a metre above the water, and the forward stroke starts less than a tenth of a second before the back cast has straightened.
2. Which of the fault clips look right, and which look wrong for the fault they name?
3. A short pause crosses the legs in the model with no dip in the tip's path. Is that what a short pause does?
4. The model's grip stops and stays stopped. In the filmed casts the rod butt is rotating again at about 160°/s within a tenth of a second of the rod coming straight; the model's reaches 45°/s.
5. A haul loses distance on the model's 9 m cast. The model's haul is a steady pull that ends at the stop.

## 4 December 2026

- [The sim](./) and the essay, [The Loop Is a Wave](essay/): a 9 ft rod, a weight-forward 5-weight line, a leader and a fly, cast in the browser with the line coloured by its tension.
- The rod's stiffness and mass are fitted to a measured 9 ft 5-weight. `?rod=tube` casts a second rod, computed for a graphite tube.
