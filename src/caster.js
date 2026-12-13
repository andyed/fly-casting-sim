// The caster: a grip path built from the things a caster would name (where
// the rod starts, how it lifts, where it stops, how far the hand travels,
// when the rod turns over), in place of stroke.js's chain of keyframes.
//
// It returns what the sim already consumes: `at(t)` -> { x, y, a } for
// rodline.js's step(), `end`, and `keys` laid out like overheadCast's (so
// keys[2] is the back stop, keys[3] the start of the forward stroke, keys[4]
// the forward stop).
//
// What it changes against overheadCast:
//   - The pickup starts with the tip at the water and lifts with the rod near
//     horizontal, then runs into the back cast with no stop. The pickup is one
//     motion: the rod keeps turning at the rate the lift ended on until the
//     back stroke's own turn-over catches that rate up, and from there it is
//     the back stroke (see `pickupTurn`). The rod's rotation never slows
//     between the lift and the back stroke's peak. `liftStop` asks for a
//     deliberate stop instead.
//   - Rotation and hand travel have their own timing, so the turn-over can
//     come late against the hand's travel.
//   - Travel and arc scale with the line carried, by one of three rules.
//   - Human limits (hand and rotation speed and acceleration) stretch a
//     stroke's time when it asks for more than a hand can do.
//
// Angles in options are degrees from +x (forward), counter-clockwise, as in
// stroke.js: 90 is a vertical rod, 120 is 1 o'clock behind, 60 is 11 o'clock
// in front. `clockToDeg` converts a clock position.
//
// Still kinematic: the hand does not yield to the rod's pull. See the note at
// the bottom for what rodline.js would have to report for that.

const rad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const CH = ['a', 'x', 'y'];

// Clock face to degrees: 12 is 90, 1 o'clock (behind) is 120, 11 is 60,
// 9 o'clock (rod level, pointing forward) is 0. Fractions are fine (10.5).
export const clockToDeg = (h) => 90 + 30 * (((h + 6) % 12) - 6);

// The published arc measurement: seven expert casters, rod butt rotation
// 78° on a 35 ft cast and 133° at about 90 ft (Kyte & Moran, "Fly Casting:
// Substance & Style", American Angler 2000; FFF reprint 2008). As a slope:
// 55° over 55 ft = 3.28° per metre. Their distances are casts, not line
// carried; using the slope per metre of line carried is this module's reading.
export const KYTE_MORAN = { arcShort: 78, arcLong: 133, castShort: 35 * 0.3048, castLong: 90 * 0.3048 };
const KM_SLOPE = (KYTE_MORAN.arcLong - KYTE_MORAN.arcShort) / (KYTE_MORAN.castLong - KYTE_MORAN.castShort);

// Human limits. None is measured on a fly caster; each is a guess with the
// reasoning beside it. A stroke that exceeds one takes longer (time is
// stretched), it is never clipped.
export const HUMAN_LIMITS = {
  // m/s. Guess. A hand in a fly cast moves far slower than in a throw; a
  // boxer's jab reaches about 6 to 9 m/s.
  handSpeed: 6,
  // m/s². Guess: about 90 N on a hand and forearm of 1.5 kg.
  handAccel: 60,
  // deg/s. Guess. The only sourced figures are a student's strokes on the
  // Perkins/Richards casting analyzer, 139 and about 200 deg/s peak
  // (Sexyloops, "The Analyzer"); expert strokes are faster and unsourced here.
  rotSpeed: 600,
  // deg/s². Guess: about 18 N·m at the wrist and forearm turning a rod whose
  // moment of inertia about the grip is about 0.065 kg·m² (the fitted rod's
  // mass table) gives about 280 rad/s². The loaded rod itself helps stop the
  // butt, which a kinematic limit cannot see.
  rotAccel: 16000,
};

export const CASTER_DEFAULTS = {
  lineOut: 9, // m of fly line past the tip
  // --- where the cast starts -------------------------------------------------
  rodLength: 2.74, // m, to place the tip at the water
  startReach: 0.15, // m, hand forward of its rest position at the start
  startDrop: 0.3, // m, hand below its rest height at the start
  tipClear: 0.1, // m, a rigid rod's tip above the water at the start (the real tip sags toward it)
  address: 0, // s; > 0 moves from the given hand pose to the start first
  // --- the lift --------------------------------------------------------------
  lift: 15, // deg at the end of the lift: 9:30, rod still near horizontal
  liftRise: 0.5, // m the hand rises through the lift
  liftTime: 0.6, // s
  liftEase: 1.6, // lift progress is u^liftEase: it speeds up and does not stop
  liftStop: false, // true: stop between lift and back cast (the old hitch)
  // How the back stroke's rotation takes over from a lift that does not stop.
  // 'continuous' (the rule): the lift's rotation rate is held until the back
  // stroke's own rate reaches it. 'carry': the lift's rate is faded out while
  // the back stroke's curve starts from rest, which lets the rotation sag
  // between the two; only the presets found before the rule carry this, so
  // that they stay exactly the strokes they were.
  pickup: 'continuous',
  // Where the first back cast starts. 'pickup' (the rule): the line lies on
  // the water and the lift picks it up. 'forward': the back cast follows a
  // perfect forward cast, a false cast. The hand starts at the forward stop,
  // the line straight out in front at the tip's height and still (the rig
  // has to be laid out with layOutAir), and the back stroke runs from there
  // with no lift: no slack and no water to load the rod early.
  from: 'pickup',
  // --- the stops and the arc -------------------------------------------------
  // With the drift the forward stroke runs from 124° to 56°, centred on a
  // vertical rod. Stops further back (120 and 60) aim the cast about 4° higher
  // and it lands with more slack (scripts/caster-study.mjs).
  back: 116, // deg, back-cast stop: just short of 1 o'clock
  fwd: 56, // deg, forward stop: just past 11 o'clock
  arc: null, // deg between the stops; set it and the stops move about their middle
  // --- the hand's travel -----------------------------------------------------
  travel: 0.3, // m of hand travel in each stroke, at refLine
  backPath: 160, // deg, direction the hand travels on the back cast (back and 20° up)
  // m. The forward hand path bows this far above the straight line between
  // its ends at mid-travel: the hand rises through the stroke and comes back
  // down, to offset the tip dropping as the rod bends.
  handBow: 0,
  backTravel: null, // m of hand travel on the back cast; default is `travel`
  // m. The back cast's hand path bows this far above the straight line between
  // its ends: the hand rises through the back stroke, sending the line up.
  backBow: 0,
  fwdPath: null, // deg; default is straight back along backPath (the 180° rule)
  // --- timing inside a stroke (fractions of the stroke's time) ---------------
  travelPeak: 0.5, // where the hand's speed peaks
  rotationPeak: 0.8, // where the rotation speed peaks
  rotationDelay: 0.2, // rotation starts this far into the forward stroke
  backRotationDelay: 0, // the back cast runs on from the lift: rotation is already under way
  dur: 0.32, // s, the reference stroke's time at power 1
  power: 0.7, // as in overheadCast: stroke time goes as 1/sqrt(power)
  backPower: 1, // the back cast's power as a multiple of `power`
  backTime: null, // s; set to fix the back stroke's time outright
  fwdTime: null, // s; set to fix the forward stroke's time outright
  // --- pause, drift, follow-through -----------------------------------------
  pause: null, // s; default pauseRef + pausePerMetre x (lineOut - refLine)
  pauseRef: 0.7, // s at refLine: overheadCast's pause at 9 m
  // s per metre of line. overheadCast uses 0.05; in the sim 6 m wants a shorter
  // pause than that and 12 m a longer one. Fitted on the sim, not measured.
  pausePerMetre: 0.09,
  pauseAdd: 0,
  drift: 8, // deg the rod drifts on back during the pause
  driftTravel: 0.05, // m the hand drifts on along the back path
  driftShare: 0.6, // share of the pause the drift takes
  follow: 12, // deg, rod lowered after the forward stop
  followReach: 0.15, // m, hand forward of rest at the end
  followDrop: 0.15, // m, hand below rest at the end
  followDelay: 0.1, // s held at the forward stop first
  followTime: 0.8, // s
  // --- scaling with the line carried ----------------------------------------
  scaling: 'travel', // 'travel' | 'arc' | 'blend' | 'none'
  blend: 0.5, // for 'blend': share taken by the arc rule
  refLine: 9, // m of line at which travel and arc are the values above
  arcPerMetre: KM_SLOPE, // deg per metre of line (Kyte & Moran)
  maxTravel: 0.75, // m. Guess: about an arm's swing without stepping
  maxArc: 150, // deg
  minArc: 30,
  limits: HUMAN_LIMITS, // null or false turns them off
};

// Reference casts, first version (kept for comparison; the standard cast used
// them until the back cast was measured): the cleanest stroke the search in scripts/caster-reference.mjs
// found at each of five lengths of line, with the rod, line, drag and solver as shipped.
// Clean means, over the 3 x 3 family (power x0.85 to x1.15, pause +-0.08 s):
// the back cast turned over before the power comes on, the fly leg never
// below the rod leg, the tip path's dip a few centimetres, a loop under about
// a metre, and the line laid out at least 0.9 straight. tests/caster.test.js
// guards the measures. Each is a full set of casterCast options:
// casterCast(t0, hand, REFERENCE[9]).
// They wait longer than measured casters do (see the study's report): the
// pause is what the sim needs, not what a caster uses.
// The 7.5 and 10.5 m strokes were refined from the mean of the presets either
// side (caster-reference.mjs --start), because that mean itself is not clean:
// the 6, 9 and 12 m strokes are separate optima, and half way between two of
// them the line lays out 0.8 straight. src/standard.js interpolates between
// neighbouring presets for the lengths in between. These two keep the search's
// three decimals: rounded to two, the 7.5 m stroke's weak, early member lays
// out 0.74.
export const REFERENCE_V1 = asFound({
  6: { lineOut: 6, scaling: 'none', pause: 1.02, power: 0.68, backPower: 0.88, back: 107, fwd: 50, travel: 0.53, travelPeak: 0.63, rotationPeak: 0.84, rotationDelay: 0, drift: 1, driftTravel: 0.07, backPath: 177, fwdPath: -20, handBow: 0.19, followDelay: 0.24 },
  7.5: { lineOut: 7.5, scaling: 'none', pause: 1.14, power: 0.608, backPower: 1.207, back: 108.504, fwd: 55.397, travel: 0.499, travelPeak: 0.591, rotationPeak: 0.822, rotationDelay: 0.007, drift: 5.035, driftTravel: 0.053, backPath: 172.481, fwdPath: -29.793, handBow: 0.226, followDelay: 0.082 },
  9: { lineOut: 9, scaling: 'none', pause: 1.17, power: 0.32, backPower: 1.58, back: 114, fwd: 61, travel: 0.52, travelPeak: 0.56, rotationPeak: 0.85, rotationDelay: 0.17, drift: 8, driftTravel: 0.05, backPath: 149, fwdPath: -14, handBow: 0.17, followDelay: 0.02 },
  10.5: { lineOut: 10.5, scaling: 'none', pause: 1.269, power: 0.399, backPower: 1.673, back: 118.324, fwd: 61.097, travel: 0.371, travelPeak: 0.506, rotationPeak: 0.826, rotationDelay: 0.178, drift: 11.899, driftTravel: 0.055, backPath: 149.63, fwdPath: -9.843, handBow: 0.186, followDelay: 0.045 },
  12: { lineOut: 12, scaling: 'none', pause: 1.41, power: 0.65, backPower: 1.7, back: 123, fwd: 63, travel: 0.28, travelPeak: 0.4, rotationPeak: 0.81, rotationDelay: 0.16, drift: 15, driftTravel: 0.04, backPath: 147, fwdPath: -11, handBow: 0.16, followDelay: 0.09 },
});

// The back-cast-height presets (cast-2-high-back in src/casts.js): the first
// version's forward loop with a back cast that stays up. REFERENCE_V1 was searched with nothing
// in its score about the back cast's height, and bought its clean forward
// loop with a 1.2 s pause in which the back cast fell: at 9 m the line behind
// came within 1.3 m of the water on the plain stroke and under 0.7 m on weak
// ones. scripts/backcast-search.mjs adds the back cast to the score (lowest
// point behind the caster at least 2 m up on every stroke, sink, the forward
// stroke's lead on back-cast turnover, half-cycle time) and frees the back
// cast's own hand path (backTravel, backBow), its rotation delay and the lift.
// Rod, line, drag and solver as shipped. Measures over the fifteen strokes
// (five powers x three pauses) are in tests/standard.test.js.
// Up to 9 m nothing behind the caster comes below 2 m on any of the fifteen
// strokes, before or after the forward stop. At 10.5 and 12 m that could not
// be had after the stop together with a back cast that has turned over and a
// leader that lays out, so those two were searched for 1 m after the stop
// (--clearAfter=1) and start their power with the back cast 0.86 to 1.00
// unrolled. 6.75 m is a preset because the 6 and 7.5 m strokes are too far
// apart to interpolate between.
export const REFERENCE_HIGH_BACK = asFound({
  6: { lineOut: 6, scaling: 'none', pause: 0.854, power: 0.609, backPower: 0.992, back: 97.427, fwd: 49.897, travel: 0.639, backTravel: 0.504, travelPeak: 0.485, rotationPeak: 0.789, rotationDelay: 0.26, backRotationDelay: 0.215, drift: 12.406, driftTravel: 0.07, backPath: 148.494, backBow: 0.262, fwdPath: -26.282, handBow: 0.298, lift: 29.751, followDelay: 0.173 },
  6.75: { lineOut: 6.75, scaling: 'none', pause: 0.615, power: 0.472, backPower: 0.724, back: 104.086, fwd: 48.68, travel: 0.469, backTravel: 0.559, travelPeak: 0.437, rotationPeak: 0.827, rotationDelay: 0.118, backRotationDelay: 0.085, drift: 10.976, driftTravel: 0.071, backPath: 141.104, backBow: 0.245, fwdPath: -14.759, handBow: 0.215, lift: 10.639, followDelay: 0.034 },
  7.5: { lineOut: 7.5, scaling: 'none', pause: 0.518, power: 0.371, backPower: 0.865, back: 105.78, fwd: 48.031, travel: 0.443, backTravel: 0.549, travelPeak: 0.498, rotationPeak: 0.865, rotationDelay: 0.012, backRotationDelay: 0.064, drift: 6.42, driftTravel: 0.067, backPath: 132.865, backBow: 0.257, fwdPath: 8.751, handBow: 0.059, lift: 8.869, followDelay: 0 },
  9: { lineOut: 9, scaling: 'none', pause: 0.575, power: 0.378, backPower: 0.89, back: 113.03, fwd: 48, travel: 0.468, backTravel: 0.565, travelPeak: 0.536, rotationPeak: 0.875, rotationDelay: 0.082, backRotationDelay: 0.196, drift: 3.606, driftTravel: 0.069, backPath: 112.54, backBow: 0.293, fwdPath: 7.625, handBow: 0.028, lift: 13.789, followDelay: 0 },
  10.5: { lineOut: 10.5, scaling: 'none', pause: 0.725, power: 0.407, backPower: 1.037, back: 116.707, fwd: 51.468, travel: 0.517, backTravel: 0.518, travelPeak: 0.669, rotationPeak: 0.856, rotationDelay: 0.057, backRotationDelay: 0.159, drift: 11.377, driftTravel: 0.025, backPath: 133.645, backBow: 0.289, fwdPath: 4.093, handBow: 0.049, lift: 11.002, followDelay: 0.012 },
  12: { lineOut: 12, scaling: 'none', pause: 0.979, power: 0.396, backPower: 1.331, back: 119.289, fwd: 48.734, travel: 0.374, backTravel: 0.579, travelPeak: 0.629, rotationPeak: 0.847, rotationDelay: 0.08, backRotationDelay: 0.171, drift: 6.193, driftTravel: 0.058, backPath: 126.211, backBow: 0.286, fwdPath: 6.891, handBow: -0.017, lift: 21.366, followDelay: 0.042 },
});

// Level casts (cast-3-level in src/casts.js): the same search with the trajectory held to a standard overhead
// cast (scripts/backcast-search.mjs --level --clear=1): back cast launched
// between level and 20 degrees up, forward cast in line with it and aimed
// level to slightly down, forward stop between 55 and 70 degrees, the back
// cast straightening near rod-tip height, nothing behind the caster below 1 m.
// REFERENCE_HIGH_BACK keeps its back cast up by throwing it skyward (a steeple
// cast: 24 degrees up, the fly turning over 9 m high). Not every term is met:
// at 9 m the tip path dips 3 to 11 cm and the margin over 1 m after the stop is
// 7 cm. The 10.5 m stroke needed the launch allowed up to 25 degrees and the
// two casts up to 20 degrees out of line (--launchMax=25 --oppositeMax=20) to
// have its back cast 0.93 or more unrolled when the power comes on. At 12 m no
// level cast was found that is both turned over at power-on and free of a
// tail, so there is no preset. Figures and measures: casts/.
export const REFERENCE_LEVEL = asFound({
  6: { lineOut: 6, scaling: 'none', pause: 0.57, power: 0.669, backPower: 1.083, back: 116.924, fwd: 55, travel: 0.456, backTravel: 0.434, travelPeak: 0.467, rotationPeak: 0.807, rotationDelay: 0.043, backRotationDelay: 0.232, drift: 0, driftTravel: 0.014, backPath: 166.977, backBow: 0.3, fwdPath: -56.843, handBow: 0.247, lift: 29.481, followDelay: 0.016 },
  7.5: { lineOut: 7.5, scaling: 'none', pause: 0.849, power: 0.876, backPower: 1.46, back: 109.982, fwd: 56.556, travel: 0.142, backTravel: 0.179, travelPeak: 0.489, rotationPeak: 0.742, rotationDelay: 0.055, backRotationDelay: 0.06, drift: 0.604, driftTravel: 0.111, backPath: 165.56, backBow: 0.249, fwdPath: -20.961, handBow: 0.259, lift: 29.267, followDelay: 0 },
  9: { lineOut: 9, scaling: 'none', pause: 0.932, power: 0.701, backPower: 1.519, back: 110.732, fwd: 55, travel: 0.493, backTravel: 0.5, travelPeak: 0.599, rotationPeak: 0.762, rotationDelay: 0, backRotationDelay: 0.192, drift: 0, driftTravel: 0.082, backPath: 178.763, backBow: 0.116, fwdPath: -3.216, handBow: 0.231, lift: 29.918, followDelay: 0.001 },
  10.5: { lineOut: 10.5, scaling: 'none', pause: 1.061, power: 0.935, backPower: 1.097, back: 108.12, fwd: 56.015, travel: 0.618, backTravel: 0.509, travelPeak: 0.6, rotationPeak: 0.741, rotationDelay: 0.068, backRotationDelay: 0.252, drift: 7.249, driftTravel: 0.006, backPath: 156.069, backBow: 0.257, fwdPath: 8.197, handBow: 0.171, lift: 23.426, followDelay: 0.004 },
});

// Level casts searched with the running line threaded through the guides, the
// default line hand (cast-4-level in src/casts.js, the standard cast from 5.25
// to 10.5 m). The 6.75 and 7.5 m strokes were each refined on the fifteen
// strokes from the mean of the strokes either side (scripts/backcast-search.mjs
// --level --clear=1 --rounds15=6 --start=@mean.json), so every length from
// 6.75 to 9 m turns its leader over on all fifteen; 8.25 m is interpolated.
// The 6, 9 and 10.5 m strokes are REFERENCE_LEVEL's own.
export const REFERENCE_LEVEL_RUNNING = asFound({
  6: REFERENCE_LEVEL[6],
  6.75: { lineOut: 6.75, scaling: 'none', pause: 0.803, power: 0.661, backPower: 1.187, back: 110.485, fwd: 55.092, travel: 0.451, backTravel: 0.449, travelPeak: 0.474, rotationPeak: 0.811, rotationDelay: 0, backRotationDelay: 0.179, drift: 1.37, driftTravel: 0.06, backPath: 178.203, backBow: 0.263, fwdPath: -35.076, handBow: 0.285, lift: 31.486, followDelay: 0.027 },
  7.5: { lineOut: 7.5, scaling: 'none', pause: 0.882, power: 0.651, backPower: 1.262, back: 109.543, fwd: 55.104, travel: 0.471, backTravel: 0.496, travelPeak: 0.482, rotationPeak: 0.784, rotationDelay: 0.04, backRotationDelay: 0.223, drift: 1.07, driftTravel: 0.05, backPath: 168.193, backBow: 0.252, fwdPath: -23.749, handBow: 0.25, lift: 30.502, followDelay: 0 },
  9: REFERENCE_LEVEL[9],
  10.5: REFERENCE_LEVEL[10.5],
});

// What-if casts: the level search run again with other physics than the sim
// ships (the physics are in src/casts.js beside each). Not for casting on the
// shipped rig: a stroke found for thinner drag is the wrong stroke for it.
export const WHATIF_LOW_LINE_DRAG = asFound({
  9: { lineOut: 9, scaling: 'none', pause: 0.897, power: 0.93, backPower: 1.47, back: 107.786, fwd: 55.6, travel: 0.1, backTravel: 0.399, travelPeak: 0.486, rotationPeak: 0.729, rotationDelay: 0.176, backRotationDelay: 0.102, drift: 1.033, driftTravel: 0.08, backPath: 137.826, backBow: 0.16, fwdPath: -60, handBow: 0.268, lift: 35.339, followDelay: 0 },
});
export const WHATIF_LOW_DRAG_LOW_DAMPING = asFound({
  9: { lineOut: 9, scaling: 'none', pause: 0.747, power: 0.646, backPower: 0.99, back: 108.487, fwd: 57.716, travel: 0.161, backTravel: 0.336, travelPeak: 0.573, rotationPeak: 0.747, rotationDelay: 0.042, backRotationDelay: 0.315, drift: 5.189, driftTravel: 0.032, backPath: 177.907, backBow: 0.014, fwdPath: -7.773, handBow: 0.246, lift: 28.768, followDelay: 0.226 },
});

// Presets found before the pickup became one continuous motion keep the join
// they were found with (`pickup: 'carry'`), so each stays exactly the stroke it
// was; `continuous` gives the same strokes the rule.
function asFound(presets) {
  for (const k of Object.keys(presets)) presets[k] = { ...presets[k], pickup: 'carry' };
  return presets;
}
const continuous = (presets) => Object.fromEntries(Object.entries(presets).map(([k, { pickup, ...p }]) => [k, p]));

// The level cast and the high back cast with the pickup as one continuous
// motion (cast-5-level and cast-6-high-back in src/casts.js). Holding the
// lift's rate through the join leaves the back stroke fewer degrees of its
// own, so these were searched again with the rule in place
// (scripts/backcast-search.mjs with --freeLift, the level terms for cast-5,
// --clear=2 --clearAfter=1 for cast-6), scored on the pickup as well, and held
// to tail no more on the worst of the fifteen strokes than the strokes they
// replace. The 9 m stroke keeps cast-4's forward stroke exactly and moves only
// the lift and the back stroke (--only, --withShoot). Strokes found apart do
// not always interpolate cleanly, so there are presets at 5.25, 8.625 and
// 9.75 m too: every preset and every midpoint between neighbours turns the
// leader over on all fifteen strokes.
export const REFERENCE_LEVEL_CONTINUOUS = {
  5.25: { lineOut: 5.25, scaling: 'none', pause: 0.541, power: 0.776, backPower: 1.388, back: 110.511, fwd: 55, travel: 0.491, backTravel: 0.606, travelPeak: 0.479, rotationPeak: 0.811, rotationDelay: 0.119, backRotationDelay: 0.3, drift: 0.249, driftTravel: 0.004, backPath: 169.631, backBow: 0.212, fwdPath: -44.162, handBow: 0.3, lift: 25.411, followDelay: 0, liftTime: 0.618, liftEase: 1.342 },
  6: { lineOut: 6, scaling: 'none', pause: 0.542, power: 0.749, backPower: 1.419, back: 115.542, fwd: 55, travel: 0.447, backTravel: 0.557, travelPeak: 0.477, rotationPeak: 0.805, rotationDelay: 0.007, backRotationDelay: 0.283, drift: 1.919, driftTravel: 0.005, backPath: 169.631, backBow: 0.286, fwdPath: -39.783, handBow: 0.281, lift: 19.536, followDelay: 0, liftTime: 0.644, liftEase: 1.759 },
  6.75: { lineOut: 6.75, scaling: 'none', pause: 0.724, power: 0.819, backPower: 1.416, back: 109.658, fwd: 55, travel: 0.389, backTravel: 0.398, travelPeak: 0.48, rotationPeak: 0.798, rotationDelay: 0.007, backRotationDelay: 0.133, drift: 0.067, driftTravel: 0.044, backPath: 177.17, backBow: 0.195, fwdPath: -32.449, handBow: 0.292, lift: 24.863, followDelay: 0.008, liftTime: 0.6, liftEase: 1.6 },
  7.5: { lineOut: 7.5, scaling: 'none', pause: 0.718, power: 0.557, backPower: 1.705, back: 118.27, fwd: 55.731, travel: 0.384, backTravel: 0.581, travelPeak: 0.457, rotationPeak: 0.804, rotationDelay: 0.01, backRotationDelay: 0.22, drift: 0, driftTravel: 0.005, backPath: 169.008, backBow: 0.299, fwdPath: -19.933, handBow: 0.3, lift: 20.006, followDelay: 0, liftTime: 0.598, liftEase: 1.658 },
  8.25: { lineOut: 8.25, scaling: 'none', pause: 0.72, power: 0.662, backPower: 1.425, back: 120.987, fwd: 55.768, travel: 0.283, backTravel: 0.515, travelPeak: 0.49, rotationPeak: 0.782, rotationDelay: 0, backRotationDelay: 0.294, drift: 0, driftTravel: 0.051, backPath: 160.603, backBow: 0.155, fwdPath: -14.16, handBow: 0.3, lift: 22.627, followDelay: 0, liftTime: 0.606, liftEase: 1.62 },
  8.625: { lineOut: 8.625, scaling: 'none', pause: 0.891, power: 0.706, backPower: 1.773, back: 112.454, fwd: 55.124, travel: 0.365, backTravel: 0.445, travelPeak: 0.606, rotationPeak: 0.788, rotationDelay: 0.006, backRotationDelay: 0.287, drift: 0.26, driftTravel: 0.097, backPath: 170.386, backBow: -0.064, fwdPath: -8.557, handBow: 0.3, lift: 37.172, followDelay: 0, liftTime: 0.757, liftEase: 1.419 },
  9: { lineOut: 9, scaling: 'none', pause: 0.919, power: 0.701, backPower: 1.77, back: 112.429, fwd: 55, travel: 0.493, backTravel: 0.413, travelPeak: 0.599, rotationPeak: 0.762, rotationDelay: 0, backRotationDelay: 0.187, drift: 0.027, driftTravel: 0.082, backPath: 175.459, backBow: -0.081, fwdPath: -3.216, handBow: 0.231, lift: 36.373, followDelay: 0.001, liftTime: 0.759, liftEase: 1.204 },
  9.75: { lineOut: 9.75, scaling: 'none', pause: 0.862, power: 0.74, backPower: 1.699, back: 109.966, fwd: 55.377, travel: 0.552, backTravel: 0.604, travelPeak: 0.618, rotationPeak: 0.764, rotationDelay: 0.048, backRotationDelay: 0.199, drift: 5.765, driftTravel: 0.062, backPath: 164.204, backBow: -0.034, fwdPath: -1.204, handBow: 0.236, lift: 29.883, followDelay: 0, liftTime: 0.658, liftEase: 1.463 },
  10.5: { lineOut: 10.5, scaling: 'none', pause: 1.038, power: 0.934, backPower: 1.285, back: 109.449, fwd: 55, travel: 0.566, backTravel: 0.7, travelPeak: 0.591, rotationPeak: 0.744, rotationDelay: 0, backRotationDelay: 0.266, drift: 5.832, driftTravel: 0.004, backPath: 162.84, backBow: 0.19, fwdPath: 8.059, handBow: 0.223, lift: 23.086, followDelay: 0, liftTime: 0.606, liftEase: 1.592 },
};
// Strokes at 10.5 and 12 m, for the lengths past 10.5 m where the standard cast plays them.
export const REFERENCE_HIGH_BACK_CONTINUOUS = {
  10.5: { lineOut: 10.5, scaling: 'none', pause: 0.815, power: 0.374, backPower: 1.076, back: 115.393, fwd: 49.627, travel: 0.363, backTravel: 0.619, travelPeak: 0.672, rotationPeak: 0.872, rotationDelay: 0.019, backRotationDelay: 0.15, drift: 7.821, driftTravel: 0.033, backPath: 139.511, backBow: 0.291, fwdPath: 10, handBow: 0.083, lift: 5, followDelay: 0.012 },
  12: { lineOut: 12, scaling: 'none', pause: 1.072, power: 0.559, backPower: 1.366, back: 115.676, fwd: 52.309, travel: 0.327, backTravel: 0.582, travelPeak: 0.63, rotationPeak: 0.833, rotationDelay: 0.14, backRotationDelay: 0.185, drift: 7.008, driftTravel: 0.078, backPath: 138.513, backBow: 0.298, fwdPath: 8.568, handBow: 0.009, lift: 13.361, followDelay: 0.038 },
};

// Travel and arc for a length of line.
//   'travel': the instructor's rule. More line, the same arc and force, over
//             a longer hand path: travel grows in proportion to the line.
//   'arc':    Kyte & Moran's measurement: the arc widens, 3.28° per metre.
//   'blend':  each rule's change, shared by `blend`.
export function scaleForLine(lineOut, opts = {}) {
  const o = { ...CASTER_DEFAULTS, ...opts };
  let back = o.back;
  let fwd = o.fwd;
  if (o.arc != null) {
    const mid = (back + fwd) / 2;
    back = mid + o.arc / 2;
    fwd = mid - o.arc / 2;
  }
  const arc0 = back - fwd;
  const wArc = o.scaling === 'arc' ? 1 : o.scaling === 'blend' ? clamp(o.blend, 0, 1) : 0;
  const wTravel = o.scaling === 'travel' ? 1 : o.scaling === 'blend' ? 1 - wArc : 0;
  const travel = clamp(o.travel * (1 + wTravel * (lineOut / o.refLine - 1)), 0.02, o.maxTravel);
  const arc = clamp(arc0 + wArc * o.arcPerMetre * (lineOut - o.refLine), o.minArc, o.maxArc);
  const mid = (back + fwd) / 2;
  return { travel, arc, back: mid + arc / 2, fwd: mid - arc / 2 };
}

// Progress through a stroke that ends in a stop. Speed is (c + k u^n)(1 - u):
// it starts at c (the speed carried in, as a share of the stroke's mean
// speed), peaks near `peak`, and falls to zero at the stop at a finite rate,
// which is the abrupt stop. Integrated in closed form; S(0) = 0, S(1) = 1.
export function strokeProgress(u, peak = 0.75, c = 0) {
  const v = clamp(u, 0, 1);
  const p = clamp(peak, 0.34, 0.92);
  const n = p / (1 - p);
  const k = (1 - c / 2) * (n + 1) * (n + 2);
  return c * (v - (v * v) / 2) + k * (Math.pow(v, n + 1) / (n + 1) - Math.pow(v, n + 2) / (n + 2));
}

// Carries a starting velocity in and fades it out: g(0) = g(1) = 0,
// g'(0) = 1, g'(1) = 0 (the cubic Hermite tangent term).
const carry = (u) => u * (1 - u) * (1 - u);

// The pickup's turn: a back stroke's rotation that runs on from a lift.
// In a caster's terms: do not check the rod between the lift and the back
// cast. The rod goes on turning at the rate the lift ended on (it may hold
// that rate, it never drops below it) until the back stroke's own turn-over,
// building along its usual curve toward its usual peak, reaches that rate;
// from then on it is the back stroke, to the same stop at the same time.
// The stroke's curve is scaled so the rod still arrives exactly at the stop:
// the degrees the rod covered while holding the lift's rate come out of the
// stroke's own share, so its peak is a little lower than a stroke from rest.
//
// As numbers: with V the carried rate times the stroke's time and S(u) the
// stroke's own progress curve (zero until its delay is up), the angle is
//   V u                         up to u*,
//   V u* + D (S(u) - S(u*))     after it,
// with u* and D set by D S'(u*) = V (the rates meet) and
// V u* + D (1 - S(u*)) = d (the rod ends at the stop). Returns null when the
// lift's rate is not one the stroke can meet (it turns the other way, or is
// faster than the stroke's own peak would be): the caller then carries it.
export function pickupTurn(d, V, peak, delay) {
  const s = Math.sign(d);
  const dd = Math.abs(d);
  const VV = V * s;
  if (!(dd > 0) || !(VV > 0)) return null;
  const pin = clamp(delay > 0 ? (peak - delay) / (1 - delay) : peak, 0.34, 0.92);
  const n = pin / (1 - pin);
  const w = (u) => (delay > 0 ? Math.max(0, (u - delay) / (1 - delay)) : u);
  const S = (u) => strokeProgress(w(u), pin);
  const dS = (u) => ((n + 1) * (n + 2) * Math.pow(w(u), n) * (1 - w(u))) / (delay > 0 ? 1 - delay : 1);
  const uPeak = (delay > 0 ? delay : 0) + pin * (delay > 0 ? 1 - delay : 1);
  const f = (u) => ((dd - VV * u) / (1 - S(u))) * dS(u) - VV;
  if (!(f(uPeak) > 0)) return null;
  let lo = delay > 0 ? delay : 0;
  let hi = uPeak;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (f(mid) > 0) hi = mid; else lo = mid; }
  const uStar = (lo + hi) / 2;
  const D = (dd - VV * uStar) / (1 - S(uStar));
  return { uStar, D: D * s, V, S, Sstar: S(uStar) };
}

// One channel of one move at u in [0, 1]. v0 is the velocity carried in.
function channel(ph, ch, u) {
  const q0 = ph.from[ch];
  const d = ph.to[ch] - q0;
  const v0 = ph.v0[ch];
  const sp = ch === 'a' ? ph.rot : ph.trav;
  if (sp.kind === 'ease') return q0 + d * Math.pow(u, sp.n) + v0 * ph.T * carry(u);
  if (sp.runOn && v0 !== 0) {
    // Solved once for the stroke's time (the limits may stretch it).
    if (!ph.turn || ph.turn.T !== ph.T) ph.turn = { T: ph.T, j: pickupTurn(d, v0 * ph.T, sp.peak, sp.delay) };
    const j = ph.turn.j;
    if (j) return u <= j.uStar ? q0 + j.V * u : q0 + j.V * j.uStar + j.D * (j.S(u) - j.Sstar);
  }
  if (sp.delay > 0) {
    const w = Math.max(0, (u - sp.delay) / (1 - sp.delay));
    return q0 + d * strokeProgress(w, (sp.peak - sp.delay) / (1 - sp.delay)) + v0 * ph.T * carry(u);
  }
  // Fold what it can of the carried-in velocity into the stroke's own speed
  // curve, so the speed keeps rising from the join instead of sagging first.
  const c = d !== 0 ? clamp((v0 * ph.T) / d, 0, 1.2) : 0;
  return q0 + d * strokeProgress(u, sp.peak, c) + (v0 - (c * d) / ph.T) * ph.T * carry(u);
}

function poseIn(ph, t) {
  const u = clamp((t - ph.t0) / ph.T, 0, 1);
  const p = { a: channel(ph, 'a', u), x: channel(ph, 'x', u), y: channel(ph, 'y', u) };
  if (ph.bow) {
    // Off the straight hand path, to the left of its direction (up, for a
    // forward stroke), by a half sine of the hand's progress: no offset and no
    // extra velocity at either end.
    const off = ph.bow * Math.sin(Math.PI * strokeProgress(u, ph.trav.peak));
    const dx = ph.to.x - ph.from.x;
    const dy = ph.to.y - ph.from.y;
    const d = Math.hypot(dx, dy) || 1;
    p.x -= (off * dy) / d;
    p.y += (off * dx) / d;
  }
  return p;
}

// Velocity a move hands to the next one.
function endVelocity(ph) {
  const v = { a: 0, x: 0, y: 0 };
  for (const ch of CH) {
    const sp = ch === 'a' ? ph.rot : ph.trav;
    if (sp.kind === 'ease') v[ch] = (sp.n * (ph.to[ch] - ph.from[ch])) / ph.T;
  }
  return v;
}

// Peak hand speed and acceleration (m/s, m/s²) and rotation speed and
// acceleration (deg/s, deg/s²) of a move, by finite differences.
export function kinematics(ph, N = 240) {
  const h = ph.T / N;
  const p = [];
  for (let i = 0; i <= N; i++) p.push(poseIn(ph, ph.t0 + i * h));
  const k = { handSpeed: 0, handAccel: 0, rotSpeed: 0, rotAccel: 0 };
  for (let i = 1; i < N; i++) {
    const vx = (p[i + 1].x - p[i - 1].x) / (2 * h);
    const vy = (p[i + 1].y - p[i - 1].y) / (2 * h);
    const ax = (p[i + 1].x - 2 * p[i].x + p[i - 1].x) / (h * h);
    const ay = (p[i + 1].y - 2 * p[i].y + p[i - 1].y) / (h * h);
    k.handSpeed = Math.max(k.handSpeed, Math.hypot(vx, vy));
    k.handAccel = Math.max(k.handAccel, Math.hypot(ax, ay));
    k.rotSpeed = Math.max(k.rotSpeed, Math.abs(toDeg((p[i + 1].a - p[i - 1].a) / (2 * h))));
    k.rotAccel = Math.max(k.rotAccel, Math.abs(toDeg((p[i + 1].a - 2 * p[i].a + p[i - 1].a) / (h * h))));
  }
  return k;
}

// Stretch a move's time until it is inside the limits. Returns the factor.
function fitToLimits(ph, lim) {
  if (!lim) return 1;
  const T0 = ph.T;
  for (let it = 0; it < 24; it++) {
    const k = kinematics(ph);
    const f = Math.max(
      k.handSpeed / lim.handSpeed,
      Math.sqrt(k.handAccel / lim.handAccel),
      k.rotSpeed / lim.rotSpeed,
      Math.sqrt(k.rotAccel / lim.rotAccel),
    );
    if (!(f > 1.002)) break; // also leaves on NaN
    ph.T *= f;
  }
  return ph.T / T0;
}

// One overhead cast from the water, starting at time t0. `hand` is the hand's
// rest position { x, y } (the rig's default hand); with `address` > 0 it is
// also the pose { x, y, a } the hand moves from.
//
// The cast expects the rig to start in `start` (tip at the water, line laid
// straight): set rig.hand to it and call layOut(rig) before settling.
export function casterCast(t0, hand, opts = {}) {
  const o = { ...CASTER_DEFAULTS, ...opts };
  const lim = o.limits ? { ...HUMAN_LIMITS, ...o.limits } : null;
  const sc = scaleForLine(o.lineOut, o);
  const pause = Math.max(0, (o.pause ?? o.pauseRef + o.pausePerMetre * (o.lineOut - o.refLine)) + o.pauseAdd);
  const driftT = pause * clamp(o.driftShare, 0, 1);
  if (!(driftT > 0)) o.drift = o.driftTravel = 0; // no time to drift in
  const bp = rad(o.backPath);
  const fp = rad(o.fwdPath ?? o.backPath - 180);

  // Poses.
  const sy = hand.y - o.startDrop;
  const pickupStart = {
    x: hand.x + o.startReach,
    y: sy,
    a: -Math.asin(clamp((sy - o.tipClear) / o.rodLength, -1, 1)), // tip at the water
  };
  const lifted = { x: hand.x, y: sy + o.liftRise, a: rad(o.lift) };
  const backTravel = o.backTravel ?? sc.travel;
  const backStop = { x: lifted.x + backTravel * Math.cos(bp), y: lifted.y + backTravel * Math.sin(bp), a: rad(sc.back) };
  const drifted = {
    x: backStop.x + o.driftTravel * Math.cos(bp),
    y: backStop.y + o.driftTravel * Math.sin(bp),
    a: rad(sc.back + o.drift),
  };
  const fwdTravel = sc.travel + o.driftTravel;
  const fwdStop = { x: drifted.x + fwdTravel * Math.cos(fp), y: drifted.y + fwdTravel * Math.sin(fp), a: rad(sc.fwd) };
  const down = { x: hand.x + o.followReach, y: hand.y - o.followDrop, a: rad(o.follow) };
  const falseCast = o.from === 'forward';
  // A false cast starts where its own forward cast stops.
  const start = falseCast ? { ...fwdStop } : pickupStart;

  // A stroke's time: the reference stroke takes `dur`, and a longer tip path
  // (hand travel plus rod length times arc) takes longer as its square root,
  // which is the same acceleration over a longer path. That is how "the same
  // force over a longer path" enters.
  const refArc = (o.arc ?? o.back - o.fwd) + o.drift;
  const refPath = o.travel + o.driftTravel + o.rodLength * rad(refArc);
  const strokeTime = (from, to) => {
    const path = Math.hypot(to.x - from.x, to.y - from.y) + o.rodLength * Math.abs(to.a - from.a);
    return (o.dur / Math.sqrt(o.power)) * Math.sqrt(path / refPath);
  };

  const still = { kind: 'stop', peak: 0.5, delay: 0 };
  const phases = [];
  const stretch = {};
  const peaks = {};
  let t = t0;
  let v = { a: 0, x: 0, y: 0 };
  let at0 = start;
  const move = (name, to, T, trav, rot, bow = 0) => {
    const ph = { name, t0: t, T, from: at0, to, v0: v, trav, rot, bow };
    stretch[name] = fitToLimits(ph, lim);
    peaks[name] = kinematics(ph);
    phases.push(ph);
    t += ph.T;
    v = endVelocity(ph);
    at0 = to;
  };
  const hold = (dt) => {
    t += Math.max(0, dt);
  };

  if (o.address > 0 && !falseCast) {
    at0 = { x: hand.x, y: hand.y, a: hand.a ?? start.a };
    move('address', start, o.address, still, still);
  }
  const tLift = t;
  const liftSpec = o.liftStop ? still : { kind: 'ease', n: o.liftEase };
  // A false cast has no lift: the back stroke starts from rest at the forward stop.
  if (!falseCast) move('lift', lifted, o.liftTime, liftSpec, liftSpec);
  const tLiftEnd = t;
  const backFrom = falseCast ? start : lifted;
  move(
    'back',
    backStop,
    o.backTime ?? strokeTime(backFrom, backStop) / Math.sqrt(o.backPower),
    { kind: 'stop', peak: o.travelPeak, delay: 0 },
    // The back stroke's turn runs on from the lift unless the lift stopped
    // (or there was none).
    { kind: 'stop', peak: o.rotationPeak, delay: o.backRotationDelay, runOn: !falseCast && !o.liftStop && o.pickup !== 'carry' },
    -o.backBow, // the path's left is down on a back stroke
  );
  const tBackStop = t;
  if (o.drift !== 0 || o.driftTravel !== 0) move('drift', drifted, driftT, still, still);
  hold(pause - (t - tBackStop)); // if the limits stretched the drift, the pause gives way
  const tFwdStart = t;
  move(
    'forward',
    fwdStop,
    o.fwdTime ?? strokeTime(drifted, fwdStop),
    { kind: 'stop', peak: o.travelPeak, delay: 0 },
    { kind: 'stop', peak: o.rotationPeak, delay: o.rotationDelay },
    o.handBow,
  );
  const tFwdStop = t;
  hold(o.followDelay);
  move('follow', down, o.followTime, still, still);
  const end = t;

  const first = phases[0];
  const last = phases[phases.length - 1];
  const at = (time) => {
    if (time <= first.t0) return { ...first.from };
    for (let i = 0; i < phases.length; i++) {
      const ph = phases[i];
      if (time < ph.t0) return { ...ph.from }; // in a hold
      if (time < ph.t0 + ph.T) return poseIn(ph, time);
    }
    return { ...last.to };
  };

  // Same order as overheadCast's keys: start, lift end, back stop, start of
  // the forward stroke, forward stop, rod lowered.
  const keys = [
    { t: tLift, ...start },
    { t: tLiftEnd, ...backFrom },
    { t: tBackStop, ...backStop },
    { t: tFwdStart, ...drifted },
    { t: tFwdStop, ...fwdStop },
    { t: end, ...down },
  ];
  return {
    at,
    end,
    keys,
    start,
    stops: { lift: tLift, liftEnd: tLiftEnd, back: tBackStop, fwdStart: tFwdStart, fwd: tFwdStop },
    stroke: { ...sc, pause, fwdArc: sc.back + o.drift - sc.fwd, fwdTravel, backTime: tBackStop - tLiftEnd, fwdTime: tFwdStop - tFwdStart },
    stretch, // time-stretch factor the limits forced on each move (1 = none)
    peaks, // peak hand and rotation speed and acceleration of each move
    phases,
  };
}

// A hand that yields under load
// -----------------------------
// Not built: it needs the rod's pull on the grip, which rodline.js does not
// report and this module may not add. What it would take:
//   - step() to leave on the rig, each rod inner step, the reaction at the
//     held nodes: the force on node 0 and node 1 (the distance-constraint
//     multipliers of the grip segment and of the first rod segment, over h²,
//     along their directions) and the bending multiplier at node 1, which
//     together give a force { x, y } and a moment about the grip.
//   - The hand callback to receive them (handAt(t, reaction)), or the rig to
//     expose them (rig.gripForce, rig.gripMoment), averaged over the frame as
//     rig.tension already is.
// With that, the grip pose would come from a mass-spring-damper hand driven
// toward this module's path (an admittance: effective hand mass and inertia,
// grip stiffness that the caster tightens for the stop and relaxes after it),
// and force and torque limits would replace the kinematic acceleration caps.
