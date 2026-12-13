// The standard cast: the stroke the demo, the essay's figures and
// scripts/figures.mjs all cast, for any length of line the sim carries.
// It is the level cast (cast-5-level in src/casts.js: caster.js
// REFERENCE_LEVEL_CONTINUOUS) wherever a level cast was found that stays clean, and
// another registered version elsewhere: STANDARD_PLAN says which plays at
// which length, and why. The old keyframed cast is still stroke.js's
// overheadCast, unchanged.
//
// Every version but the scripted one picks the line up with the rod tip at
// the water, so the rig has to be laid out from the cast's own start pose
// before it settles:
//
//   const rig = makeRig({ lineOut });
//   rig.hand = { ...standardStart(rig.o.hand, lineOut) };
//   layOut(rig);
//   for (let f = 0; f < 90; f++) step(rig, 1 / 60, () => rig.hand);
//   const cast = standardCast(rig.time + 0.05, rig.o.hand, { lineOut: lineOutOf(rig) });
//   // step(rig, 1 / 60, cast.at) ... cast.stops.fwd is the forward stop.
import { casterCast, REFERENCE_V1, REFERENCE_HIGH_BACK, REFERENCE_LEVEL, REFERENCE_LEVEL_RUNNING, REFERENCE_LEVEL_CONTINUOUS, REFERENCE_HIGH_BACK_CONTINUOUS } from './caster.js?v=53ea2fbde2';
import { overheadCast } from './stroke.js?v=fd913d8f26';

// The rig's rod angle at rest (rodline.js makeRig), for the scripted cast's start.
const REST_ANGLE = 0.26;
// Exact at both ends, so a preset's own length returns the preset to the bit.
const lerp = (a, b, u) => (u <= 0 ? a : u >= 1 ? b : a + (b - a) * u);

// casterCast options from a set of presets keyed by line length. Between two
// presets every motion parameter is interpolated linearly; outside the set's
// range the nearest preset's stroke is used as it is, with the real line
// length. `power` multiplies the stroke's own power and `pauseAdd` (s) is
// added to its pause: the two perturbations overheadCast takes, so a family
// of strokes is written the same way for every version.
export function presetOptions(presets, lineOut = 9, { power = 1, pauseAdd = 0 } = {}) {
  const lengths = Object.keys(presets).map(Number).sort((a, b) => a - b);
  const L = Number.isFinite(lineOut) ? lineOut : 9;
  const c = Math.min(lengths[lengths.length - 1], Math.max(lengths[0], L));
  let i = 0;
  while (i < lengths.length - 2 && c > lengths[i + 1]) i++;
  const a = presets[lengths[i]];
  const b = presets[lengths[Math.min(i + 1, lengths.length - 1)]];
  const u = lengths.length > 1 ? (c - lengths[i]) / (lengths[i + 1] - lengths[i]) : 0;
  const o = {};
  for (const k of Object.keys(a)) o[k] = typeof a[k] === 'number' && typeof b[k] === 'number' ? lerp(a[k], b[k], u) : a[k];
  o.lineOut = L;
  o.power *= power;
  o.pauseAdd = pauseAdd;
  return o;
}

// m of line. Shorter than this the standard cast is the scripted overheadCast:
// with so little line out no searched stroke lays it out better.
export const FALLBACK_BELOW = 5.25;

// Which registered cast plays at which length of line, shortest first. A row
// covers lengths below `below` that no earlier row took. Where no level cast
// could be found that keeps the back cast at least 0.9 unrolled when the power
// comes on with nothing behind the caster under 1 m, the standard cast falls
// back to the existing version with the most clearance after the forward
// stop, and among those the cleaner forward loop.
export const STANDARD_PLAN = [
  { below: FALLBACK_BELOW, id: 'cast-0-scripted', presets: null, why: 'too little line for any searched stroke to beat the scripted cast' },
  { below: 10.500001, id: 'cast-5-level', presets: REFERENCE_LEVEL_CONTINUOUS, why: 'the level cast, at its presets and interpolated between them' },
  { below: Infinity, id: 'cast-6-high-back', presets: REFERENCE_HIGH_BACK_CONTINUOUS, why: 'no level cast found that is turned over at power-on; this version has the most clearance after the stop' },
];
const rowFor = (lineOut) => STANDARD_PLAN.find((r) => lineOut < r.below) ?? STANDARD_PLAN[STANDARD_PLAN.length - 1];

// The registry id (src/casts.js) of the version the standard cast plays at a length.
export const standardVersion = (lineOut = 9) => rowFor(Number.isFinite(lineOut) ? lineOut : 9).id;
// Which stroke standardCast uses at a length of line: 'reference' (a searched
// stroke) or 'old' (the scripted cast).
export const standardKind = (lineOut = 9) => (rowFor(Number.isFinite(lineOut) ? lineOut : 9).presets ? 'reference' : 'old');
// The lengths the standard version itself has presets for.
export const STANDARD_LENGTHS = Object.keys(REFERENCE_LEVEL_CONTINUOUS).map(Number).sort((a, b) => a - b);

// casterCast options for the standard cast at a length of line, or null where
// the scripted cast is used instead.
export function standardOptions(lineOut = 9, family = {}, from = 'pickup') {
  const L = Number.isFinite(lineOut) ? lineOut : 9;
  const row = rowFor(L);
  return row.presets ? { ...presetOptions(row.presets, L, family), from } : null;
}

// The pose the hand holds before the cast: lay the rig out from it.
// `from: 'forward'` starts at the forward stop instead (a false cast: lay the
// rig out with layOutAir, not layOut).
export function standardStart(hand, lineOut = 9, { from = 'pickup' } = {}) {
  const o = standardOptions(lineOut, {}, from);
  if (!o) return { x: hand.x, y: hand.y, a: hand.a ?? REST_ANGLE };
  return casterCast(0, hand, o).start;
}

// One standard cast starting at t0. `hand` is the hand's rest position
// { x, y } (rig.o.hand). Returns { at(t), end, keys, start, stops, kind, id }:
// `keys` is laid out like overheadCast's, `stops.fwd` is the forward stop and
// `stops.back` the back stop, whichever stroke is behind it.
export function standardCast(t0, hand, { lineOut = 9, power = 1, pauseAdd = 0, from = 'pickup' } = {}) {
  const o = standardOptions(lineOut, { power, pauseAdd }, from);
  const id = standardVersion(lineOut);
  if (o) return { ...casterCast(t0, hand, o), kind: 'reference', id };
  return { ...oldCast(t0, hand, { lineOut, power, pauseAdd }), id };
}

// overheadCast in the standard cast's shape (a start pose and named stops), so
// a caller can swap the two. The stroke itself is overheadCast's, to the bit.
export function oldCast(t0, hand, { lineOut = 9, power = 1, pauseAdd = 0 } = {}) {
  const start = { x: hand.x, y: hand.y, a: hand.a ?? REST_ANGLE };
  const c = overheadCast(t0, start, { lineOut, power, pauseAdd });
  const k = c.keys;
  return { ...c, start, stops: { lift: k[0].t, liftEnd: k[1].t, back: k[2].t, fwdStart: k[3].t, fwd: k[4].t }, kind: 'old' };
}

// Presets by name, for the registry and anything that reads STANDARD_PLAN.
export const PRESETS = { REFERENCE_V1, REFERENCE_HIGH_BACK, REFERENCE_LEVEL, REFERENCE_LEVEL_RUNNING, REFERENCE_LEVEL_CONTINUOUS, REFERENCE_HIGH_BACK_CONTINUOUS };
