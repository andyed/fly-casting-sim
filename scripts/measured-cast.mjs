// Replay a measured cast: Løvoll and Borger's Cast #1, the rod's butt turned
// through the rotation their 500 frames-a-second film measured, and the sim's
// rod tip compared with the tip the film measured.
//   node scripts/measured-cast.mjs   ->  truth/measured-cast-comparison.json
// Reads truth/lovoll-borger-2006-cast-1.json (scripts/truth-lovoll-borger.mjs).
//
// Nothing in the model is changed or tuned here. The rod, line, drag and
// solver are the shipped defaults. What the article does not give is assumed,
// named in ASSUMED, and varied one at a time so each assumption's weight on
// the result is on the page. The first of these is grip travel: the film
// measured the butt's rotation and the article does not plot the hand's path.
//
// Two clocks. The input clock is the article's: t = 0 is the film's
// rod-straight position (RSP). Every timing is reported on that clock first,
// so "the sim's rod comes straight 12 ms early" is visible. Only after that
// are the curves compared with each one's own RSP at zero, which is how the
// article sets out its Table 1 and which hides that error.
import { readFileSync, writeFileSync } from 'node:fs';
import { makeRig, step, ROD_PROFILES } from '../src/rodline.js';

const TRUTH = JSON.parse(readFileSync(new URL('../truth/lovoll-borger-2006-cast-1.json', import.meta.url), 'utf8'));
const RAD = Math.PI / 180;
const r1 = (v) => Number(v.toFixed(1));
const r2 = (v) => Number(v.toFixed(2));
const r3 = (v) => Number(v.toFixed(3));

// ---- the measured input ---------------------------------------------------
// The butt angle against time, as a cubic through the plotted vertices so the
// rotation rate is continuous between film frames (the solver reads the hand
// about 46 000 times a second; straight lines between 2 ms samples would hit
// the rod with a step in rotation rate 500 times a second).
const ANGLE = TRUTH.figure1.buttAngleDeg;
const T = ANGLE.map((p) => p[0]);
const Y = ANGLE.map((p) => p[1]);
const M = Y.map((_, i) => {
  const a = Math.max(0, i - 1), b = Math.min(Y.length - 1, i + 1);
  return (Y[b] - Y[a]) / (T[b] - T[a]);
});
const T_A = T[0]; // the trace's first sample, about -0.4 s
const T_B = T[T.length - 1]; // its last, +0.15 s
function measuredAngle(t) {
  if (t <= T_A) return Y[0];
  if (t >= T_B) return Y[Y.length - 1];
  let lo = 0, hi = T.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= t) lo = mid; else hi = mid; }
  const h = T[hi] - T[lo], u = (t - T[lo]) / h;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * Y[lo] + (u3 - 2 * u2 + u) * h * M[lo] + (-2 * u3 + 3 * u2) * Y[hi] + (u3 - u2) * h * M[hi];
}
const ANGLE_AT_RSP = measuredAngle(0);

// The hand's path, tracked in the film itself (truth/lovoll-borger-2006-cast-1-grip.json):
// [t, x forward, y up, vx, vy] every 2 ms, metres from where the hand is at the trace's first sample.
const GRIP = JSON.parse(readFileSync(new URL('../truth/lovoll-borger-2006-cast-1-grip.json', import.meta.url), 'utf8')).path;
function filmGrip(t, scale) {
  const n = GRIP.length;
  if (t <= GRIP[0][0]) return null;
  if (t >= GRIP[n - 1][0]) return [GRIP[n - 1][1] * scale, GRIP[n - 1][2] * scale];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (GRIP[mid][0] <= t) lo = mid; else hi = mid; }
  const a = GRIP[lo], b = GRIP[hi], h = b[0] - a[0], u = (t - a[0]) / h, u2 = u * u, u3 = u2 * u;
  const H = (p0, m0, p1, m1) => (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * m1;
  return [H(a[1], a[3], b[1], b[3]) * scale, H(a[2], a[4], b[2], b[4]) * scale];
}

// ---- what the article does not give ----------------------------------------
// The nominal replay. None of these was chosen by looking at the outcome; each
// has a reason beside it and a row in the sensitivity table.
const ASSUMED = {
  // Grip travel: how far the hand moves during the stroke, m. The article
  // says the hand translates and that its speed peaks before the rotation's
  // (MAV), and gives no path. 0.4 m is a middling overhead stroke.
  gripTravel: 0.4,
  // When the hand travels. 'early': a smooth move from the first sample to
  // 0.05 s before RSP, fastest at its middle (0.225 s before RSP, ahead of
  // MAV at 0.148 s, as the article says). 'rotation': the hand moves in
  // step with the rotation, so its speed peaks at MAV.
  gripTiming: 'early',
  gripPathDeg: 0, // direction of the hand's travel above level
  // The plotted angle rises from 40 to 123 degrees through the forward
  // stroke. Taken as measured from the level line behind the caster, so the
  // sim's angle (from the forward level line) is 180 minus it, plus this.
  angleOffsetDeg: 0,
  // The back cast, at the first sample: the line straight and at rest in the
  // air, running back from the rod tip at this angle above level.
  backLineDeg: 0,
  // How fast that line is still travelling back, away from the caster, m/s. 0 is a back cast that has
  // straightened and stopped; a forward stroke begun before the back cast is spent meets a line still moving.
  backLineSpeed: 0,
  // The trace starts with the butt already turning at about 75 deg/s. The
  // replay starts earlier with the rod straight and still, and brings the
  // rotation up to that rate over this many seconds.
  preRoll: 0.2,
  lineOut: 10, // m of fly line past the tip ("10 meters of line, plus leader")
  leader: 2.7, // m; the article gives no leader length
  eiScale: 1, // the sim's rod is fitted to another 9 ft 5-weight, not to the Sage or the T&T
  handHeight: 1.5, // m above the floor
  substeps: 48, // the shipped solver setting
};

function handScript(A) {
  const D = A.gripTravel;
  const phi = A.gripPathDeg * RAD;
  const w0 = M[0]; // deg/s at the first sample
  const t0 = T_A - A.preRoll;
  const angleDeg = (t) => {
    if (t >= T_A) return measuredAngle(t);
    const u = Math.max(0, (t - t0) / A.preRoll);
    // Rotation rate w0 * (3u^2 - 2u^3); the angle is its integral back from the first sample.
    return Y[0] - w0 * A.preRoll * (0.5 - u * u * u + (u * u * u * u) / 2);
  };
  const travel = (t) => {
    if (D === 0) return 0;
    if (A.gripTiming === 'rotation') return (D * (angleDeg(t) - Y[0])) / (ANGLE_AT_RSP - Y[0]);
    // 'late': the hand starts 0.3 s before RSP and is fastest 0.1 s before it, after the rotation's peak.
    // 'through': the hand keeps travelling through RSP, fastest 0.05 s before it and stopping 0.1 s after.
    // Both go against the article's remark that the hand's speed peaks first; they are here to see what it costs.
    const [ta, tb] = A.gripTiming === 'late' ? [-0.3, 0.1] : A.gripTiming === 'through' ? [-0.2, 0.1] : [T_A, -0.05];
    const u = Math.min(1, Math.max(0, (t - ta) / (tb - ta)));
    return D * (10 * u ** 3 - 15 * u ** 4 + 6 * u ** 5);
  };
  if (A.gripTiming === 'film') {
    // The tracked path. Before its first sample the hand is brought up to the speed it has there, like the rotation.
    const g0 = GRIP[0], k = A.gripScale ?? 1;
    return {
      t0,
      at: (t) => {
        let p = filmGrip(t, k);
        if (!p) { const u = Math.max(0, (t - t0) / A.preRoll), f = A.preRoll * (0.5 - u * u * u + (u * u * u * u) / 2); p = [(g0[1] - g0[3] * f) * k, (g0[2] - g0[4] * f) * k]; }
        return { x: p[0], y: A.handHeight + p[1], a: Math.PI - (angleDeg(t) + A.angleOffsetDeg) * RAD };
      },
    };
  }
  const at = (t) => {
    const s = travel(t);
    return { x: s * Math.cos(phi), y: A.handHeight + s * Math.sin(phi), a: Math.PI - (angleDeg(t) + A.angleOffsetDeg) * RAD };
  };
  return { at, t0 };
}

// ---- one replay --------------------------------------------------------------
const HZ = 1000;
function replay(over = {}, model = {}) {
  const A = { ...ASSUMED, ...over };
  // `model` holds changes to the model itself (the probes at the bottom), kept apart from the cast's assumptions.
  const r = makeRig({ lineOut: A.lineOut, leader: A.leader, eiScale: A.eiScale, substeps: A.substeps, hand: { x: 0, y: A.handHeight }, ...model });
  const L = r.o.rodLength;
  const { at, t0 } = handScript(A);
  // Start: rod straight along the butt's angle, line straight back from the tip, all at rest.
  const h0 = at(t0);
  r.hand = { ...h0 };
  const { x, y, vx, vy, segLen, tip, n } = r;
  x[0] = h0.x; y[0] = h0.y;
  for (let i = 1; i <= tip; i++) { x[i] = x[i - 1] + Math.cos(h0.a) * segLen[i - 1]; y[i] = y[i - 1] + Math.sin(h0.a) * segLen[i - 1]; }
  const bl = A.backLineDeg * RAD;
  for (let i = tip + 1; i < n; i++) { x[i] = x[i - 1] - Math.cos(bl) * segLen[i - 1]; y[i] = y[i - 1] + Math.sin(bl) * segLen[i - 1]; }
  vx.fill(0); vy.fill(0);
  for (let i = tip + 1; i < n; i++) { vx[i] = -Math.cos(bl) * A.backLineSpeed; vy[i] = Math.sin(bl) * A.backLineSpeed; }
  r.tipForce.x = 0; r.tipForce.y = 0;
  // The rig's clock runs from 0; the input clock is rig time + t0.
  const S = [];
  let next = t0;
  const line = tip + 3; // the node about 0.45 m past the tip, for the article's first line marker
  const hand = (tr) => {
    const t = tr + t0;
    const hp = at(t);
    if (t >= next) {
      next = t + 1 / HZ;
      const defl = Math.cos(hp.a) * (y[tip] - hp.y) - Math.sin(hp.a) * (x[tip] - hp.x);
      S.push({ t, x: x[tip], y: y[tip], lx: x[line], ly: y[line], defl, chord: Math.hypot(x[tip] - hp.x, y[tip] - hp.y) });
    }
    return hp;
  };
  while (r.time + t0 < T_B) step(r, 1 / 60, hand);
  let finite = true;
  for (let i = 0; i < S.length; i++) {
    const a = S[Math.max(0, i - 1)], b = S[Math.min(S.length - 1, i + 1)];
    S[i].v = Math.hypot(b.x - a.x, b.y - a.y) / (b.t - a.t); // tip speed over 2 ms, the film's frame interval
    S[i].lv = Math.hypot(b.lx - a.lx, b.ly - a.ly) / (b.t - a.t);
    if (!Number.isFinite(S[i].v)) finite = false;
  }
  // The butt's rotation rate and the rigid lever's tip speed, from the script alone.
  const e = 1e-4;
  const lever = (t) => { const p = at(t); return [p.x + L * Math.cos(p.a), p.y + L * Math.sin(p.a)]; };
  for (const s of S) {
    s.w = (-(at(s.t + e).a - at(s.t - e).a) / (2 * e)) / RAD;
    const p = lever(s.t - e), q = lever(s.t + e);
    s.vl = Math.hypot(q[0] - p[0], q[1] - p[1]) / (2 * e);
    const hp = at(s.t - e), hq = at(s.t + e);
    s.vh = Math.hypot(hq.x - hp.x, hq.y - hp.y) / (2 * e);
  }
  const stroke = S.filter((s) => s.t >= T_A);
  const argmax = (a, f) => a.reduce((m, s) => (f(s) > f(m) ? s : m), a[0]);
  const load = argmax(stroke.filter((s) => s.t <= 0.05), (s) => s.defl);
  const rsp = stroke.find((s) => s.t > load.t && s.defl <= 0) ?? null;
  if (!rsp || !finite) return { assumed: A, failed: !finite ? 'not finite' : 'the rod never came straight', S };
  const before = stroke.filter((s) => s.t <= rsp.t);
  const mav = argmax(stroke, (s) => s.w);
  const mcl = argmax(before, (s) => -s.chord);
  const after = stroke.filter((s) => s.t >= rsp.t);
  const mcf = argmax(after.filter((s) => s.t < rsp.t + 0.12), (s) => -s.defl);
  const peak = argmax(stroke.filter((s) => s.t <= rsp.t + 0.05), (s) => s.v);
  const ils = argmax(stroke, (s) => s.vl);
  const linePeak = argmax(stroke, (s) => s.lv);
  const atT = (t) => S.reduce((m, s) => (Math.abs(s.t - t) < Math.abs(m.t - t) ? s : m));
  return {
    assumed: A,
    S,
    // Input clock: seconds from the film's RSP.
    events: {
      MAV: { t: r3(mav.t), rate: r1(mav.w), tip: r2(mav.v) },
      MCL: { t: r3(mcl.t), tip: r2(mcl.v), chord: r3(mcl.chord) },
      RSP: { t: r3(rsp.t), tip: r2(rsp.v), chord: r3(rsp.chord) },
      MCF: { t: r3(mcf.t), tip: r2(mcf.v), counterflex: r3(-mcf.defl) },
      peakTip: { t: r3(peak.t), tip: r2(peak.v) },
      peakLine: { t: r3(linePeak.t), speed: r2(linePeak.lv) },
      ILS: { t: r3(ils.t), speed: r2(ils.vl) },
    },
    peakHandSpeed: r2(Math.max(...stroke.map((s) => s.vh))),
    deepestBend: r3(load.defl),
    // The sim's tip speed at the film's event times, on the input clock.
    tipAtFilmTimes: Object.fromEntries(['MAV', 'MCL', 'MAV/2', 'RSP', 'MCF'].map((k) => [k, r2(atT(TRUTH.table[k].t).v)])),
  };
}

// ---- compare with the film ------------------------------------------------------
const FILM_TIP = TRUTH.figure2.tipSpeedMS;
const FILM_CHORD = TRUTH.figure1.chordM;
const filmAt = (s, t) => s.reduce((m, p) => (Math.abs(p[0] - t) < Math.abs(m[0] - t) ? p : m))[1];
const filmPeak = FILM_TIP.reduce((m, p) => (p[1] > m[1] ? p : m));
const FILM = {
  // Table 1, Cast #1 (times to 1 ms, speeds to whole m/s), and the same events read from the figures.
  table: TRUTH.table,
  figure: {
    tipAt: Object.fromEntries(['MAV', 'MCL', 'MAV/2', 'RSP', 'MCF'].map((k) => [k, filmAt(FILM_TIP, TRUTH.table[k].t)])),
    peakTip: { t: filmPeak[0], tip: filmPeak[1] },
    peakRate: Math.max(...TRUTH.figure1.angularVelocityDegS.map((p) => p[1])),
    chordAtRsp: filmAt(FILM_CHORD, 0),
    chordMin: Math.min(...FILM_CHORD.map((p) => p[1])),
  },
};
FILM.figure.chordGain = r3(FILM.figure.chordAtRsp - FILM.figure.chordMin);

function compare(run) {
  if (run.failed) return { failed: run.failed };
  const E = run.events;
  const tb = TRUTH.table;
  const simAt = (t) => run.S.reduce((m, s) => (Math.abs(s.t - t) < Math.abs(m.t - t) ? s : m)).v;
  const rmsOver = (shift, lo, hi) => {
    let sum = 0, k = 0;
    for (const [t, v] of FILM_TIP) {
      if (t < lo || t > hi) continue;
      const d = simAt(t + shift) - v;
      sum += d * d; k++;
    }
    return r2(Math.sqrt(sum / k));
  };
  return {
    // 1. Timing on the input clock, ms. + means the sim's event comes later than the film's.
    timingMs: {
      MCL: Math.round((E.MCL.t - tb.MCL.t) * 1000),
      RSP: Math.round(E.RSP.t * 1000),
      MCF: Math.round((E.MCF.t - tb.MCF.t) * 1000),
      peakTip: Math.round((E.peakTip.t - FILM.figure.peakTip.t) * 1000),
    },
    // Intervals between the sim's own events against the film's, ms.
    intervalMs: {
      'MCL to RSP': { sim: Math.round((E.RSP.t - E.MCL.t) * 1000), film: Math.round(-tb.MCL.t * 1000) },
      'RSP to MCF': { sim: Math.round((E.MCF.t - E.RSP.t) * 1000), film: Math.round(tb.MCF.t * 1000) },
      'peak tip to RSP': { sim: Math.round((E.RSP.t - E.peakTip.t) * 1000), film: Math.round(-FILM.figure.peakTip.t * 1000) },
    },
    // 2. Tip speed, m/s: the sim at the film's event times (input clock), and at its own events.
    tipAtFilmTimes: Object.fromEntries(Object.entries(run.tipAtFilmTimes).map(([k, v]) => [k, { sim: v, table: tb[k].tip, figure: FILM.figure.tipAt[k], error: r2(v - FILM.figure.tipAt[k]) }])),
    tipAtOwnEvents: { MCL: E.MCL.tip, RSP: E.RSP.tip, MCF: E.MCF.tip, peak: E.peakTip.tip },
    peakTip: { sim: E.peakTip.tip, figure: FILM.figure.peakTip.tip, error: r2(E.peakTip.tip - FILM.figure.peakTip.tip) },
    peakLine: { sim: E.peakLine.speed, figure: Math.max(...TRUTH.figure2.lineSpeedMS.map((p) => p[1])) },
    // 3. Whole curve, RMS m/s: on the input clock, then with each RSP at zero.
    curveRms: {
      inputClock: rmsOver(0, -0.278, 0.14),
      toRsp: rmsOver(0, -0.278, 0),
      afterRsp: rmsOver(0, 0, 0.14),
      alignedAtRsp: rmsOver(E.RSP.t, -0.278, Math.min(0.14, 0.14 - E.RSP.t)),
    },
    // The butt alone: the rigid lever, which the film's Table 1 also gives (19 m/s at -0.148 s).
    lever: { sim: E.ILS.speed, t: E.ILS.t, table: tb.ILS.tip, peakHandSpeed: run.peakHandSpeed },
    chordGain: { sim: r3(E.RSP.chord - E.MCL.chord), figure: FILM.figure.chordGain },
    counterflexM: E.MCF.counterflex,
    deepestBendM: run.deepestBend,
  };
}

const RUNS = [
  ['nominal', {}],
  // Grip travel, the assumption the roadmap names first.
  ['no grip travel', { gripTravel: 0 }],
  ['grip 0.2 m, early', { gripTravel: 0.2 }],
  ['grip 0.6 m, early', { gripTravel: 0.6 }],
  ['grip 0.2 m, with rotation', { gripTravel: 0.2, gripTiming: 'rotation' }],
  ['grip 0.4 m, with rotation', { gripTiming: 'rotation' }],
  ['grip 0.6 m, with rotation', { gripTravel: 0.6, gripTiming: 'rotation' }],
  ['grip path 15 deg down', { gripPathDeg: -15 }],
  ['grip path 15 deg up', { gripPathDeg: 15 }],
  ['grip 0.4 m, late', { gripTiming: 'late' }],
  ['grip 0.6 m, late', { gripTravel: 0.6, gripTiming: 'late' }],
  ['grip 0.4 m, through RSP', { gripTiming: 'through' }],
  ['grip 0.6 m, through RSP', { gripTravel: 0.6, gripTiming: 'through' }],
  // The back cast's line still moving when the replay starts.
  ['back line moving 3 m/s', { backLineSpeed: 3 }],
  ['back line moving 6 m/s', { backLineSpeed: 6 }],
  ['no travel, back line 6 m/s', { gripTravel: 0, backLineSpeed: 6 }],
  ['late 0.4 m, back line 6 m/s', { gripTiming: 'late', backLineSpeed: 6 }],
  // The hand's path as tracked in the film, with the angle's zero as the tracking puts it (6 degrees).
  ['film hand path', { gripTiming: 'film', angleOffsetDeg: 6, handHeight: 2.0 }],
  ['film path, angle zero as assumed', { gripTiming: 'film', handHeight: 2.0 }],
  ['film path, scale -3%', { gripTiming: 'film', angleOffsetDeg: 6, handHeight: 2.0, gripScale: 0.97 }],
  ['film path, scale +3%', { gripTiming: 'film', angleOffsetDeg: 6, handHeight: 2.0, gripScale: 1.03 }],
  ['film path, back line 3 m/s', { gripTiming: 'film', angleOffsetDeg: 6, handHeight: 2.0, backLineSpeed: 3 }],
  ['film path, back line 6 m/s', { gripTiming: 'film', angleOffsetDeg: 6, handHeight: 2.0, backLineSpeed: 6 }],
  ['film path, back cast 10 deg up', { gripTiming: 'film', angleOffsetDeg: 6, handHeight: 2.0, backLineDeg: 10 }],
  ['film path, 96 substeps', { gripTiming: 'film', angleOffsetDeg: 6, handHeight: 2.0, substeps: 96 }],
  // The other things the article does not give, one at a time.
  ['angle zero +10 deg', { angleOffsetDeg: 10 }],
  ['angle zero -10 deg', { angleOffsetDeg: -10 }],
  ['back cast 10 deg above level', { backLineDeg: 10 }],
  ['back cast 10 deg below level', { backLineDeg: -10 }],
  ['pre-roll 0.1 s', { preRoll: 0.1 }],
  ['pre-roll 0.3 s', { preRoll: 0.3 }],
  ['rod 1.5 times as stiff', { eiScale: 1.5 }],
  ['leader 2.3 m', { leader: 2.3 }],
  // Not an assumption about the cast: the solver at twice its substeps.
  ['solver, 96 substeps', { substeps: 96 }],
];

const results = [];
for (const [name, over] of RUNS) {
  const run = replay(over);
  results.push({ name, changed: over, ...compare(run), events: run.events, series: name === 'nominal' ? run.S.filter((_, i) => i % 2 === 0).map((s) => [r3(s.t), r2(s.v), r2(s.vl), r3(s.chord), r1(s.w), r2(s.lv)]) : undefined });
}

// ---- model probes ---------------------------------------------------------------
// Which of the model's guessed values move the timing the replay gets wrong.
// These are not fits and nothing here is adopted: each row changes one model
// value and reports what moves. Run on the nominal replay and on the replay
// with no grip travel (the one whose rigid lever matches the film's 19 m/s).
const E = ROD_PROFILES.ekander;
const heavier = (add) => ({ ...E, mu: E.mu.map(([d, m]) => [d, d <= 2.055 ? m + add : m]) }); // extra mass per metre on the top three sections
const PROBES = [
  ['as shipped', {}],
  ['guide friction 0', { guideMu: 0 }],
  ['guide friction 0.3', { guideMu: 0.3 }],
  ['guide friction 0.6', { guideMu: 0.6 }],
  ['line hand: one lump', { runningLine: false, releaseCarry: false }],
  ['+1 g/m riding on the rod', { rod: heavier(0.001) }],
  ['+2 g/m riding on the rod', { rod: heavier(0.002) }],
  ['rod damping 0.006 s', { rodDamping: 0.006 }],
  ['rod damping 0.003 s', { rodDamping: 0.003 }],
  ['rod damping 0.001 s', { rodDamping: 0.001 }],
  ['rod 0.75 times as stiff', { eiScale: 0.75 }],
  ['line 15% heavier', { lineMu: 0.00106 * 1.15, lineTipMu: 0.0004 * 1.15 }],
  ['drag across the line halved', { cn: 0.5 }],
  ['drag across the line doubled', { cn: 2 }],
];
const probes = [];
for (const [base, over] of [['nominal', {}], ['no grip travel', { gripTravel: 0 }]]) {
  for (const [name, model] of PROBES) {
    const run = replay(over, model);
    const c = compare(run);
    probes.push({ base, name, model: name.includes('riding') ? { rodMuAdded: name.slice(0, 6) } : model, ...c, events: run.events });
  }
}

const OUT = {
  truth: 'truth/lovoll-borger-2006-cast-1.json',
  what: 'The shipped model, its rod butt turned through the film’s measured rotation. No model value was tuned to the film.',
  assumed: ASSUMED,
  film: FILM,
  // The source disagrees with itself at RSP: Table 1 gives 24 m/s, and the article's own Figure 2 reads
  // 21.6 m/s at t = 0 and peaks at 23.7 m/s 0.010 s earlier. Errors below are against the figure.
  sourceNote: 'Table 1 gives the tip 24 m/s at RSP. Figure 2 of the same cast reads 21.6 m/s at t = 0 and peaks at 23.7 m/s at -0.010 s. Speed errors here are against the figure.',
  runs: results,
  probes,
};
writeFileSync(new URL('../truth/measured-cast-comparison.json', import.meta.url), JSON.stringify(OUT));

const pad = (s, w) => String(s).padEnd(w);
const num = (v, w = 7) => String(v).padStart(w);
console.log(`film (figure): tip at MAV ${FILM.figure.tipAt.MAV}, MCL ${FILM.figure.tipAt.MCL}, RSP ${FILM.figure.tipAt.RSP}, MCF ${FILM.figure.tipAt.MCF}; peak ${FILM.figure.peakTip.tip} at ${FILM.figure.peakTip.t} s; lever 19 (table); chord gain ${FILM.figure.chordGain} m`);
console.log(`film (table):  MAV -0.148 s 15 | MCL -0.093 s 18 | RSP 0 s 24 | MCF +0.058 s 5\n`);
console.log(pad('run', 30) + ' timing on input clock, ms     | sim tip m/s at film times    | peak   | curve RMS m/s        | lever  chord');
console.log(pad('', 30) + '    MCL    RSP    MCF   peak |    MAV    MCL    RSP    MCF |    tip |  input   <RSP   >RSP  align |   m/s   gain');
for (const r of results) {
  if (r.failed) { console.log(pad(r.name, 30) + ' ' + r.failed); continue; }
  const t = r.timingMs, v = r.tipAtFilmTimes, c = r.curveRms;
  console.log(pad(r.name, 30) + num(t.MCL) + num(t.RSP) + num(t.MCF) + num(t.peakTip) + ' |' + num(v.MAV.sim) + num(v.MCL.sim) + num(v.RSP.sim) + num(v.MCF.sim) + ' |' + num(r.peakTip.sim) + ' |' + num(c.inputClock) + num(c.toRsp) + num(c.afterRsp) + num(c.alignedAtRsp) + ' |' + num(r.lever.sim, 6) + num(r.chordGain.sim));
}

console.log('\nmodel probes (one model value changed; nothing adopted)');
console.log(pad('base / probe', 46) + '    MCL    RSP    MCF   peak |    MAV    MCL    RSP    MCF |    tip |  input   <RSP   >RSP  align | MAV>MCL MCL>RSP RSP>MCF  cflex m');
console.log(pad('film', 46) + '                             |' + num(FILM.figure.tipAt.MAV) + num(FILM.figure.tipAt.MCL) + num(FILM.figure.tipAt.RSP) + num(FILM.figure.tipAt.MCF) + ' |' + num(FILM.figure.peakTip.tip) + ' |                             |' + num(55, 8) + num(93, 8) + num(58, 8));
for (const r of probes) {
  if (r.failed) { console.log(pad(r.base + ' / ' + r.name, 46) + ' ' + r.failed); continue; }
  const t = r.timingMs, v = r.tipAtFilmTimes, c = r.curveRms, e = r.events;
  console.log(pad(r.base + ' / ' + r.name, 46) + num(t.MCL) + num(t.RSP) + num(t.MCF) + num(t.peakTip) + ' |' + num(v.MAV.sim) + num(v.MCL.sim) + num(v.RSP.sim) + num(v.MCF.sim) + ' |' + num(r.peakTip.sim) + ' |' + num(c.inputClock) + num(c.toRsp) + num(c.afterRsp) + num(c.alignedAtRsp) + ' |' + num(Math.round((e.MCL.t - e.MAV.t) * 1000), 8) + num(r.intervalMs['MCL to RSP'].sim, 8) + num(r.intervalMs['RSP to MCF'].sim, 8) + num(r.counterflexM, 8));
}
