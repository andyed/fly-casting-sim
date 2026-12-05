// Does the loop travel at the transverse wave speed for the tension it carries?
// For a loop travelling along a line that does not stretch, line of mass per
// metre mu feeding through the bend at speed v needs a tension T = mu v^2 to
// turn it; a transverse wave on a string under tension T travels at
// sqrt(T / mu); so the loop moves along the line at exactly that wave speed.
// This script measures both sides on the standard cast at 9 m of line, over
// the fifteen strokes of scripts/figures.mjs.
//   node scripts/loop-tension.mjs   ->  essay/loop-tension.json
// Deterministic: fixed 1/60 s frames, the same runs as scripts/figures.mjs.
// No solver change: it reads the rig after each frame.
//
// Each frame after the forward stop in which the loop finder sees a loop:
//   front  the line node farthest forward: the nose of the loop
//   T      the mean tension in the SPAN segments either side of the nose
//          (rig.tension is each segment's tension averaged over the frame)
//   v      half the difference in velocity between the fly leg and the rod
//          leg, each read ARM nodes from the nose: the speed at which line
//          feeds through the bend
//   mu     the line's mass per metre at the nose (the line is tapered)
// and the ratio T / (mu v^2). Frames with the nose in the leader, within ARM
// nodes of the fly or of the rod tip, are left out: there is no leg to read.
import { writeFileSync } from 'node:fs';
import { makeRig, step, lineOutOf, layOut, findLoop, lineProps } from '../src/rodline.js';
import { standardCast, standardStart, standardVersion } from '../src/standard.js';

const ARM = 4; // nodes from the nose to where each leg's velocity is read (0.6 m)
const SPAN = 2; // segments either side of the nose whose tension is averaged
const r3 = (v) => Number(v.toFixed(3));
const r4 = (v) => Number(v.toFixed(4));

function run(castOpts = {}) {
  const r = makeRig({});
  const h0 = standardStart(r.o.hand, lineOutOf(r));
  r.hand = { ...h0 };
  layOut(r);
  for (let f = 0; f < 90; f++) step(r, 1 / 60, () => h0);
  const t0 = r.time + 0.05;
  const c = standardCast(t0, r.o.hand, { lineOut: lineOutOf(r), ...castOpts });
  const stop = c.stops.fwd;
  const rows = [];
  while (r.time < stop + 1.0) {
    step(r, 1 / 60, (t) => (t < t0 ? h0 : c.at(t)));
    const dt = r.time - stop;
    if (dt <= 0 || findLoop(r, 1) < 0) continue;
    const { n, tip, x, vx, vy, tension, lc, o } = r;
    let front = tip + 1;
    for (let i = tip + 1; i < n; i++) if (x[i] > x[front]) front = i;
    if (front - ARM <= tip || front + ARM >= n - 1 || lc[front] < 0) continue;
    let T = 0;
    for (let k = front - SPAN; k < front + SPAN; k++) T += tension[k];
    T /= 2 * SPAN;
    const a = front + ARM, b = front - ARM; // fly leg, rod leg
    const v = Math.hypot(vx[a] - vx[b], vy[a] - vy[b]) / 2;
    const mu = lineProps(o, lc[front])[0];
    // The nose's distance out along the line from the rod tip.
    let s = 0; for (let k = tip; k < front; k++) s += r.segLen[k];
    rows.push({ t: r3(dt), s: r3(s), T: r4(T), muv2: r4(mu * v * v), v: r3(v), mu: Number(mu.toFixed(6)), c: r3(Math.sqrt(T / mu)) });
  }
  return rows;
}
const med = (a) => { const b = [...a].sort((p, q) => p - q); return b[Math.floor(b.length / 2)]; };
const qtl = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };

const FAMILY = [];
for (const power of [0.85, 0.92, 1, 1.08, 1.15]) for (const pauseAdd of [-0.08, 0, 0.08]) FAMILY.push({ power, pauseAdd });

const base = run();
const fam = FAMILY.map((st) => run(st));
const ratios = (rows) => rows.filter((x) => x.muv2 > 0).map((x) => x.T / x.muv2);
const perStroke = fam.map((rows) => r3(med(ratios(rows))));
const all = fam.flatMap(ratios);
// The wave-speed form of the same comparison: sqrt(T / mu) over v.
const speedRatios = fam.flatMap((rows) => rows.filter((x) => x.v > 0).map((x) => x.c / x.v));
// Where the plain stroke's ratio is lowest (three-frame running median, to pass over single-frame noise).
const br = ratios(base);
let lowI = 1;
const sm = (i) => med([br[i - 1], br[i], br[i + 1]]);
for (let i = 1; i < br.length - 1; i++) if (sm(i) < sm(lowI)) lowI = i;
const F = {
  cast: { version: standardVersion(9), lineOut: 9, strokes: FAMILY.length, arm: ARM, span: SPAN },
  base: { frames: base.length, ratioMedian: r3(med(ratios(base))), ratioLo: r3(qtl(ratios(base), 0.25)), ratioHi: r3(qtl(ratios(base), 0.75)), ratioLowest: r3(sm(lowI)), ratioLowestAt: base[lowI].t, series: base.map((x) => [x.t, x.T, x.muv2, x.v, x.c, x.s]) },
  family: { frames: all.length, ratioMedian: r3(med(all)), ratioLo: r3(qtl(all, 0.25)), ratioHi: r3(qtl(all, 0.75)), strokeMedianMin: Math.min(...perStroke), strokeMedianMax: Math.max(...perStroke), strokeMedians: perStroke, speedRatioMedian: r3(med(speedRatios)) },
};
writeFileSync(new URL('../essay/loop-tension.json', import.meta.url), JSON.stringify(F));
console.log(JSON.stringify({ ...F, base: { ...F.base, series: undefined } }, null, 1));
