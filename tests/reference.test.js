// Numbers quoted on the technical reference page (reference/index.html).
// Each test holds one group of the page's figures to its source: a generated
// record (casts/cast-4-level/*.json, essay/figures.json) or the model itself,
// recomputed here. The page cannot drift from the code or the records
// unnoticed. Run with REFERENCE_PRINT=1 to print the recomputed values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeRig, layOut, step, lineOutOf, lineProps, DEFAULTS, LUMP_LINE_HAND } from '../src/rodline.js';
import { casterCast } from '../src/caster.js';
import { runBuilt } from '../src/caster-run.js';
import { standardCast, standardOptions, standardStart, standardVersion } from '../src/standard.js';

const json = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));

const say = (...a) => { if (process.env.REFERENCE_PRINT) console.log(...a); };
const near = (v, want, tol, what) => assert.ok(Math.abs(v - want) <= tol, `${what}: ${v} (page says ${want}, tolerance ${tol})`);

test('reference page: the rig as discretised (nodes, masses, joint stiffness)', () => {
  const r = makeRig({});
  assert.equal(r.tip, 13); // 14 rod nodes, 0 to 13
  assert.equal(r.n, 92); // + 60 line and 18 leader segments
  near(r.segLen[1], 0.2075, 1e-9, 'rod segment length, m');
  const rodMass = (rig) => { let m = 0; for (let k = 0; k < rig.tip; k++) m += rig.segMu[k] * rig.segLen[k]; return m * 1000; };
  near(rodMass(r), 52.8, 0.05, 'fitted rod mass, g');
  near(rodMass(makeRig({ rod: 'tube' })), 58.9, 0.05, 'tube rod mass, g');
  let line = 0, leader = 0;
  for (let k = r.tip; k < r.n - 1; k++) {
    if ((r.lc[k] + r.lc[k + 1]) / 2 >= 0) line += r.segMu[k] * r.segLen[k]; else leader += r.segMu[k] * r.segLen[k];
  }
  near(line * 1000, 8.95, 0.01, '9 m of line, g');
  near(leader * 1000, 0.225, 0.002, 'leader, g');
  near(r.mass[r.tip] * 1000, 0.587, 0.002, 'tip node mass, g');
  // The line threaded inside the rod rides on the rod's nodes.
  const lump = makeRig(LUMP_LINE_HAND);
  let threaded = 0;
  for (let i = 0; i <= r.tip; i++) threaded += r.mass[i] - lump.mass[i];
  near(threaded * 1000, 0.73, 0.005, 'line mass on the rod nodes, g');
  near(lump.mass[lump.tip] * 1000, 0.551, 0.002, 'tip node mass without the threaded line, g');
  near(r.bendK[1], 129.8, 0.1, 'joint stiffness at the top of the grip, N·m/rad');
  near(r.bendK[r.tip - 1], 0.423, 0.001, 'joint stiffness one node below the tip, N·m/rad');
  // The first 30 ft of line: 140 grains is 9.072 g.
  let g = 0;
  const N = 20000;
  for (let i = 0; i < N; i++) g += (lineProps(DEFAULTS, ((i + 0.5) / N) * 9.144)[0] * 9.144) / N;
  near(g * 1000, 9.067, 0.002, 'first 30 ft of line, g');
  // The stripping guide snaps to a rod node.
  const t = makeRig({});
  let d = 0;
  for (let i = 0; i < t.guide0; i++) d += t.segLen[i];
  assert.equal(t.guide0, 3);
  near(d, 0.665, 1e-3, 'stripping guide from the butt, m');
  say('rig', { rodMass: rodMass(r), line: line * 1000, leader: leader * 1000, tipNode: r.mass[r.tip] * 1000, first30ft: g * 1000 });
});

// Free decay of the first mode: the rod clamped level by the grip, bent by a
// weight on the tip-top, let go. Damping ratio from the swing lost per half
// cycle (half cycles 2 to 7). Stepped at 1/240 s frames so the tip is sampled
// finely; `substeps: 12` then gives the step every cast uses (1/60 s over 48).
function freeDecay(grams, opts = {}) {
  const r = makeRig({ lineOut: 0.15, leader: 0.15, flyMass: 1e-7, runningLine: false, tipLoad: (grams / 1000) * 9.81, ...opts });
  r.hand.a = 0;
  layOut(r);
  const h = () => r.hand;
  const damping = r.o.rodDamping;
  r.o.rodDamping = 0.05; // settle quickly under the weight
  for (let f = 0; f < 2400; f++) step(r, 1 / 240, h);
  for (let i = 0; i < r.n; i++) r.vx[i] = r.vy[i] = 0;
  const y0 = r.y[r.tip];
  r.o.tipLoad = 0;
  r.o.rodDamping = damping;
  const dt = 1 / 240;
  const ys = [];
  for (let f = 0; f < 6 / dt; f++) { step(r, dt, h); ys.push(r.y[r.tip]); }
  const tail = ys.slice(-240);
  const rest = (Math.max(...tail) + Math.min(...tail)) / 2;
  const peaks = []; // alternate sides, at least 0.08 s apart: first mode only
  for (let i = 1; i < ys.length - 1; i++) {
    if ((ys[i] - ys[i - 1]) * (ys[i + 1] - ys[i]) >= 0) continue;
    const a = ys[i] - rest;
    const last = peaks.at(-1);
    if (!last || (i * dt - last.t > 0.08 && Math.sign(a) !== Math.sign(last.a))) peaks.push({ t: i * dt, a });
  }
  const amps = [rest - y0, ...peaks.map((p) => Math.abs(p.a))];
  const d = Math.log(amps[2] / amps[8]) / 6;
  return { start: amps[0], hz: 3 / (peaks[7].t - peaks[1].t), zeta: d / Math.hypot(Math.PI, d), halfCycleRatio: amps[3] / amps[2] };
}

test('reference page: the bare rod rings with a damping ratio of 0.12 and a first mode of 3.0 Hz at the step casts use', () => {
  const bare = { runningLine: false }; // bench rods carry no line
  const shipped = freeDecay(25, { ...bare, substeps: 12 });
  const quarter = freeDecay(25, bare);
  const noDamping = freeDecay(25, { ...bare, substeps: 12, rodDamping: 0 });
  const noDrag = freeDecay(25, { ...bare, rodDamping: 0, cn: 0, ct: 0 });
  say('free decay', { shipped, quarter, noDamping, noDrag });
  near(shipped.zeta, 0.12, 0.006, 'damping ratio at the shipped step');
  near(shipped.hz, 3.0, 0.05, 'first mode at the shipped step, Hz');
  near(shipped.halfCycleRatio, 0.67, 0.02, 'swing kept per half cycle');
  near(quarter.zeta, 0.123, 0.006, 'damping ratio at a quarter of the shipped step');
  near(quarter.hz, 3.13, 0.05, 'first mode at a quarter of the shipped step, Hz');
  near(noDamping.zeta, 0.023, 0.006, 'damping ratio with rodDamping 0');
  assert.ok(Math.abs(noDrag.zeta) < 0.006, `damping ratio with no damping and no air drag: ${noDrag.zeta}`);
  // A line threaded through the guides lowers the first mode: running line (0.35 g/m)
  // inside the rod, 0.15 m of it outside, at the step casts use.
  const thin = { lineMu: DEFAULTS.runMu, lineTipMu: DEFAULTS.runMu, substeps: 12 };
  near(freeDecay(25, { ...thin, runningLine: false }).hz, 3.01, 0.04, 'first mode, bare, Hz');
  near(freeDecay(25, { ...thin, runningLine: true }).hz, 2.93, 0.04, 'first mode with the running line threaded, Hz');
  // Stiffness-proportional damping with relaxation time c: zeta = c * omega / 2.
  near(DEFAULTS.rodDamping * 2 * Math.PI * 3.2 / 2, 0.12, 0.002, 'c * omega / 2 at 3.2 Hz');
});

// [key, plain, min, max] as the page prints them; tolerance is half the last digit shown.
const rowsMatch = (rec, group, rows, what) => {
  for (const [key, plain, min, max, tol] of rows) {
    const v = rec[group][key];
    assert.ok(v, `${what}: no ${group}.${key}`);
    near(v.plain, plain, tol, `${what} ${key}`);
    if (min != null) near(v.min, min, tol, `${what} ${key} min`);
    if (max != null) near(v.max, max, tol, `${what} ${key} max`);
  }
};

test('reference page: the event table is the standard cast\'s generated records (casts/cast-4-level)', () => {
  const r9 = json('../casts/cast-4-level/9m.json');
  const r75 = json('../casts/cast-4-level/7.5m.json');
  assert.equal(r9.status, 'standard');
  assert.equal(standardVersion(9), 'cast-4-level');
  assert.equal(standardVersion(7.5), 'cast-4-level');
  rowsMatch(r75, 'events', [
    ['lbMavT', -0.121, -0.121, -0.117, 0.0006], ['lbMavTip', 11.8, 11.5, 12.2, 0.06], ['lbMavPct', 55, 54, 59, 0.6],
    ['lbMclT', -0.076, -0.082, -0.071, 0.0006], ['lbMclTip', 15.9, 14.8, 16.4, 0.06], ['lbMclPct', 74, 72, 76, 0.6], ['lbMclChordPct', 90.1, 88.5, 91.9, 0.06],
    ['lbHalfT', -0.057, -0.061, -0.048, 0.0006], ['lbHalfTip', 17.1, 17.1, 17.9, 0.06], ['lbHalfPct', 80, 80, 86, 0.6],
    ['lbMaxTipT', 0, -0.002, 0.006, 0.0006], ['lbRspTip', 21.4, 20.2, 22.2, 0.06],
    ['lbMcfT', 0.059, 0.057, 0.061, 0.0006], ['lbMcfTip', 1.8, 1.7, 2.3, 0.06], ['lbMcfChordPct', 97.0, 96.7, 97.1, 0.06],
    ['lbButtMinAfterRsp', 13.7, 9.8, 15.8, 0.06], ['lbButtSecondPeak', 45.5, 42.6, 47.0, 0.06],
    ['lbIlsT', -0.122, -0.122, -0.117, 0.0006], ['lbIlsSpeed', 16.9, 15.6, 18.1, 0.06], ['lbIlsPct', 79, 76, 84, 0.6],
  ], '7.5 m');
  rowsMatch(r9, 'events', [
    ['lbMavT', -0.128, -0.129, -0.126, 0.0006], ['lbMavTip', 12.9, 12.3, 13.2, 0.06], ['lbMavPct', 59, 56, 59, 0.6],
    ['lbMclT', -0.088, -0.101, -0.080, 0.0006], ['lbMclTip', 16.1, 14.9, 16.7, 0.06], ['lbMclPct', 73, 69, 76, 0.6], ['lbMclChordPct', 86.4, 85.8, 88.1, 0.06],
    ['lbHalfT', -0.060, -0.064, -0.053, 0.0006], ['lbHalfTip', 18.8, 18.3, 19.5, 0.06], ['lbHalfPct', 86, 84, 89, 0.6],
    ['lbMaxTipT', -0.015, -0.017, -0.002, 0.0006], ['lbRspTip', 21.9, 21.4, 22.8, 0.06],
    ['lbMcfT', 0.055, 0.053, 0.057, 0.0006], ['lbMcfTip', 2.1, 1.7, 2.3, 0.06], ['lbMcfChordPct', 97.5, 97.2, 97.7, 0.06],
    ['lbButtMinAfterRsp', 13.9, 10.5, 15.8, 0.06], ['lbButtSecondPeak', 45.6, 43.1, 46.9, 0.06],
    ['lbIlsT', -0.129, -0.130, -0.127, 0.0006], ['lbIlsSpeed', 17.7, 16.4, 18.6, 0.06], ['lbIlsPct', 81, 75, 85, 0.6],
  ], '9 m');
  rowsMatch(r75, 'measures', [['rotPeak', 330, 304, 354, 0.6]], '7.5 m');
  // The published ranges the page prints are the ones the records carry.
  assert.deepEqual(r9.events.lbIlsPct.published.range, [83, 89]);
  assert.deepEqual(r9.events.lbRspTip.published.range, [22, 26]);
  assert.deepEqual(r9.events.lbMcfT.published.range, [0.048, 0.06]);
});

test('reference page: the standard cast\'s limits at 9 m are its generated record', () => {
  const r9 = json('../casts/cast-4-level/9m.json');
  rowsMatch(r9, 'measures', [
    ['tipDipCm', 9.4, 3.8, 12.4, 0.06], ['loopCm', 89, 78, 108, 0.6], ['tailEarlyCm', 0, 0, 8.8, 0.06],
    ['backClearAfterStop', 1.33, 1.05, 1.55, 0.006], ['backClear', 2.47, 1.95, 2.84, 0.006],
    ['backSink', 0.92, 0.59, 1.25, 0.006], ['backStraightenAboveTip', 1.42, 0.96, 1.81, 0.006],
    ['backFlyLegDeg', 13, null, null, 0.6], ['oppositeDeg', 14, 12, 16, 0.6],
    ['strokeLeadsTurnover', 0.075, -0.05, 0.21, 0.006], ['rotPeak', 318, 293, 333, 0.6],
    ['layout', 0.94, 0.937, 0.941, 0.0006], ['flyX', 13.84, null, null, 0.006], ['halfCycle', 1.31, null, null, 0.006],
  ], '9 m');
  const st = r9.stroke;
  near(st.backStrokeS, 0.360, 0.0006, 'back cast, s');
  near(st.pauseS, 0.932, 0.0006, 'pause, s');
  near(st.forwardStrokeS, 0.382, 0.0006, 'forward cast, s');
  near(st.forwardArcDeg, 55.7, 0.06, 'forward arc, deg');
  near(st.backHandTravelCm, 50, 0.06, 'back hand travel, cm');
  near(st.forwardHandTravelCm, 57.5, 0.06, 'forward hand travel, cm');
});

test('reference page: haul, shoot and loop-speed figures are essay/figures.json', () => {
  const F = json('../essay/figures.json');
  assert.equal(F.cast.name, 'standard');
  near(F.haul.without.peakFly, 27.7, 0.05, 'peak fly speed, shoot alone');
  near(F.haul.with.peakFly, 30.7, 0.05, 'peak fly speed, haul');
  near(F.haul.withVsWithout.diff, 0.35, 0.005, 'haul against shoot alone, m');
  near(F.haul.withVsWithout.diffMin, -0.8, 0.005, 'haul against shoot alone, worst stroke');
  near(F.haul.withVsWithout.diffMax, 1.12, 0.005, 'haul against shoot alone, best stroke');
  assert.equal(F.haul.withVsWithout.farther, 12);
  near(F.haul.with.out, 9.92, 0.005, 'line out after the haul');
  near(F.haul.without.out, 10.28, 0.005, 'line out, shoot alone');
  near(F.haul.with.straight, 0.93, 0.005, 'layout, haul');
  near(F.haul.without.straight, 0.88, 0.005, 'layout, shoot alone');
  const at = (d) => F.shoot.rows.find((r) => Math.abs(r.delay - d) < 1e-9);
  for (const [d, shot, diff, farther] of [[0.1, 1.28, 0.4, 13], [0.15, 0.8, 0.63, 14], [0.05, 1.52, -0.08, 6], [0, 2.15, -1.22, 2]]) {
    near(at(d).shot, shot, 0.005, `shot at ${d}`);
    near(at(d).diff, diff, 0.005, `gain at ${d}`);
    assert.equal(at(d).farther, farther);
  }
  near(at(-0.05).diff, -6.13, 0.005, 'let go 0.05 s before the stop');
  for (const d of [0.2, 0.25, 0.3, 0.35, 0.4]) assert.ok(at(d).shot >= 0.1 && at(d).shot <= 0.33, `line still shoots at ${d}: ${at(d).shot}`);
  near(F.base.ratioMedian, 0.51, 0.005, 'loop speed over fly-leg speed');
  assert.equal(F.base.ratioN, 53);
  near(F.solver.find((r) => r.rodSubsteps === 16).sag, 0.0544, 1e-4, 'sag at 16 rod substeps');
  near(F.solver.find((r) => r.rodSubsteps === 64).sag, 0.0506, 1e-4, 'sag at 64 rod substeps');
});

const cast = (L, rig = {}) => runBuilt((t0, hand, lo) => standardCast(t0, hand, { lineOut: lo ?? L }), { lineOut: L, rig });

test('reference page: layout by line length, and where the hand limits bind', () => {
  const want = { 6: 0.86, 6.75: 0.88, 7.5: 0.92, 9: 0.94, 10.5: 0.93, 12: 0.97, 13.5: 0.71, 15: 0.13 };
  const got = {};
  for (const [L, v] of Object.entries(want)) { got[L] = cast(Number(L)).layout; near(got[L], v, 0.012, `layout at ${L} m`); }
  say('layout', got);
  assert.equal(standardVersion(5), 'cast-0-scripted');
  assert.equal(standardVersion(10.5), 'cast-4-level');
  assert.equal(standardVersion(12), 'cast-2-high-back');
  const c9 = casterCast(0, DEFAULTS.hand, standardOptions(9));
  assert.equal(Math.max(...Object.values(c9.stretch)), 1); // no limit binds at 9 m
  near(c9.peaks.forward.handSpeed, 3.02, 0.01, 'hand speed, 9 m forward');
  near(c9.peaks.forward.handAccel, 54.5, 0.1, 'hand acceleration, 9 m forward');
  near(c9.peaks.forward.rotSpeed, 318, 1, 'rotation, 9 m forward');
  near(c9.peaks.forward.rotAccel, 8120, 10, 'rotational acceleration, 9 m forward');
  near(c9.peaks.back.handSpeed, 2.41, 0.01, 'hand speed, 9 m back');
  near(c9.peaks.back.handAccel, 43.1, 0.1, 'hand acceleration, 9 m back');
  near(c9.peaks.back.rotSpeed, 490, 1, 'rotation, 9 m back');
  near(c9.peaks.back.rotAccel, 13190, 10, 'rotational acceleration, 9 m back');
  const c105 = casterCast(0, DEFAULTS.hand, standardOptions(10.5));
  near(c105.stretch.back, 1.05, 0.005, 'time stretch, 10.5 m back cast');
  near(c105.stretch.forward, 1.04, 0.005, 'time stretch, 10.5 m forward cast');
  near(casterCast(0, DEFAULTS.hand, standardOptions(12)).stretch.back, 1.08, 0.005, 'time stretch, 12 m back cast');
  // One stroke's rotation peak to the next.
  const rate = (t) => (c9.at(t + 1e-4).a - c9.at(t - 1e-4).a) / 2e-4;
  let tb = 0, wb = 0, tf = 0, wf = 0;
  for (let t = c9.stops.liftEnd; t <= c9.stops.back; t += 1 / 960) if (rate(t) > wb) { wb = rate(t); tb = t; }
  for (let t = c9.stops.fwdStart; t <= c9.stops.fwd; t += 1 / 960) if (-rate(t) > wf) { wf = -rate(t); tf = t; }
  near(tf - tb, 1.31, 0.006, 'back peak to forward peak, s');
});

test('reference page: sensitivity of the standard cast to the two drag coefficients and to rod damping', () => {
  const rows = [[{}, 1.01, 0.92, 21.9, 0.94], [{ ct: 0.01 }, 0.82, 1.11, 21.5, 0.94], [{ ct: 0.005 }, 0.74, 1.30, 20.4, 0.94], [{ cn: 0.5 }, 0.89, 1.41, 23.2, 0.93], [{ cn: 2 }, 1.21, 0.41, 20.6, 0.94]];
  for (const [rig, unroll, sink, tip, layout] of rows) {
    const m = cast(9, rig);
    const what = JSON.stringify(rig);
    say('drag', what, m.backUnrollTime, m.backSink, m.tipSpeedAtRsp, m.layout);
    near(m.backUnrollTime, unroll, 0.012, `${what} back cast straightens after, s`);
    near(m.backSink, sink, 0.012, `${what} sink, m`);
    near(m.tipSpeedAtRsp, tip, 0.06, `${what} tip speed at rod-straight`);
    near(m.layout, layout, 0.006, `${what} layout`);
  }
  near(cast(9, { rodDamping: 0.002 }).tipSpeedAtRsp, 23.4, 0.06, 'tip speed at rod-straight with rodDamping 0.002');
});

test('reference page: the standard cast starts from a line at rest', () => {
  const r = makeRig({});
  const s = standardStart(r.o.hand, lineOutOf(r));
  r.hand = { ...s };
  layOut(r);
  for (let f = 0; f < 90; f++) step(r, 1 / 60, () => s);
  let v = 0;
  for (let i = r.tip + 1; i < r.n; i++) v = Math.max(v, Math.hypot(r.vx[i], r.vy[i]));
  say('fastest line node after settling, m/s', v);
  assert.ok(v < 0.01, `fastest line node after 90 settling frames: ${v} m/s`);
  near((s.a * 180) / Math.PI, -19.2, 0.1, 'start angle, deg');
  // Where the tip ends, for the layout measure's ceiling.
  const m = runBuilt((t0, hand, lo) => standardCast(t0, hand, { lineOut: lo ?? 9 }), { lineOut: 9, record: true });
  const last = m.frames.at(-1);
  near(last.y[last.tip], 1.6, 0.05, 'tip height at the end of the cast, m');
});
