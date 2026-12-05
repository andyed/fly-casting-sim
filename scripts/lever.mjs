// How much of the rod tip's speed is the lever and how much the bend: the
// standard cast's forward stroke set out the way Løvoll and Borger set out
// their four filmed casts ("The Rod & The Cast", Table 1 and Table 2).
//   node scripts/lever.mjs   ->  essay/lever.json
// Deterministic: fixed 1/60 s frames, the same runs as scripts/figures.mjs
// (standard cast, 9 m of line, the fifteen strokes). No solver change: the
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
import { writeFileSync } from 'node:fs';
import { makeRig, step, lineOutOf, layOut } from '../src/rodline.js';
import { standardCast, standardStart, standardOptions } from '../src/standard.js';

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
  return {
    events,
    peakTip: { t: r3(peak.t - rsp.t), v: r2(peak.v) },
    strokeStart: r3(fwdStart - rsp.t), stop: r3(stop - rsp.t), rodLength: L,
    // Every 5 ms, for the figure: time from RSP, the bending rod's tip speed,
    // the rigid lever's, the chord and the butt's rotation rate.
    series: S.filter((_, i) => i % 5 === 0).map((s) => [r3(s.t - rsp.t), r2(s.v), r2(s.vl), r3(s.chord), r1(s.w)]),
  };
}

const FAMILY = [];
for (const power of [0.85, 0.92, 1, 1.08, 1.15]) for (const pauseAdd of [-0.08, 0, 0.08]) FAMILY.push({ power, pauseAdd });

const base = run();
const fam = FAMILY.map((st) => run(st));
const NAMES = ['MAV', 'MCL', 'MAV/2', 'RSP', 'MCF', 'ILS'];
const range = (vals) => ({ min: Math.min(...vals), max: Math.max(...vals), mean: Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(3)) });
const family = {};
for (const n of NAMES) {
  family[n] = { t: range(fam.map((f) => f.events[n].t)), v: range(fam.map((f) => f.events[n].v)), pct: range(fam.map((f) => f.events[n].pct)) };
}
family.chord = { MCL: range(fam.map((f) => f.events.MCL.chord)), RSP: range(fam.map((f) => f.events.RSP.chord)), MCF: range(fam.map((f) => f.events.MCF.chord)) };
family.peakTip = { t: range(fam.map((f) => f.peakTip.t)), v: range(fam.map((f) => f.peakTip.v)) };
family.rate = range(fam.map((f) => f.events.MAV.rate));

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
  cast: { name: 'standard', lineOut: 9, leader: 2.7, power: Number(o.power.toFixed(3)), pause: Number(o.pause.toFixed(3)), strokes: FAMILY.length, sampleHz: HZ },
  base: { events: base.events, peakTip: base.peakTip, strokeStart: base.strokeStart, stop: base.stop, rodLength: base.rodLength, series: base.series },
  family,
  published,
};
writeFileSync(new URL('../essay/lever.json', import.meta.url), JSON.stringify(F));
console.log(JSON.stringify({ ...F, base: { ...F.base, series: undefined } }, null, 1));
