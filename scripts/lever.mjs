// How much of the rod tip's speed is the lever and how much the bend: the
// standard cast's forward stroke set out the way Løvoll and Borger set out
// their four filmed casts ("The Rod & The Cast", Table 1 and Table 2).
//   node scripts/lever.mjs   ->  essay/lever.json
// Deterministic: fixed 1/60 s frames, the standard cast at 9 m of line. Run
// scripts/casts.mjs first if the cast has changed: the event table is read
// from its record of the fifteen strokes. No solver change: the
// tip and the grip are read inside the hand callback, 1000 times a second.
//
// Events, all timed against the rod-straight position (RSP = 0):
//   MAV    the butt's rotation rate peaks
//   MCL    the chord (grip to tip) is shortest: the deepest bend
//   MAV/2  the butt's rotation rate has fallen to half its peak
//   RSP    the tip crosses the butt's line: the rod is straight
//   MCF    the tip is farthest past straight: maximum counterflex
//   ILS    the ideal rigid lever's tip speed peaks. The ideal rigid lever is
//          a straight line as long as the rod, moved exactly as the grip is
//          moved (its position and its angle). It is kinematics only.
import { readFileSync, writeFileSync } from 'node:fs';
import { makeRig, step, lineOutOf, layOut } from '../src/rodline.js';
import { standardCast, standardStart, standardOptions, standardVersion } from '../src/standard.js';

const HZ = 1000; // samples a second
const r3 = (v) => Number(v.toFixed(3));
const r2 = (v) => Number(v.toFixed(2));
const r1 = (v) => Number(v.toFixed(1));

function run(castOpts = {}) {
  const r = makeRig({});
  const L = r.o.rodLength;
  const h0 = standardStart(r.o.hand, lineOutOf(r));
  r.hand = { ...h0 };
  layOut(r);
  for (let f = 0; f < 90; f++) step(r, 1 / 60, () => h0);
  const t0 = r.time + 0.05;
  const c = standardCast(t0, r.o.hand, { lineOut: lineOutOf(r), ...castOpts });
  const { fwdStart, fwd: stop } = c.stops;
  const { tip } = r;
  const S = [];
  let next = fwdStart - 0.02;
  const at = (t) => {
    const hp = t < t0 ? h0 : c.at(t);
    if (t >= next && t <= stop + 0.5) {
      next = t + 1 / HZ;
      // The tip's offset across the butt's line: + while the tip trails the stroke.
      const defl = Math.cos(hp.a) * (r.y[tip] - hp.y) - Math.sin(hp.a) * (r.x[tip] - hp.x);
      S.push({ t, x: r.x[tip], y: r.y[tip], defl, chord: Math.hypot(r.x[tip] - hp.x, r.y[tip] - hp.y) });
    }
    return hp;
  };
  while (r.time < stop + 0.55) step(r, 1 / 60, at);

  // Tip speed of the bending rod: central difference over 2 ms.
  const K = 1;
  for (let i = 0; i < S.length; i++) {
    const a = S[Math.max(0, i - K)];
    const b = S[Math.min(S.length - 1, i + K)];
    S[i].v = Math.hypot(b.x - a.x, b.y - a.y) / (b.t - a.t);
  }
  // The butt's rotation rate (deg/s, + on the forward stroke) and the ideal
  // rigid lever's tip speed, both from the grip's script.
  const e = 1e-4;
  const lever = (t) => { const p = c.at(t); return [p.x + L * Math.cos(p.a), p.y + L * Math.sin(p.a)]; };
  for (const s of S) {
    s.w = (-(c.at(s.t + e).a - c.at(s.t - e).a) / (2 * e)) * (180 / Math.PI);
    const p = lever(s.t - e), q = lever(s.t + e);
    s.vl = Math.hypot(q[0] - p[0], q[1] - p[1]) / (2 * e);
  }

  const stroke = S.filter((s) => s.t >= fwdStart);
  const argmax = (a, f) => a.reduce((m, s) => (f(s) > f(m) ? s : m), a[0]);
  let load = stroke[0];
  for (const s of stroke) if (s.t <= stop + 0.05 && s.defl > load.defl) load = s;
  const rsp = stroke.find((s) => s.t > load.t && s.defl <= 0);
  const before = stroke.filter((s) => s.t <= rsp.t);
  const mav = argmax(before, (s) => s.w);
  const half = before.find((s) => s.t > mav.t && s.w <= mav.w / 2) ?? null;
  const mcl = argmax(before, (s) => -s.chord);
  const mcf = argmax(stroke.filter((s) => s.t >= rsp.t && s.t < rsp.t + 0.35), (s) => -s.defl);
  const ils = argmax(stroke.filter((s) => s.t <= stop + 0.1), (s) => s.vl);
  const peak = argmax(stroke.filter((s) => s.t <= rsp.t + 0.1), (s) => s.v);
  const ev = (s) => (s ? { t: r3(s.t - rsp.t), v: r2(s.v), pct: r1((100 * s.v) / rsp.v) } : null);
  const events = {
    MAV: { ...ev(mav), rate: r1(mav.w) },
    MCL: { ...ev(mcl), chord: r3(mcl.chord) },
    'MAV/2': ev(half),
    RSP: { ...ev(rsp), chord: r3(rsp.chord) },
    MCF: { ...ev(mcf), chord: r3(mcf.chord) },
    // The lever's own peak speed, and it as a percentage of the bending rod's tip speed at RSP.
    ILS: { t: r3(ils.t - rsp.t), v: r2(ils.vl), pct: r1((100 * ils.vl) / rsp.v) },
  };
  // How fast the tip's speed is changing at each event (m/s per s, over 6 ms),
  // for the cross-check's tolerance.
  const slope = (s) => { const i = S.indexOf(s); const a = S[Math.max(0, i - 3)], b = S[Math.min(S.length - 1, i + 3)]; return Math.abs(b.v - a.v) / (b.t - a.t); };
  const slopes = { MAV: slope(mav), MCL: slope(mcl), 'MAV/2': half ? slope(half) : 0, RSP: slope(rsp), MCF: slope(mcf), ILS: 0 };
  return {
    events,
    slopes,
    peakTip: { t: r3(peak.t - rsp.t), v: r2(peak.v) },
    strokeStart: r3(fwdStart - rsp.t), stop: r3(stop - rsp.t), rodLength: L,
    // Every 5 ms, for the figure: time from RSP, the bending rod's tip speed,
    // the rigid lever's, the chord and the butt's rotation rate.
    series: S.filter((_, i) => i % 5 === 0).map((s) => [r3(s.t - rsp.t), r2(s.v), r2(s.vl), r3(s.chord), r1(s.w)]),
  };
}

// The event table comes from the casts record (scripts/casts.mjs writes it from
// runCaster in src/caster-run.js, over the same fifteen strokes), so the essay
// and the cast versions page quote one computation. This script's own run
// supplies the curves for the figure and is checked against the record.
const VERSION = standardVersion(9);
const REC = JSON.parse(readFileSync(new URL(`../casts/${VERSION}/9m.json`, import.meta.url), 'utf8'));
const KEYS = { MAV: ['lbMavT', 'lbMavTip', 'lbMavPct'], MCL: ['lbMclT', 'lbMclTip', 'lbMclPct'], 'MAV/2': ['lbHalfT', 'lbHalfTip', 'lbHalfPct'], RSP: [null, 'lbRspTip', null], MCF: ['lbMcfT', 'lbMcfTip', null], ILS: ['lbIlsT', 'lbIlsSpeed', 'lbIlsPct'] };
const stat = (k, d) => { const e = REC.events[k]; return { plain: Number(e.plain.toFixed(d)), min: Number(e.min.toFixed(d)), max: Number(e.max.toFixed(d)), mean: Number(e.mean.toFixed(d)) }; };
const zero = { plain: 0, min: 0, max: 0, mean: 0 };
const hundred = { plain: 100, min: 100, max: 100, mean: 100 };
const events = {};
const family = {};
for (const [name, [kt, kv, kp]] of Object.entries(KEYS)) {
  const t = kt ? stat(kt, 3) : zero;
  const v = stat(kv, 2);
  const pct = name === 'RSP' ? hundred : kp ? stat(kp, 1) : null;
  events[name] = { t: t.plain, v: v.plain, pct: pct ? pct.plain : null };
  family[name] = { t, v, pct };
}
family.peakTip = { t: stat('lbMaxTipT', 3) };
// Chord (hand to tip) as a share of the straight rod, at the deepest bend and at maximum counterflex.
family.chordPct = { MCL: stat('lbMclChordPct', 1), MCF: stat('lbMcfChordPct', 1) };
const M = REC.measures;
family.rate = { plain: r1(M.rotPeak.plain), min: r1(M.rotPeak.min), max: r1(M.rotPeak.max), mean: r1(M.rotPeak.mean) };

const base = run();
// This run samples at 1000 Hz and differences the tip over 2 ms; the record
// samples at 480 Hz. The two must agree to within 4 ms, and in tip speed to
// within 0.4 m/s plus what the tip's speed changes in one sample of the
// record (1/480 s) at that event, or one of them has changed. Only maximum
// counterflex needs the second term: the tip is shedding about 250 m/s every
// second there, so the two sample grids read it a few tenths apart.
const diffs = {};
let bad = false;
for (const name of Object.keys(KEYS)) {
  const dt = Math.abs(base.events[name].t - events[name].t);
  const dv = Math.abs(base.events[name].v - events[name].v);
  const tolV = 0.4 + base.slopes[name] / 480;
  diffs[name] = { dt: r3(dt), dv: r2(dv), tolV: r2(tolV) };
  if (dt > 0.004 || dv > tolV) bad = true;
}

// Løvoll and Borger's four casts, transcribed from Table 1 of the reprint in
// The Loop, Fall 2025 (FFI Fly Casting Mechanics Team, Appendix B). Unhauled,
// 9 ft 5-weight rods, 10 m of fly line plus leader past the tip, 500 frames a
// second. Tip speeds are rounded to whole m/s in the source. `pct` is their
// Table 2: tip speed as a percentage of its speed at RSP.
const published = {
  source: 'Løvoll & Borger, The Rod & The Cast (2006), Tables 1 and 2, as reprinted in The Loop, Fall 2025',
  casts: 4,
  MAV: { t: [-0.148, -0.118, -0.159, -0.117], v: [15, 14, 13, 14], pct: [62, 64, 59, 55] },
  MCL: { t: [-0.093, -0.074, -0.089, -0.072], v: [18, 18, 18, 20], pct: [77, 80, 83, 76] },
  'MAV/2': { t: [-0.081, -0.068, -0.086, -0.059], v: [19, 18, 18, 21], pct: [79, 81, 84, 80] },
  RSP: { t: [0, 0, 0, 0], v: [24, 22, 22, 26], pct: [100, 100, 100, 100] },
  MCF: { t: [0.058, 0.05, 0.06, 0.048], v: [5, 5, 6, 7], pct: null },
  ILS: { t: [-0.148, -0.122, -0.162, -0.118], v: [19, 19, 20, 22], pct: [83, 84, 89, 84] },
};

const o = standardOptions(9);
const F = {
  cast: { version: VERSION, record: `casts/${VERSION}/9m.json`, lineOut: 9, leader: 2.7, power: Number(o.power.toFixed(3)), pause: Number(o.pause.toFixed(3)), strokes: REC.events.lbMavT.n },
  // base.events: the plain stroke, from the record. base.series: this script's own run of it.
  base: { events, peakTip: { t: family.peakTip.t.plain }, strokeStart: base.strokeStart, stop: base.stop, rodLength: base.rodLength, forwardStrokeS: Number(REC.stroke.forwardStrokeS.toFixed(3)), arcDeg: r1(REC.stroke.forwardArcDeg), handTravelCm: r1(REC.stroke.forwardHandTravelCm), series: base.series },
  family,
  check: { against: 'this script\u2019s own 1000 Hz run of the plain stroke', diffs },
  published,
};
writeFileSync(new URL('../essay/lever.json', import.meta.url), JSON.stringify(F));
console.log(JSON.stringify({ ...F, base: { ...F.base, series: undefined }, published: undefined }, null, 1));
if (bad) { console.error('lever.mjs: this run and the casts record disagree beyond tolerance; see check.diffs'); process.exit(1); }
