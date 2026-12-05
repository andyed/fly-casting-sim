// Casting faults, each written as a departure from the sim's standard cast.
//
// The standard cast is whatever src/standard.js plays (the registry in
// src/casts.js names it: cast-3-level, the level cast). At 9 m of line that is
// a back stop at 111 degrees, a 0.93 s pause with no drift of the rod, and a
// 0.38 s forward stroke through a 56 degree casting arc to a stop at 55, with
// 57 cm of hand travel bowed 23 cm upward and the rotation peaking 76% of the
// way through. A fault here changes that stroke in the caster's own
// parameters (src/caster.js: stroke length, stops, peak position, rotation
// delay, pause, drift, hand path, power) or changes what the line hand does.
// Nothing about the rod, line, drag or solver is touched.
//
// Three earlier casts are kept as named entries, cast as they were, because
// against the standard cast each shows a fault: the scripted cast
// (cast-0-scripted), the first searched cast whose back cast falls
// (cast-1-clean-loop) and the high back cast (cast-2-high-back).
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
export const RSP = 0.04;
const haul = (from, speed = 3, len = 0.22) => ({ from, to: from + len, mode: 'strip', speed });
const shoot = (from, len = 0.3) => ({ from, to: from + len, mode: 'shoot' });
const HAUL_REF = Number((RSP - 0.22).toFixed(2));
const S = STROKE;
const deg0 = (v) => Math.round(v);
// The level cast's pause for a length of line: its presets to 10.5 m, and the
// same slope beyond them.
const pauseFor = (L) => (L <= 10.5 ? castOptions(STANDARD, L).pause : castOptions(STANDARD, 10.5).pause + ((castOptions(STANDARD, 10.5).pause - castOptions(STANDARD, 9).pause) / 1.5) * (L - 10.5));
const OLD_PAUSE = 0.25 + 0.05 * 9; // the scripted cast's rule at 9 m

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
    param: 'forward stop (degrees; 55 is standard, 79 leaves a 32 degree arc)',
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
    motion: 'The pause at the back stop is cut from the standard 0.93 s, so the forward stroke starts while the back cast is still unrolling.',
    param: 'pause change (s)',
    unit: ' s',
    levels: [0, -0.15, -0.3, -0.45, -0.6],
    show: -0.45,
    spec: (v) => ({ pauseAdd: v }),
  },
  {
    id: 'pause-old-rule',
    title: 'The scripted cast\'s pause rule',
    expect: 'forward cast starts into a back cast that has not straightened',
    motion: 'The pause is the scripted cast\'s (0.25 s plus 0.05 s per metre: 0.70 s with 9 m out) in place of the standard 0.93 s, with the stroke otherwise standard.',
    param: 'pause change (s)',
    unit: ' s',
    levels: [0, Number((OLD_PAUSE - S.pause).toFixed(3))],
    show: Number((OLD_PAUSE - S.pause).toFixed(3)),
    spec: (v) => ({ pauseAdd: v }),
  },
  {
    id: 'pause-long',
    title: 'Forward stroke started too late',
    expect: 'the straightened back cast drops behind the caster',
    motion: 'The pause at the back stop is stretched from the standard 0.93 s, so the forward stroke starts well after the back cast has straightened.',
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
    motion: 'On the back cast the hand travels downward as it goes back instead of level and without its upward bow, so the back cast is aimed below level; the stops, the pause and the forward stroke are standard.',
    param: 'back hand path (degrees below level going back; the standard path is 1 degree above)',
    unit: '°',
    levels: [0, 10, 20, 30, 40],
    show: 30,
    spec: (v) => (v === 0 ? {} : { opts: { backPath: 180 + v, backBow: 0 } }),
  },
  {
    id: 'back-too-far',
    title: 'Back cast stop too far back',
    expect: 'line driven low behind',
    motion: 'The wrist breaks: the rod rotates well past the standard 111 degree back stop with no extra stroke length, and both strokes are made with the same force over their wider arcs.',
    param: 'back stop (degrees; 111 is standard, 150 is 2 o\'clock)',
    unit: '°',
    levels: [deg0(S.back), 125, 140, 155, 170],
    show: 155,
    spec: (v) => (v === deg0(S.back) ? {} : { opts: { back: v }, force: 'same', forceBack: 'same' }),
  },
  {
    id: 'back-cast-falls',
    title: 'Back cast allowed to fall',
    expect: 'the back cast sags until the fly leg hangs to the water',
    motion: 'The first searched cast (cast-1-clean-loop), cast as it was: a back cast aimed 30 degrees up on a soft back stroke, then a 1.17 s pause, with a forward stroke at under half the standard power.',
    param: 'cast (0 is the standard cast, 1 is cast-1-clean-loop)',
    unit: '',
    levels: [0, 1],
    show: 1,
    spec: (v) => (v === 1 ? { cast: 'cast-1-clean-loop' } : {}),
  },
  {
    id: 'back-cast-high',
    title: 'Back cast thrown high, forward cast thrown down',
    expect: 'a steeple back cast and a forward cast aimed at the water',
    motion: 'The high back cast (cast-2-high-back), cast as it was: the hand rises steeply on the back stroke and the forward stop is at 48 degrees.',
    param: 'cast (0 is the standard cast, 1 is cast-2-high-back)',
    unit: '',
    levels: [0, 1],
    show: 1,
    spec: (v) => (v === 1 ? { cast: 'cast-2-high-back' } : {}),
  },
  {
    id: 'old-scripted-cast',
    title: 'The scripted cast',
    expect: 'a cast with several faults at once',
    motion: 'The sim\'s first cast (cast-0-scripted), cast as it was: a 0.70 s pause, a straight 26 cm stroke, rotation and hand travel on one timing curve, a 0.32 s forward stroke, and a pickup with the tip 2 m up.',
    param: 'cast (0 is the standard cast, 1 is cast-0-scripted)',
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
    param: 'rod angle at the start of the back cast (degrees above level; the standard pickup starts at the water and lifts to 30)',
    unit: '°',
    levels: [30, 45, 60, 75],
    show: 60,
    spec: (v) => (v === 30 ? {} : { raise: { a: v, time: 1.0, wait: 0.6 } }),
  },
  {
    id: 'fixed-arc-more-line',
    title: 'Fixed casting arc, more line carried',
    expect: 'fat loop with little line, tight at a comfortable length, tailing with more',
    motion: 'The 9 m stroke exactly (56 degree casting arc, 57 cm stroke length, 0.38 s), cast with more or less line out; only the pause follows the line.',
    param: 'line out past the tip (m; 9 is standard)',
    unit: ' m',
    levels: [9, 6, 7.5, 10.5, 12, 13.5],
    show: 12,
    spec: (v) => (v === 9 ? {} : { lineOut: v, stroke: 9, opts: { pause: pauseFor(v) } }),
    lineOut: (v) => v,
  },
  {
    id: 'haul-timing',
    title: 'Haul mistimed',
    expect: 'early: no gain, and a haul that ends before the rod-straight position lifts the tip and tails',
    lowConfidence: true,
    motion: 'A haul of 0.66 m at 3 m/s (0.22 s) by the line hand with the rod hand unchanged, started too early; the well-timed haul ends at the rod-straight position, 0.04 s after the stop.',
    param: `haul start (s from the forward stop; ${HAUL_REF} is well timed)`,
    unit: ' s',
    levels: [HAUL_REF, -0.5, -0.4, -0.3, -0.1, 0.05],
    show: -0.4,
    spec: () => ({}),
    lineHand: (v) => [haul(v)],
    refLineHand: [haul(HAUL_REF)],
  },
  {
    id: 'haul-late-hard',
    title: 'Haul too hard, too late',
    expect: 'pulls the loop open after the stop',
    lowConfidence: true,
    motion: 'A harder haul, 0.66 m at 6 m/s (0.11 s), started at or after the forward stop, against the well-timed 3 m/s haul.',
    param: 'haul start (s from the forward stop)',
    unit: ' s',
    levels: [HAUL_REF, 0, 0.05, 0.1, 0.2],
    show: 0.05,
    spec: () => ({}),
    lineHand: (v) => (v === HAUL_REF ? [haul(HAUL_REF)] : [haul(v, 6, 0.11)]),
    refLineHand: [haul(HAUL_REF)],
  },
  {
    id: 'shoot-early',
    title: 'Shoot released too early',
    expect: 'cast collapses',
    lowConfidence: true,
    motion: 'The line hand lets go for 0.3 s before the forward stop instead of just after it.',
    param: 'release (s from the forward stop; 0.05 is well timed)',
    unit: ' s',
    levels: [0.05, 0, -0.05, -0.1, -0.15],
    show: -0.1,
    spec: () => ({}),
    lineHand: (v) => [shoot(v)],
    refLineHand: [shoot(0.05)],
  },
  {
    id: 'shoot-late',
    title: 'Shoot released too late',
    expect: 'little or no line shoots',
    lowConfidence: true,
    motion: 'The line hand lets go for 0.3 s well after the forward stop instead of just after it.',
    param: 'release (s from the forward stop; 0.05 is well timed)',
    unit: ' s',
    levels: [0.05, 0.15, 0.25, 0.35, 0.5],
    show: 0.35,
    spec: () => ({}),
    lineHand: (v) => [shoot(v)],
    refLineHand: [shoot(0.05)],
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
// Written after running scripts/faults.mjs (numbers in faults/faults.json;
// tests/faults.test.js guards the ones marked reproduced). `pattern` is what
// the line does in the sim at the fault's `show` level; `verdict` compares it
// with what instructors describe.
const FOUND = {
  'early-power': {
    was: 'not-reproduced', verdict: 'not-reproduced',
    pattern: 'The model fails to reproduce the tailing loop: the tip path in the power stroke domes instead of dipping (dip 7 to 5 cm), the fly leg never crosses the rod leg, and what it gives instead is a loop twice as tall with more counterflex and a line that lands a metre short.',
    key: { metric: 'tip.dipCm', label: 'tip-path dip in the power stroke', unit: 'cm' },
  },
  creep: {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The tip path in the power stroke dips two and a half times as deep, and on all fifteen strokes the fly leg dips below the rod leg and climbs again, the tailing-loop shape; the line lands half straight.',
    key: { metric: 'tip.dipCm', label: 'tip-path dip in the power stroke', unit: 'cm' },
  },
  'creep-punch': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The tip path in the power stroke dips four times as deep, the loop closes, and on all fifteen strokes the fly leg dips below the rod leg and climbs again, the tailing-loop shape.',
    key: { metric: 'tip.dipCm', label: 'tip-path dip in the power stroke', unit: 'cm' },
  },
  overpower: {
    was: 'reproduced-differently', verdict: 'reproduced-differently',
    pattern: 'The model fails to reproduce the larger counterflex and the waves in the rod leg (both shrink slightly and line tension rises); instead the rod bends deeper, the tip path dips to nearly four times its depth, the loop closes by a third, and on 8 of 15 strokes the fly leg dips below the rod leg in the tailing-loop shape.',
    key: { metric: 'rod.counterflexCm', label: 'counterflex', unit: 'cm' },
  },
  underpower: {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The loop runs out of speed, the line lands little more than half straight and the fly 4 m short on all fifteen strokes, and the fly leg sags to 0.6 m above the water behind the caster on its way through.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'wide-arc': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The tip travels over a dome, the loop is three times as tall with waves in the rod leg two and a half times as large, and the fly lands 1.4 m short on all fifteen strokes.',
    key: { metric: 'line.loopHeightCm', label: 'loop height', unit: 'cm' },
  },
  'narrow-arc': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The tip path in the power stroke dips nearly four times as deep and the fly leg crosses below the rod leg on all fifteen strokes, on 9 as a dip that climbs again (the tailing-loop shape) and on 6 with its far end hanging below.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  'no-stop': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The tip path domes and the loop is two-thirds taller on all fifteen strokes; the model fails to reproduce the poor turnover, the line landing as straight as the standard cast\'s and within 10 cm as far.',
    key: { metric: 'line.loopHeightCm', label: 'loop height', unit: 'cm' },
  },
  'flat-hand-path': {
    was: 'not-reproduced', verdict: 'reproduced-differently',
    pattern: 'The tip path dips 3 cm deeper in the power stroke on all fifteen strokes (and 27 cm against 12 over the whole stroke), but the model does not turn that into a tailing loop: on 9 of 15 strokes the far end of the fly leg hangs below the rod leg, on one it dips and climbs again, and the fly lands 0.8 m short.',
    key: { metric: 'tip.dipCm', label: 'tip-path dip in the power stroke', unit: 'cm' },
  },
  'pause-short': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The forward stroke starts 0.36 s before the back cast straightens and the power comes on with it 0.6 unrolled: the fly is cracked round at 49 m/s against 28, and the fly leg crosses below the rod leg on 14 of 15 strokes (10 in the tailing-loop shape) with no dip in the tip path at all.',
    key: { metric: 'line.peakFly', label: 'fly peak speed', unit: 'm/s' },
  },
  'pause-old-rule': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The forward stroke leads the back cast\'s straightening by 0.28 s instead of 0.08, and the fly leg crosses below the rod leg on all fifteen strokes (8 in the tailing-loop shape, 7 with the far end hanging below) although the tip path dips less than the standard cast\'s; the line still lands straight.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  'pause-long': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The forward stroke starts 0.42 s after the back cast has straightened: by then the line behind has sunk 2.5 m from its apex to 0.5 m above the water, it touches the water as the fly leg comes through on all fifteen strokes, and the forward cast leaves aimed 11 degrees up.',
    key: { metric: 'back.clear', label: 'lowest line behind the caster before the forward stop', unit: 'm up' },
  },
  'back-cast-low': {
    was: null, verdict: 'not-reproduced',
    pattern: 'The model fails to reproduce a back cast driven low: the fly leg still leaves 10 degrees above level against 13, the line behind is only 0.4 m lower and never touches the water, and the forward cast lands as far; in the model the rod\'s rotation sets the back cast\'s direction far more than the hand path does.',
    key: { metric: 'back.launchDeg', label: 'back cast launched above level', unit: '°' },
  },
  'back-too-far': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The back cast is launched 7 degrees above level instead of 13 and is on the water behind the caster on all fifteen strokes before the forward stop; the forward cast leaves aimed 20 degrees up with a loop three times as tall and lands nearly 4 m short.',
    key: { metric: 'back.clear', label: 'lowest line behind the caster before the forward stop', unit: 'm up' },
  },
  'back-cast-falls': {
    was: null, verdict: 'reproduced',
    pattern: 'The forward stroke starts 0.13 s after the back cast has straightened: the line behind sinks 2.2 m from its apex to 1.3 m above the water, and as the fly leg comes through it hangs to within 40 cm of the water on every stroke and touches it on some; the forward loop itself has no tail.',
    key: { metric: 'back.clearAfterStop', label: 'lowest line behind the caster after the forward stop', unit: 'm up' },
  },
  'back-cast-high': {
    was: null, verdict: 'reproduced',
    pattern: 'The back cast leaves 24 degrees above level instead of 13 and the forward cast 6 degrees below level, so the pair is well off a straight line through the caster; nothing comes near the water behind, and the loop is tighter.',
    key: { metric: 'back.launchDeg', label: 'back cast launched above level', unit: '°' },
  },
  'old-scripted-cast': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The power comes on with the back cast 0.8 unrolled and on all fifteen strokes the fly leg dips about 94 cm below the rod leg and climbs again, the tailing-loop shape, although the tip path in the power stroke dips no deeper than the standard cast\'s; the fly lands 0.8 m shorter.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  'pickup-high': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The back cast reaches 6 m behind instead of 12.6 and is 0.4 unrolled when the forward power comes on; the forward cast cracks the fly round at 44 m/s against 28 and lands 3.4 m short.',
    key: { metric: 'back.reach', label: 'back cast reach', unit: 'm (negative is behind)' },
  },
  'fixed-arc-more-line': {
    was: 'reproduced', verdict: 'not-reproduced',
    pattern: 'The loop does tighten as line is added (113 cm tall with 6 m out, 90 with 9, 47 with 12), but the model fails to reproduce the tailing loop that should follow: at 12 and 13.5 m the fly leg never crosses the rod leg and the tip path dips no deeper; instead the back cast is not unrolled when the power comes on and the line fails to turn over.',
    key: { metric: 'line.loopHeightCm', label: 'loop height', unit: 'cm' },
  },
  'haul-timing': {
    was: 'reproduced', verdict: 'reproduced-differently',
    pattern: 'A haul finished 0.18 s before the stop loses the well-timed haul\'s fly speed, lifts the tip path into a dome and opens the loop by two-thirds, with either line model; the model fails to reproduce the tail reliably (the far end of the fly leg hangs below the rod leg on 3 of 15 strokes, 5 with the running line).',
    key: { metric: 'tip.domeCm', label: 'tip path domes in the power stroke', unit: 'cm' },
  },
  'haul-late-hard': {
    was: 'not-reproduced', verdict: 'not-reproduced',
    pattern: 'The model fails to reproduce a loop pulled open by a late haul: with either line model the cast is the unhauled standard cast again, its loop no taller than that cast\'s and the fly landing 0.8 m farther than with the well-timed haul, which in this model costs distance.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'shoot-early': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'Letting go 0.1 s before the stop dumps 3 to 4 m of line through the tip while the rod is still driving it, counterflex nearly doubles, and the cast collapses on all fifteen strokes with either line model.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'shoot-late': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'Letting go 0.35 s after the stop shoots almost nothing: 8 cm against 78 cm with the shipped line hand, 12 cm against 1.5 m with the running-line model.',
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

const samePose = (a, b) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.a - b.a) < 1e-9;

// The scripted motion for a rig made with the fault's rigOptions. The standard
// cast picks the line up with the tip at the water, so the rig has to be laid
// out from the script's start pose and settled there: call prepare(rig, spec)
// (or fault.prepare(rig)) before settling and build() uses the rig as it is.
// A rig that was settled in its default pose instead is laid out again here
// and settled for SETTLE_FRAMES frames, so older callers keep working. A haul
// sets the rig's strip speed, which is how hard the line hand pulls.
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
  for (const w of windows ?? []) if (w.speed) rig.o.stripSpeed = w.speed;
  return {
    at: (t) => (t < t0 ? start : c.at(t)), lineHandAt: lineHandFrom(windows, stop), stop, end: c.end,
    marks: { t0, backStart: c.stops.backStart, backStop: c.stops.back, fwdStart: c.stops.fwdStart, fwdStop: c.stops.fwdEnd, fwdStopNominal: stop, end: c.end },
    stops: c.stops, start, script: c,
  };
}

for (const f of FAULTS) {
  const found = FOUND[f.id] ?? {};
  f.pattern = found.pattern ?? '';
  f.verdict = found.verdict ?? 'not-reproduced';
  f.was = found.was ?? null; // the verdict in the previous run, against cast-1-clean-loop (null: a new entry)
  f.key = found.key ?? null;
  f.confidence = f.lowConfidence ? 'low' : 'normal';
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
  motion: 'The sim\'s standard overhead cast with 9 m of line (cast-3-level): a pickup from the water, a back stop at 111 degrees, a 0.93 s pause with no drift of the rod, then a 0.38 s forward stroke through a 56 degree casting arc with 57 cm of stroke length bowed 23 cm upward.',
  pattern: 'The loop is about 90 cm tall and the line lands 0.94 straight; the tip path dips 3 to 11 cm in the power stroke, on 5 of 15 strokes the far end of the fly leg hangs up to 8 cm below the rod leg, and the fly leg passes little more than 1 m above the water behind the caster on its way through.',
  verdict: 'reproduced',
  confidence: 'normal',
  rigOptions: { lineOut: 9 },
  windows: () => [],
  prepare: (rig) => prepare(rig, {}),
  build: (rig) => buildFor(rig, {}, []),
};
export const REFERENCE_CAST = CLEAN;
