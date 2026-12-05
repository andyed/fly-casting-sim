// Casting faults, each written as a departure from the sim's standard cast.
//
// The standard cast (src/standard.js) is the clean reference stroke found by
// search for the default rig: at 9 m of line, a 61 degree forward arc from
// 122 to 61, 57 cm of hand travel bowed 17 cm upward, rotation delayed 17% of
// the stroke and peaking 85% of the way through, a 1.17 s pause with the rod
// drifting 8 degrees back, power 0.32 (a 0.57 s forward stroke). A fault here
// changes that stroke in the caster's own parameters (src/caster.js: travel,
// stops, peak position, rotation delay, pause, drift, hand-path bow, power)
// or changes what the line hand does. Nothing about the rod, line, drag or
// solver is touched.
//
// The old keyframed cast (stroke.js overheadCast), which the first version of
// this gallery used as its reference, is kept as a named entry
// ('old-scripted-cast'): measured against the standard cast it is itself a
// faulty cast.
//
// Angles are degrees from +x (forward), counter-clockwise: 90 is a vertical
// rod. Distances are metres, times seconds.
import { casterCast, CASTER_DEFAULTS } from './caster.js';
import { standardOptions, oldCast } from './standard.js';
import { layOut, step } from './rodline.js';

const rad = (d) => (d * Math.PI) / 180;
const ROD = 2.74; // m, for a stroke's tip-path length

// The standard stroke at 9 m, for the faults' own arithmetic and their text.
export const STROKE = standardOptions(9);
const FWD_ARC = STROKE.back + STROKE.drift - STROKE.fwd; // 61 degrees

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
//   through   degrees the rod keeps turning past the forward stop (no crisp stop)
//   raise     { a, time, wait }: before the cast the rod is raised to `a`
//             degrees from the tip-at-the-water start (the high pickup)
//   old       true: the old scripted cast (overheadCast), not the standard one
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
  if (spec.old) {
    const c = oldCast(t0, rest, { lineOut, power, pauseAdd });
    return { at: c.at, end: c.end, start: c.start, kind: 'old', caster: c, opts: null, stops: { backStart: c.stops.liftEnd, back: c.stops.back, fwdStart: c.stops.fwdStart, fwd: c.stops.fwd, fwdEnd: c.stops.fwd } };
  }
  const std = { ...standardOptions(spec.stroke ?? lineOut, { power, pauseAdd }), lineOut };
  const over = typeof spec.opts === 'function' ? spec.opts(std) : spec.opts ?? {};
  const o = { ...std, ...over };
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
  const stops = { backStart: c.stops.liftEnd, back: c.stops.back, fwdStart: c.stops.fwdStart, fwd: c.stops.fwd, fwdEnd: c.stops.fwd };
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
  return { at, end: Math.max(c.end, stops.fwdEnd), stops, start: lay ?? c.start, kind: 'standard', caster: c, opts: o };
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

// A haul is a strip of 0.66 m at 3 m/s (0.22 s), the essay's haul. Times are
// seconds from the forward stop. The standard cast's rod passes straight
// RSP s after the stop, so the well-timed haul ends there.
export const RSP = 0.03;
const haul = (from, speed = 3, len = 0.22) => ({ from, to: from + len, mode: 'strip', speed });
const shoot = (from, len = 0.3) => ({ from, to: from + len, mode: 'shoot' });
const HAUL_REF = RSP - 0.22;

export const FAULTS = [
  {
    id: 'early-power',
    title: 'Power applied too early',
    expect: 'tailing loop',
    motion: 'Same stops, hand path and stroke time as the standard cast, but the rod starts turning at once instead of 17% into the stroke and its rotation speed peaks early instead of at 85%.',
    param: 'rotationPeak (share of the stroke at peak rotation speed; rotationDelay 0)',
    unit: '',
    levels: [0.85, 0.75, 0.65, 0.55, 0.45, 0.36],
    show: 0.45,
    spec: (v) => (v === 0.85 ? {} : { opts: { rotationPeak: v, rotationDelay: 0 } }),
  },
  {
    id: 'creep',
    title: 'Creep during the pause',
    expect: 'tailing loop',
    motion: 'Instead of drifting 8 degrees back during the pause the rod creeps forward, the hand with it (0.3 cm per degree), and the shortened forward stroke is made with the same force.',
    param: 'drift (degrees; 8 is the standard drift back, negative is creep forward)',
    unit: '°',
    levels: [8, 0, -8, -16, -24, -32],
    show: -16,
    spec: (v) => (v === 8 ? {} : { opts: { drift: v, driftTravel: v < 0 ? 0.003 * v : 0 }, force: 'same' }),
  },
  {
    id: 'creep-punch',
    title: 'Creep, then a punched stroke',
    expect: 'tailing loop',
    motion: 'The same creep, but the caster makes up for the short stroke by punching it: the shortened stroke reaches the standard stroke\'s speed in proportionally less time.',
    param: 'drift (degrees; 8 is the standard drift back, negative is creep forward)',
    unit: '°',
    levels: [8, -8, -16, -24],
    show: -16,
    spec: (v) => (v === 8 ? {} : { opts: { drift: v, driftTravel: 0.003 * v }, force: 'punch' }),
  },
  {
    id: 'overpower',
    title: 'Overpowered forward stroke',
    expect: 'large counterflex, waves in the rod leg',
    motion: 'Same stops, hand path and timing shape, with the forward stroke alone given more power, so it takes the standard 0.57 s divided by the square root of the power; the caster model\'s guessed human limits, which would cap this near 1.7 times, are switched off.',
    param: 'forward power (multiple of the standard stroke\'s)',
    unit: '×',
    levels: [1, 1.25, 1.5, 2, 3, 4],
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
    title: 'Arc too wide',
    expect: 'big open loop',
    motion: 'The forward stop is lower than the standard 61 degrees, so the rod turns through more than 61 degrees, with the same force over the longer stroke.',
    param: 'forward stop (degrees; 61 is standard, 30 is 10 o\'clock)',
    unit: '°',
    levels: [61, 51, 41, 31, 21],
    show: 31,
    spec: (v) => (v === 61 ? {} : { opts: { fwd: v }, force: 'same' }),
  },
  {
    id: 'narrow-arc',
    title: 'Arc too narrow',
    expect: 'tailing loop',
    motion: 'The forward stop is higher than the standard 61 degrees and the caster punches the short arc, reaching the standard stroke\'s speed in proportionally less time.',
    param: 'forward stop (degrees; 61 is standard, 84 leaves a 38 degree stroke)',
    unit: '°',
    levels: [61, 67, 73, 79, 84],
    show: 79,
    spec: (v) => (v === 61 ? {} : { opts: { fwd: v }, force: 'punch' }),
  },
  {
    id: 'no-stop',
    title: 'No crisp stop',
    expect: 'wide loop, poor turnover',
    motion: 'The forward stroke follows the standard one to its peak rotation speed, then the rod keeps turning past the stop, slowing at a steady rate.',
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
    motion: 'The hand travels the same 57 cm in a straight line instead of bowing 17 cm upward at mid-stroke, or bows the wrong way.',
    param: 'handBow (m; 0.17 is standard, 0 is a straight hand path, negative bows downward)',
    unit: ' m',
    levels: [0.17, 0.08, 0, -0.08, -0.17],
    show: 0,
    spec: (v) => (v === 0.17 ? {} : { opts: { handBow: v } }),
  },
  {
    id: 'pause-short',
    title: 'Pause too short',
    expect: 'forward cast starts into an unrolled back cast',
    motion: 'The pause at the back stop is cut from the standard 1.17 s.',
    param: 'pause change (s)',
    unit: ' s',
    levels: [0, -0.15, -0.3, -0.47, -0.6, -0.75],
    show: -0.6,
    spec: (v) => ({ pauseAdd: v }),
  },
  {
    id: 'pause-old-rule',
    title: 'The old pause rule',
    expect: 'forward cast starts into an unrolled back cast',
    motion: 'The pause is the old scripted cast\'s (0.25 s plus 0.05 s per metre: 0.70 s with 9 m out) in place of the standard 1.17 s, with the stroke otherwise standard.',
    param: 'pause change (s)',
    unit: ' s',
    levels: [0, -0.47],
    show: -0.47,
    spec: (v) => ({ pauseAdd: v }),
  },
  {
    id: 'pause-long',
    title: 'Pause too long',
    expect: 'line falls behind',
    motion: 'The pause at the back stop is stretched from the standard 1.17 s.',
    param: 'pause change (s)',
    unit: ' s',
    levels: [0, 0.15, 0.3, 0.5, 0.7, 1.0],
    show: 0.5,
    spec: (v) => ({ pauseAdd: v }),
  },
  {
    id: 'back-too-far',
    title: 'Back cast stop too far back',
    expect: 'line driven low behind',
    motion: 'The wrist breaks: the back stop is well past the standard 114 degrees with no extra hand travel, and both strokes are made with the same force over their longer arcs.',
    param: 'back stop (degrees; 114 is standard, 150 is 2 o\'clock)',
    unit: '°',
    levels: [114, 129, 144, 159, 172],
    show: 159,
    spec: (v) => (v === 114 ? {} : { opts: { back: v }, force: 'same', forceBack: 'same' }),
  },
  {
    id: 'pickup-high',
    title: 'Pickup with the tip high and slack',
    expect: 'weak back cast',
    motion: 'Before the cast the rod is raised slowly from the water (1.0 s, then 0.6 s still), leaving slack hanging under the tip, and the back cast starts from there instead of from a tip at the water.',
    param: 'rod angle at the start of the back cast (degrees above level; the standard pickup starts at the water and lifts to 15)',
    unit: '°',
    levels: [15, 30, 45, 60, 75],
    show: 60,
    spec: (v) => (v === 15 ? {} : { raise: { a: v, time: 1.0, wait: 0.6 } }),
  },
  {
    id: 'old-scripted-cast',
    title: 'The old scripted cast',
    expect: 'a cast with several faults at once',
    motion: 'The sim\'s earlier keyframed cast: a 0.70 s pause, a straight 26 cm hand path, rotation and travel on one timing curve with no delay, a 0.32 s stroke at about three times the standard power, and a pickup with the tip 2 m up.',
    param: 'cast (0 is the standard cast, 1 the old scripted cast)',
    unit: '',
    levels: [0, 1],
    show: 1,
    spec: (v) => (v === 1 ? { old: true } : {}),
  },
  {
    id: 'fixed-arc-more-line',
    title: 'Fixed stroke, more line carried',
    expect: 'fat loop with little line, tight at a comfortable length, tailing with more',
    motion: 'The 9 m stroke exactly (61 degree arc, 57 cm of travel, 0.57 s), cast with more or less line out; only the pause follows the line, as the standard cast\'s does.',
    param: 'line out past the tip (m; 9 is standard)',
    unit: ' m',
    levels: [9, 6, 7.5, 10.5, 12, 13.5],
    show: 12,
    spec: (v) => (v === 9 ? {} : { lineOut: v, stroke: 9, opts: { pause: standardOptions(v).pause } }),
    lineOut: (v) => v,
  },
  {
    id: 'haul-timing',
    title: 'Haul mistimed',
    expect: 'early: no gain, and a haul that ends before the rod straightens lifts the tip and tails',
    lowConfidence: true,
    motion: 'A haul of 0.66 m at 3 m/s (0.22 s) by the line hand with the rod hand unchanged, started too early; the well-timed haul ends as the rod passes straight, 0.03 s after the stop.',
    param: 'haul start (s from the forward stop; -0.19 is well timed)',
    unit: ' s',
    levels: [HAUL_REF, -0.6, -0.5, -0.4, -0.3, -0.1, 0.05],
    show: -0.5,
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
    levels: [0.05, 0, -0.05, -0.1, -0.15, -0.2],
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
    was: 'reproduced', verdict: 'not-reproduced',
    pattern: 'No tail appears: the rod bends a quarter less, the tip travels over a dome instead of a hollow, and the cast fails as a tall open loop that lands in a heap, with the power arriving before the back cast has turned over.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  creep: {
    was: 'reproduced-differently', verdict: 'reproduced',
    pattern: 'The tip path hollows to three times the standard depth and aims 13 degrees down, the fly leg crosses below the rod leg on all fifteen strokes, and the cast collapses.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  'creep-punch': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The tip path hollows to about six times the standard depth and the fly leg crosses below the rod leg on all fifteen strokes; the cast lands in a heap.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  overpower: {
    was: 'not-reproduced', verdict: 'reproduced-differently',
    pattern: 'Counterflex and the waves in the rod leg do not grow at any power and line tension rises; instead the rod over-bends, the tip path hollows, the loop closes and the fly lands 2 m short, and from three times the power the fly leg falls through the rod leg.',
    key: { metric: 'tip.dipCm', label: 'tip path dip in the power stroke', unit: 'cm' },
  },
  underpower: {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The loop runs out of speed, its fly leg sinks through the rod leg, and the fly lands about 5 m short with the line half straight, on all fifteen strokes.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'wide-arc': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The tip travels over a dome and leaves aimed 15 degrees down, the loop is three and a half times as tall, and the fly lands 2 m short on all fifteen strokes.',
    key: { metric: 'line.loopHeightCm', label: 'loop height', unit: 'cm' },
  },
  'narrow-arc': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The tip path hollows to five times the standard depth, the fly leg falls through the rod leg on all fifteen strokes, and the fly lands 2.4 m short.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  'no-stop': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The tip path domes and the loop is twice as tall on all fifteen strokes; the line lands slightly less straight and 0.4 m shorter.',
    key: { metric: 'line.loopHeightCm', label: 'loop height', unit: 'cm' },
  },
  'flat-hand-path': {
    was: null, verdict: 'not-reproduced',
    pattern: 'No tail appears and the power stroke\'s tip path is no more hollow; the tip does sag 19 cm before the power comes on, the cast is aimed 4 degrees higher, the loop is a quarter taller and the fly lands 1.2 m short.',
    key: { metric: 'line.loopHeightCm', label: 'loop height', unit: 'cm' },
  },
  'pause-short': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The forward stroke starts with the back loop half unrolled and the fly leg drops below the rod leg on all fifteen strokes, though the line still lays out straight.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  'pause-old-rule': {
    was: null, verdict: 'reproduced',
    pattern: 'With nothing else changed the fly leg drops below the rod leg on all fifteen strokes, and the loop is a third smaller; the line still lays out straight.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  'pause-long': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The back cast falls from 3 m to 1.4 m above the water before the stroke starts and about 2 m of line is on the water behind the caster during it; the fly lands a metre short on 13 of 15 strokes.',
    key: { metric: 'back.lowInPause', label: 'lowest line behind during the pause', unit: 'm up' },
  },
  'back-too-far': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The back cast is thrown down onto the water behind the caster on all fifteen strokes, the forward loop is three times as tall, and the fly lands 3 m short.',
    key: { metric: 'back.groundBehindM', label: 'line on the water behind', unit: 'm' },
  },
  'pickup-high': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'The back cast reaches 9 m instead of 13 and is still a third rolled up when the forward power comes on; the forward cast cracks the fly round at half again its speed and lands 0.6 m short.',
    key: { metric: 'back.reach', label: 'back cast reach', unit: 'm (negative is behind)' },
  },
  'old-scripted-cast': {
    was: null, verdict: 'reproduced',
    pattern: 'The forward stroke starts with the back loop two-thirds unrolled and the fly leg drops about 94 cm below the rod leg on all fifteen strokes; the rod bends 19 cm deeper and the fly lands 0.7 m shorter than the standard cast\'s.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  'fixed-arc-more-line': {
    was: 'not-reproduced', verdict: 'reproduced',
    pattern: 'The loop shrinks steadily as line is added, 133 cm tall with 6 m out, 90 with 9, 27 with 12, and with 13.5 m the fly leg falls 66 cm through the rod leg; from 12 m the line no longer turns over.',
    key: { metric: 'line.loopHeightCm', label: 'loop height', unit: 'cm' },
  },
  'haul-timing': {
    was: 'reproduced-differently', verdict: 'reproduced',
    pattern: 'A haul finished 0.28 s before the stop loses the well-timed haul\'s fly speed, lifts the tip path into a dome and drops the fly leg below the rod leg on all fifteen strokes, with either line model; the fly still lands farther than with the well-timed haul, which itself lands 2.3 m short of no haul at all.',
    key: { metric: 'line.tailCm', label: 'fly leg below rod leg', unit: 'cm' },
  },
  'haul-late-hard': {
    was: 'not-reproduced', verdict: 'not-reproduced',
    pattern: 'A hard haul after the stop opens the loop by a tenth and lands the fly 1.5 m farther than the well-timed haul on all fifteen strokes, with either line model.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'shoot-early': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'Letting go 0.1 s before the stop dumps 3 m or more of line through the tip while the rod is still driving it, and the cast collapses on all fifteen strokes with either line model.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'shoot-late': {
    was: 'reproduced', verdict: 'reproduced',
    pattern: 'Letting go 0.35 s after the stop shoots almost nothing: 4 cm against 53 cm with the lumped line, 17 cm against 1.23 m with the running-line model.',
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
  f.was = found.was ?? null; // the verdict against the old scripted cast
  f.key = found.key ?? null;
  f.confidence = f.lowConfidence ? 'low' : 'normal';
  // Options for makeRig at the level shown (only the line-length fault has any).
  f.rigOptions = { lineOut: f.lineOut ? f.lineOut(f.show) : 9 };
  f.windows = (v = f.show) => (f.lineHand ? f.lineHand(v) : []);
  f.prepare = (rig, level = f.show) => prepare(rig, f.spec(level));
  f.build = (rig, level = f.show) => buildFor(rig, f.spec(level), f.windows(level));
}

// The reference: the sim's standard cast.
export const CLEAN = {
  id: 'clean',
  title: 'The standard cast',
  motion: 'The sim\'s standard overhead cast with 9 m of line: a pickup from the water, back stop at 114 degrees, a 1.17 s pause with the rod drifting 8 degrees back, then a 0.57 s forward stroke through 61 degrees with 57 cm of hand travel bowed 17 cm upward and the rotation coming late.',
  pattern: 'The fly leg never drops below the rod leg, the loop is about 90 cm tall and the line lands 0.92 straight; behind the caster the back cast sinks about a metre while he waits, and the fly swings down to within 40 cm of the water just after the forward stop, touching it on some strokes.',
  verdict: 'reproduced',
  confidence: 'normal',
  rigOptions: { lineOut: 9 },
  windows: () => [],
  prepare: (rig) => prepare(rig, {}),
  build: (rig) => buildFor(rig, {}, []),
};
export const REFERENCE_CAST = CLEAN;
