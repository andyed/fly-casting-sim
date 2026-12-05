// Casting faults: a stroke builder with more freedom than overheadCast, and a
// set of common faults written as changes to the caster's motion or line hand.
//
// PENDING RE-BASE. The sim's standard cast is now the clean reference stroke
// (src/standard.js). The faults here are still departures from the OLD
// keyframed stroke (stroke.js overheadCast), and "clean" and "the reference"
// in this file mean that old cast, which itself tails by about 94 cm. They
// are to be rewritten as departures from the standard cast; until then this
// file, scripts/faults.mjs and their tests run against the old cast as before.
//
// overheadCast (stroke.js) moves rotation and hand travel on one timing curve
// and ends every move at zero speed. A fault needs them apart: where in the
// stroke the speed peaks, how far the stops are, whether the rod drifts in
// the pause, whether it stops at all. buildCast with no options returns the
// same hand motion as overheadCast, to the bit (tests/faults.test.js), so the
// clean reference here is the cast the essay's figures use.
//
// Angles in the specs are degrees from +x (forward), counter-clockwise: 90 is
// a vertical rod, 120 the back stop (1 o'clock), 62 the forward stop (about
// 11 o'clock). Distances are metres, times seconds.
import { shape } from './stroke.js';

const rad = (d) => (d * Math.PI) / 180;
const clamp01 = (u) => Math.min(1, Math.max(0, u));

// The clean cast's numbers, as coded in overheadCast.
export const STROKE = {
  lift: { dur: 0.45, a: 40, dx: 0, dy: 0.05 },
  back: { stop: 120, dx: -0.15, dy: 0.12 },
  fwd: { stop: 62, dx: 0.1, dy: 0.05 },
  follow: { dur: 0.9, a: 12, dx: 0.15, dy: -0.15 },
  strokeDur: 0.32, // s at power 1; a stroke takes strokeDur / sqrt(power)
  pause: (lineOut) => 0.25 + 0.05 * lineOut,
};

// ---- timing curves -----------------------------------------------------------
// A stroke whose speed is proportional to u^a (1-u)^b peaks at u = a/(a+b).
// With a + b = 3 the peak speed is within 6% of 1.78 times the mean for a
// peak anywhere from 0.25 to 0.75, and a = 2, b = 1 has the same orders at
// both ends as `shape`. So `peakAt` moves the peak without changing how hard
// the stroke is. The position is the integral, tabulated once per (a, b) and
// read back with a cubic so the hand's speed stays continuous.
const BETA = new Map();
function betaTable(a, b) {
  const key = `${a.toFixed(6)},${b.toFixed(6)}`;
  let tab = BETA.get(key);
  if (tab) return tab;
  const N = 1024;
  const f = (u) => (u <= 0 || u >= 1 ? 0 : Math.pow(u, a) * Math.pow(1 - u, b));
  const pos = new Float64Array(N + 1);
  const vel = new Float64Array(N + 1);
  for (let i = 0; i <= N; i++) vel[i] = f(i / N);
  for (let i = 1; i <= N; i++) {
    // Simpson over each cell.
    pos[i] = pos[i - 1] + (vel[i - 1] + 4 * f((i - 0.5) / N) + vel[i]) / (6 * N);
  }
  const total = pos[N];
  for (let i = 0; i <= N; i++) {
    pos[i] /= total;
    vel[i] /= total;
  }
  tab = { N, pos, vel };
  BETA.set(key, tab);
  return tab;
}
export function betaEase(u, peakAt) {
  const v = clamp01(u);
  const { N, pos, vel } = betaTable(3 * peakAt, 3 * (1 - peakAt));
  const s = v * N;
  const i = Math.min(N - 1, Math.floor(s));
  const t = s - i;
  const h = 1 / N;
  // Cubic Hermite on the cell.
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * pos[i] + (t3 - 2 * t2 + t) * h * vel[i] + (-2 * t3 + 3 * t2) * pos[i + 1] + (t3 - t2) * h * vel[i + 1];
}

// A timing curve for one part of a move (rotation or hand travel).
//   peakAt: where the speed peaks, as a share of that part's time. Left out,
//           the curve is overheadCast's `shape` (peak at 0.68).
//   from, to: the share of the move's time this part occupies (default all).
export function curve({ peakAt = null, from = 0, to = 1 } = {}) {
  if (peakAt == null && from === 0 && to === 1) return shape;
  return (u) => {
    const v = clamp01((u - from) / (to - from));
    return peakAt == null ? shape(v) : betaEase(v, peakAt);
  };
}

// Where `shape` peaks, and how much of the move is done by then.
export const SHAPE_PEAK = (() => {
  let best = 0;
  let at = 0;
  const d = 1e-5;
  for (let u = 0.3; u < 0.95; u += 1e-4) {
    const v = (shape(u + d) - shape(u - d)) / (2 * d);
    if (v > best) {
      best = v;
      at = u;
    }
  }
  return { u: at, done: shape(at), rate: best };
})();

// No crisp stop: the stroke follows the clean curve to its peak speed, then
// instead of braking to the stop it slows at a steady rate and comes to rest
// `throughArc` past the clean stop. Returns the longer duration and the curve
// over that duration (as a share of the longer arc).
function followThrough(cleanArc, throughArc, cleanDur) {
  const total = cleanArc + throughArc;
  const tPk = SHAPE_PEAK.u * cleanDur;
  const rate = (cleanArc * SHAPE_PEAK.rate) / cleanDur; // angle per second at the peak
  const rest = total - cleanArc * SHAPE_PEAK.done;
  const tDec = (2 * rest) / rate;
  const dur = tPk + tDec;
  const s = (u) => {
    const t = clamp01(u) * dur;
    if (t <= tPk) return (cleanArc * shape(t / cleanDur)) / total;
    const tau = t - tPk;
    return (cleanArc * SHAPE_PEAK.done + rate * tau - (rate * tau * tau) / (2 * tDec)) / total;
  };
  return { dur, s };
}

// ---- the builder -------------------------------------------------------------
// One overhead cast from time t0 with the hand at `hand` ({x, y, a}).
//
// spec (every field optional; the defaults are the clean cast):
//   lineOut   m of line past the tip (sets the clean pause)
//   power     scales both strokes, as overheadCast's does (duration / sqrt)
//   pauseAdd  s added to the pause
//   pre       moves before the lift: [{ dur, a, dx, dy }] (a pickup's set-up)
//   lift      { dur, a, dx, dy }; dur 0 skips it
//   back      { stop, dx, dy, power, dur, rot, travel }
//   drift     { a, dx, dy, from } rod movement during the pause: `a` degrees
//             toward the forward cast (creep), starting `from` of the way
//             through the pause
//   fwd       { stop, dx, dy, power, dur, rot, travel, through }
//             rot / travel: { peakAt, from, to } timing of rotation and of
//             hand travel (see `curve`); through: degrees the rod keeps
//             rotating past the stop (no crisp stop)
//   follow    { dur, a, dx, dy } lowering the rod after the cast
// dx, dy are metres from the starting hand position.
//
// Returns { at(t), end, keys, marks }: `keys` matches overheadCast's (so
// keys[4].t is the forward stop), `marks` names the instants.
export function buildCast(t0, hand, spec = {}) {
  const lineOut = spec.lineOut ?? 9;
  const power = spec.power ?? 1;
  const lift = { ...STROKE.lift, ...spec.lift };
  const back = { ...STROKE.back, power: 1, ...spec.back };
  const fwd = { ...STROKE.fwd, power: 1, ...spec.fwd };
  const follow = { ...STROKE.follow, ...spec.follow };
  const pause = STROKE.pause(lineOut) + (spec.pauseAdd ?? 0);
  const { x, y } = hand;

  let t = t0;
  const start = { t, a: hand.a, x, y };
  const moves = [];
  let prev = start;
  const add = (name, dt, aDeg, dx, dy, rot = shape, travel = shape) => {
    t += dt;
    const q = { t, a: rad(aDeg), x: x + dx, y: y + dy };
    moves.push({ name, p: prev, q, rot, travel });
    prev = q;
    return q;
  };

  for (const m of spec.pre ?? []) add('pre', m.dur, m.a, m.dx ?? 0, m.dy ?? 0, curve({ peakAt: 0.5 }), curve({ peakAt: 0.5 }));
  if (lift.dur > 0) add('lift', lift.dur, lift.a, lift.dx, lift.dy);
  // A given dur is the stroke's time at power 1; power shortens it the same way.
  const backDur = (back.dur ?? STROKE.strokeDur) / Math.sqrt(power * back.power);
  const backStart = t;
  add('back', backDur, back.stop, back.dx, back.dy, curve(back.rot), curve(back.travel));
  const backStop = t;

  const d = spec.drift;
  let pauseEnd = { a: back.stop, dx: back.dx, dy: back.dy };
  if (d) {
    pauseEnd = { a: back.stop - (d.a ?? 0), dx: back.dx + (d.dx ?? 0), dy: back.dy + (d.dy ?? 0) };
    const c = curve({ peakAt: 0.5, from: d.from ?? 0, to: 1 });
    add('pause', pause, pauseEnd.a, pauseEnd.dx, pauseEnd.dy, c, c);
  } else {
    add('pause', pause, back.stop, back.dx, back.dy);
  }
  const fwdStart = t;

  let fwdDur = (fwd.dur ?? STROKE.strokeDur) / Math.sqrt(power * fwd.power);
  let fwdStopNominal;
  if (fwd.through) {
    const ft = followThrough(pauseEnd.a - fwd.stop, fwd.through, fwdDur);
    fwdStopNominal = t + fwdDur;
    add('fwd', ft.dur, fwd.stop - fwd.through, fwd.dx, fwd.dy, ft.s, ft.s);
    fwdDur = ft.dur;
  } else {
    add('fwd', fwdDur, fwd.stop, fwd.dx, fwd.dy, curve(fwd.rot), curve(fwd.travel));
    fwdStopNominal = t;
  }
  const fwdStop = t;
  add('follow', follow.dur, follow.a, follow.dx, follow.dy);

  const at = (time) => {
    if (time <= start.t) return { ...start };
    for (const m of moves) {
      if (time < m.q.t) {
        const { p, q } = m;
        const u = (time - p.t) / (q.t - p.t);
        const sr = m.rot(u);
        const st = m.rot === m.travel ? sr : m.travel(u);
        return { t: time, a: p.a + (q.a - p.a) * sr, x: p.x + (q.x - p.x) * st, y: p.y + (q.y - p.y) * st };
      }
    }
    return { ...prev };
  };
  const keyOf = (name) => moves.find((m) => m.name === name).q;
  const keys = [start, lift.dur > 0 ? keyOf('lift') : start, keyOf('back'), keyOf('pause'), keyOf('fwd'), keyOf('follow')];
  return { at, end: t, keys, moves, marks: { t0, backStart, backStop, fwdStart, fwdStop, fwdStopNominal, end: t } };
}

// ---- the faults --------------------------------------------------------------
// Each fault: what changes in the caster's terms, a severity sweep (the first
// level is the clean cast or the well-timed version), and the level the
// stroke family and the illustration use (`show`).
//
// A rule used throughout: when a fault changes how far the rod rotates, the
// stroke's time changes in proportion, so the rod turns at the clean cast's
// rate. The exceptions are the faults that are about force (overpowered,
// underpowered, a narrow arc punched in the same time).
const ARC = STROKE.back.stop - STROKE.fwd.stop; // 58 degrees
const BACK_ARC = STROKE.back.stop - STROKE.lift.a; // 80 degrees
const sameRate = (arc, clean = ARC) => (STROKE.strokeDur * arc) / clean;
// A haul is a strip at 3 m/s for 0.22 s (0.66 m of line), the essay's haul.
const haul = (from, speed = 3, len = 0.22) => ({ from, to: from + len, mode: 'strip', speed });
const shoot = (from, len = 0.3) => ({ from, to: from + len, mode: 'shoot' });

export const FAULTS = [
  {
    id: 'early-power',
    title: 'Power applied too early',
    expect: 'tailing loop',
    lowConfidence: false,
    motion: 'Same stops (1 o\'clock to 11 o\'clock), same hand travel (26 cm) and same 0.32 s stroke, but the rotation speed peaks early in the stroke instead of at 68% of it.',
    param: 'fwd.rot.peakAt (share of stroke time at peak rotation speed)',
    unit: '',
    levels: [0.67, 0.58, 0.5, 0.42, 0.34, 0.25],
    show: 0.34,
    spec: (v) => ({ fwd: { rot: { peakAt: v }, travel: { peakAt: v } } }),
    // 0.67 on this curve family is the control: it should match the clean cast.
    controlLevel: 0.67,
  },
  {
    id: 'creep',
    title: 'Creep during the pause',
    expect: 'tailing loop',
    motion: 'In the second half of the pause the rod drifts forward from the 1 o\'clock stop and the hand moves forward 0.4 cm per degree; the forward stroke then covers the shorter arc at the clean rotation rate.',
    param: 'drift.a (degrees crept forward)',
    unit: '°',
    levels: [0, 5, 10, 15, 20, 25, 30],
    show: 20,
    spec: (v) => (v === 0 ? {} : { drift: { a: v, dx: 0.004 * v, from: 0.5 }, fwd: { dur: sameRate(ARC - v) } }),
  },
  {
    id: 'creep-punch',
    title: 'Creep, then a punched stroke',
    expect: 'tailing loop',
    motion: 'The same creep, but the caster makes up for the short arc by rotating faster: the shortened stroke takes the time that gives the tip the clean cast\'s rotation energy (peak rate up by the square root of the arc ratio).',
    param: 'drift.a (degrees crept forward)',
    unit: '°',
    levels: [0, 10, 20, 30],
    show: 20,
    spec: (v) => (v === 0 ? {} : { drift: { a: v, dx: 0.004 * v, from: 0.5 }, fwd: { dur: sameRate(ARC - v) * Math.sqrt((ARC - v) / ARC) } }),
  },
  {
    id: 'overpower',
    title: 'Overpowered forward stroke',
    expect: 'large counterflex, waves in the rod leg',
    motion: 'Same stops and hand travel, forward stroke only made faster: stroke time 0.32 s divided by the square root of the power.',
    param: 'fwd.power',
    unit: '×',
    levels: [1, 1.3, 1.6, 2, 2.5, 3],
    show: 2,
    spec: (v) => ({ fwd: { power: v } }),
  },
  {
    id: 'underpower',
    title: 'Underpowered forward stroke',
    expect: 'line fails to turn over',
    motion: 'Same stops and hand travel, forward stroke only made slower.',
    param: 'fwd.power',
    unit: '×',
    levels: [1, 0.8, 0.6, 0.45, 0.3],
    show: 0.3,
    spec: (v) => ({ fwd: { power: v } }),
  },
  {
    id: 'wide-arc',
    title: 'Arc too wide',
    expect: 'big open loop',
    motion: 'The forward stop is lower than 11 o\'clock, so the rod turns through more than 58°; the stroke takes proportionally longer (clean rotation rate).',
    param: 'fwd.stop (degrees; 62 is clean, 30 is about 10 o\'clock)',
    unit: '°',
    levels: [62, 52, 42, 32, 22],
    show: 32,
    spec: (v) => ({ fwd: { stop: v, dur: sameRate(STROKE.back.stop - v) } }),
  },
  {
    id: 'narrow-arc',
    title: 'Arc too narrow',
    expect: 'tailing loop',
    motion: 'The forward stop is higher than 11 o\'clock and the caster punches the short arc: peak rotation rate up by the square root of the arc ratio, as in the punched creep.',
    param: 'fwd.stop (degrees; 62 is clean)',
    unit: '°',
    levels: [62, 70, 78, 86, 94],
    show: 86,
    spec: (v) => ({ fwd: { stop: v, dur: sameRate(STROKE.back.stop - v) * Math.sqrt((STROKE.back.stop - v) / ARC) } }),
  },
  {
    id: 'no-stop',
    title: 'No crisp stop',
    expect: 'wide loop, poor turnover',
    motion: 'The forward stroke follows the clean curve to its peak speed, then the rod keeps rotating past 11 o\'clock, slowing at a steady rate.',
    param: 'fwd.through (degrees of rotation past the clean stop)',
    unit: '°',
    levels: [0, 10, 20, 30, 40],
    show: 30,
    spec: (v) => (v === 0 ? {} : { fwd: { through: v } }),
  },
  {
    id: 'pause-short',
    title: 'Pause too short',
    expect: 'forward cast starts into an unrolled back cast',
    motion: 'The pause at the back stop is cut from 0.70 s.',
    param: 'pauseAdd (s)',
    unit: ' s',
    levels: [0, -0.1, -0.2, -0.3, -0.4, -0.5],
    show: -0.4,
    spec: (v) => ({ pauseAdd: v }),
  },
  {
    id: 'pause-long',
    title: 'Pause too long',
    expect: 'line falls behind',
    motion: 'The pause at the back stop is stretched from 0.70 s.',
    param: 'pauseAdd (s)',
    unit: ' s',
    levels: [0, 0.2, 0.4, 0.6, 0.9, 1.2],
    show: 0.6,
    spec: (v) => ({ pauseAdd: v }),
  },
  {
    id: 'back-too-far',
    title: 'Back cast stop too far back',
    expect: 'line driven low behind',
    motion: 'The wrist breaks: the back stop is past 1 o\'clock with no extra hand travel, and both strokes take proportionally longer (clean rotation rate).',
    param: 'back.stop (degrees; 120 is clean, 150 is 2 o\'clock, 180 is level behind)',
    unit: '°',
    levels: [120, 135, 150, 165, 180],
    show: 165,
    spec: (v) => ({ back: { stop: v, dur: sameRate(v - STROKE.lift.a, BACK_ARC) }, fwd: { dur: sameRate(v - STROKE.fwd.stop) } }),
  },
  {
    id: 'haul-timing',
    title: 'Haul mistimed',
    expect: 'early: no gain; late: nothing left to pull against',
    lowConfidence: true,
    motion: 'A haul of 0.66 m at 3 m/s (0.22 s) by the line hand, with the rod hand unchanged; the level is when the haul starts, in seconds from the forward stop (-0.22 ends at the stop, the well-timed haul).',
    param: 'haul start (s from the forward stop)',
    unit: ' s',
    levels: [-0.19, -0.55, -0.44, -0.33, -0.27, -0.22, -0.11, 0, 0.1],
    show: -0.44,
    spec: () => ({}),
    lineHand: (v) => [haul(v)],
    refLineHand: [haul(-0.19)],
  },
  {
    id: 'haul-late-hard',
    title: 'Haul too hard, too late',
    expect: 'pulls the loop open after the stop',
    lowConfidence: true,
    motion: 'A harder haul, 0.66 m at 6 m/s (0.11 s), started at or after the forward stop; compared with the well-timed 3 m/s haul.',
    param: 'haul start (s from the forward stop)',
    unit: ' s',
    levels: [-0.19, 0, 0.05, 0.1, 0.2],
    show: 0.05,
    spec: () => ({}),
    lineHand: (v) => (v === -0.19 ? [haul(-0.19)] : [haul(v, 6, 0.11)]),
    refLineHand: [haul(-0.19)],
  },
  {
    id: 'shoot-early',
    title: 'Shoot released too early',
    expect: 'cast collapses',
    lowConfidence: true,
    motion: 'The line hand lets go for 0.3 s; the level is when, in seconds from the forward stop (0.05 is the well-timed release).',
    param: 'release (s from the forward stop)',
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
    motion: 'The line hand lets go for 0.3 s; the level is when, in seconds from the forward stop (0.05 is the well-timed release).',
    param: 'release (s from the forward stop)',
    unit: ' s',
    levels: [0.05, 0.15, 0.25, 0.35, 0.45],
    show: 0.35,
    spec: () => ({}),
    lineHand: (v) => [shoot(v)],
    refLineHand: [shoot(0.05)],
  },
  {
    id: 'pickup-high',
    title: 'Pickup with the tip high and slack',
    expect: 'weak back cast',
    motion: 'The rod is raised slowly to a high angle before the cast (1.0 s, then 0.6 s still), leaving a belly of slack under the tip, and the back cast starts from there with no lift; the reference lowers the tip to the water and lifts first.',
    param: 'rod angle at the start of the pickup (degrees above level)',
    unit: '°',
    levels: [-24, 15, 40, 55, 70, 85],
    show: 70,
    spec: (v) => {
      if (v === 15) return {};
      // Tip at the water: lower the rod, wait, then lift at the clean lift's rate.
      if (v < 15) return { pre: [{ dur: 1.0, a: v }, { dur: 0.6, a: v }], lift: { dur: (STROKE.lift.dur * (STROKE.lift.a - v)) / (STROKE.lift.a - 14.9) } };
      return {
        pre: [{ dur: 1.0, a: v }, { dur: 0.6, a: v }],
        lift: { dur: 0 },
        back: { dur: sameRate(STROKE.back.stop - v, BACK_ARC) },
      };
    },
    refLevel: -24,
  },
  {
    id: 'fixed-arc-more-line',
    title: 'Fixed arc, more line carried',
    expect: 'fat loop with little line, tight at a comfortable length, tailing with more',
    motion: 'The clean stroke exactly (58\u00b0 arc, 0.32 s), with more or less line out past the tip; the pause follows the clean rule (0.25 s plus 0.05 s per metre).',
    param: 'line out past the tip (m; 9 is clean)',
    unit: ' m',
    levels: [9, 5, 7, 11, 13, 15],
    show: 13,
    spec: (v) => ({ lineOut: v }),
    lineOut: (v) => v,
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
    verdict: 'reproduced',
    pattern: 'The rod bends hardest at 45% of the stroke instead of 75%, the tip path hollows, the loop is half again as tall and the fly leg drops farther below the rod leg, on all fifteen strokes.',
    key: { metric: 'tip.dipCm', label: 'tip path dip', unit: 'cm' },
  },
  creep: {
    verdict: 'reproduced-differently',
    pattern: 'The cast collapses, landing less than half as far, mainly because the short stroke leaves the tip slow; the tip path hollows only a little more and the fly leg crosses deeper on 11 of 15 strokes.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'creep-punch': {
    verdict: 'reproduced',
    pattern: 'The tip path hollows to nearly twice the clean depth and the fly leg crosses deeper below the rod leg on all fifteen strokes; the cast then collapses.',
    key: { metric: 'tip.dipCm', label: 'tip path dip', unit: 'cm' },
  },
  overpower: {
    verdict: 'not-reproduced',
    pattern: 'Counterflex and the waves in the rod leg barely grow and line tension rises instead of falling; what the sim shows instead is a hollowed tip path, a deeper tail and a fly that lands about a metre short.',
    key: { metric: 'rod.counterflexCm', label: 'counterflex', unit: 'cm' },
  },
  underpower: {
    verdict: 'reproduced',
    pattern: 'The cast shrugs off a stroke at 0.45 of clean power; at 0.3 the loop runs out of speed and the fly lands well short with the line in a heap.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'wide-arc': {
    verdict: 'reproduced',
    pattern: 'The tip travels over a dome and leaves heading steeply down, and the loop is about twice as tall on all fifteen strokes; the sim does not charge the open loop any distance.',
    key: { metric: 'line.loopHeightCm', label: 'loop height', unit: 'cm' },
  },
  'narrow-arc': {
    verdict: 'reproduced',
    pattern: 'The rod over-bends for the arc, the tip path hollows to three times the clean depth, the fly leg falls through the rod leg and the cast lands in a heap.',
    key: { metric: 'tip.dipCm', label: 'tip path dip', unit: 'cm' },
  },
  'no-stop': {
    verdict: 'reproduced',
    pattern: 'The tip path domes and the loop is about 70% taller on all fifteen strokes, but turnover does not suffer: the line lands straighter and slightly farther, which instructors would not expect.',
    key: { metric: 'line.loopHeightCm', label: 'loop height', unit: 'cm' },
  },
  'pause-short': {
    verdict: 'reproduced',
    pattern: 'The back cast is cut off 2.4 m short of straightening and the fly is cracked round at twice its clean speed; the layout is shorter on 10 of 15 strokes and longer on 5.',
    key: { metric: 'line.peakFly', label: 'fly peak speed', unit: 'm/s' },
  },
  'pause-long': {
    verdict: 'reproduced',
    pattern: 'The straightened back cast falls from 3 m to about 1 m above the water behind the caster (it touches down with 0.9 s more), and the forward cast lands about a metre short on all fifteen strokes.',
    key: { metric: 'back.lowestBehind', label: 'lowest line behind', unit: 'm up' },
  },
  'back-too-far': {
    verdict: 'reproduced',
    pattern: 'The back cast is thrown downward and the line hits the water behind the caster on all fifteen strokes; the forward loop is huge and the fly lands 3 to 4 m short.',
    key: { metric: 'back.lowestBehind', label: 'lowest line behind', unit: 'm up' },
  },
  'haul-timing': {
    verdict: 'reproduced-differently',
    pattern: 'A haul finished before the stroke is half done loses the well-timed haul\'s extra fly speed, lifts the tip path and opens the loop, but the tail it is said to cause is no deeper on 7 of 15 strokes and the fly lands no shorter.',
    key: { metric: 'line.peakFly', label: 'fly peak speed', unit: 'm/s' },
  },
  'haul-late-hard': {
    verdict: 'not-reproduced',
    pattern: 'A hard haul after the stop lands the fly farther than the well-timed haul on all fifteen strokes, with a shallower tail; the lumped line behind the tip cannot show a late haul pulling the loop open.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'shoot-early': {
    verdict: 'reproduced',
    pattern: 'Letting go 0.1 s before the stop dumps about 4 m of line through the tip while the rod is still driving it, and the cast collapses to a third of its distance on all fifteen strokes.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
  },
  'shoot-late': {
    verdict: 'reproduced',
    pattern: 'Letting go 0.35 s after the stop shoots no line at all, so the cast is the plain held cast and lands 1 to 2 m shorter than the well-timed shoot.',
    key: { metric: 'line.shot', label: 'line shot', unit: 'm' },
  },
  'pickup-high': {
    verdict: 'reproduced',
    pattern: 'With the rod already at 70 degrees the back cast has 50 degrees of arc left and reaches 7 m instead of 11.7, the line sags to 1.3 m behind, and the forward cast lands short on all fifteen strokes.',
    key: { metric: 'back.reach', label: 'back cast reach', unit: 'm (negative is behind)' },
  },
  'fixed-arc-more-line': {
    verdict: 'not-reproduced',
    pattern: 'No fat, tight, tailing progression appears: the loop is 47, 86, 87 and 44 cm tall with 5, 7, 9 and 11 m out, and at 13 m the back cast has not unrolled when the forward stroke starts, so the cast collapses.',
    key: { metric: 'line.flyX', label: 'fly lands', unit: 'm out' },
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

// The scripted motion for a freshly made rig (not yet cast; settled or not).
// Starts 0.05 s after the rig's current time from the rig's own hand. A haul
// sets the rig's strip speed, which is how hard the line hand pulls; nothing
// else on the rig is touched.
function buildFor(rig, spec, windows) {
  const h0 = { ...rig.hand };
  const t0 = rig.time + 0.05;
  const lineOut = Math.round((rig.lc[rig.tip + 1] + rig.segLen[rig.tip]) * 1e6) / 1e6;
  const c = buildCast(t0, h0, { lineOut, ...spec });
  const stop = c.marks.fwdStopNominal;
  for (const w of windows ?? []) if (w.speed) rig.o.stripSpeed = w.speed;
  return { at: (t) => (t < t0 ? h0 : c.at(t)), lineHandAt: lineHandFrom(windows, stop), stop, end: c.end, marks: c.marks, keys: c.keys, cast: c };
}

for (const f of FAULTS) {
  const found = FOUND[f.id] ?? {};
  f.pattern = found.pattern ?? '';
  f.verdict = found.verdict ?? 'not-reproduced';
  f.key = found.key ?? null;
  f.confidence = f.lowConfidence ? 'low' : 'normal';
  // Options for makeRig at the level shown (only the line-length fault has any).
  f.rigOptions = { lineOut: f.lineOut ? f.lineOut(f.show) : 9 };
  f.windows = (v = f.show) => (f.lineHand ? f.lineHand(v) : []);
  f.build = (rig, level = f.show) => buildFor(rig, f.spec(level), f.windows(level));
}

// The reference: the sim's standard overhead cast, as shipped.
export const CLEAN = {
  id: 'clean',
  title: 'The reference cast',
  motion: 'The sim\'s standard overhead cast: back stop at 1 o\'clock (120°), 0.70 s pause, forward stop at 11 o\'clock (62°), each stroke 0.32 s with 26 cm of hand travel and its speed peaking 68% of the way through.',
  pattern: 'The loop is about 90 cm tall and the fly lands 13 m out with the line 87% straight; the forward stroke starts with the back loop a third unrolled, and the trailing end of the fly leg drops about 90 cm below the rod leg on the way out.',
  verdict: 'reproduced',
  confidence: 'normal',
  rigOptions: { lineOut: 9 },
  windows: () => [],
  build: (rig) => buildFor(rig, {}, []),
};
