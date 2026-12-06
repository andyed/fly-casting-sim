// Search the caster's motion for a cast that is clean going forward AND keeps
// its back cast up. The first search (scripts/caster-reference.mjs) scored
// nothing about the back cast's height and bought a clean forward loop with a
// back cast that falls; this one adds the back cast to the score.
//   node scripts/backcast-search.mjs --line=9 [--jobs=N] [--seed=1] [--samples=1000] [--rounds=14] [--kids=28] [--clear=2] [--clearAfter=1]
//                                    [--level] [--rounds15=5] [--kids15=16]
//                                    [--launchMax=20] [--oppositeMax=15] [--unrollWeight=150] [--unrollMin=0.95] [--tailWeight=1] [--tailCap=cm] [--freeLift] [--only=lift,back,...] [--withShoot]
// --withShoot adds two casts of the plain stroke to each score: one with the
// key-moment detector (the leader must be seen to turn over) and one with the
// demo's shoot (it must land at least 0.2 m past the held cast, leader 0.9).
// --rounds15 adds rounds of refinement scored on all fifteen strokes; without
// it the search refines on the 3 x 3 family and only its best six strokes are
// run on the fifteen (that is how the first back-cast presets were found).
//   node scripts/backcast-search.mjs --line=7.5 --start=@stroke.json [--sigma=0.1]
//   node scripts/backcast-search.mjs --check [--lengths=6,9,12] [--all] [--v1] [--rig=@options.json]
// --rig passes makeRig options to every cast, so the search and the check run
// unchanged on a finer mesh: --rig='{"seg":0.075,"substeps":96}'.
// The rod, line, drag and solver are untouched unless --rig=@options.json is
// given (the drag sensitivity study, scripts/backcast-drag.mjs, does that).
// Seeded and deterministic. Thousands of casts: run it on a machine with cores.
//
// Back-cast terms (measures defined in src/caster-run.js):
//   clearance  The lowest any part of the line, leader or fly more than 0.5 m
//              behind the caster gets, from the back stop until the fly leg
//              has come through after the forward stop. (The first standard
//              cast's fly touched the water in that last stretch, after the
//              stop, on 6 of 15 strokes; up to the stop it never came lower
//              than 0.68 m.)
//              Wanted: at least CLEAR = 2.0 m on every stroke of the family.
//              That is above a standing caster's head, and about half the rod
//              tip's height at the back stop (4.1 to 4.3 m): a back cast that
//              stays in the upper half of the space under the tip.
//   sink       Fall of the mean height of the line behind, from its highest to
//              the moment the power comes on. Minimised.
//   launch     The back cast's direction is free (back stop, hand path and its
//              bow, back power are all searched); it is reported, not scored.
//   lead       The forward stroke starts about 0.23 s before the back cast
//              turns over in Ekander's simulated reference cast; within
//              0.1 s of that is free.
//   half cycle 1.0 to 1.3 s, and tip speed at rod-straight 22 to 26 m/s, from
//              published casts: soft, a little cost outside them.
// Forward terms are the first search's: no tail, tip path straight through the
// power stroke, loop under about 0.9 m, layout 0.92, leader turned over.
// The search scores a stroke over the 3 x 3 family (mean plus half the gap to
// the worst member); the best few are then run over the fifteen strokes of
// scripts/figures.mjs (five powers x three pauses) and ranked on those.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { makePool, FAMILY, FAMILY15, withFamily, stats, defaultJobs } from './caster-pool.mjs';

export let CLEAR = 2.0; // m; --clear sets it
// --level: the trajectory terms as well (see levelCost), and the forward stop
// held between 55 and 70 degrees (10:50 to 11:20 on the repo's clock, where
// 11 o'clock is 60 and 12 is 90).
let LEVEL = false;
let FREE_LIFT = false;
// --tailCap: the worst tail over the family the stroke may have, cm (charged hard beyond it).
let TAIL_CAP = Infinity;
// How far the level terms may bend (--launchMax, --oppositeMax, degrees), and
// how hard an unturned back cast is charged at power-on (--unrollWeight, per
// unit short of --unrollMin).
let LAUNCH_MAX = 20, OPPOSITE_MAX = 15, UNROLL_W = 150, UNROLL_MIN = 0.95, TAIL_W = 1;

export const dimsFor = (L) => ({
  ...BASE_DIMS(L),
  ...(LEVEL ? { fwd: [55, 70] } : {}),
  // --freeLift: how long the lift takes and how hard it speeds up, which set
  // the rate it hands to the back stroke (its end angle, `lift`, is always free).
  ...(FREE_LIFT ? { liftTime: [0.4, 1.0], liftEase: [1.0, 2.2] } : {}),
});
const BASE_DIMS = (L) => ({
  pause: [0.04 * L, 0.17 * L],
  power: [0.3, 1.2],
  backPower: [0.5, 1.8],
  back: [95, 126],
  fwd: [48, 72],
  travel: [0.1, 0.7],
  backTravel: [0.1, 0.7],
  travelPeak: [0.4, 0.7],
  rotationPeak: [0.6, 0.88],
  rotationDelay: [0, 0.45],
  backRotationDelay: [0, 0.4],
  drift: [0, 18],
  driftTravel: [0, 0.15],
  backPath: [100, 180],
  backBow: [-0.1, 0.3],
  fwdPath: [-60, 10],
  handBow: [-0.05, 0.3],
  lift: [5, 40],
  followDelay: [0, 0.25],
});

const pos = (v) => (Number.isFinite(v) ? Math.max(0, v) : 0);
// Clearance over both windows: back stop to forward stop, and after the stop
// while the fly leg is still coming through behind the caster.
export const clearance = (m) => Math.min(Number.isFinite(m.backClear) ? m.backClear : 0, Number.isFinite(m.backClearAfterStop) ? m.backClearAfterStop : Infinity);
// The height wanted after the forward stop. CLEAR by default; --clearAfter
// lowers it for lengths where CLEAR cannot be had with a clean cast (10.5 m
// and up: see the presets' note in src/caster.js).
let CLEAR_AFTER = CLEAR;
const margin = (m) => Math.min((Number.isFinite(m.backClear) ? m.backClear : 0) - CLEAR, (Number.isFinite(m.backClearAfterStop) ? m.backClearAfterStop : Infinity) - CLEAR_AFTER);
// One cast's cost, in rough centimetres; lower is better.
export function cost(m) {
  if (m.error) return 1e4;
  let c = 0;
  // Forward loop.
  c += TAIL_W * m.tailEarlyCm + 0.3 * pos(m.tailCm - m.tailEarlyCm);
  c += 2 * m.tipDipCm + 0.5 * m.tipDipWholeCm + 1.5 * pos(Math.max(m.domeCm, m.belowChordCm) - 3);
  c += Number.isFinite(m.loopCm) ? 0.5 * pos(m.loopCm - 90) : 50;
  c += 0.2 * pos(m.rodLegWaveCm - 20);
  c += 400 * pos(0.92 - m.layout) + 100 * pos(0.9 - m.leaderLayout) + (m.flyDown ? 0 : 30);
  // Back cast turned over, and the fly no longer going back, when the power comes on.
  c += UNROLL_W * pos(UNROLL_MIN - m.backUnrollAtPower) + 3 * pos(-m.backFlyVxAtPower - 3);
  // Back cast kept up.
  const mg = margin(m);
  c += 150 * pos(-mg) - 8 * Math.min(1.5, pos(mg));
  c += 15 * pos(m.backSink);
  // Published timing, soft.
  c += Number.isFinite(m.strokeLeadsTurnover) ? 40 * pos(Math.abs(m.strokeLeadsTurnover - 0.23) - 0.1) : 20;
  c += 40 * pos(m.halfCycle - 1.3) + 40 * pos(1.0 - m.halfCycle);
  c += Number.isFinite(m.tipSpeedAtRsp) ? 3 * pos(22 - m.tipSpeedAtRsp) + 3 * pos(m.tipSpeedAtRsp - 26) : 20;
  // Inside the human limits: a stroke the limits stretch no longer answers to
  // its own power, so the family would not be testing it.
  c += 200 * pos(m.stretch - 1.02);
  // The pickup as one motion: the tip's speed does not fall back, its path
  // and the line do not wiggle, between the lift's end and the back stroke's peak.
  c += 150 * pos(m.pickupTipDip - 0.2) + 0.3 * pos(m.pickupTipWiggleDeg) + 0.1 * pos(m.pickupLineWiggleDeg - 60);
  if (LEVEL) c += levelCost(m);
  return c;
}
// A standard overhead cast, not a steeple cast: the back cast launched between
// level and 20 degrees up (by the fly leg's travel and by the line from the
// tip to the loop's front), the forward cast in line with it to within 15
// degrees and aimed level to 10 degrees down, the back cast straightening
// within a metre of rod-tip height, the leader turning over between eye
// height (1.6 m) and 4.5 m, and peak butt rotation under about 410 deg/s.
export function levelCost(m) {
  const band = (v, lo, hi, w, miss = 30) => (Number.isFinite(v) ? w * (pos(lo - v) + pos(v - hi)) : miss);
  let c = 0;
  c += band(m.backFlyLegDeg, 0, LAUNCH_MAX, 3) + band(m.backApexDeg, 0, LAUNCH_MAX, 3);
  c += band(m.oppositeDeg, -OPPOSITE_MAX, OPPOSITE_MAX, 3);
  c += band(m.fwdFlyLegDeg, -10, 0, 3);
  c += band(m.backStraightenAboveTip, -1, 1, 20);
  c += band(m.flyYAtFwdTurnover, 1.6, 4.5, 20);
  c += 0.2 * pos(m.rotPeak - 410);
  return c;
}
export const famScore = (rows, power) => {
  const cs = rows.map(cost);
  const mean = cs.reduce((a, b) => a + b, 0) / cs.length;
  const mg = Math.min(...rows.map(margin));
  // The worst stroke of the family, in the order that matters: tail, then the
  // leader turning over, then the two casts in line.
  const worst = (k, f) => Math.max(...rows.map((r) => (Number.isFinite(r[k]) ? f(r[k]) : 0)));
  const tailMax = worst('tailEarlyCm', (v) => v);
  const extra = 20 * pos(tailMax - TAIL_CAP) + (Number.isFinite(TAIL_CAP) ? 1.5 * tailMax + 400 * pos(0.97 - Math.min(...rows.map((r) => (Number.isFinite(r.leaderLayout) ? r.leaderLayout : 0)))) + 400 * pos(0.91 - Math.min(...rows.map((r) => (Number.isFinite(r.layout) ? r.layout : 0)))) + (LEVEL ? 60 * pos(worst('oppositeDeg', Math.abs) - 17.3) : 0)
    // and the worst stroke's loop no taller than about 1.1 m, its tip no slower than 21 m/s at rod-straight
    + 3 * pos(worst('loopCm', (v) => v) - 112) + 40 * pos(21.5 - Math.min(...rows.map((r) => (Number.isFinite(r.tipSpeedAtRsp) ? r.tipSpeedAtRsp : 0)))) + 150 * pos(1.03 - Math.min(...rows.map((r) => (Number.isFinite(r.backClearAfterStop) ? r.backClearAfterStop : 0)))) : 0);
  return mean + 0.5 * (Math.max(...cs) - mean) + 150 * pos(-mg) + 4 * power + extra;
};

export const KEYS = ['pickupRotAtLiftEnd', 'pickupRotMin', 'pickupRotDip', 'pickupRotPeak', 'pickupTipDip', 'pickupTipWiggleDeg', 'pickupLineWiggleDeg', 'backFlyLegDeg', 'backApexDeg', 'fwdFlyLegDeg', 'fwdApexDeg', 'oppositeDeg', 'backStraightenAboveTip', 'flyYAtFwdTurnover', 'backClear', 'backClearAfterStop', 'backClearToPower', 'backSink', 'backSinkFromStop', 'powerAfterApex', 'startAfterApex', 'backLaunchDeg', 'tipYAtBackStop', 'flyYAtTurnover', 'backUnrollTime', 'backUnrollAtStart', 'backUnrollAtPower', 'backFlyVxAtPower', 'strokeLeadsTurnover', 'powerAfterTurnover', 'halfCycle', 'pause', 'fwdTime', 'tipSpeedAtRsp', 'rotPeak', 'rotPeakBeforeRsp', 'bendBeforeRsp', 'counterAfterRsp', 'tailEarlyCm', 'tailCm', 'loopCm', 'rodLegWaveCm', 'tipDipCm', 'tipDipWholeCm', 'domeCm', 'belowChordCm', 'aimDeg', 'loadCm', 'counterCm', 'peakFly', 'layout', 'leaderLayout', 'flyX', 'stretch'];
const r3 = (v) => Number(v.toFixed(3));
export const brief = (e) => ({ shoot: e.shoot ?? null, score: Number(e.score.toFixed(1)), p: Object.fromEntries(Object.entries(e.p).map(([k, v]) => [k, r3(v)])), n: e.fam.length, stats: Object.fromEntries(Object.entries(stats(e.fam, KEYS)).map(([k, s]) => [k, [s.mean, s.min, s.max].map((v) => Number(v.toFixed(2)))])) });

export async function search({ L = 9, pool, seed: SEED = 1, samples = 1000, rounds = 14, kids = 28, start = null, sigma0 = start ? 0.1 : 0.16, rig = undefined, finalists = 6, clear = 2.0, clearAfter = clear, level = false, rounds15 = 0, kids15 = 16, launchMax = 20, oppositeMax = 15, unrollWeight = 150, unrollMin = 0.95, tailWeight = 1, tailCap = Infinity, freeLift = false, only = null, withShoot = false, log = () => {} }) {
  TAIL_W = tailWeight; TAIL_CAP = tailCap; FREE_LIFT = freeLift;
  LAUNCH_MAX = launchMax; OPPOSITE_MAX = oppositeMax; UNROLL_W = unrollWeight; UNROLL_MIN = unrollMin;
  CLEAR = clear;
  CLEAR_AFTER = clearAfter;
  LEVEL = level;
  const DIMS = dimsFor(L);
  const NAMES = Object.keys(DIMS);
  const FIXED = { lineOut: L, scaling: 'none' };
  let seed = SEED >>> 0; // mulberry32
  const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
  const sample = () => Object.fromEntries(NAMES.map((k) => [k, DIMS[k][0] + rnd() * (DIMS[k][1] - DIMS[k][0])]));
  // --only=a,b,c: the search moves these parameters and leaves the rest as the
  // starting stroke has them (a forward stroke kept exactly, say).
  const FREE = only ? NAMES.filter((k) => only.includes(k)) : NAMES;
  const mutate = (p, sigma) => {
    const q = { ...p };
    let any = false;
    for (const k of FREE) if (rnd() < 0.35) { q[k] = clamp(p[k] + gauss() * sigma * (DIMS[k][1] - DIMS[k][0]), DIMS[k]); any = true; }
    if (!any) { const k = FREE[Math.floor(rnd() * FREE.length)]; q[k] = clamp(p[k] + gauss() * sigma * (DIMS[k][1] - DIMS[k][0]), DIMS[k]); }
    return q;
  };
  const task = (p, f) => ({ opts: f ? withFamily({ ...FIXED, ...p }, f) : { ...FIXED, ...p }, rig });
  // A stroke given without the newer parameters gets the caster's defaults for them.
  const fill = (p) => ({ backTravel: p.travel, backRotationDelay: 0, backBow: 0, lift: 15, liftTime: 0.6, liftEase: 1.6, ...p });

  const first = [];
  if (start) first.push(Object.fromEntries(NAMES.map((k) => [k, clamp(fill(start)[k], DIMS[k])])));
  const N1 = start ? 1 : samples;
  while (first.length < N1) first.push(sample());
  const one = await pool.all(first.map((p) => task(p)));
  const ranked = first.map((p, i) => ({ p, c: cost(one[i]) + 4 * p.power })).sort((a, b) => a.c - b.c);
  log(`stage 1: ${N1} strokes, best single-cast cost ${ranked[0].c.toFixed(1)}, median ${ranked[N1 >> 1].c.toFixed(1)}`);

  const evaluated = [];
  // The plain stroke held (with the moment detector) and with the demo's shoot.
  const shootScores = async (list) => {
    if (!withShoot) return list.map(() => ({ cost: 0 }));
    const res = await pool.all(list.flatMap((p) => [{ ...task(p), moments: true }, { ...task(p), shoot: [0.1, 0.3] }]));
    return list.map((_, i) => {
      const held = res[2 * i], shot = res[2 * i + 1];
      if (held.error || shot.error) return { cost: 1e4 };
      const gain = shot.flyX - held.flyX;
      return { gain, shotLeader: shot.leaderLayout, shotLayout: shot.layout, shotOut: shot.lineOut, turnoverSeen: held.momentsTurnover, cost: 300 * pos(0.35 - gain) + 300 * pos(0.94 - shot.leaderLayout) + 200 * pos(0.91 - shot.layout) + (held.momentsTurnover ? 0 : 150) };
    });
  };
  const evalFamily = async (list) => {
    const rows = await pool.all(list.flatMap((p) => FAMILY.map((f) => task(p, f))));
    const extra = await shootScores(list);
    list.forEach((p, i) => { const fam = rows.slice(i * FAMILY.length, (i + 1) * FAMILY.length); evaluated.push({ p, score: famScore(fam, p.power) + extra[i].cost, fam, shoot: extra[i] }); });
    evaluated.sort((a, b) => a.score - b.score);
  };
  await evalFamily(ranked.slice(0, 40).map((r) => r.p));
  log(`stage 2: best family score ${evaluated[0].score.toFixed(1)}`);
  let sigma = sigma0;
  for (let round = 0; round < rounds; round++) {
    const elites = evaluated.slice(0, 4);
    const list = [];
    for (let i = 0; i < kids; i++) list.push(mutate(elites[i % elites.length].p, sigma));
    await evalFamily(list);
    log(`round ${round + 1}: sigma ${sigma.toFixed(3)}, best ${evaluated[0].score.toFixed(1)}`);
    sigma *= 0.84;
  }
  // The best few over the fifteen strokes, then (rounds15 > 0) more rounds of
  // refinement scored on all fifteen.
  const final = [];
  const eval15 = async (list) => {
    const rows = await pool.all(list.flatMap((p) => FAMILY15.map((f) => task(p, f))));
    const extra = await shootScores(list);
    list.forEach((p, i) => { const fam = rows.slice(i * 15, i * 15 + 15); final.push({ p, score: famScore(fam, p.power) + extra[i].cost, fam, shoot: extra[i] }); });
    final.sort((a, b) => a.score - b.score);
  };
  await eval15(evaluated.slice(0, finalists).map((e) => e.p));
  log(`fifteen strokes: best ${final[0].score.toFixed(1)}`);
  sigma = Math.max(sigma, 0.03);
  for (let round = 0; round < rounds15; round++) {
    const elites = final.slice(0, 3);
    const list = [];
    for (let i = 0; i < kids15; i++) list.push(mutate(elites[i % elites.length].p, sigma));
    await eval15(list);
    log(`fifteen, round ${round + 1}: sigma ${sigma.toFixed(3)}, best ${final[0].score.toFixed(1)}`);
    sigma *= 0.85;
  }

  // Pareto front over every stroke that had the 3 x 3 family: worst clearance
  // (up), worst tail (down), mean loop (down), mean distance (up).
  const pts = evaluated.map((e) => { const s = stats(e.fam.map((m) => ({ ...m, backClear: clearance(m) })), ['backClear', 'tailEarlyCm', 'loopCm', 'flyX', 'layout', 'tipDipCm', 'halfCycle', 'tipSpeedAtRsp']); return { clear: s.backClear.min, tail: s.tailEarlyCm.max, loop: Number.isFinite(s.loopCm.mean) ? s.loopCm.mean : 999, flyX: s.flyX.mean, layout: s.layout.min, dip: s.tipDipCm.mean, half: s.halfCycle.mean, tipV: s.tipSpeedAtRsp.mean }; })
    .filter((a) => a.layout >= 0.8); // casts that land in a heap are not on any front worth showing
  const dom = (b, a) => b.clear >= a.clear && b.tail <= a.tail && b.loop <= a.loop && b.flyX >= a.flyX && (b.clear > a.clear || b.tail < a.tail || b.loop < a.loop || b.flyX > a.flyX);
  const front = pts.filter((a) => !pts.some((b) => b !== a && dom(b, a))).sort((a, b) => b.clear - a.clear);
  // Back-cast angle against clearance, over the strokes whose forward cast is
  // clean (worst tail under 5 cm, worst layout 0.88, back cast at least 0.9
  // unrolled at power-on): for each band of launch angle, the best worst-case
  // clearance found, before the stop and after it.
  const all = [...evaluated, ...final].map((e) => { const st = stats(e.fam, ['backFlyLegDeg', 'backClear', 'backClearAfterStop', 'tailEarlyCm', 'layout', 'backUnrollAtPower', 'backStraightenAboveTip', 'fwdFlyLegDeg', 'halfCycle']); return { deg: st.backFlyLegDeg.mean, clear: st.backClear.min, after: st.backClearAfterStop.min, tail: st.tailEarlyCm.max, layout: st.layout.min, unroll: st.backUnrollAtPower.min, aboveTip: st.backStraightenAboveTip.mean, fwdDeg: st.fwdFlyLegDeg.mean, half: st.halfCycle.mean }; });
  const curve = [];
  for (let lo = -10; lo < 40; lo += 5) {
    const inBand = all.filter((a) => a.deg >= lo && a.deg < lo + 5);
    const clean = inBand.filter((a) => a.tail < 5 && a.layout >= 0.88 && a.unroll >= 0.9);
    const best = clean.sort((a, b) => Math.min(b.clear, b.after) - Math.min(a.clear, a.after))[0];
    curve.push({ band: `${lo} to ${lo + 5}`, strokes: inBand.length, clean: clean.length, best: best ? Object.fromEntries(Object.entries(best).map(([k, v]) => [k, Number(v.toFixed(2))])) : null });
  }
  return { line: L, seed: SEED, rig: rig ?? null, curve, casts: N1 + evaluated.length * FAMILY.length + final.length * 15, strokes: evaluated.length, best: brief(final[0]), next: final.slice(1, 3).map(brief), pareto: front.map((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Number(v.toFixed(2))]))) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (k, d) => { const a = process.argv.find((s) => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
  const json = (v) => (v == null ? null : JSON.parse(v.startsWith('@') ? readFileSync(v.slice(1), 'utf8') : v));
  const pool = makePool(Number(arg('jobs', defaultJobs())));
  // --check: no search. The standard cast (src/standard.js) at its presets and
  // between them, each over the fifteen strokes.
  if (process.argv.includes('--check')) {
    const { castOptions, STANDARD_ID } = await import('../src/casts.js');
    const { REFERENCE_V1 } = await import('../src/caster.js');
    // --cast=<id>: a registered version (src/casts.js); default the standard one.
    const castId = arg('cast', STANDARD_ID);
    const standardOptions = (len, fam) => castOptions(castId, len, fam);
    const rig = json(arg('rig', null)) ?? undefined; // e.g. {"seg":0.075,"substeps":96}
    // --v1: the first presets (REFERENCE_V1) at their own lengths instead.
    const v1 = process.argv.includes('--v1');
    const optsAt = (len, f) => (v1 ? withFamily(REFERENCE_V1[len], f) : standardOptions(len, { power: f.pm, pauseAdd: f.pauseAdd }));
    const lengths = arg('lengths', '5.25,6,6.75,7.5,8.25,9,9.75,10.5,11.25,12,15,18').split(',').map(Number);
    const rows = await pool.all(lengths.flatMap((len) => FAMILY15.map((f) => ({ opts: optsAt(len, f), rig }))));
    await pool.close();
    const CK = process.argv.includes('--all') ? KEYS : ['backClear', 'backClearAfterStop', 'backTouches', 'backSink', 'backSinkFromStop', 'powerAfterApex', 'flyYAtTurnover', 'backUnrollTime', 'strokeLeadsTurnover', 'halfCycle', 'tipSpeedAtRsp', 'rotPeak', 'tailEarlyCm', 'loopCm', 'rodLegWaveCm', 'tipDipCm', 'layout', 'leaderLayout', 'flyX'];
    const f = (v) => (Number.isFinite(v) ? v.toFixed(2) : '-');
    lengths.forEach((len, i) => {
      const s = stats(rows.slice(i * 15, i * 15 + 15), CK);
      const fam = rows.slice(i * 15, i * 15 + 15);
      console.log(`${len} m: line behind touches the water on ${fam.filter((m) => m.backClear <= 0.01).length} of 15 strokes, within 20 cm on ${fam.filter((m) => m.backClear <= 0.2).length}, under ${CLEAR} m on ${fam.filter((m) => m.backClear < CLEAR).length}`);
      console.log(`${len} m: after the forward stop, while the fly leg comes through: touches on ${fam.filter((m) => m.backClearAfterStop <= 0.01).length} of 15, within 20 cm on ${fam.filter((m) => m.backClearAfterStop <= 0.2).length}, under 1 m on ${fam.filter((m) => m.backClearAfterStop < 1).length}`);
      console.log(`${len} m: ` + CK.map((k) => `${k} ${f(s[k].mean)} (${f(s[k].min)}..${f(s[k].max)})`).join('; '));
    });
    process.exit(0);
  }
  const out = await search({
    L: Number(arg('line', 9)), pool, seed: Number(arg('seed', 1)), samples: Number(arg('samples', 1000)), rounds: Number(arg('rounds', 14)), kids: Number(arg('kids', 28)),
    start: json(arg('start', null)), sigma0: arg('sigma', null) ? Number(arg('sigma')) : undefined, rig: json(arg('rig', null)) ?? undefined,
    clear: Number(arg('clear', 2)), clearAfter: Number(arg('clearAfter', arg('clear', 2))), level: process.argv.includes('--level'),
    rounds15: Number(arg('rounds15', 0)), kids15: Number(arg('kids15', 16)),
    launchMax: Number(arg('launchMax', 20)), oppositeMax: Number(arg('oppositeMax', 15)), unrollWeight: Number(arg('unrollWeight', 150)), unrollMin: Number(arg('unrollMin', 0.95)), tailWeight: Number(arg('tailWeight', 1)), tailCap: Number(arg('tailCap', Infinity)), freeLift: process.argv.includes('--freeLift'), only: arg('only', null) ? arg('only').split(',') : null, withShoot: process.argv.includes('--withShoot'),
    log: (s) => process.stderr.write(s + '\n'),
  });
  await pool.close();
  console.log(JSON.stringify(out));
}
