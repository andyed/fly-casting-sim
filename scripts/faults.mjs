// The casting-fault gallery: every fault in src/faults.js run on the sim's
// default rig, measured against the sim's standard cast, and drawn.
// Deterministic: fixed 1/60 s frames, no wall clock, no randomness; the casts
// are spread over worker threads but each is a pure function of its job.
//   node scripts/faults.mjs              ->  faults/faults.json, faults/svg/*.svg, faults/index.html
//   node scripts/faults.mjs --draw-only  ->  the drawings and the page again, numbers read from faults.json
// About 700 casts; a few minutes on eight threads.
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { FAULTS, FAMILY, CLEAN, withStroke, judge } from '../src/faults.js';
import { LUMP_LINE_HAND } from '../src/rodline.js';
import { standardVersion } from '../src/standard.js';
import { runCast, flat } from '../src/measure.js';
import { castScript } from '../src/faults.js';
import { runBuilt } from '../src/caster-run.js';
import { strobeSvg } from './strobe.mjs';

const LUMP = LUMP_LINE_HAND; // the other line-hand option: one lump of line behind the tip (rodline.js)
const fault = (id) => FAULTS.find((f) => f.id === id);
const strip = (res) => { const { rec, settled, ...rest } = res; return rest; };

// A job names a cast; the worker rebuilds its spec from src/faults.js.
//   { id, level, st, ref, rl }: fault id (null = the standard cast), severity
//   level, family index (null = the plain stroke), ref: the fault's reference
//   line hand instead of its own, rl: the lump line hand, std: the standard
//   stroke for that length of line.
function runJob(j) {
  const f = j.id ? fault(j.id) : null;
  let spec = f && !j.ref ? f.spec(j.level) : {};
  if (j.std != null) spec = { lineOut: j.std };
  if (j.st != null) spec = withStroke(spec, FAMILY[j.st]);
  const lineHand = !f ? [] : j.ref ? f.refLineHand ?? [] : f.windows(j.level);
  const res = strip(runCast(spec, { lineHand, rig: j.rl ? LUMP : {} }));
  Object.assign(res.back, backMeasures(spec, lineHand.length > 0));
  return res;
}

// The caster runner's back-cast measures (src/caster-run.js, the ones the
// record in casts/ uses), for the same stroke. That runner has no line hand,
// so for a haul or a shoot only the measures taken before the forward stop
// are kept.
const r3 = (v) => (Number.isFinite(v) ? Number(v.toFixed(3)) : null);
function builtRun(spec, record = false) {
  const L = spec.lineOut ?? 9;
  return runBuilt((t0, hand) => castScript(t0, hand, { ...spec, lineOut: L }), { lineOut: L, record });
}
function backMeasures(spec, hasLineHand) {
  const b = builtRun(spec);
  return {
    clear: r3(b.backClear), // m: lowest point behind the caster, back stop to forward stop
    clearAfterStop: hasLineHand ? null : r3(b.backClearAfterStop), // m: the same after the forward stop
    sink: r3(b.backSink), // m the line behind sinks from its apex until the power comes on
    launchDeg: r3(b.backFlyLegDeg), // back cast's fly leg, degrees above level
    fwdLaunchDeg: hasLineHand ? null : r3(b.fwdFlyLegDeg), // forward cast's fly leg (minus is down)
    offLineDeg: hasLineHand ? null : r3(b.oppositeDeg), // off a straight line through the caster (180 degree rule)
    leadS: r3(b.strokeLeadsTurnover), // s the forward stroke starts before the back cast straightens (minus: after)
  };
}

if (!isMainThread) {
  parentPort.on('message', (j) => parentPort.postMessage({ key: j.key, res: runJob(j) }));
}

function runAll(jobs) {
  const nw = Math.max(1, Math.min(Number(process.env.FAULTS_THREADS) || 8, availableParallelism() - 1, jobs.length));
  return new Promise((resolve, reject) => {
    const out = new Map();
    let next = 0, done = 0;
    const workers = [];
    const feed = (w) => { if (next < jobs.length) w.postMessage(jobs[next++]); };
    for (let i = 0; i < nw; i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: {} });
      w.on('message', ({ key, res }) => {
        out.set(key, res);
        done++;
        if (done % 50 === 0) process.stderr.write(`${done}/${jobs.length}\n`);
        if (done === jobs.length) { for (const x of workers) x.terminate(); resolve(out); } else feed(w);
      });
      w.on('error', reject);
      workers.push(w);
      feed(w);
    }
  });
}

if (isMainThread) await main();

async function main() {
const OUT = new URL('../faults/', import.meta.url);
mkdirSync(new URL('svg/', OUT), { recursive: true });
const drawOnly = process.argv.includes('--draw-only');

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const r2 = (v, d = 2) => (v == null || !Number.isFinite(v) ? null : Number(v.toFixed(d)));

// The numbers summarised over the stroke family.
const KEYS = [
  'tip.dipCm', 'tip.dipWholeCm', 'tip.domeCm', 'tip.belowChordCm', 'tip.aimDeg', 'tip.peakSpeed',
  'rod.loadCm', 'rod.loadAt', 'rod.counterflexCm', 'rod.peakTensionN', 'rod.peakTensionAt',
  'line.loopHeightCm', 'line.tailCm', 'line.tailFrames', 'line.flyLegDipCm', 'line.rodLegWaveCm', 'line.rodLegTensionN',
  'line.straight', 'line.flyX', 'line.peakFly', 'line.shot',
  'back.reach', 'back.unrollAtFwdStart', 'back.unrollAtPower', 'back.turnoverBeforePower', 'back.peakFly',
  'back.lowInPause', 'back.lowEarlyInPause', 'back.lowAtFwdStart', 'back.dropInPause', 'back.lowAfterFwdStart', 'back.flyLowBehind', 'back.flyLowBehindX', 'back.flyLowBehindDt',
  'back.lowestBehind', 'back.groundBehindM',
  'back.clear', 'back.clearAfterStop', 'back.sink', 'back.launchDeg', 'back.fwdLaunchDeg', 'back.offLineDeg', 'back.leadS',
  'line.tailRiseCm',
];
// How many strokes cross, and in which shape (src/measure.js tailShape).
const shapes = (runs) => ({ dip: runs.filter((r) => r['line.tailShape'] === 'dip').length, end: runs.filter((r) => r['line.tailShape'] === 'end').length, none: runs.filter((r) => r['line.tailShape'] == null).length });

// Fault against reference, paired stroke by stroke. A metric that is null on
// either side of a pair (no loop to measure, say) drops that pair; n says how
// many pairs are left.
function versus(runs, ref) {
  const o = {};
  for (const k of KEYS) {
    const pairs = runs.map((r, i) => [r[k], ref[i][k]]).filter(([a, b]) => a != null && b != null);
    if (!pairs.length) { o[k] = { n: 0 }; continue; }
    const d = pairs.map(([a, b]) => a - b);
    o[k] = {
      fault: r2(mean(pairs.map((p) => p[0]))), ref: r2(mean(pairs.map((p) => p[1]))),
      diff: r2(mean(d)), diffMin: r2(Math.min(...d)), diffMax: r2(Math.max(...d)),
      up: d.filter((v) => v > 0).length, down: d.filter((v) => v < 0).length, n: pairs.length,
      faultMin: r2(Math.min(...pairs.map((p) => p[0]))), faultMax: r2(Math.max(...pairs.map((p) => p[0]))),
      refMin: r2(Math.min(...pairs.map((p) => p[1]))), refMax: r2(Math.max(...pairs.map((p) => p[1]))),
    };
  }
  return o;
}

// The standard cast's record, written by scripts/casts.mjs.
function standardBlock(cleanFam) {
  const id = standardVersion(9);
  const rec = JSON.parse(readFileSync(new URL(`../casts/${id}/9m.json`, import.meta.url), 'utf8'));
  const m = rec.measures;
  const after = m.backClearAfterStop, lead = m.strokeLeadsTurnover;
  const f2 = (v) => v.toFixed(2);
  return {
    id, name: rec.name, record: `casts/${id}/9m.json`, strokes: cleanFam.length,
    lowestBehindAfterStopM: { plain: after.plain, min: after.min, max: after.max },
    forwardStrokeLeadsStraighteningS: { plain: lead.plain, min: lead.min, max: lead.max, measured: lead.published?.about ?? null, source: lead.published?.source ?? null },
    tipPathDipCm: cleanFam.map((c) => c['tip.dipCm']),
    rodLegWaveCm: cleanFam.map((c) => c['line.rodLegWaveCm']),
    note: `The standard cast (${id}) has flaws of its own: while the fly leg comes through after the forward stop, the lowest line behind the caster is ${f2(after.plain)} m above the water (${f2(after.min)} to ${f2(after.max)} m over fifteen strokes), and its forward stroke starts ${f2(lead.plain)} s before the back cast straightens, where Ekander’s simulated reference cast leads by about ${lead.published?.about ?? 'more'} s.`,
  };
}

// ---- run everything ----------------------------------------------------------
const hasHand = (f) => !!f.lineHand;
const refKeyOf = (f, rl) => (hasHand(f) ? `ref:${JSON.stringify(f.refLineHand)}:${rl ? 'rl' : ''}` : 'clean');
let J;
if (drawOnly) {
  J = JSON.parse(readFileSync(new URL('faults.json', OUT), 'utf8'));
} else {
  const jobs = [];
  const add = (key, j) => { if (!jobs.some((x) => x.key === key)) jobs.push({ key, ...j }); return key; };
  const fam = (prefix, j) => FAMILY.map((_, i) => add(`${prefix}#${i}`, { ...j, st: i }));
  add('clean', { id: null });
  add('clean2', { id: null }); // the same cast again, queued last: nothing may carry over
  fam('clean', { id: null });
  const plan = {};
  for (const f of FAULTS) {
    const p = (plan[f.id] = {});
    p.levels = f.levels.map((v) => add(`${f.id}@${v}`, { id: f.id, level: v }));
    p.fam = fam(`${f.id}@${f.show}`, { id: f.id, level: f.show });
    p.ref = hasHand(f) ? fam(refKeyOf(f, false), { id: f.id, ref: true }) : fam('clean', { id: null });
    if (hasHand(f)) {
      // The same fault and reference with the other line-hand option.
      p.famRl = fam(`${f.id}@${f.show}:rl`, { id: f.id, level: f.show, rl: true });
      p.refRl = fam(refKeyOf(f, true), { id: f.id, ref: true, rl: true });
      p.levelsRl = f.levels.map((v) => add(`${f.id}@${v}:rl`, { id: f.id, level: v, rl: true }));
    }
    if (f.lineOut) p.std = f.levels.map((v) => add(`std@${v}`, { id: null, std: v }));
  }
  jobs.push(jobs.splice(jobs.findIndex((j) => j.key === 'clean2'), 1)[0]);
  const R = await runAll(jobs);
  const get = (keys) => keys.map((k) => flat(R.get(k)));
  const cleanFam = get(FAMILY.map((_, i) => `clean#${i}`));
  J = {
    note: 'All casts: makeRig({ lineOut: 9 }) with default rod, line, leader and line hand (the line-length fault changes lineOut only; lumpLineHand blocks repeat a line-hand fault with the other line-hand option, one lump of line behind the tip), laid out from the cast\'s own start pose, 90 settling frames, then the stroke. The reference is the sim\'s standard cast (src/standard.js). Lengths in cm or m as named, angles in degrees, times in seconds, tension in newtons, speeds in m/s. Family = 5 powers x 3 pause offsets, paired with the reference stroke by stroke.',
    clean: R.get('clean'),
    // The same cast run first and last must give the same numbers: nothing carries over.
    cleanRepeatIdentical: JSON.stringify(R.get('clean')) === JSON.stringify(R.get('clean2')),
    cleanFamily: versus(cleanFam, cleanFam),
    // The standard cast's own flaws, from its record in casts/ (scripts/casts.mjs) and from this run's family.
    standardCast: standardBlock(cleanFam),
    faults: {},
  };
  for (const f of FAULTS) {
    const p = plan[f.id];
    const d = (J.faults[f.id] = {
      title: f.title, expect: f.expect, motion: f.motion, pattern: f.pattern, verdict: f.verdict, confidence: f.confidence, castVersion: f.castVersion ?? null,
      param: f.param, show: f.show, reference: hasHand(f) ? 'the standard cast with the well-timed line hand' : 'the standard cast',
      shown: R.get(`${f.id}@${f.show}`),
      levels: f.levels.map((v, i) => ({ level: v, ...R.get(p.levels[i]) })),
      family: versus(get(p.fam), get(p.ref)),
      crossing: { fault: shapes(get(p.fam)), reference: shapes(get(p.ref)) },
    });
    if (hasHand(f)) {
      d.referenceVsHold = versus(get(p.ref), cleanFam); // the well-timed line hand against no line hand at all
      d.lumpLineHand = {
        family: versus(get(p.famRl), get(p.refRl)),
        crossing: { fault: shapes(get(p.famRl)), reference: shapes(get(p.refRl)) },
        levels: f.levels.map((v, i) => ({ level: v, ...R.get(p.levelsRl[i]) })),
      };
    }
    if (f.lineOut) d.standardAtLength = f.levels.map((v, i) => ({ level: v, ...R.get(p.std[i]) }));
  }
  writeFileSync(new URL('faults.json', OUT), JSON.stringify(J, null, 1));
}
// The verdict each fault's numbers give (src/faults.js judge). A written
// verdict that disagrees stops the run unless FAULTS_DRAFT is set.
const disagree = [];
for (const f of FAULTS) {
  const v = judge(f.id, J.faults[f.id]);
  J.faults[f.id].verdictFromNumbers = v;
  if (v !== f.verdict) disagree.push(`${f.id}: written ${f.verdict}, numbers give ${v}`);
}
if (disagree.length) {
  console.error(`verdicts disagree with the numbers:\n  ${disagree.join('\n  ')}`);
  if (!process.env.FAULTS_DRAFT) process.exit(1);
}
// Text comes from src/faults.js, so a draw-only run picks up edits to it.
for (const f of FAULTS) Object.assign(J.faults[f.id], { title: f.title, motion: f.motion, pattern: f.pattern, verdict: f.verdict, castVersion: f.castVersion ?? null });
writeFileSync(new URL('faults.json', OUT), JSON.stringify(J, null, 1));

// The casts the figures draw, recorded here (they repeat casts already measured).
const cleanRec = runCast({}, { record: true });
const refRecs = new Map();
const drawn = FAULTS.map((f) => {
  const shown = runCast(f.spec(f.show), { lineHand: f.windows(f.show), record: true });
  let refRec = cleanRec;
  if (hasHand(f)) {
    const k = refKeyOf(f, false);
    if (!refRecs.has(k)) refRecs.set(k, runCast({}, { lineHand: f.refLineHand, record: true }));
    refRec = refRecs.get(k);
  }
  return { f, shown, refRec, refIsClean: !hasHand(f) };
});

// ---- drawing -----------------------------------------------------------------
// White ground, near-black text (#111 on #fff is 18.9:1); every label is 14 px
// or larger at natural size. Colour carries the line's time order only, and
// each colour is named in the legend in black text.
const INK = '#111111';
const TIMES = [0.1, 0.3, 0.5, 0.75, 1.0]; // s after the forward stop
const COLS = ['#1b4f9c', '#0b7a75', '#6a3fb0', '#a85a00', '#a8123e'];
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const text = (x, y, s, { size = 14, bold = false, anchor = 'start' } = {}) =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" fill="${INK}" text-anchor="${anchor}"${bold ? ' font-weight="700"' : ''}>${esc(s)}</text>`;
const frameAt = (rec, t) => rec.frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
const poly = (pts, attrs) => `<polyline fill="none" points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}" ${attrs}/>`;

// The stroke close up: hand path, rod at four instants, tip path.
// World box holding the rods and tip paths of both casts, so the two stroke
// panels share one scale.
function strokeView(recs, w, h) {
  let xa = Infinity, xb = -Infinity, ya = Infinity, yb = -Infinity;
  for (const rec of recs) {
    const m = rec.marks;
    for (const t of [m.fwdStart, rec.loadT, rec.rspT ?? m.fwdStop, rec.counterT ?? m.fwdStop + 0.1]) {
      const f = frameAt(rec, t);
      for (let k = 0; k <= f.tip; k++) { xa = Math.min(xa, f.x[k]); xb = Math.max(xb, f.x[k]); ya = Math.min(ya, f.y[k]); yb = Math.max(yb, f.y[k]); }
    }
  }
  const padTop = 62, padBottom = 62, padSide = 26; // room for the title, the number tags and the two caption lines
  const sc = Math.min((w - 2 * padSide) / (xb - xa), (h - padTop - padBottom) / (yb - ya));
  return { sc, vx0: (xa + xb) / 2 - w / 2 / sc, vy1: yb + padTop / sc };
}

function strokePanel(res, x0, y0, w, h, title, clipId, view) {
  const { rec } = res;
  const m = rec.marks;
  const { sc, vx0, vy1 } = view;
  const X = (x) => x0 + (x - vx0) * sc;
  const Y = (y) => y0 + (vy1 - y) * sc;
  let s = `<clipPath id="${clipId}"><rect x="${x0}" y="${y0}" width="${w}" height="${h}"/></clipPath>`;
  s += `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#ffffff" stroke="#444444"/>`;
  s += `<g clip-path="url(#${clipId})">`;
  // Rod at: forward start, hardest bend, rod straight (or the stop), deepest counterflex.
  const instants = [m.fwdStart, rec.loadT, rec.rspT ?? m.fwdStop, rec.counterT ?? m.fwdStop + 0.1];
  const tags = [];
  instants.forEach((t, i) => {
    const f = frameAt(rec, t);
    const pts = [];
    for (let k = 0; k <= f.tip; k++) pts.push([X(f.x[k]), Y(f.y[k])]);
    s += poly(pts, `stroke="#555555" stroke-width="${i === 0 ? 2.5 : 2}"${i === 3 ? ' stroke-dasharray="6 4"' : ''}`);
    tags.push({ i, x: X(f.x[f.tip]), y: Y(f.y[f.tip]) });
  });
  // Tip path: solid to the rod-straight instant, dashed through the counterflex.
  const tEnd = rec.rspT ?? m.fwdStop + 0.15;
  const tAfter = (rec.counterT ?? tEnd) + 0.02;
  s += poly(rec.tipS.filter((p) => p.t >= m.fwdStart && p.t <= rec.powerT).map((p) => [X(p.x), Y(p.y)]), 'stroke="#a8123e" stroke-width="1.5"');
  s += poly(rec.tipS.filter((p) => p.t >= rec.powerT && p.t <= tEnd).map((p) => [X(p.x), Y(p.y)]), 'stroke="#a8123e" stroke-width="3.5"');
  s += poly(rec.tipS.filter((p) => p.t >= tEnd && p.t <= tAfter).map((p) => [X(p.x), Y(p.y)]), 'stroke="#a8123e" stroke-width="2" stroke-dasharray="3 4"');
  // Hand path over the forward stroke.
  const hp = [];
  for (let t = m.fwdStart; t <= m.fwdStop + 1e-9; t += 1 / 240) { const p = rec.at(t); hp.push([X(p.x), Y(p.y)]); }
  s += poly(hp, 'stroke="#111111" stroke-width="5" stroke-linecap="round"');
  s += '</g>';
  // Number tags at the tips, pushed apart so they never sit on each other.
  tags.sort((a, b) => a.x - b.x);
  let lastX = -Infinity;
  for (const t of tags) {
    let tx = Math.max(t.x, lastX + 24);
    tx = Math.min(x0 + w - 12, Math.max(x0 + 12, tx));
    const ty = Math.max(y0 + 44, Math.min(y0 + h - 60, t.y - 10));
    s += `<circle cx="${tx.toFixed(1)}" cy="${(ty - 5).toFixed(1)}" r="10" fill="#ffffff" stroke="${INK}"/>` + text(tx, ty, String(t.i + 1), { anchor: 'middle', bold: true });
    lastX = tx;
  }
  s += text(x0 + 10, y0 + 22, title, { size: 16, bold: true });
  s += text(x0 + 10, y0 + h - 30, `power stroke: tip dips ${res.tip.dipCm} cm, domes ${res.tip.domeCm} cm`);
  s += text(x0 + 10, y0 + h - 10, `bend ${res.rod.loadCm} cm, counterflex ${res.rod.counterflexCm ?? 'none'}${res.rod.counterflexCm == null ? '' : ' cm'}`);
  return s;
}

// Rod-butt rotation speed against time, reference and fault overlaid.
function rotChart(ref, shown, x0, y0, w, h, refName) {
  const padL = 58, padB = 44, padT = 30;
  const series = [ref, shown].map((r) => r.rec.rot.filter((p) => p.t >= r.rec.marks.fwdStart - 0.03 && p.t <= r.rec.marks.fwdStop + 0.1).map((p) => ({ t: p.t - r.rec.stop, w: -p.w })));
  const tMin = Math.min(...series.flat().map((p) => p.t)), tMax = Math.max(...series.flat().map((p) => p.t));
  const wMax = Math.max(100, ...series.flat().map((p) => p.w));
  const top = Math.ceil(wMax / 100) * 100;
  const X = (t) => x0 + padL + ((t - tMin) / (tMax - tMin)) * (w - padL - 12);
  const Y = (v) => y0 + padT + (1 - Math.max(0, v) / top) * (h - padT - padB);
  let s = `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#ffffff" stroke="#444444"/>`;
  s += text(x0 + 10, y0 + 20, 'Rod-butt rotation speed (°/s)', { size: 15, bold: true });
  for (let v = 0; v <= top; v += top > 400 ? 200 : 100) {
    s += `<line x1="${x0 + padL}" x2="${x0 + w - 12}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="#cccccc"/>` + text(x0 + padL - 6, Y(v) + 5, String(v), { anchor: 'end' });
  }
  const step = tMax - tMin > 0.5 ? 0.2 : 0.1;
  for (let t = Math.ceil(tMin / step) * step; t <= tMax + 1e-9; t += step) {
    s += `<line x1="${X(t).toFixed(1)}" x2="${X(t).toFixed(1)}" y1="${Y(0).toFixed(1)}" y2="${(Y(0) + 5).toFixed(1)}" stroke="${INK}"/>` + text(X(t), Y(0) + 20, (Math.abs(t) < 1e-9 ? 0 : t).toFixed(1), { anchor: 'middle' });
  }
  s += text(x0 + padL + (w - padL - 12) / 2, y0 + h - 6, 'time from the forward stop (s)', { anchor: 'middle' });
  // Fault first, reference dashed on top, so identical curves both show.
  s += poly(series[1].map((p) => [X(p.t), Y(p.w)]), 'stroke="#a8123e" stroke-width="3"');
  s += poly(series[0].map((p) => [X(p.t), Y(p.w)]), 'stroke="#333333" stroke-width="2.5" stroke-dasharray="7 5"');
  // Key, top left under the title, where the curves are still near zero.
  const kx = x0 + padL + 8, ky = y0 + padT + 16;
  s += `<line x1="${kx}" x2="${kx + 34}" y1="${ky}" y2="${ky}" stroke="#333333" stroke-width="2.5" stroke-dasharray="7 5"/>` + text(kx + 42, ky + 5, refName);
  s += `<line x1="${kx}" x2="${kx + 34}" y1="${ky + 22}" y2="${ky + 22}" stroke="#a8123e" stroke-width="3"/>` + text(kx + 42, ky + 27, 'fault');
  return s;
}

// The whole line at the start of the forward stroke and at five instants
// after the stop.
function linePanel(res, x0, y0, w, title, extra, clipId) {
  const { rec } = res;
  const vx0 = -16.2, vx1 = 17.4, vy1 = 9.6;
  const sc = w / (vx1 - vx0);
  const h = vy1 * sc + 26;
  const X = (x) => x0 + (x - vx0) * sc;
  const Y = (y) => y0 + (vy1 - y) * sc;
  let s = `<rect x="${x0}" y="${y0}" width="${w}" height="${h.toFixed(1)}" fill="#ffffff" stroke="#444444"/>`;
  s += `<line x1="${x0}" x2="${x0 + w}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="${INK}" stroke-width="1.5"/>`;
  for (let x = -14; x <= 16; x += 2) {
    s += `<line x1="${X(x).toFixed(1)}" x2="${X(x).toFixed(1)}" y1="${Y(0).toFixed(1)}" y2="${(Y(0) + 5).toFixed(1)}" stroke="${INK}"/>` + text(X(x), Y(0) + 20, String(x), { anchor: 'middle' });
  }
  for (const yv of [2, 4, 6, 8]) {
    s += `<line x1="${x0}" x2="${x0 + 6}" y1="${Y(yv).toFixed(1)}" y2="${Y(yv).toFixed(1)}" stroke="${INK}"/>` + text(x0 + 10, Y(yv) + 5, `${yv} m up`);
  }
  const draw = (t, col, dash, wLine) => {
    const f = frameAt(rec, t);
    const rod = [], line = [];
    for (let k = 0; k <= f.tip; k++) rod.push([X(f.x[k]), Y(f.y[k])]);
    for (let k = f.tip; k < f.n; k++) line.push([X(f.x[k]), Y(f.y[k])]);
    return poly(rod, 'stroke="#777777" stroke-width="2"') + poly(line, `stroke="${col}" stroke-width="${wLine}"${dash ? ` stroke-dasharray="${dash}"` : ''}`);
  };
  s += `<clipPath id="${clipId}"><rect x="${x0}" y="${y0}" width="${w}" height="${h.toFixed(1)}"/></clipPath><g clip-path="url(#${clipId})">`;
  if (extra) s += draw(rec.marks.backStart, '#333333', '2 5', 2);
  s += draw(rec.marks.fwdStart, '#333333', '8 5', 2);
  TIMES.forEach((dt, i) => { s += draw(rec.stop + dt, COLS[i], null, 2.5); });
  s += '</g>';
  s += text(x0 + 110, y0 + 22, title, { size: 16, bold: true });
  return { s, h };
}

function figure({ f, shown, refRec, refIsClean }) {
  const W = 1280;
  const refName = refIsClean ? 'standard' : 'well timed';
  const RefName = refName[0].toUpperCase() + refName.slice(1);
  const lv = `${f.show}${f.unit ?? ''}`;
  let s = '';
  s += text(20, 32, `${f.title}`, { size: 22, bold: true });
  s += text(20, 58, `Shown: ${f.param} = ${lv}${f.confidence === 'low' ? '. Low confidence: guide friction is a guess.' : ''}`, { size: 15 });
  const pw = 400, ph = 300, top = 76;
  const view = strokeView([refRec.rec, shown.rec], pw, ph);
  s += strokePanel(refRec, 20, top, pw, ph, `${RefName}: forward stroke`, 'c1', view);
  s += strokePanel(shown, 20 + pw + 14, top, pw, ph, 'Fault: forward stroke', 'c2', view);
  s += rotChart(refRec, shown, 20 + 2 * (pw + 14), top, W - 40 - 2 * (pw + 14), ph, refName);
  let y = top + ph + 24;
  s += `<line x1="20" x2="54" y1="${y - 5}" y2="${y - 5}" stroke="#111111" stroke-width="5" stroke-linecap="round"/>` + text(62, y, 'hand path');
  s += `<line x1="160" x2="194" y1="${y - 5}" y2="${y - 5}" stroke="#a8123e" stroke-width="3"/>` + text(202, y, 'rod tip path: thin before the power, dotted after rod-straight');
  s += `<line x1="600" x2="634" y1="${y - 5}" y2="${y - 5}" stroke="#555555" stroke-width="2"/>` + text(642, y, 'rod at: 1 stroke start, 2 hardest bend, 3 rod straight, 4 deepest counterflex');
  y += 22;
  const extra = f.id.startsWith('pickup') || f.castVersion === 'cast-0-scripted';
  const a = linePanel(refRec, 20, y, W - 40, `${RefName}: the line`, extra, 'c3');
  s += a.s;
  y += a.h + 14;
  const b = linePanel(shown, 20, y, W - 40, 'Fault: the line', extra, 'c4');
  s += b.s;
  y += b.h + 22;
  s += text(W / 2, y, 'distance in front of the caster\'s hand (m); heights above the water', { anchor: 'middle' });
  y += 26;
  let lx = 20;
  const key = (col, dash, label, wd) => {
    const out = `<line x1="${lx}" x2="${lx + 30}" y1="${y - 5}" y2="${y - 5}" stroke="${col}" stroke-width="2.5"${dash ? ` stroke-dasharray="${dash}"` : ''}/>` + text(lx + 36, y, label);
    lx += wd;
    return out;
  };
  s += text(lx, y, 'Line at:'); lx += 62;
  if (extra) s += key('#333333', '2 5', 'back cast start', 160);
  s += key('#333333', '8 5', 'forward stroke start', 186);
  TIMES.forEach((dt, i) => { s += key(COLS[i], null, `${dt.toFixed(2)} s`, 92); });
  s += text(lx + 4, y, 'after the forward stop');
  y += 24;
  s += text(20, y, 'Thin grey: the rod at each instant.');
  const H = y + 18;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"><title>${esc(f.title)}: ${esc(refName)} cast and fault</title><rect width="${W}" height="${H}" fill="#ffffff"/>${s}</svg>\n`;
}

for (const d of drawn) writeFileSync(new URL(`svg/${d.f.id}.svg`, OUT), figure(d));
// The fault cast again as a strobe figure (scripts/strobe.mjs, the design the
// record in casts/ uses): the back cast and the forward cast, twelve instants
// each. That runner has no line hand, so haul and shoot faults go without.
const strobed = new Set();
for (const f of FAULTS) {
  if (hasHand(f)) continue;
  const spec = f.spec(f.show);
  const L = spec.lineOut ?? 9;
  writeFileSync(new URL(`svg/${f.id}-strobe.svg`, OUT), strobeSvg(builtRun(spec, true), { title: `${f.title}: the fault cast`, stamp: `Shown: ${f.param} = ${f.show}${f.unit ?? ''}`, L }));
  strobed.add(f.id);
}
writeFileSync(new URL('svg/standard-strobe.svg', OUT), strobeSvg(builtRun({}, true), { title: 'The standard cast', stamp: `${standardVersion(9)}, the cast every fault here departs from`, L: 9 }));

// ---- the page ----------------------------------------------------------------
// The site's dark palette (faults/videos.html, essay/): every text colour is
// at least 8:1 on the surface under it.
const VERDICT = { reproduced: 'Reproduced', 'reproduced-differently': 'Reproduced, for a different reason', 'not-reproduced': 'Not reproduced' };
function keyLine(f) {
  const v = J.faults[f.id].family[f.key.metric];
  if (!v || !v.n) return '';
  return `<p class="num">${esc(f.key.label[0].toUpperCase() + f.key.label.slice(1))} <b>${v.ref} → ${v.fault} ${esc(f.key.unit)}</b>, mean of ${v.n} strokes (change ${v.diffMin} to ${v.diffMax})</p>`;
}
const card = (f) => `<article class="fault" id="${f.id}">
<div class="head"><h3>${esc(f.title)}</h3><span class="chip ${f.verdict}">${VERDICT[f.verdict]}</span>${f.confidence === 'low' ? '<span class="chip other">Low confidence</span>' : ''}${f.key ? keyLine(f) : ''}</div>
<dl><dt>The motion</dt><dd>${esc(f.motion)}</dd><dt>The line</dt><dd>${esc(f.pattern)}</dd></dl>
<div class="fig" tabindex="0" role="group" aria-label="${esc(f.title)}: drawing, scrolls sideways"><img src="svg/${f.id}.svg" alt="${esc(f.title)}: hand path, rod, tip path and line for the ${hasHand(f) ? 'well-timed' : 'standard'} cast and the fault" width="1280" loading="lazy"></div>
${strobed.has(f.id) ? `<div class="fig" tabindex="0" role="group" aria-label="${esc(f.title)}: strobe figure, scrolls sideways"><img src="svg/${f.id}-strobe.svg" alt="${esc(f.title)}: the fault cast's back cast and forward cast, twelve instants each" width="1216" loading="lazy"></div>` : ''}
<p class="more"><a href="./videos.html#${f.id}">Watch this fault</a>${f.castVersion ? `<a href="../casts/#${f.castVersion}">Cast version ${f.castVersion}</a>` : ''}</p>
</article>`;
const shownFaults = FAULTS.filter((f) => f.verdict !== 'not-reproduced');
const openFaults = FAULTS.filter((f) => f.verdict === 'not-reproduced');
const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Casting faults drawn · Fly casting sim</title>
<meta name="description" content="Common fly-casting faults run through a simulated rod and line: what the caster does, what the line does, and which faults the model fails to reproduce.">
<meta name="theme-color" content="#0B0B0E">
<link rel="icon" href="data:,">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree:wght@500;600;700;800&display=swap">
<style>
  :root {
    color-scheme: dark;
    --bg: #0B0B0E; --raise: #121216; --ink: #EDEDF2; --ink-2: #B9BCC8; --rule: #2C2C35;
    --link: #e8ae62; --tea: #e8ae62; --willow: #a6dc7e; --lily: #efe9dc;
    --font-display: "Figtree", ui-rounded, -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
    --font-body: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, "Segoe UI", sans-serif;
  }
  * { box-sizing: border-box; }
  html { background: var(--bg); }
  body {
    margin: 0; background: var(--bg); color: var(--ink);
    font: 500 18px/1.6 var(--font-body);
    padding-left: max(16px, env(safe-area-inset-left, 0px));
    padding-right: max(16px, env(safe-area-inset-right, 0px));
    padding-block: 0 56px;
    -webkit-text-size-adjust: 100%; -webkit-font-smoothing: antialiased;
  }
  a { color: var(--link); text-underline-offset: 3px; text-decoration-thickness: 1px; }
  a:focus-visible, .fig:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; border-radius: 2px; }
  .masthead, main, footer { max-width: 1312px; margin-inline: auto; }
  .masthead { display: flex; justify-content: space-between; align-items: center; gap: 0 20px; padding-block: 12px 0; flex-wrap: wrap; }
  .brand { font: 800 24px/1 var(--font-display); color: var(--ink); text-decoration: none; letter-spacing: -0.02em; min-height: 44px; display: inline-flex; align-items: center; }
  .masthead nav, .jump { font-size: 16px; display: flex; gap: 0 22px; flex-wrap: wrap; }
  .masthead nav a, footer a, .jump a { min-height: 44px; display: inline-flex; align-items: center; }
  header.title { padding-block: 40px 8px; }
  .kicker { font: 600 16px/1.2 var(--font-body); letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-2); margin: 0 0 14px; }
  h1 { font: 800 clamp(40px, 8vw, 72px)/1 var(--font-display); letter-spacing: -0.03em; margin: 0 0 26px; text-wrap: balance; }
  .note { max-width: 44em; margin: 0 0 14px; font-size: 16px; color: var(--ink-2); }
  h2.group { font: 700 clamp(28px, 4.4vw, 38px)/1.1 var(--font-display); letter-spacing: -0.018em; margin: 56px 0 4px; padding-top: 28px; border-top: 1px solid var(--rule); }
  .faults { display: grid; grid-template-columns: minmax(0, 1fr); gap: 64px; margin-top: 32px; }
  .fault { min-width: 0; }
  .fault h3 { font: 700 26px/1.15 var(--font-display); letter-spacing: -0.015em; margin: 0; text-wrap: balance; }
  .fault .head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin: 0 0 6px; }
  .chip { font: 600 16px/1 var(--font-body); padding: 7px 11px; border: 1.5px solid currentColor; border-radius: 999px; }
  .chip.reproduced { color: var(--willow); }
  .chip.reproduced-differently { color: var(--tea); }
  .chip.not-reproduced { color: var(--lily); border-style: dashed; }
  .chip.other { color: var(--ink-2); }
  .fault dl { margin: 0 0 16px; font-size: 17px; line-height: 1.5; max-width: 46em; }
  .fault dt { font: 600 16px/1.2 var(--font-body); letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-2); margin: 12px 0 4px; }
  .fault dd { margin: 0; text-wrap: pretty; }
  .fault .num { flex: 1 1 100%; margin: 0; color: var(--ink-2); font-size: 16px; line-height: 1.4; font-variant-numeric: tabular-nums; }
  .fault .num b { color: var(--ink); font-weight: 700; }
  .fig { overflow-x: auto; border: 1px solid var(--rule); border-radius: 8px; background: #ffffff; max-width: 100%; margin-top: 12px; }
  .fig img { display: block; max-width: none; height: auto; }
  .fault .more { margin: 6px 0 0; font-size: 16px; display: flex; flex-wrap: wrap; gap: 0 22px; }
  .fault .more a { min-height: 44px; display: inline-flex; align-items: center; }
  footer { margin-top: 56px; font-size: 16px; color: var(--ink-2); border-top: 1px solid var(--rule); padding-top: 10px; display: flex; flex-wrap: wrap; gap: 0 22px; }
</style>
</head>
<body>
<div class="masthead">
  <a class="brand" href="../">casting model</a>
  <nav aria-label="Site"><a href="./videos.html">The faults on video</a><a href="../casts/">Cast versions</a><a href="../controls/">Controls</a><a href="../reference/">Reference</a><a href="../changelog/">Changelog</a><a href="../">Try the cast</a><a href="../essay/">Essay</a><a href="https://github.com/andyed/fly-casting-sim">Source on GitHub</a></nav>
</div>
<main id="main">
  <header class="title">
    <p class="kicker">Casting model · Drawings</p>
    <h1>Casting faults</h1>
    <p class="note">${esc(J.standardCast.note)}</p>
    <p class="note">Where a crossing is reported, the page says whether the fly leg dips below the rod leg and climbs again (the tailing-loop shape) or its far end simply hangs below; the model’s measures separate those two shapes and nothing finer.</p>
    <nav class="jump" aria-label="Faults">${FAULTS.map((f) => `<a href="#${f.id}">${esc(f.title)}</a>`).join('')}</nav>
  </header>
  <div class="faults">
<article class="fault" id="standard">
<div class="head"><h3>The standard cast</h3></div>
<div class="fig" tabindex="0" role="group" aria-label="The standard cast: strobe figure, scrolls sideways"><img src="svg/standard-strobe.svg" alt="The standard cast's back cast and forward cast, twelve instants each" width="1216" loading="lazy"></div>
<p class="more"><a href="../casts/">Every cast version and its measures</a></p>
</article>
${shownFaults.map(card).join('\n')}
  </div>
  ${openFaults.length ? `<section id="open"><h2 class="group">Open problems</h2><p class="note">Faults the model fails to reproduce as casters and instructors describe them, with what it does instead.</p><div class="faults">
${openFaults.map(card).join('\n')}
  </div></section>` : ''}
</main>
<footer>
  <a href="./videos.html">The faults on video</a><a href="../casts/">Cast versions</a><a href="../controls/">Controls</a><a href="../reference/">Reference</a><a href="../changelog/">Changelog</a><a href="../">Cast it yourself</a><a href="../essay/">Read the essay</a><a href="https://github.com/andyed/fly-casting-sim">Source on GitHub</a>
</footer>
</body>
</html>
`;
writeFileSync(new URL('index.html', OUT), page);

// A brief table on stdout.
const g = (v) => (v && v.n ? `${v.ref}>${v.fault} [${v.diffMin},${v.diffMax}] ${v.up}/${v.n}` : 'n/a');
const COLS_OUT = [['dip', 'tip.dipCm'], ['dome', 'tip.domeCm'], ['aim', 'tip.aimDeg'], ['load', 'rod.loadCm'], ['cf', 'rod.counterflexCm'], ['loopH', 'line.loopHeightCm'], ['tail', 'line.tailCm'], ['flyDip', 'line.flyLegDipCm'], ['wave', 'line.rodLegWaveCm'], ['legT', 'line.rodLegTensionN'], ['straight', 'line.straight'], ['flyX', 'line.flyX'], ['pkFly', 'line.peakFly'], ['shot', 'line.shot'], ['reach', 'back.reach'], ['unroll', 'back.unrollAtPower'], ['clear', 'back.clear'], ['clearAfter', 'back.clearAfterStop'], ['sink', 'back.sink'], ['launch', 'back.launchDeg'], ['fwdLaunch', 'back.fwdLaunchDeg'], ['lead', 'back.leadS'], ['gnd', 'back.groundBehindM'], ['rise', 'line.tailRiseCm']];
const row = (id, fam, cr) => `${id.padEnd(24)} ${COLS_OUT.map(([n, k]) => `${n} ${g(fam[k])}`).join(' | ')}${cr ? ` | crossing dip/end/none ${cr.fault.dip}/${cr.fault.end}/${cr.fault.none} (ref ${cr.reference.dip}/${cr.reference.end}/${cr.reference.none})` : ''}`;
console.log(`clean repeat identical: ${J.cleanRepeatIdentical}`);
console.log('standard cast:', J.standardCast.note);
console.log('standard cast family:', ['line.tailCm', 'tip.dipCm', 'line.straight', 'line.loopHeightCm', 'back.unrollAtPower', 'back.clear', 'back.clearAfterStop', 'back.sink', 'back.launchDeg', 'back.fwdLaunchDeg', 'back.leadS', 'rod.counterflexCm', 'line.rodLegWaveCm'].map((k) => `${k} ${J.cleanFamily[k].ref} [${J.cleanFamily[k].refMin},${J.cleanFamily[k].refMax}]`).join(' | '));
for (const [id, d] of Object.entries(J.faults)) {
  console.log(row(id, d.family, d.crossing));
  if (d.lumpLineHand) console.log(row(`${id} (lump line hand)`, d.lumpLineHand.family, d.lumpLineHand.crossing));
  if (d.referenceVsHold) console.log(row(`${id} ref vs hold`, d.referenceVsHold));
}
}
