# What's new

Newest first. The web page at `changelog/` is generated from this file by `node scripts/changelog.mjs`.

## 18 December 2026

- The [stroke designer](design.html) has a Share button. It hands the stroke's link to the phone's share sheet, or copies it on a computer, with both strokes and the False cast setting in it. Use it instead of an in-app browser's own Copy link, which can give the address the page was opened at.

## 6 December 2026

- **Arm & wrist drag is now the default drag** (`?drag=arm`; `?drag=rotate` keeps the original rotate-only drag). Drag left and release for the back cast, pause while the loop unrolls, drag right to translate the arm (drag length sets stroke length up to 1.25× standard, speed and acceleration set power with the wrist held mostly cocked), and release to snap the wrist crisply to the forward stop and lower the rod.
- **Voice casting fixes and optional Audio scope** (`?voice=1`, `?voice=1&scope=1`): fixed the microphone staying silent when the `AudioContext` suspended across the permission prompt or when WebKit/Chromium did not pull an unconnected `AnalyserNode`; made the mic status badge clickable (`Enable mic` / `Tap to resume`); and added an optional docked Audio diagnostic panel below the water showing the live dB envelope, adaptive noise floor, `WH`/`P` markers, live Onset/Drop/Gain tuning sliders, and a **Test whump** button.
- **Scroll-wheel and Controls menu polish**: wheel snaps now blend ending hand speed with mean speed so accelerating into the stop produces a crisper snap; `?mouse=move` waits until 85% travel before auto-snapping and lowers the right-flick threshold to 550 px/s over 36 px; and the Controls menu lists all drag, wheel, and voice modes plus the Stroke designer.

- [Casting Sim](./) now uses the full screen width. The phone puts the five casting actions in one row. Stats shows line length and peak speeds, with switches for tension history and the film strip. [Cast Study](study.html) lets you scrub through the standard 9 m stroke.

- Figure 1 of [the essay](essay/) casts the dry fly and the bass bug with the line let go after the stop. The bug lands 1.68 m short of the dry fly on the plain stroke, and shorter on all fifteen test strokes, 2.09 m on average. With the line held, a well-timed stroke lays either fly out to the end of the line and the two land 2 cm apart.
- Every cast in the essay can be held: while a cast plays, its Cast button reads Pause, then Resume. Selecting the picture does the same.
- `?drag=path` is a second way to cast by dragging: the drag turns the rod and the hand keeps to the standard cast's own path. How fast the rod turns, how that speed builds and where it stops are the drag's. Scripted accelerating swipes of 0.2 to 0.36 s through it reach 22 to 26 m/s at the rod tip; the same swipes through a drag that only turns the rod reach 16 to 19 m/s.
- `?drag=stops` adds the two stops to that drag. A drag of any length ends at the stop, so its speed is the power of the stroke, and the rod is lowered after the forward stop. Scripted swipes from 120 to 1000° a second run from a cast that collapses, through one that lands 13.2 m, to one that tails and lands under 10 m.
- [Stroke designer](design.html) draws the forward stroke as a curve of the rod's rotation speed against time. Drag its points to change how long the stroke is, how fast, and when the speed peaks, then cast it; the address carries the curve, so a stroke can be sent as a link. The standard cast's stroke turns the rod 57° in 0.38 s. The same arc in half as long again lands the fly about 5 m shorter, and in under half the time the loop tails.
- `?mouse=click` casts the forward stroke as arm then wrist. Holding the button, the scroll wheel moves the hand forward as fast as it turns with the rod's angle held; letting go snaps the wrist to the forward stop in 0.25 s and the hand stops with it. `?mouse=move` snaps on a quick move of the mouse to the right and lowers the rod on a click. In both, a turn of the wheel with the rod low is the back cast (in `?mouse=click` a click is too), and on a trackpad a swipe then a click makes the forward stroke. In scripted casts, a snap fired 40 to 70% of the way through a standard-length hand stroke lands 14.3 to 14.4 m; the standard cast lands 14.8 m.
- In both mouse modes a turn of the wheel alone is a forward cast, and the rod is lowered after it. A click, or in `?mouse=move` a quick move right, snaps the wrist sooner.
- In the mouse modes the wheel runs the whole cycle: a turn for the back cast, one for the forward cast, and one to put the rod tip back on the water for the next pickup.
- On a touch screen the mouse modes take a swipe of one or two fingers, either way, as a turn of the wheel, at the speed of the swipe; lifting the fingers ends the stroke.
- In the mouse modes the wheel's speed is the power: the wrist's snap takes as long as the hand's pace sets, from 0.15 to 0.5 s, and with no click it comes when the hand is halfway along its travel. In scripted casts, turning the wheel at half, the same and twice the standard stroke's speed gives 14.6, 19.0 and 26.0 m/s at the rod tip: the first lands 5.3 m, the second 14.2 m, the third tails. The wheel is read in the cast's own time, so in slow motion a turn at the pace of the slow picture makes the same cast: driven so in a headless browser, full, quarter and eighth speed landed within 0.3 m of each other.
- When the wrist snaps, the hand stops within a few hundredths of a second and goes no farther than the standard stroke's own travel, so the snap reads as the rod turning about the hand. The caster is drawn with an upper arm and forearm that keep their lengths, the elbow below the line from shoulder to hand. A move to the right must cover 48 px at 900 px a second to count as the snap in `?mouse=move`, so a hand resting on the mouse while the wheel turns does not fire it.
- `?voice=1` casts by voice: one spoken “whump” a stroke. The sound's start starts the stroke with the hand, its loudness is the hand's speed, and its P, the sharp cut-off, snaps the wrist to the stop; the rod is lowered after. With the rod low a whump is the back cast, with it up the forward cast. The first click or key in the scene starts the microphone. In a headless browser with a recorded pair of whumps (a pickup, 0.9 s of silence, a forward whump of 0.4 s), the forward stroke reached 22.7 m/s at the tip and landed 14.4 m without a shoot; said at quarter speed, 13.9 m. A forward whump that fades out with no P gets a slower snap, and at 0.8 s long it collapsed the cast.
- A Controls menu beside the cast's name switches how you cast: keys and drag, the scroll wheel with a click or a move right to snap, or voice. Choosing one reloads the sim with it and keeps the other options in the address.
- Slow motion has four speeds: each press of S or the speed button steps through full, half, quarter and eighth speed.
- The stroke designer has a second curve, the hand's travel, on the same clock as the rod's rotation: the arm and the wrist are drawn apart. The bars at a curve's ends move the whole of it in time and keep its amount, so the wrist can be started later or finished sooner with the same arc. With the standard hand travel, starting the rotation 100 ms later tightens the loop from 0.9 to 0.5 m; finishing it at 70% of the stroke tails and lands 3 m shorter.
- The [stroke designer](design.html) takes the hand's path from a drag. Draw the forward stroke on its Hand path plot, drawn to scale in metres, with a mouse, a finger or a pen. The drag's shape becomes the path, its length is how far the hand goes, and its pace is the hand's speed through the stroke. The hand's travel and the rod's turn, each with its time, can also be typed in. Dragging the standard cast's own path at its own pace casts it again: 14.78 m against 14.73 m. Drawn half as long again it lands 15.2 m, and at 1.5 times the time 12.9 m.
- In the stroke designer the hand's path is one Bezier curve: two open handles shape it and its end is the hand's stop, and a drawn path is fitted with one. The rod is drawn short along the path every eighth of the stroke, so you can see where the wrist turns. A handle on the last rod sets the angle it stops at, and the wrist marker on the path sets where it starts to turn.
- The stroke designer has a menu of strokes to start from, all made from the standard cast's. Four casts: the standard stroke, wrist only, a long hand stroke and a straight-line hand path. Six faults, named by what they do: a narrow arc, a wide arc, a late wrist, a wrist done early, a slow stroke and too much power. Each plot has its own Reset back to the standard cast. Cast with 9 m of line, the casts land 13.1 to 15.2 m; the late wrist tails by 1.8 m and the slow stroke lands 10.1 m.
- A cast made by hand can start as Demo does, with the rod tip at the water: Drop (↓) with the rod already low puts the tip there, and Back (←) from there is the standard cast's pickup, the lift running into the back cast.
- The essay scores the model's haul in a table of five things a haul should do: it adds line speed, adds no distance, barely rewards peaking at the stop, does not survive friction in the guides, and is not modelled on the back cast.

## 5 December 2026

### The cast

- The standard cast is a level overhead cast. With 9 m (30 ft) of line the back cast leaves 15° above level, the forward cast goes out level, and the two are 15° off a straight line. The fly leg stays more than 1 m above the water behind the caster on all fifteen test strokes.
- The pickup is one motion: the lift runs into the back cast with the rod's rotation never slowing.
- Its timing sits beside published casts: 1.30 s from back stop to forward stop, and the rod tip passes straight at 22.2 m/s, inside the 22 to 26 m/s Løvoll and Borger filmed.
- The level cast plays from 5.25 to 10.5 m of line. Longer lines play a cast searched for 2 m of clearance behind the caster.
- [Cast versions](casts/) draws each cast the model ships as a strobe figure, the rod and line at a dozen instants, with its measures beside the published ones. Any of them plays in the sim with `?cast=<id>`.

### Casting faults

- [Twenty-three casting faults on video](faults/videos.html). Each clip shows the standard cast above and the fault below, from the same camera, with the hand's path and the line's tension. Each has a verdict on whether the model reproduces it, and [drawings with numbers](faults/).
- Creep, a narrow casting arc and a short pause all make the model's loop tail. Creep followed by a punched stroke deepens the dip in the tip's path from 8 to 31 cm.
- Three are open problems the model does not reproduce: power applied too early (the model opens the loop and does not tail), a back cast aimed low, and a fixed casting arc with more line carried.

### The essay

- The essay is titled "The Loop Acts Like a Wave". Its second section gives the relation behind the title: a loop travels at the speed of a wave on a line carrying the loop's own tension. The model's tension at the loop is 0.94 of that value.
- Section 3 of [the essay](essay/) is "A fly rod is a lever that bends". It sets the model's forward stroke beside the four casts Løvoll and Borger filmed at 500 frames a second, event by event. A rigid lever moved as the model's grip is moved reaches 82% of the bending rod's tip speed at rod-straight; in the filmed casts it reached 83 to 89%.
- The essay opens with the standard cast's own measures and what is wrong with it.
- A script checks every number the essay quotes against the data it was generated from.

### The line hand

- The fly line runs from the line hand through a guide at each point on the rod to the tip, with its own mass and with friction at the guides. Its tension loads the rod along its length.
- With it, a haul raises the fly's peak speed on the 9 m cast from 29.6 to 32.5 m/s, and distance hardly moves: a steady pull ending at the stop lands 0.05 m shorter on average, and one that builds to its peak at the stop 0.24 m farther, on 10 of fifteen strokes. Both averages are small against the spread across strokes, and they depend on guide friction, which is a guess.
- `?linehand=lump` casts with a single 2 g lump standing in for the line behind the tip.

### New pages

- [Technical reference](reference/): what the model computes, with each equation and parameter linked to the lines of code that implement it.
- [Controls](controls/): how to cast the sim by hand, and how to read the screen.
- [Shot list](shot-list/): what to film at 240 frames a second so real casts can be set beside the model's.

### The sim

- Slow motion redraws on every frame.
- Demo starts from the same laid-out line every time, so two demos are the same cast.
- While the demo plays, Esc or Space holds it on the frame, and either resumes it. The Demo button does the same.
- A tick on the water marks where the fly touches down, with its distance from the caster's feet.
- A film strip under the scene shows each cast's key moments as small pictures: back stop, straight behind, peak rotation, deepest bend, rod straight, counterflex, the loop in flight, turnover and touchdown. It works for casts made by hand as well as the demo. Select a frame to hold that instant in the scene.
- The tension view and the film strip can each be shown or hidden, and the panel resized.
- On a phone the scene follows the cast, in portrait and in landscape.
- The foot of the page links to every page here.

### Worth a caster's eye

1. Does the standard cast read as an overhead cast? Behind the caster the fly leg comes through a little over a metre above the water, and the forward stroke starts less than a tenth of a second before the back cast has straightened.
2. Which of the fault clips look right, and which look wrong for the fault they name?
3. A pause that is too short cracks the fly in the model (48 m/s against 29) and crosses the legs on about half the test strokes, with no dip in the tip's path. Is that what a short pause does?
4. The model's grip stops and stays stopped. In the filmed casts the rod butt is rotating again at about 160°/s within a tenth of a second of the rod coming straight; the model's reaches 45°/s.
5. A haul adds line speed on the model's 9 m cast and almost no distance. Is that what a haul does on a short cast, or should it carry farther?
6. Does the pickup read as one motion from the lift into the back cast, and is the rod tip's path through it a clean arc?

## 4 December 2026

- [The sim](./) and the essay, [The Loop Acts Like a Wave](essay/): a 9 ft rod, a weight-forward 5-weight line, a leader and a fly, cast in the browser with the line coloured by its tension.
- The rod's stiffness and mass are fitted to a measured 9 ft 5-weight. `?rod=tube` casts a second rod, computed for a graphite tube.
