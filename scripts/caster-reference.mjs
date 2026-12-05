// Search the caster's motion for a clean reference cast at one line length.
// The rod, line, drag and solver are not touched: only casterCast options.
//   node scripts/caster-reference.mjs --line=9 [--jobs=N] [--seed=1] [--samples=1200] [--rounds=14]
//   node scripts/caster-reference.mjs --line=7.5 --start=@stroke.json [--sigma=0.06]
// With --start (the fifteen motion parameters as JSON) there is no random
// stage: the search refines about that stroke. The 7.5 and 10.5 m presets were
// found this way, starting from the mean of the presets either side.
// Seeded and deterministic. Thousands of casts: run it on a machine with cores.
//
// Clean, as scored here (per cast, in rough centimetres, lower is better):
//   back cast turned over by the time the power comes on (unrolled at least
//   0.95 and the fly going back at under 3 m/s when the butt's rotation
//   reaches half its peak rate), no tail (the fly leg never below the rod leg),
//   tip path straight with no dip, loop under about 0.9 m, laid out at least
//   0.92 straight with the leader turned over, and no more power than needed.
// A stroke's score is taken over the 3 x 3 family (power x0.85..1.15, pause
// +-0.08 s): the mean plus half the gap to the worst member.
import { readFileSync } from 'node:fs';
import { makePool, FAMILY, withFamily, stats, defaultJobs } from './caster-pool.mjs';

const arg = (k, d) => { const a = process.argv.find((s) => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const L = Number(arg('line', 9));
const SEED = Number(arg('seed', 1));
const SAMPLES = Number(arg('samples', 1200));
const ROUNDS = Number(arg('rounds', 14));
const KIDS = Number(arg('kids', 32));
const START = arg('start', null);
const SIGMA = Number(arg('sigma', START ? 0.06 : 0.16));

// The motion parameters searched, with their ranges.
const DIMS = {
  pause: [0.05 * L, 0.17 * L],
  power: [0.3, 1.0],
  backPower: [0.6, 1.7],
  back: [98, 126],
  fwd: [48, 72],
  travel: [0.1, 0.7],
  travelPeak: [0.4, 0.7],
  rotationPeak: [0.6, 0.88],
  rotationDelay: [0, 0.45],
  drift: [0, 16],
  driftTravel: [0, 0.15],
  backPath: [110, 180],
  fwdPath: [-60, 10],
  handBow: [-0.05, 0.3],
  followDelay: [0, 0.25],
};
const NAMES = Object.keys(DIMS);
const FIXED = { lineOut: L, scaling: 'none' };

export function cost(m) {
  if (m.error) return 1e4;
  const pos = (v) => (Number.isFinite(v) ? Math.max(0, v) : 0);
  let c = 0;
  c += m.tailEarlyCm + 0.3 * pos(m.tailCm - m.tailEarlyCm);
  c += 2 * m.tipDipCm + m.tipDipWholeCm + 1.5 * pos(Math.max(m.domeCm, m.belowChordCm) - 3);
  c += Number.isFinite(m.loopCm) ? 0.5 * pos(m.loopCm - 90) : 50;
  c += 400 * pos(0.92 - m.layout) + 100 * pos(0.9 - m.leaderLayout) + (m.flyDown ? 0 : 30);
  // The back cast turned over, and the fly no longer going back, by the time
  // the power comes on (a stroke may start moving before turnover: measured
  // casts do, by about 0.2 s).
  c += 150 * pos(0.95 - m.backUnrollAtPower) + 3 * pos(-m.backFlyVxAtPower - 3) + 30 * pos(1 - m.backLowY);
  c += 20 * pos(m.stretch - 1);
  return c;
}
const famScore = (rows, power) => {
  const cs = rows.map(cost);
  const mean = cs.reduce((a, b) => a + b, 0) / cs.length;
  return mean + 0.5 * (Math.max(...cs) - mean) + 8 * power;
};

// mulberry32
let seed = SEED >>> 0;
const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
const sample = () => Object.fromEntries(NAMES.map((k) => [k, DIMS[k][0] + rnd() * (DIMS[k][1] - DIMS[k][0])]));
const mutate = (p, sigma) => {
  const q = { ...p };
  let any = false;
  for (const k of NAMES) if (rnd() < 0.4) { q[k] = clamp(p[k] + gauss() * sigma * (DIMS[k][1] - DIMS[k][0]), DIMS[k]); any = true; }
  if (!any) { const k = NAMES[Math.floor(rnd() * NAMES.length)]; q[k] = clamp(p[k] + gauss() * sigma * (DIMS[k][1] - DIMS[k][0]), DIMS[k]); }
  return q;
};

const pool = makePool(Number(arg('jobs', defaultJobs())));

// --check: no search. The presets in src/caster.js over the family, and the
// 9 m preset carried to 6 and 12 m by each scaling rule (pause moved 0.08 s
// per metre in every case).
if (process.argv.includes('--check')) {
  const { REFERENCE_V1: REFERENCE } = await import('../src/caster.js');
  const CK = ['backUnrollAtStart', 'backUnrollAtPower', 'backFlyVxAtPower', 'strokeLeadsTurnover', 'tailEarlyCm', 'tailCm', 'loopCm', 'tipDipCm', 'tipDipWholeCm', 'domeCm', 'loadCm', 'counterCm', 'rotPeak', 'rotPeakBeforeRsp', 'bendBeforeRsp', 'counterAfterRsp', 'tipSpeedAtRsp', 'tipSpeed', 'peakFly', 'layout', 'leaderLayout', 'flyX', 'fwdTime', 'pause', 'halfCycle', 'stretch'];
  const variants = {};
  for (const len of [6, 9, 12]) variants[`REFERENCE[${len}]`] = REFERENCE[len];
  for (const len of [6, 12]) for (const scaling of ['none', 'travel', 'arc', 'blend']) {
    variants[`REFERENCE[9] at ${len} m, ${scaling}`] = { ...REFERENCE[9], lineOut: len, scaling, pause: REFERENCE[9].pause + 0.08 * (len - 9) };
  }
  const names = Object.keys(variants);
  const rows = await pool.all(names.flatMap((k) => FAMILY.map((f) => withFamily(variants[k], f))));
  await pool.close();
  const f = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');
  names.forEach((k, i) => {
    const s = stats(rows.slice(i * FAMILY.length, (i + 1) * FAMILY.length), CK);
    console.log(`\n${k}`);
    console.log('  ' + CK.map((m) => `${m} ${f(s[m].mean)} (${f(s[m].min)}..${f(s[m].max)})`).join('\n  '));
  });
  process.exit(0);
}
const log = (...a) => process.stderr.write(a.join(' ') + '\n');

// Stage 1: random strokes, one cast each.
const first = [];
if (START) {
  // --start=@file.json reads the stroke from a file (quoting JSON for a shell is error-prone).
  const p = JSON.parse(START.startsWith('@') ? readFileSync(START.slice(1), 'utf8') : START);
  for (const k of NAMES) if (!Number.isFinite(p[k])) throw new Error(`--start is missing ${k}`);
  first.push(Object.fromEntries(NAMES.map((k) => [k, clamp(p[k], DIMS[k])])));
}
const N1 = START ? 1 : SAMPLES;
// The caster's defaults as one starting point.
first.push({ pause: 0.7 + 0.09 * (L - 9), power: 0.7, backPower: 1, back: 116, fwd: 56, travel: 0.3 * (L / 9), travelPeak: 0.5, rotationPeak: 0.8, rotationDelay: 0.2, drift: 8, driftTravel: 0.05, backPath: 160, fwdPath: -20, handBow: 0, followDelay: 0.1 });
while (first.length < N1) first.push(sample());
const one = await pool.all(first.map((p) => ({ ...FIXED, ...p })));
const ranked = first.map((p, i) => ({ p, c: cost(one[i]) + 8 * p.power })).sort((a, b) => a.c - b.c);
log(`stage 1: ${N1} strokes, best single-cast cost ${ranked[0].c.toFixed(1)}, median ${ranked[N1 >> 1].c.toFixed(1)}`);

// Stage 2 and 3: the family.
const evaluated = [];
const evalFamily = async (list) => {
  const rows = await pool.all(list.flatMap((p) => FAMILY.map((f) => withFamily({ ...FIXED, ...p }, f))));
  list.forEach((p, i) => {
    const fam = rows.slice(i * FAMILY.length, (i + 1) * FAMILY.length);
    evaluated.push({ p, score: famScore(fam, p.power), fam });
  });
  evaluated.sort((a, b) => a.score - b.score);
};
await evalFamily([first[0], ...ranked.slice(0, 40).map((r) => r.p).filter((p) => p !== first[0])]);
log(`stage 2: best family score ${evaluated[0].score.toFixed(1)}`);
let sigma = SIGMA;
for (let round = 0; round < ROUNDS; round++) {
  const elites = evaluated.slice(0, 4);
  const kids = [];
  for (let i = 0; i < KIDS; i++) kids.push(mutate(elites[i % elites.length].p, sigma));
  await evalFamily(kids);
  log(`round ${round + 1}: sigma ${sigma.toFixed(3)}, best ${evaluated[0].score.toFixed(1)}`);
  sigma *= 0.82;
}
await pool.close();

const KEYS = ['backUnrollAtStart', 'backUnrollAtPower', 'backFlyVxAtPower', 'strokeLeadsTurnover', 'powerAfterTurnover', 'rotPeakBeforeRsp', 'bendBeforeRsp', 'counterAfterRsp', 'tipSpeedAtRsp', 'halfCycle', 'pause', 'backStraight', 'backFlySpeed', 'backLowY', 'tailEarlyCm', 'tailCm', 'tailFrames', 'flyLegDipCm', 'loopCm', 'tipDipCm', 'tipDipWholeCm', 'domeCm', 'belowChordCm', 'aimDeg', 'loadCm', 'counterCm', 'tipSpeed', 'peakFly', 'turnover', 'layout', 'leaderLayout', 'flyX', 'rotPeak', 'stretch', 'fwdTime'];
const round = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Number(v.toFixed(3))]));
const brief = (e) => ({ score: Number(e.score.toFixed(1)), p: round(e.p), stats: Object.fromEntries(Object.entries(stats(e.fam, KEYS)).map(([k, s]) => [k, [s.mean, s.min, s.max].map((v) => Number(v.toFixed(2)))])) });
// Pareto front over every stroke that had the family: worst-case tail against
// mean distance (fly x at rest).
const pts = evaluated.map((e) => { const s = stats(e.fam, ['tailEarlyCm', 'flyX', 'layout', 'backUnrollAtPower', 'tipDipWholeCm', 'loopCm']); return { e, tail: s.tailEarlyCm.max, flyX: s.flyX.mean, layout: s.layout.mean, back: s.backUnrollAtPower.mean, dip: s.tipDipWholeCm.mean, loop: s.loopCm.mean }; });
const front = pts.filter((a) => !pts.some((b) => b !== a && b.tail <= a.tail && b.flyX >= a.flyX && (b.tail < a.tail || b.flyX > a.flyX))).sort((a, b) => a.tail - b.tail);
console.log(JSON.stringify({
  line: L, seed: SEED, casts: N1 + evaluated.length * FAMILY.length, strokes: evaluated.length,
  best: brief(evaluated[0]),
  next: evaluated.slice(1, 5).map(brief),
  pareto: front.map((f) => ({ tailMax: Number(f.tail.toFixed(1)), flyX: Number(f.flyX.toFixed(2)), layout: Number(f.layout.toFixed(2)), back: Number(f.back.toFixed(2)), dipWhole: Number(f.dip.toFixed(1)), loop: Number(f.loop.toFixed(0)), power: Number(f.e.p.power.toFixed(2)), pause: Number(f.e.p.pause.toFixed(2)) })),
}));
