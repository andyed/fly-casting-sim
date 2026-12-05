// The standard cast: the clean reference stroke (caster.js REFERENCE) for any
// length of line the sim carries. The demo, the essay's figures and
// scripts/figures.mjs all cast this. The old keyframed cast is still
// stroke.js's overheadCast, unchanged, for comparison.
//
// It differs from overheadCast in one way a caller must handle: it picks the
// line up with the rod tip at the water, so the rig has to be laid out from
// the cast's own start pose before it settles:
//
//   const rig = makeRig({ lineOut });
//   rig.hand = { ...standardStart(rig.o.hand, lineOut) };
//   layOut(rig);
//   for (let f = 0; f < 90; f++) step(rig, 1 / 60, () => rig.hand);
//   const cast = standardCast(rig.time + 0.05, rig.o.hand, { lineOut: lineOutOf(rig) });
//   // step(rig, 1 / 60, cast.at) ... cast.stops.fwd is the forward stop.
//
// Line length rule. Presets exist at 6, 6.75, 7.5, 9, 10.5 and 12 m of line,
// each found by search (scripts/backcast-search.mjs: the second version, which
// keeps the back cast up; the first is caster.js REFERENCE_V1). Between two presets every
// motion parameter is interpolated linearly. From 12 m up the 12 m stroke is
// used as it is. Below FALLBACK_BELOW the old overheadCast is used: with so
// little line out the 6 m stroke lays the line out no better than the old
// cast did (tests/standard.test.js and the numbers in the commit that added
// this file).
import { casterCast, REFERENCE } from './caster.js?v=677c0fda2e';
import { overheadCast } from './stroke.js?v=b9c8dfa768';

const LENGTHS = Object.keys(REFERENCE).map(Number).sort((a, b) => a - b);
export const STANDARD_LENGTHS = LENGTHS;
// m of line. Shorter than this, standardCast is overheadCast.
export const FALLBACK_BELOW = 5.25;
// The rig's rod angle at rest (rodline.js makeRig), for the fallback's start.
const REST_ANGLE = 0.26;

// Exact at both ends, so a preset's own length returns the preset to the bit.
const lerp = (a, b, u) => (u <= 0 ? a : u >= 1 ? b : a + (b - a) * u);

// casterCast options for the standard cast at a length of line, or null where
// the old cast is used instead. `power` multiplies the reference's own power
// and `pauseAdd` (s) is added to its pause: the same two perturbations
// overheadCast takes, so a family of strokes is written the same way for both.
export function standardOptions(lineOut = 9, { power = 1, pauseAdd = 0 } = {}) {
  const L = Number.isFinite(lineOut) ? lineOut : 9;
  if (L < FALLBACK_BELOW) return null;
  const c = Math.min(LENGTHS[LENGTHS.length - 1], Math.max(LENGTHS[0], L));
  let i = 0;
  while (i < LENGTHS.length - 2 && c > LENGTHS[i + 1]) i++;
  const a = REFERENCE[LENGTHS[i]];
  const b = REFERENCE[LENGTHS[i + 1]];
  const u = (c - LENGTHS[i]) / (LENGTHS[i + 1] - LENGTHS[i]);
  const o = {};
  for (const k of Object.keys(a)) o[k] = typeof a[k] === 'number' && typeof b[k] === 'number' ? lerp(a[k], b[k], u) : a[k];
  o.lineOut = L;
  o.power *= power;
  o.pauseAdd = pauseAdd;
  return o;
}

// Which stroke standardCast uses at a length of line: 'reference' or 'old'.
export const standardKind = (lineOut = 9) => (standardOptions(lineOut) ? 'reference' : 'old');

// The pose the hand holds before the cast: lay the rig out from it.
export function standardStart(hand, lineOut = 9) {
  const o = standardOptions(lineOut);
  if (!o) return { x: hand.x, y: hand.y, a: hand.a ?? REST_ANGLE };
  return casterCast(0, hand, o).start;
}

// One standard cast starting at t0. `hand` is the hand's rest position
// { x, y } (rig.o.hand). Returns { at(t), end, keys, start, stops, kind }:
// `keys` is laid out like overheadCast's, `stops.fwd` is the forward stop and
// `stops.back` the back stop, whichever stroke is behind it.
export function standardCast(t0, hand, { lineOut = 9, power = 1, pauseAdd = 0 } = {}) {
  const o = standardOptions(lineOut, { power, pauseAdd });
  if (o) return { ...casterCast(t0, hand, o), kind: 'reference' };
  return oldCast(t0, hand, { lineOut, power, pauseAdd });
}

// overheadCast in the standard cast's shape (a start pose and named stops), so
// a caller can swap the two. The stroke itself is overheadCast's, to the bit.
export function oldCast(t0, hand, { lineOut = 9, power = 1, pauseAdd = 0 } = {}) {
  const start = { x: hand.x, y: hand.y, a: hand.a ?? REST_ANGLE };
  const c = overheadCast(t0, start, { lineOut, power, pauseAdd });
  const k = c.keys;
  return { ...c, start, stops: { lift: k[0].t, liftEnd: k[1].t, back: k[2].t, fwdStart: k[3].t, fwd: k[4].t }, kind: 'old' };
}
