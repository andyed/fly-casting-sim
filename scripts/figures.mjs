// Numbers for the casting essay (essay/), all from the sim itself.
// Deterministic: fixed 1/60 s frames, no wall clock.
//   node scripts/figures.mjs             ->  essay/figures.json
//   node scripts/figures.mjs --cast=old  ->  essay/figures-old-cast.json
//   node scripts/figures.mjs --cast=cast-1-clean-loop  ->  essay/figures-cast-1.json
// Every cast is the standard cast (src/standard.js: the clean reference
// stroke). --cast=old runs the same experiments on the old keyframed
// overheadCast instead, which is what figures.json held before the reference
// was adopted; that file reproduces byte for byte.
import { writeFileSync } from 'node:fs';
import { makeRig, step, lineOutOf, findLoop, speed, layOut } from '../src/rodline.js';
import { overheadCast } from '../src/stroke.js';
import { castById, buildCast, castStart, castOptions, STANDARD_ID } from '../src/casts.js';

// --cast=<id>: any registered version (src/casts.js) instead of the standard
// cast, written to essay/figures-cast-<n>.json (the scripted cast, cast-0 or
// its alias `old`, to essay/figures-old-cast.json as before). With no --cast
// the standard cast is run and essay/figures.json written.
const CAST_ARG = (process.argv.find((a) => a.startsWith('--cast=')) ?? '').slice(7) || null;
const ENTRY = castById(CAST_ARG ?? STANDARD_ID);
if (!ENTRY) throw new Error(`--cast=${CAST_ARG}: no such cast`);
if (Object.keys(ENTRY.physics).length) throw new Error(`${ENTRY.id} is a what-if cast: the essay's figures are for the shipped sim`);
const ID = ENTRY.id;
const OLD = ID === 'cast-0-scripted';
const OUT = OLD ? '../essay/figures-old-cast.json' : CAST_ARG ? `../essay/figures-${ID.split('-').slice(0, 2).join('-')}.json` : '../essay/figures.json';

const still = (h) => () => h;
const r2 = (v, d = 2) => Number(v.toFixed(d));

// One overhead cast; lineHandAt(dt from forward stop) picks the line hand.
function cast(opts = {}, lineHandAt = () => 'hold', castOpts = {}) {
  const r = makeRig(opts);
  let h0, t0, c;
  if (OLD) {
    h0 = { ...r.hand };
    for (let f = 0; f < 90; f++) step(r, 1 / 60, still(h0));
    t0 = r.time + 0.05;
    c = overheadCast(t0, h0, { lineOut: lineOutOf(r), ...castOpts });
  } else {
    // The standard cast picks up with the tip at the water: lay the line out
    // from its start pose, then the same 90 settling frames.
    h0 = castStart(ID, r.o.hand, lineOutOf(r));
    r.hand = { ...h0 };
    layOut(r);
    for (let f = 0; f < 90; f++) step(r, 1 / 60, still(h0));
    t0 = r.time + 0.05;
    c = buildCast(ID, t0, r.o.hand, { lineOut: lineOutOf(r), ...castOpts });
  }
  const at = (t) => (t < t0 ? h0 : c.at(t));
  const stop = c.keys[4].t;
  const backStop = c.keys[2].t;
  const rec = { t: [], loopV: [], legV: [], loopS: [], tipV: [], flyV: [], kymo: [], tip: [], jumps: 0 };
  let peakFly = 0, minFlyX = Infinity;
  let lastLoop = null;
  while (r.time < c.end + 1.5) {
    r.lineHand = lineHandAt(r.time - stop);
    step(r, 1 / 60, at);
    const fv = speed(r, r.n - 1);
    if (r.time > stop - 0.4 && r.time < stop + 1.2) peakFly = Math.max(peakFly, fv);
    minFlyX = Math.min(minFlyX, r.x[r.n - 1]);
    // Loop on the forward cast, after the stop.
    const dt = r.time - stop;
    if (dt > 0 && dt < 1.0) {
      const L = findLoop(r, 1);
      let legV = NaN, loopV = NaN;
      if (L > 0) {
        let s = 0; for (let i = L; i < r.n; i++) s += r.vx[i]; legV = s / (r.n - L);
        if (lastLoop) loopV = (r.x[L] - lastLoop.x) / (r.time - lastLoop.t);
        // A frame where the finder jumps from one bend to another gives a
        // nonsense speed; drop it and count it.
        if (Number.isFinite(loopV) && Math.abs(loopV) > 60) { rec.jumps = (rec.jumps || 0) + 1; loopV = NaN; }
        lastLoop = { t: r.time, x: r.x[L] };
      } else lastLoop = null;
      rec.t.push(r2(dt, 3)); rec.loopV.push(Number.isFinite(loopV) ? r2(loopV) : null); rec.legV.push(Number.isFinite(legV) ? r2(legV) : null);
    }
    // Tension by distance out (0.15 m bins), whole cast, for the kymograph.
    const bins = new Array(Math.ceil((r.o.lineMax + r.o.leader) / 0.15)).fill(-1);
    let k = r.tip, s0 = 0;
    for (let b = 0; b < bins.length; b++) {
      const mid = (b + 0.5) * 0.15;
      while (k < r.n - 1 && s0 + r.segLen[k] < mid) { s0 += r.segLen[k]; k++; }
      if (k < r.n - 1) bins[b] = r2(r.tension[k], 4);
    }
    rec.kymo.push(bins);
    // The loop's distance out along the line from the tip, either cast.
    const dir = r.hand.a > Math.PI / 2 ? -1 : 1;
    const Ln = findLoop(r, dir);
    let sl = -1;
    if (Ln > 0) { sl = 0; for (let j = r.tip; j < Ln; j++) sl += r.segLen[j]; }
    rec.loopS.push(sl < 0 ? null : r2(sl));
    rec.tip.push([r2(r.x[r.tip], 3), r2(r.y[r.tip], 3)]);
    rec.tipV.push(r2(speed(r, r.tip)));
  }
  const out = lineOutOf(r);
  return {
    r, stop, backStop, t0, end: c.end, out: r2(out), flyX: r2(r.x[r.n - 1]), minFlyX: r2(minFlyX),
    past: r2(r.x[r.n - 1] - r.x[r.tip]),
    straight: r2((r.x[r.n - 1] - r.x[r.tip]) / (out + r.o.leader)), peakFly: r2(peakFly, 1), rec,
  };
}

// A family of strokes: five powers x three pauses, about the cast's own power
// and pause (for the standard cast `power` multiplies the reference's power;
// for the old cast, whose power is 1, it is the power). Single casts are
// sensitive to the exact stroke (a 7% change in line mass flipped several
// one-cast comparisons), so comparisons are run over the family, paired
// stroke by stroke, and reported with their spread.
const FAMILY = [];
for (const power of [0.85, 0.92, 1, 1.08, 1.15]) for (const pauseAdd of [-0.08, 0, 0.08]) FAMILY.push({ power, pauseAdd });
function family(opts = {}, lineHandAt) {
  return FAMILY.map((st) => {
    const c = cast(opts, lineHandAt, st);
    return { past: c.past, straight: c.straight, peakFly: c.peakFly, out: c.out };
  });
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };
// Summary of a condition against a reference family (paired by stroke).
function versus(runs, ref) {
  const d = runs.map((r, i) => r.past - ref[i].past);
  return {
    past: r2(mean(runs.map((r) => r.past))), straight: r2(mean(runs.map((r) => r.straight))), peakFly: r2(mean(runs.map((r) => r.peakFly)), 1),
    out: r2(mean(runs.map((r) => r.out))),
    diff: r2(mean(d)), diffLo: r2(q(d, 0.1)), diffHi: r2(q(d, 0.9)), diffMin: r2(Math.min(...d)), diffMax: r2(Math.max(...d)), farther: d.filter((v) => v > 0).length, n: d.length,
  };
}

const F = {};
if (!OLD) {
  // Which stroke these numbers are for (absent from the old-cast file, which
  // has to stay as it was).
  const o = castOptions(ID, 9);
  F.cast = { name: 'standard', lineOut: 9, power: r2(o.power, 3), pause: r2(o.pause, 3), family: { power: [0.85, 0.92, 1, 1.08, 1.15], pauseAdd: [-0.08, 0, 0.08] } };
}

// 1. The base cast: loop speed against fly-leg speed after the forward stop.
{
  const c = cast();
  const ratios = [];
  for (let i = 0; i < c.rec.t.length; i++) if (c.rec.loopV[i] && c.rec.legV[i] > 3) ratios.push(c.rec.loopV[i] / c.rec.legV[i]);
  ratios.sort((a, b) => a - b);
  // Tension along the line in the second after the forward stop.
  const f0 = Math.round((c.stop - c.t0 + 0.05) * 60);
  const Ts = [];
  for (let f = f0; f < Math.min(c.rec.kymo.length, f0 + 60); f++) for (const v of c.rec.kymo[f]) if (v >= 0) Ts.push(v);
  Ts.sort((a, b) => a - b);
  const legs = c.rec.legV.filter((v) => v != null && v > 0).sort((a, b) => a - b);
  // Loop positions: keep runs of 8 frames or more (short runs are the finder
  // catching a kink, not a loop).
  const loopS = c.rec.loopS.slice();
  for (let i = 0; i < loopS.length; ) {
    if (loopS[i] == null) { i++; continue; }
    let j = i; while (j < loopS.length && loopS[j] != null) j++;
    if (j - i < 8) for (let k = i; k < j; k++) loopS[k] = null;
    i = j;
  }
  F.base = { out: c.out, flyX: c.flyX, past: c.past, jumps: c.rec.jumps,
    tensionAfterStop: { median: r2(Ts[Math.floor(Ts.length / 2)], 3), p90: r2(Ts[Math.floor(Ts.length * 0.9)], 3), max: r2(Ts[Ts.length - 1], 3) },
    legRange: [r2(legs[0], 1), r2(legs[legs.length - 1], 1)], legMedian: r2(legs[Math.floor(legs.length / 2)], 1), minFlyX: c.minFlyX, straight: c.straight, peakFly: c.peakFly,
    ratioMedian: r2(ratios[Math.floor(ratios.length / 2)]), ratioN: ratios.length,
    series: { t: c.rec.t, loopV: c.rec.loopV, legV: c.rec.legV },
    kymo: c.rec.kymo, loopS, frameStop: Math.round((c.stop - c.t0 + 0.05) * 60), frames: c.rec.kymo.length };
}

// 2. Rod solver: static sag against inner rod steps (the bug we had).
{
  const rows = [];
  for (const rs of [1, 2, 4, 8, 16, 32, 64]) {
    const r = makeRig({ lineOut: 0.15, leader: 0.15, flyMass: 1e-7, runningLine: false, rodSubsteps: rs });
    r.hand.a = 0; layOut(r);
    for (let f = 0; f < 300; f++) step(r, 1 / 60, still({ ...r.hand }));
    rows.push({ rodSubsteps: rs, steps: 48 * rs * 60, sag: r2(r.hand.y - r.y[r.tip], 4) });
  }
  F.solver = rows;
}

// 2b. The model's rod held level: sag, and the first mode's frequency.
{
  const r = makeRig({ lineOut: 0.15, leader: 0.15, flyMass: 1e-7, runningLine: false });
  r.hand.a = 0; layOut(r);
  const h = still({ ...r.hand });
  for (let f = 0; f < 300; f++) step(r, 1 / 60, h);
  const sag = r.hand.y - r.y[r.tip];
  r.vy[r.tip] += 0.5;
  const ys = [];
  for (let f = 0; f < 120; f++) { step(r, 1 / 120, h); ys.push(r.y[r.tip]); }
  const mean = ys.reduce((a, b) => a + b) / ys.length;
  const z = [];
  for (let i = 1; i < ys.length; i++) if ((ys[i - 1] - mean) * (ys[i] - mean) < 0) z.push(i);
  F.rod = { sag: r2(sag, 4), hz: r2((z.length - 1) / 2 / ((z[z.length - 1] - z[0]) / 120), 1) };
}

// 3. Rod stiffness, over the stroke family.
const REF = family();
F.familyBase = versus(REF, REF);
{
  const rows = [];
  // Five rods: the model's stiffness profile scaled from a quarter to four times.
  for (const ei of [0.25, 0.5, 1, 2, 4]) {
    const runs = ei === 1 ? REF : family({ eiScale: ei });
    const r = makeRig({ lineOut: 0.15, leader: 0.15, flyMass: 1e-7, runningLine: false, eiScale: ei });
    r.hand.a = 0; layOut(r); for (let f = 0; f < 300; f++) step(r, 1 / 60, still({ ...r.hand }));
    rows.push({ eiScale: ei, sag: r2(r.hand.y - r.y[r.tip], 3), ...versus(runs, REF),
      pastLo: r2(q(runs.map((x) => x.past), 0.1)), pastHi: r2(q(runs.map((x) => x.past), 0.9)), pastMin: r2(Math.min(...runs.map((x) => x.past))), pastMax: r2(Math.max(...runs.map((x) => x.past))) });
  }
  F.stiffness = rows;
}

// 4. The fly, the taper and the leader: one change each, over the family.
{
  const bug = family({ flyMass: 0.001, flyCdA: 2e-4 });
  // Level line with the same 140 grains over its first 30 ft (9.07 g / 9.144 m).
  const level = family({ lineMu: 0.000992, lineTipMu: 0.000992, lineTipDia: 0.00115 });
  const thinLeader = family({ leaderMuButt: 0.00002, leaderDiaButt: 0.00015 });
  F.fly = { dry: versus(REF, REF), bug: versus(bug, REF) };
  // The same pair with the line let go 0.1 to 0.4 s after the stop (Figure 1
  // plays this): held, a well-timed stroke lays either fly out to the end of
  // the line, so distance only separates them once line can shoot.
  const let_go = (dt) => (dt > 0.1 && dt < 0.4 ? 'shoot' : 'hold');
  const dryShot = family({}, let_go), bugShot = family({ flyMass: 0.001, flyCdA: 2e-4 }, let_go);
  F.fly.shoot = { dry: versus(dryShot, dryShot), bug: versus(bugShot, dryShot) };
  F.variants = [
    { name: 'The model: weight-forward line, tapered leader, dry fly', ...versus(REF, REF) },
    { name: 'Level line, same 140 grains over 30 ft', ...versus(level, REF) },
    { name: 'Thin level leader (tippet size throughout)', ...versus(thinLeader, REF) },
    { name: 'Bass bug, 1 g', ...versus(bug, REF) },
  ];
}

// 5. Shoot timing over the family: let go for 0.3 s, d s after the forward stop.
{
  const rows = [];
  for (let d = -0.1; d <= 0.401; d += 0.05) {
    const runs = family({}, (dt) => (dt > d && dt < d + 0.3 ? 'shoot' : 'hold'));
    rows.push({ delay: r2(d), shot: r2(mean(runs.map((r) => r.out - 9))), ...versus(runs, REF) });
  }
  F.shoot = { rows };
}

// 6. Haul: strip at 3 m/s through the last 0.22 s of the forward stroke,
// then the same shoot (0.1 to 0.4 s after the stop), over the family.
{
  const shootOnly = family({ stripSpeed: 3 }, (dt) => (dt > 0.1 && dt < 0.4 ? 'shoot' : 'hold'));
  const hauled = family({ stripSpeed: 3 }, (dt) => (dt > -0.22 && dt < 0 ? 'strip' : dt > 0.1 && dt < 0.4 ? 'shoot' : 'hold'));
  F.haul = { without: versus(shootOnly, REF), with: versus(hauled, REF), withVsWithout: versus(hauled, shootOnly) };
}

writeFileSync(new URL(OUT, import.meta.url), JSON.stringify(F));
const brief = { ...F, base: { ...F.base, series: undefined, kymo: undefined, loopS: undefined }, solver: undefined };
console.log(JSON.stringify(brief, null, 1));
