# Truth data

Measured casts the sim is compared with. Measured inputs, measured outcomes, plot readings and the replay's own assumptions are kept apart in each file.

## Løvoll and Borger, Cast #1

`lovoll-borger-2006-cast-1.json`: the rod-butt angle, rotation rate, chord, tip speed and line speed of one unhauled forward cast filmed at 500 frames a second, with Table 1's event times and speeds. The curves are the vertices of the vector figures in the PDF, 2 ms apart (`node scripts/truth-lovoll-borger.mjs <pdf>`). They are plot readings, not the authors' raw tracking data. The article's Table 1 gives the tip 24 m/s at rod-straight; its own Figure 2 reads 21.6 m/s there and peaks at 23.7 m/s 0.010 s earlier.

`measured-cast-comparison.json`: the shipped model with its rod butt turned through the film's measured rotation (`node scripts/measured-cast.mjs`). No model value is tuned to the film. The hand's path, the zero of the angle, the back cast's line, the rod and the leader are not in the article; each is assumed, named in `assumed`, and varied one at a time in `runs`. `probes` changes one model value at a time and adopts none.

`lovoll-borger-2006-cast-1-grip.json`: the hand's path through the same cast, tracked by us in FFI's copy of the film (`scripts/truth-track-grip.py`). The film's clock is fixed by finding the article's four printed frames in it; the tracked rod direction is checked against Figure 1; the scale comes from the article's chord lengths. `measured-cast.mjs` replays the cast with this path in the runs named `film ...`.

Casts #2 to #4 are in the article's tables only and are not used here. The film also holds a second forward cast, which is not tracked.

## Ekander's rod, section frequencies

`rod-dynamics.json`: the first clamped mode of the top section, the top two, the top three and the complete rod, as Ekander timed them, beside a linear beam built from the rod's written tables and the model's rod flicked at the tip (`node scripts/rod-dynamics.mjs`). The rod's stiffness was fitted to static bends and to the complete rod's frequency alone, so the three section frequencies are an independent check. Section lengths are not on his page and are assumed 0.685 m each.
