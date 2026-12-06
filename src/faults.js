// Casting faults, each written as a departure from the sim's standard cast.
//
// The standard cast is whatever src/standard.js plays (the registry in
// src/casts.js names it: the level cast). At 9 m of line that is
// a pickup that runs into the back stroke in one motion, a back stop at 112
// degrees, a 0.92 s pause with no drift of the rod, and a
// 0.38 s forward stroke through a 57 degree casting arc to a stop at 55, with
// 57 cm of hand travel bowed 23 cm upward and the rotation peaking 76% of the
// way through. A fault here changes that stroke in the caster's own
// parameters (src/caster.js: stroke length, stops, peak position, rotation
// delay, pause, drift, hand path, power) or changes what the line hand does.
// Nothing about the rod, line, drag or solver is touched.
//
// Three other registered casts are entries too, cast exactly as registered,
// because against the standard cast each shows a fault: cast-0-scripted (a
// short pause and a short straight stroke), cast-1-clean-loop (a back cast
// allowed to fall) and cast-2-high-back (a back cast thrown high). Their
// `castVersion` links the entry to that version's record in casts/.
//
// The text in this file is read by casters who have seen no other state of
// the model: it describes each fault in the present tense and says nothing
// of how the model or these entries came to be.
//
// Angles are degrees from +x (forward), counter-clockwise: 90 is a vertical
// rod. Distances are metres, times seconds.
import { casterCast, CASTER_DEFAULTS } from './caster.js';
import { standardOptions, standardVersion } from './standard.js';
import { buildCast, castOptions } from './casts.js';
import { layOut, step } from './rodline.js';

const rad = (d) => (d * Math.PI) / 180;
const ROD = 2.74; // m, for a stroke's tip-path length

// The standard stroke at 9 m, for the faults' own arithmetic and their text.
export const STROKE = standardOptions(9);
export const STANDARD = standardVersion(9); // the registry id the faults depart from

// Tip-path length of a stroke between two hand poses: hand travel plus rod
// length times the angle turned (caster.js uses the same measure).
const pathOf = (p, q) => Math.hypot(q.x - p.x, q.y - p.y) + ROD * Math.abs(q.a - p.a);

// ---- one cast's script ---------------------------------------------------------
// spec (every field optional; {} is the standard cast):
//   lineOut   m of line past the tip (9)
//   stroke    line length whose standard stroke is used (default lineOut); set
//             it to cast one length's stroke with another length of line
//   power     multiplies the stroke's power (the family's perturbation)
//   pauseAdd  s added to the pause (the family's perturbation, and the pause faults)
//   opts      casterCast options laid over the standard stroke's, or a
//             function (standard options) -> overrides
//   fwdPower  multiplies the forward stroke's power only (the back cast keeps its own)
//   force     how a changed forward arc or travel is timed against the standard
//             stroke: 'same' (same force: time goes as the square root of the
//             tip path), 'punch' (same tip speed at the end: time goes as the
//             path), or unset (the time is left as it was)
//   forceBack the same for the back cast
//   forwardOnly  true: the options change the forward stroke only (the back cast stays standard)
//   through   degrees the rod keeps turning past the forward stop (no crisp stop)
//   raise     { a, time, wait }: before the cast the rod is raised to `a`
//             degrees from the tip-at-the-water start (the high pickup)
//   cast      a registry id (src/casts.js): cast that version as it is, not the standard one
//
// Returns { at(t), end, stops, start, kind, caster, opts }. `start` is the pose
// the rig must be laid out from before it settles (see `prepare`). stops:
// backStart, back, fwdStart, fwd (where a crisp stop falls), fwdEnd (where the
// rod actually comes to rest).
export function castScript(t0, hand, spec = {}) {
  const lineOut = spec.lineOut ?? 9;
  const power = spec.power ?? 1;
  const pauseAdd = spec.pauseAdd ?? 0;
  const rest = { x: hand.x, y: hand.y };
  if (spec.cast) {
    const c = buildCast(spec.cast, t0, rest, { lineOut, power, pauseAdd });
    return withKeys({ at: c.at, end: c.end, start: c.start, kind: c.id, caster: c, opts: castOptions(spec.cast, lineOut, { power, pauseAdd }), stops: { liftEnd: c.stops.liftEnd, backStart: c.stops.liftEnd, back: c.stops.back, fwdStart: c.stops.fwdStart, fwd: c.stops.fwd, fwdEnd: c.stops.fwd } });
  }
  const std = { ...standardOptions(spec.stroke ?? lineOut, { power, pauseAdd }), lineOut };
  const over = typeof spec.opts === 'function' ? spec.opts(std) : spec.opts ?? {};
  const o = { ...std, ...over };
  // A fault is allowed to ask more of the hand than the caster model's guessed
  // human limits (the standard stroke itself is inside them, so this changes
  // nothing there); with them on, a punched stroke is quietly slowed back down.
  if (Object.keys(over).length || spec.raise || spec.fwdPower) o.limits = false;
  if (over.pauseAdd != null) o.pauseAdd = pauseAdd + over.pauseAdd;
  if (Object.keys(over).length) {
    // casterCast times each stroke from its own options (a wider arc or a
    // different drift moves its reference path too), so a changed option
    // would quietly retime both strokes. Pin them: a stroke the fault does
    // not retime keeps the standard stroke's time, and one it does is timed
    // against the standard stroke at the same power.
    const a = casterCast(0, rest, std);
    const b = casterCast(0, rest, o);
    const exp = (mode) => (mode === 'punch' ? 1 : 0.5);
    o.fwdTime = spec.force ? a.stroke.fwdTime * Math.pow(pathOf(b.keys[3], b.keys[4]) / pathOf(a.keys[3], a.keys[4]), exp(spec.force)) : a.stroke.fwdTime;
    o.backTime = spec.forceBack ? a.stroke.backTime * Math.pow(pathOf(b.keys[1], b.keys[2]) / pathOf(a.keys[1], a.keys[2]), exp(spec.forceBack)) : a.stroke.backTime;
  }
  if (spec.fwdPower) {
    // Forward stroke only: casterCast's back cast runs at power x backPower.
    o.power *= spec.fwdPower;
    o.backPower /= spec.fwdPower;
    if (o.fwdTime != null) o.fwdTime /= Math.sqrt(spec.fwdPower);
  }
  let lay = null;
  let c;
  if (spec.raise) {
    // The rig is laid out with the tip at the water and the hand at rest
    // height; the rod is then raised (the line is dragged in and hangs slack
    // under the tip), waits, and the back cast runs on from there. The lift's
    // rotation is gone (the rod is already up); the hand still rises.
    const low = { ...rest, a: -Math.asin((rest.y - 0.1) / ROD) };
    const high = { ...o, startReach: 0, startDrop: 0, tipClear: rest.y + ROD * Math.sin(rad(spec.raise.a)), lift: Math.max(o.lift ?? CASTER_DEFAULTS.lift, spec.raise.a), address: spec.raise.time };
    c = casterCast(t0, low, high);
    const wait = spec.raise.wait ?? 0;
    const tUp = t0 + spec.raise.time;
    // Hold the raised pose for `wait` before the lift phase starts.
    const inner = c;
    c = { ...inner, at: (t) => (t <= tUp ? inner.at(t) : t < tUp + wait ? inner.at(tUp) : inner.at(t - wait)), end: inner.end + wait, stops: Object.fromEntries(Object.entries(inner.stops).map(([k, v]) => [k, v + wait])) };
    lay = low;
  } else {
    c = casterCast(t0, rest, o);
  }
  if (spec.forwardOnly) {
    // casterCast uses one rotation peak for both strokes. Keep the back cast
    // and the pause standard and take only the forward stroke from the fault.
    const b = casterCast(t0, rest, std);
    const f = c;
    if (Math.abs(b.stops.fwdStart - f.stops.fwdStart) > 1e-9) throw new Error('forwardOnly: the two casts do not meet at the start of the forward stroke');
    c = { ...f, at: (t) => (t < f.stops.fwdStart ? b.at(t) : f.at(t)), stops: { ...f.stops, lift: b.stops.lift, liftEnd: b.stops.liftEnd, back: b.stops.back }, stretch: { ...b.stretch, forward: f.stretch.forward } };
  }
  const stops = { liftEnd: c.stops.liftEnd, backStart: c.stops.liftEnd, back: c.stops.back, fwdStart: c.stops.fwdStart, fwd: c.stops.fwd, fwdEnd: c.stops.fwd };
  let at = c.at;
  if (spec.through) {
    // No crisp stop: follow the stroke to its peak rotation speed, then slow
    // at a steady rate and come to rest `through` degrees past the stop. The
    // hand's travel is unchanged. Afterwards the rod is lowered as usual.
    const rate = (t) => -(c.at(t + 1e-4).a - c.at(t - 1e-4).a) / 2e-4;
    let tPk = stops.fwdStart;
    let wPk = 0;
    for (let t = stops.fwdStart; t <= stops.fwd; t += 1 / 2000) {
      const w = rate(t);
      if (w > wPk) { wPk = w; tPk = t; }
    }
    const aPk = c.at(tPk).a;
    const restA = c.at(stops.fwd).a - rad(spec.through);
    const tDec = (2 * (aPk - restA)) / wPk;
    stops.fwdEnd = tPk + tDec;
    at = (t) => {
      const p = c.at(t);
      if (t <= tPk) return p;
      const tau = Math.min(t - tPk, tDec);
      const a = aPk - wPk * tau + (wPk * tau * tau) / (2 * tDec);
      // Once the rod is being lowered below where it came to rest, follow that.
      return { ...p, a: t > stops.fwdEnd ? Math.min(a, p.a) : a };
    };
  }
  return withKeys({ at, end: Math.max(c.end, stops.fwdEnd), stops, start: lay ?? c.start, kind: standardVersion(spec.stroke ?? lineOut), caster: c, opts: o });
}

// overheadCast's key layout (keys[2] the back stop, keys[4] the forward stop),
// which the strobe drawer and the caster's own runner read.
function withKeys(c) {
  const s = c.stops;
  c.keys = [s.backStart, s.backStart, s.back, s.fwdStart, s.fwdEnd, c.end].map((t) => ({ t, ...c.at(t) }));
  return c;
}

// Put a freshly made rig in a script's start pose, with the line laid out
// from it. Call before settling.
export function prepare(rig, spec = {}) {
  const s = castScript(0, rig.o.hand, { lineOut: rig.o.lineOut, ...spec }).start;
  rig.hand = { ...s };
  layOut(rig);
  return s;
}

// ---- the faults --------------------------------------------------------------
// Each fault: what changes in the caster's terms, a severity sweep whose first
// level is the standard cast (or the well-timed line hand), and the level the
// stroke family and the illustration use (`show`).
//
// Timing rule. When a fault changes how far the tip travels in a stroke, the
// stroke is retimed for the same force (time as the square root of the tip
// path, caster.js's own rule), unless the fault says the caster punches it.
// The caster model's guessed human limits are off for every fault.

// A haul is a strip of 0.66 m at 3 m/s (0.22 s), the essay's haul. Times are
// seconds from the forward stop. The standard cast's rod passes straight
// RSP s after the stop, so the well-timed haul ends there.
// The line hand. Times are seconds from the forward stop.
//   haul: the hand pulls line in, building from rest to `v` m/s over `len`
//         seconds and stopping there (0.33 m of line at 3 m/s over 0.22 s).
//   shoot: the hand lets go for `len` seconds.
// The well-timed haul builds to its peak at the stop and the line is let go
// 0.1 s later (scripts/haul-study.mjs: of the hauls it tries, the one that
// adds most distance).
const haul = (from, v = 3, len = 0.22) => ({ from, to: from + len, mode: 'haul', v });
const shoot = (from, len = 0.3) => ({ from, to: from + len, mode: 'shoot' });
const SHOOT_REF = 0.1;
const HAUL_REF = -0.22;
// One sentence every haul entry carries (scripts/haul-study.mjs --friction-sweep).
const HAUL_CAVEAT = 'Low confidence: guide friction and the force to break a resting line loose are guesses, and with as little as 0.02 N of constant drag at the guides the well-timed haul adds no distance at all.';
const S = STROKE;
const deg0 = (v) => Math.round(v);
// The level cast's pause for a length of line: its presets to 10.5 m, and the
// same slope beyond them.
const pauseFor = (L) => (L <= 10.5 ? castOptions(STANDARD, L).pause : castOptions(STANDARD, 10.5).pause + ((castOptions(STANDARD, 10.5).pause - castOptions(STANDARD, 9).pause) / 1.5) * (L - 10.5));
const RULE_PAUSE = 0.25 + 0.05 * 9; // cast-0-scripted's pause at 9 m

export const FAULTS = [
  {
    id: 'early-power',
    title: 'Power applied too early',
    expect: 'tailing loop',
    motion: 'Same stops, hand path and stroke time as the standard cast, but the rod\'s rotation peaks early in the stroke instead of 76% of the way through it.',
    param: 'rotationPeak (share of the stroke at peak rotation speed; standard 0.76)',
    unit: '',
    levels: [S.rotationPeak, 0.65, 0.55, 0.45, 0.36],
    show: 0.45,
    spec: (v) => (v === S.rotationPeak ? {} : { opts: { rotationPeak: v, rotationDelay: 0 }, forwardOnly: true }),
  },
  {
    id: 'creep',
    title: 'Creep',
    expect: 'tailing loop',
    motion: 'During the pause the rod creeps forward from the back stop, the hand with it (0.3 cm per degree), and the shortened forward stroke is made with the same force.',
    param: 'drift (degrees; the standard cast has none, negative is creep forward)',
    unit: '°',
    levels: [0, -8, -16, -24, -32],
    show: -16,
    spec: (v) => (v === 0 ? {} : { opts: { drift: v, driftTravel: S.driftTravel + 0.003 * v }, force: 'same' }),
  },
  {
    id: 'creep-punch',
    title: 'Creep, then a punched stroke',
    expect: 'tailing loop',
    motion: 'The same creep, but the caster makes up for the shortened casting arc by punching it: the short stroke reaches the standard stroke\'s speed in proportionally less time.',
    param: 'drift (degrees; the standard cast has none, negative is creep forward)',
    unit: '°',
    levels: [0, -8, -16, -24],
    show: -16,
    spec: (v) => (v === 0 ? {} : { opts: { drift: v, driftTravel: S.driftTravel + 0.003 * v }, force: 'punch' }),
  },
  {
    id: 'overpower',
    title: 'Overpowered forward stroke',
    expect: 'large counterflex, waves in the rod leg',
    motion: 'Same stops, hand path and timing shape, with the forward stroke alone given more power, so it takes the standard 0.38 s divided by the square root of the power.',
    param: 'forward power (multiple of the standard stroke\'s)',
    unit: '×',
    levels: [1, 1.25, 1.5, 2, 3],
    show: 2,
    spec: (v) => (v === 1 ? {} : { fwdPower: v, opts: { limits: false } }),
  },
  {
    id: 'underpower',
    title: 'Underpowered forward stroke',
    expect: 'line fails to turn over',
    motion: 'Same stops, hand path and timing shape, with the forward stroke alone given less power, so it takes longer.',
    param: 'forward power (multiple of the standard stroke\'s)',
    unit: '×',
    levels: [1, 0.8, 0.6, 0.45, 0.3],
    show: 0.45,
    spec: (v) => (v === 1 ? {} : { fwdPower: v }),
  },
  {
    id: 'wide-arc',
    title: 'Casting arc too wide',
    expect: 'big open loop',
    motion: 'The forward stop is lower than the standard 55 degrees, so the rod rotates through a wider casting arc, with the same force over the longer stroke.',
    param: 'forward stop (degrees; 55 is standard, 30 is 10 o\'clock)',
    unit: '°',
    levels: [55, 45, 35, 25, 15],
    show: 25,
    spec: (v) => (v === 55 ? {} : { opts: { fwd: v }, force: 'same' }),
  },
  {
    id: 'narrow-arc',
    title: 'Casting arc too narrow',
    expect: 'tailing loop',
    motion: 'The forward stop is higher than the standard 55 degrees and the caster punches the narrow casting arc, reaching the standard stroke\'s speed in proportionally less time.',
    param: 'forward stop (degrees; 55 is standard, 79 leaves a 33 degree arc)',
    unit: '°',
    levels: [55, 61, 67, 73, 79],
    show: 73,
    spec: (v) => (v === 55 ? {} : { opts: { fwd: v }, force: 'punch' }),
  },
  {
    id: 'no-stop',
    title: 'No crisp stop',
    expect: 'wide loop, poor turnover',
    motion: 'The forward stroke follows the standard one to its peak rotation speed, then the rod keeps rotating past the stop, slowing at a steady rate.',
    param: 'degrees of rotation past the standard stop',
    unit: '°',
    levels: [0, 10, 20, 30, 40],
    show: 30,
    spec: (v) => (v === 0 ? {} : { through: v }),
  },
  {
    id: 'flat-hand-path',
    title: 'Flat hand path',
    expect: 'the tip dips as the rod bends: tailing loop',
    motion: 'The hand travels the same stroke length in a straight line instead of bowing 23 cm upward at mid-stroke.',
    param: 'handBow (m; 0.23 is standard, 0 is a straight hand path, negative bows downward)',
    unit: ' m',
    levels: [S.handBow, 0.12, 0, -0.12],
    show: 0,
    spec: (v) => (v === S.handBow ? {} : { opts: { handBow: v } }),
  },
  {
    id: 'pause-short',
    title: 'Forward stroke started too soon',
    expect: 'forward cast starts into a back cast that has not straightened: tailing loop, or a crack',
    motion: 'The pause at the back stop is cut from the standard 0.92 s, so the forward stroke starts while the back cast is still unrolling.',
    param: 'pause change (s)',
    unit: ' s',
    levels: [0, -0.15, -0.3, -0.45, -0.6],
    show: -0.45,
    spec: (v) => ({ pauseAdd: v }),
  },
  {
    id: 'pause-quarter-short',
    title: 'Pause a quarter second short',
    expect: 'forward cast starts into a back cast that has not straightened',
    motion: 'The pause at the back stop is 0.70 s in place of the standard 0.92 s, with the stroke otherwise standard.',
    param: 'pause change (s)',
    unit: ' s',
    levels: [0, Number((RULE_PAUSE - S.pause).toFixed(3))],
    show: Number((RULE_PAUSE - S.pause).toFixed(3)),
    spec: (v) => ({ pauseAdd: v }),
  },
  {
    id: 'pause-long',
    title: 'Forward stroke started too late',
    expect: 'the straightened back cast drops behind the caster',
    motion: 'The pause at the back stop is stretched from the standard 0.92 s, so the forward stroke starts well after the back cast has straightened.',
    param: 'pause change (s)',
    unit: ' s',
    levels: [0, 0.15, 0.3, 0.5, 0.7, 1.0],
    show: 0.5,
    spec: (v) => ({ pauseAdd: v }),
  },
  {
    id: 'back-cast-low',
    title: 'Back cast aimed low',
    expect: 'line low behind the caster, forward cast thrown up or into the water behind',
    motion: 'On the back cast the hand travels downward in a straight line as it goes back instead of rising slightly, so the back cast is aimed below level; the stops, the pause and the forward stroke are standard.',
    param: 'back hand path (degrees below level going back; the standard path is 5 degrees above)',
    unit: '°',
    levels: [0, 10, 20, 30, 40],
    show: 30,
    spec: (v) => (v === 0 ? {} : { opts: { backPath: 180 + v, backBow: 0 } }),
  },
  {
    id: 'back-too-far',
    title: 'Back cast stop too far back',
    expect: 'line driven low behind',
    motion: 'The wrist breaks: the rod rotates well past the standard 112 degree back stop with no extra stroke length, and both strokes are made with the same force over their wider arcs.',
    param: 'back stop (degrees; 112 is standard, 150 is 2 o\'clock)',
    unit: '°',
    levels: [deg0(S.back), 125, 140, 155, 170],
    show: 155,
    spec: (v) => (v === deg0(S.back) ? {} : { opts: { back: v }, force: 'same', forceBack: 'same' }),
  },
  {
    id: 'back-cast-falls',
    title: 'Back cast allowed to fall',
    expect: 'the back cast sags until the fly leg hangs to the water',
    motion: 'The back cast is launched 17 degrees above level on a slow back stroke and then left to hang through a 1.17 s pause, and the forward stroke that follows has under half the standard power.',
    castVersion: 'cast-1-clean-loop',
    param: 'cast version (0 is the standard cast, 1 is cast-1-clean-loop)',
    unit: '',
    levels: [0, 1],
    show: 1,
    spec: (v) => (v === 1 ? { cast: 'cast-1-clean-loop' } : {}),
  },
  {
    id: 'back-cast-high',
    title: 'Back cast thrown high, forward cast thrown down',
    expect: 'a steeple back cast and a forward cast aimed at the water',
    motion: 'The hand rises steeply through the back stroke, sending the back cast up at 24 degrees, and the forward stroke runs down to a stop at 48 degrees after a 0.58 s pause.',
    castVersion: 'cast-2-high-back',
    param: 'cast version (0 is the standard cast, 1 is cast-2-high-back)',
    unit: '',
    levels: [0, 1],
    show: 1,
    spec: (v) => (v === 1 ? { cast: 'cast-2-high-back' } : {}),
  },
  {
    id: 'short-pause-short-stroke',
    title: 'Short pause, short straight stroke',
    expect: 'a cast with several faults at once',
    motion: 'A 0.70 s pause, then a 0.32 s forward stroke with a straight 26 cm stroke length, the rod rotating and the hand travelling on one timing curve, after a pickup that starts with the rod tip 2 m up.',
    castVersion: 'cast-0-scripted',
    param: 'cast version (0 is the standard cast, 1 is cast-0-scripted)',
    unit: '',
    levels: [0, 1],
    show: 1,
    spec: (v) => (v === 1 ? { cast: 'cast-0-scripted' } : {}),
  },
  {
    id: 'pickup-high',
    title: 'Pickup with the tip high and slack',
    expect: 'weak back cast',
    motion: 'Before the cast the rod is raised slowly from the water (1.0 s, then 0.6 s still), leaving slack hanging under the tip, and the back cast starts from there instead of from a tip at the water.',
    param: 'rod angle at the start of the back cast (degrees above level; the standard pickup starts at the water and lifts to 36)',
    unit: '°',
    levels: [deg0(S.lift), 45, 60, 75],
    show: 60,
    spec: (v) => (v === deg0(S.lift) ? {} : { raise: { a: v, time: 1.0, wait: 0.6 } }),
  },
  {
    id: 'fixed-arc-more-line',
    title: 'Fixed casting arc, more line carried',
    expect: 'fat loop with little line, tight at a comfortable length, tailing with more',
    motion: 'The 9 m stroke exactly (57 degree casting arc, 57 cm stroke length, 0.38 s), cast with more or less line out; only the pause follows the line.',
    param: 'line out past the tip (m; 9 is standard)',
    unit: ' m',
    levels: [9, 6, 7.5, 10.5, 12, 13.5],
    show: 12,
    spec: (v) => (v === 9 ? {} : { lineOut: v, stroke: 9, opts: { pause: pauseFor(v) } }),
    lineOut: (v) => v,
  },
  {
    id: 'haul-timing',
    title: 'Haul too early',
    expect: 'no gain from the haul, and a haul that ends before the rod-straight position lifts the tip and tails',
    lowConfidence: true,
    motion: 'The line hand makes the same haul (building to 3 m/s over 0.22 s) but finishes it 0.23 s before the forward stop instead of at the stop, and lets the line go 0.1 s after the stop as the well-timed haul does.',
    param: 'haul start (s from the forward stop; -0.22 is well timed)',
    unit: ' s',
    levels: [HAUL_REF, -0.65, -0.55, -0.45, -0.35, -0.12],
    show: -0.45,
    spec: () => ({}),
    lineHand: (v) => [haul(v), shoot(SHOOT_REF)],
    refLineHand: [haul(HAUL_REF), shoot(SHOOT_REF)],
    caveat: HAUL_CAVEAT,
  },
  {
    id: 'haul-late-hard',
    title: 'Haul too hard, too late',
    expect: 'pulls the loop open after the stop and adds nothing',
    lowConfidence: true,
    motion: 'The line hand hauls twice as hard (building to 6 m/s over 0.11 s) and starts as the rod stops, so the whole haul comes after the stop; the line is let go when the haul ends.',
    param: 'haul start (s from the forward stop; the well-timed haul starts at -0.22 and builds to 3 m/s)',
    unit: ' s',
    levels: [HAUL_REF, 0, 0.05, 0.1],
    show: 0,
    spec: () => ({}),
    lineHand: (v) => (v === HAUL_REF ? [haul(HAUL_REF), shoot(SHOOT_REF)] : [haul(v, 6, 0.11), shoot(Math.max(SHOOT_REF, v + 0.11))]),
    refLineHand: [haul(HAUL_REF), shoot(SHOOT_REF)],
    caveat: HAUL_CAVEAT,
  },
  {
    id: 'shoot-early',
    title: 'Shoot released too early',
    expect: 'cast collapses',
    lowConfidence: true,
    motion: 'The line hand lets go for 0.3 s starting 0.1 s before the forward stop instead of 0.1 s after it.',
    param: 'release (s from the forward stop; 0.1 is well timed)',
    unit: ' s',
    levels: [SHOOT_REF, 0.05, 0, -0.05, -0.1, -0.15],
    show: -0.1,
    spec: () => ({}),
    lineHand: (v) => [shoot(v)],
    refLineHand: [shoot(SHOOT_REF)],
  },
  {
    id: 'shoot-late',
    title: 'Shoot released too late',
    expect: 'little or no line shoots',
    lowConfidence: true,
    motion: 'The line hand lets go for 0.3 s starting 0.4 s after the forward stop instead of 0.1 s after it.',
    param: 'release (s from the forward stop; 0.1 is well timed)',
    unit: ' s',
    levels: [SHOOT_REF, 0.2, 0.3, 0.4, 0.55],
    show: 0.4,
    spec: () => ({}),
    lineHand: (v) => [shoot(v)],
    refLineHand: [shoot(SHOOT_REF)],
  },
];

// The stroke family: five powers by three pauses, as scripts/figures.mjs.
export const FAMILY = [];
for (const power of [0.85, 0.92, 1, 1.08, 1.15]) for (const pauseAdd of [-0.08, 0, 0.08]) FAMILY.push({ power, pauseAdd });

// Merge a family member into a fault's spec (the member's pause offset adds
// to the fault's own).
export function withStroke(spec, st) {
  return { ...spec, power: (spec.power ?? 1) * st.power, pauseAdd: (spec.pauseAdd ?? 0) + st.pauseAdd };
}

// ---- what the sim did with each fault -----------------------------------------
// Written from the numbers scripts/faults.mjs produces (numbers in faults/faults.json;
// tests/faults.test.js guards the ones marked reproduced). `pattern` is what
// the line does in the sim at the fault's `show` level; `verdict` compares it
// with what instructors describe.
const FOUND = {
  'early-power': {
    verdict: 'not-reproduced',
    pattern: 'The model fails to reproduce the tailing loop: the tip path in the power stroke domes instead of dipping (its dip goes from 7 to 5 cm and its dome from 5 to 21), the fly leg never crosses the rod leg, and what the model gives instead is a loop more than twice as tall with more counterflex and a line that lands 1.9 m short.',
    key: { metric: 'tip.dipCm', label: 'tip-path dip in the power stroke', unit: 'cm' },
  },
  'creep': {
    verdict: 'reproduced',
    pattern: 'The tip path in the power stroke dips more than twice as deep, and on 11 of 15 strokes the fly leg dips below the rod leg and climbs again, the tailing-loop shape; the line lands little more than half straight.',
    key: { metric: 'tip.dipCm', label: 'tip-path dip in the power stroke', unit: 'cm' },
  },
  'creep-punch': {
    verdict: 'reproduced',
    pattern: 'The tip path in the power stroke dips nearly four times as deep, the loop closes, and on 14 of 15 strokes the fly leg dips below the rod leg and climbs again, the tailing-loop shape.',
    key: { metric: 'tip.dipCm', label: 'tip-path dip in the power stroke', unit: 'cm' },
  },
  'overpower': {
    verdict: 'reproduced-differently',
    pattern: 'The model fails to reproduce the larger counterflex and the waves in the rod leg (both shrink slightly and line tension rises); instead the rod bends deeper, the tip path dips more than three times as deep, the loop closes by more than a quarter, and the fly leg crosses below the rod leg on 9 of 15 strokes, on 8 of them in the tailing-loop shape.',
    key: { metric: 'rod.counterflexCm', label: 'counterflex', unit: 'cm' },
  },
  'underpower': {
    verdict: 'reproduced',
    pattern: 'The loop runs out of speed: the line lands under two-thirds straight and the fly short on all fifteen strokes, by 3.5 m on average (0.2 to 5.2 m), and the fly leg sags to 0.5 m above the water behind the caster on its way through.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'wide-arc': {
    verdict: 'reproduced',
    pattern: 'The tip travels over a dome, the loop is more than two and a half times as tall with waves in the rod leg two and a half times as large, and the fly lands short on all fifteen strokes, by 1.4 m on average.',
    key: { metric: 'line.loopHeightCm', label: 'loop height', unit: 'cm' },
  },
  'narrow-arc': {
    verdict: 'reproduced',
    pattern: 'The tip path in the power stroke dips more than three times as deep and the fly leg crosses below the rod leg on 12 of 15 strokes, on 6 as a dip that climbs again (the tailing-loop shape) and on 6 with its far end hanging below.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  'no-stop': {
    verdict: 'reproduced',
    pattern: 'The tip path domes and the loop is taller on all fifteen strokes, by half on average; the model fails to reproduce the poor turnover, the line landing nearly as straight as the standard cast\'s (0.92 against 0.94) and within 30 cm as far.',
    key: { metric: 'line.loopHeightCm', label: 'loop height', unit: 'cm' },
  },
  'flat-hand-path': {
    verdict: 'reproduced-differently',
    pattern: 'The tip path dips 3 cm deeper in the power stroke on all fifteen strokes (and 25 cm against 10 over the whole stroke), but the model does not turn that into a tailing loop: on 7 of 15 strokes the far end of the fly leg hangs below the rod leg, on one it dips and climbs again, and the fly lands 0.5 m short.',
    key: { metric: 'tip.dipCm', label: 'tip-path dip in the power stroke', unit: 'cm' },
  },
  'pause-short': {
    verdict: 'reproduced',
    pattern: 'The forward stroke starts 0.37 s before the back cast straightens and the power comes on with it 0.6 unrolled: the fly is cracked round at 49 m/s against 30, faster on all fifteen strokes, and the fly leg crosses below the rod leg on 8 of them (4 in the tailing-loop shape) with almost no dip in the tip path. With the pause cut by 0.15 or 0.3 s the plain stroke\'s fly leg dips 9 and 15 cm below the rod leg in the tailing-loop shape.',
    key: { metric: 'line.peakFly', label: 'fly peak speed', unit: 'm/s' },
  },
  'pause-quarter-short': {
    verdict: 'reproduced',
    pattern: 'The forward stroke leads the back cast\'s straightening by 0.29 s instead of 0.10, and the fly leg crosses below the rod leg on all fifteen strokes (8 in the tailing-loop shape, 7 with the far end hanging below) although the tip path dips less than the standard cast\'s; the line still lands straight.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  'pause-long': {
    verdict: 'reproduced',
    pattern: 'The forward stroke starts 0.40 s after the back cast has straightened: by then the line behind has sunk 2.2 m from its apex to 0.8 m above the water, it is on the water or within 2 cm of it as the fly leg comes through on all fifteen strokes, and the forward cast leaves aimed 11 degrees up.',
    key: { metric: 'back.clear', label: 'lowest line behind the caster before the forward stop', unit: 'm up' },
  },
  'back-cast-low': {
    verdict: 'not-reproduced',
    pattern: 'The model fails to reproduce a back cast driven low: the fly leg still leaves 12 degrees above level against 15, the line behind is only 0.5 m lower and never touches the water, and the forward cast lands as far; in the model the rod\'s rotation sets the back cast\'s direction far more than the hand path does.',
    key: { metric: 'back.launchDeg', label: 'back cast launched above level', unit: '°' },
  },
  'back-too-far': {
    verdict: 'reproduced',
    pattern: 'The back cast is launched 9 degrees above level instead of 15 and is on the water behind the caster on all fifteen strokes before the forward stop; the forward cast leaves aimed 21 degrees up with a loop more than three and a half times as tall and lands 4.5 m short.',
    key: { metric: 'back.clear', label: 'lowest line behind the caster before the forward stop', unit: 'm up' },
  },
  'back-cast-falls': {
    verdict: 'reproduced',
    pattern: 'The forward stroke starts 0.13 s after the back cast has straightened: the line behind sinks 2.3 m from its apex to 1.3 m above the water, and as the fly leg comes through it hangs to within 32 cm of the water on every stroke and touches it on 5 of the fifteen; the forward loop itself has no tail.',
    key: { metric: 'back.clearAfterStop', label: 'lowest line behind the caster after the forward stop', unit: 'm up' },
  },
  'back-cast-high': {
    verdict: 'reproduced',
    pattern: 'The back cast leaves 24 degrees above level instead of 15 and the forward cast 6 degrees below level, so the pair is further off a straight line through the caster (18 degrees against 15); nothing comes near the water behind, and the loop is tighter.',
    key: { metric: 'back.launchDeg', label: 'back cast launched above level', unit: '°' },
  },
  'short-pause-short-stroke': {
    verdict: 'reproduced',
    pattern: 'The power comes on with the back cast 0.8 unrolled and the fly leg drops about 93 cm below the rod leg on all fifteen strokes, on 14 of them dipping and climbing again in the tailing-loop shape, although the tip path in the power stroke dips no deeper than the standard cast\'s; the fly lands 1.1 m shorter.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  'pickup-high': {
    verdict: 'reproduced',
    pattern: 'The back cast reaches 6.8 m behind instead of 12 and is 0.4 unrolled when the forward power comes on; the forward cast cracks the fly round at 49 m/s against 30 and lands 2.9 m short.',
    key: { metric: 'back.reach', label: 'back cast reach', unit: 'm (negative is behind)' },
  },
  'fixed-arc-more-line': {
    verdict: 'not-reproduced',
    pattern: 'With less line the loop is about as tall (106 cm with 6 m out, 102 with 9) and with more it tightens (59 with 12), but the model fails to reproduce the tailing loop said to follow: at 12 m the fly leg never crosses the rod leg on any of fifteen strokes and the tip path dips no deeper; instead the back cast is 0.8 unrolled when the power comes on and the line lands little more than half straight. With 13.5 m out the plain stroke\'s fly leg does dip 64 cm below the rod leg, in a cast that lands 0.23 straight.',
    key: { metric: 'line.loopHeightCm', label: 'loop height', unit: 'cm' },
  },
  'haul-timing': {
    verdict: 'reproduced-differently',
    pattern: 'The early haul costs little distance: the fly lands 0.2 m shorter on average (shorter on all fifteen strokes, by 0.04 to 0.7 m). What it gives up is speed and loop shape: the fly\'s peak speed falls from 31 to 29 m/s on average, the tip path lifts into a dome and the loop is a third taller. The model fails to reproduce the tailing loop said to go with it: the fly leg crosses below the rod leg on 6 of 15 strokes, 2 of them in the tailing-loop shape, against 3 for the well-timed haul. The well-timed haul itself lands the fly 15.0 m out (14.8 to 15.1 over fifteen strokes) against 14.7 m (13.1 to 15.4) for the same release with no haul. With the other line-hand option (one lump of line behind the tip) the early haul also costs 0.2 m.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'haul-late-hard': {
    verdict: 'reproduced-differently',
    pattern: 'The late haul adds less than the well-timed one: 0.3 m less line shoots and the fly lands short of it on all fifteen strokes, by 0.8 m on average (0.1 to 3.3 m); the model fails to reproduce a loop pulled open by it, the loop standing only 6 cm taller.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'shoot-early': {
    verdict: 'reproduced',
    pattern: 'Letting go 0.1 s before the stop lets 3.4 m of line run through the guides while the rod is still driving it, counterflex nearly doubles, and the cast collapses on all fifteen strokes, the fly landing 2 to 6.4 m out; the other line-hand option (one lump of line behind the tip) collapses the same way.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'shoot-late': {
    verdict: 'reproduced',
    pattern: 'Letting go 0.4 s after the stop shoots 0.2 m of line against 1.3 m, on all fifteen strokes; the fly lands 0.65 m shorter on average and farther on 2 of the fifteen, the well-timed release\'s line lying less straight (0.91 against 0.94).',
    key: { metric: 'line.shot', label: 'line shot', unit: 'm' },
  },
};

// The line hand as a function of absolute time, from windows given in
// seconds from the forward stop. Null when the hand only holds.
export function lineHandFrom(windows, stop) {
  if (!windows || !windows.length) return null;
  return (t) => {
    const dt = t - stop;
    for (const w of windows) if (dt > w.from && dt < w.to) return w.mode;
    return 'hold';
  };
}

// Give a rig its line hand for one cast: returns lineHandAt(t) (or null) and,
// for a haul, sets rig.haulAt, the speed the hand pulls line in at (rodline.js
// reads it while the line hand is 'haul').
export function applyLineHand(rig, windows, stop) {
  const hauls = (windows ?? []).filter((w) => w.mode === 'haul');
  if (hauls.length) {
    rig.haulAt = (t) => {
      const dt = t - stop;
      for (const w of hauls) if (dt > w.from && dt < w.to) return (w.v * (dt - w.from)) / (w.to - w.from);
      return 0;
    };
  }
  return lineHandFrom(windows, stop);
}

const samePose = (a, b) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.a - b.a) < 1e-9;

// The scripted motion for a rig made with the fault's rigOptions. The standard
// cast picks the line up with the tip at the water, so the rig has to be laid
// out from the script's start pose and settled there: call prepare(rig, spec)
// (or fault.prepare(rig)) before settling and build() uses the rig as it is.
// A rig that was settled in its default pose instead is laid out again here
// and settled for SETTLE_FRAMES frames. A haul sets rig.haulAt, the speed the
// line hand pulls at.
export const SETTLE_FRAMES = 90;
function buildFor(rig, spec, windows) {
  const full = { lineOut: Math.round((rig.lc[rig.tip + 1] + rig.segLen[rig.tip]) * 1e6) / 1e6, ...spec };
  const start = castScript(0, rig.o.hand, full).start;
  if (!samePose(rig.hand, start)) {
    rig.hand = { ...start };
    layOut(rig);
    rig.tipForce = { x: 0, y: 0 };
    rig.tipTension = 0;
    rig.feedV = 0;
    for (let f = 0; f < SETTLE_FRAMES; f++) step(rig, 1 / 60, () => start);
  }
  const t0 = rig.time + 0.05;
  const c = castScript(t0, rig.o.hand, full);
  const stop = c.stops.fwd;
  return {
    at: (t) => (t < t0 ? start : c.at(t)), lineHandAt: applyLineHand(rig, windows, stop), stop, end: c.end,
    marks: { t0, backStart: c.stops.backStart, backStop: c.stops.back, fwdStart: c.stops.fwdStart, fwdStop: c.stops.fwdEnd, fwdStopNominal: stop, end: c.end },
    stops: c.stops, start, script: c,
  };
}

// ---- verdicts from the numbers -------------------------------------------------
// A verdict is not a matter of opinion written beside the numbers: each fault
// names the pattern casters describe (`signature`) and, where it applies, a
// part of that pattern or the consequence the model shows instead (`partial`),
// as tests on its entry in faults/faults.json (the fifteen-stroke family
// against the reference). judge() turns those into the verdict; the verdict
// written in FOUND must equal it (scripts/faults.mjs refuses to write the
// gallery otherwise, and tests/faults.test.js checks the committed numbers).
//   m(d, 'line.tailCm') is that measure's family summary: { ref, fault, diff,
//   diffMin, diffMax, up, down, n }; cross(d) counts the strokes whose fly leg
//   crosses below the rod leg, and those that do it in the tailing-loop shape.
const m = (d, k) => d.family[k] ?? {};
const cross = (d) => ({ any: d.crossing.fault.dip + d.crossing.fault.end, dip: d.crossing.fault.dip });
const MOST = 10; // of fifteen strokes
const RULES = {
  // Tailing loop: the tip path dips in the power stroke and the fly leg crosses the rod leg.
  'early-power': { signature: (d) => cross(d).any >= MOST, partial: (d) => m(d, 'tip.dipCm').diff >= 3 },
  creep: { signature: (d) => m(d, 'tip.dipCm').diff >= 5 && cross(d).any >= MOST },
  'creep-punch': { signature: (d) => m(d, 'tip.dipCm').diff >= 5 && cross(d).any >= MOST },
  'narrow-arc': { signature: (d) => m(d, 'tip.dipCm').diff >= 5 && cross(d).any >= MOST },
  'flat-hand-path': { signature: (d) => m(d, 'tip.dipCm').diff >= 2 && cross(d).dip >= MOST, partial: (d) => m(d, 'tip.dipCm').up >= MOST && m(d, 'tip.dipCm').diff >= 2 },
  'fixed-arc-more-line': { signature: (d) => cross(d).any >= MOST },
  // Overpowering: more counterflex and waves in the rod leg; failing that, the tailing it is also said to cause.
  overpower: { signature: (d) => m(d, 'rod.counterflexCm').diff >= 10 && m(d, 'line.rodLegWaveCm').diff >= 10, partial: (d) => m(d, 'tip.dipCm').diff >= 5 && cross(d).any >= 5 },
  underpower: { signature: (d) => m(d, 'line.flyX').diff <= -2 && m(d, 'line.straight').fault <= 0.75 },
  'wide-arc': { signature: (d) => m(d, 'line.loopHeightCm').diff >= 50 && m(d, 'tip.domeCm').diff >= 8 },
  'no-stop': { signature: (d) => m(d, 'line.loopHeightCm').diff >= 30 },
  // Timing against the back cast.
  'pause-short': { signature: (d) => m(d, 'back.unrollAtPower').fault <= 0.8 && (cross(d).any >= MOST || m(d, 'line.peakFly').diff >= 10) },
  'pause-quarter-short': { signature: (d) => cross(d).any >= MOST },
  'pause-long': { signature: (d) => m(d, 'back.clear').diff <= -1 && m(d, 'back.sink').diff >= 0.5 },
  'short-pause-short-stroke': { signature: (d) => cross(d).any >= MOST },
  // The back cast's height and direction.
  'back-cast-low': { signature: (d) => m(d, 'back.clear').fault <= 1, partial: (d) => m(d, 'back.launchDeg').diff <= -5 },
  'back-too-far': { signature: (d) => m(d, 'back.clear').fault <= 0.2 },
  'back-cast-falls': { signature: (d) => m(d, 'back.clearAfterStop').fault <= 0.5 && m(d, 'back.sink').diff >= 0.5 },
  'back-cast-high': { signature: (d) => m(d, 'back.launchDeg').diff >= 5 && m(d, 'back.fwdLaunchDeg').diff <= -3 },
  'pickup-high': { signature: (d) => m(d, 'back.reach').diff >= 3 && m(d, 'back.unrollAtPower').fault <= 0.7 },
  // The line hand. An early haul gives up the haul's distance; a late hard
  // one opens the loop and gives it up too; a release at the wrong moment
  // collapses the cast or shoots nothing.
  'haul-timing': { signature: (d) => m(d, 'line.flyX').diff <= -0.3 && m(d, 'line.flyX').down >= MOST, partial: (d) => m(d, 'line.peakFly').diff <= -1 || m(d, 'tip.domeCm').diff >= 5 },
  'haul-late-hard': { signature: (d) => m(d, 'line.loopHeightCm').diff >= 20 && m(d, 'line.flyX').diff <= -0.3, partial: (d) => m(d, 'line.flyX').diff <= -0.3 && m(d, 'line.flyX').down >= MOST },
  'shoot-early': { signature: (d) => m(d, 'line.flyX').diff <= -3 && m(d, 'line.shot').diff >= 1 },
  'shoot-late': { signature: (d) => m(d, 'line.shot').fault <= 0.4 * m(d, 'line.shot').ref },
};
export function judge(id, d) {
  const r = RULES[id];
  if (!r) throw new Error(`no verdict rule for ${id}`);
  return r.signature(d) ? 'reproduced' : r.partial && r.partial(d) ? 'reproduced-differently' : 'not-reproduced';
}

for (const f of FAULTS) {
  const found = FOUND[f.id] ?? {};
  f.pattern = found.pattern ?? '';
  f.verdict = found.verdict ?? 'not-reproduced';
  f.key = found.key ?? null;
  f.confidence = f.lowConfidence ? 'low' : 'normal';
  // A haul entry's caveat is part of what the page says the line does.
  if (f.caveat && f.pattern) f.pattern = `${f.pattern} ${f.caveat}`;
  // Options for makeRig at the level shown (only the line-length fault has any).
  f.rigOptions = { lineOut: f.lineOut ? f.lineOut(f.show) : 9 };
  f.windows = (v = f.show) => (f.lineHand ? f.lineHand(v) : []);
  f.prepare = (rig, level = f.show) => prepare(rig, f.spec(level));
  f.build = (rig, level = f.show) => buildFor(rig, f.spec(level), f.windows(level));
}

// The reference: the sim's standard cast, whichever version standardCast plays.
export const CLEAN = {
  id: 'standard',
  title: 'The standard cast',
  motion: `The sim's standard overhead cast with 9 m of line (${STANDARD}): a pickup from the water that runs into the back stroke in one motion, a back stop at 112 degrees, a 0.92 s pause with no drift of the rod, then a 0.38 s forward stroke through a 57 degree casting arc with 57 cm of stroke length bowed 23 cm upward.`,
  pattern: 'The loop is about 100 cm tall and the line lands 0.94 straight; the tip path dips 4 to 10 cm in the power stroke, on 2 of 15 strokes the far end of the fly leg hangs up to 4 cm below the rod leg, and the fly leg passes as little as 1.0 m above the water behind the caster on its way through.',
  verdict: 'reproduced',
  confidence: 'normal',
  rigOptions: { lineOut: 9 },
  windows: () => [],
  prepare: (rig) => prepare(rig, {}),
  build: (rig) => buildFor(rig, {}, []),
};
export const REFERENCE_CAST = CLEAN;
