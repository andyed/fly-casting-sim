// Does a haul add distance? The published haul experiment (figures.mjs,
// section 6) beside hauls with a speed profile and a let-go timed to
// rod-straight, with the default line hand (the running line, 'new') and the
// lump ('old'), at three lengths of line.
//   node scripts/haul-study.mjs            gate, then the whole study
//   node scripts/haul-study.mjs --gate     the reproduction gate only
//   node scripts/haul-study.mjs --lines 9  one line length
//   node scripts/haul-study.mjs --cast=cast-0-scripted   another registered cast (src/casts.js)
//   node scripts/haul-study.mjs --json out.json
//   node scripts/haul-study.mjs --friction-sweep   the haul's gain against the frictions the default leaves at zero
// The cast is the standard cast unless --cast names another version; the gate
// reads the figures file figures.mjs writes for that version.
// Deterministic (fixed 1/60 s frames). Jobs run in child processes.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { makeRig, step, lineOutOf, speed, rodBend, layOut, LUMP_LINE_HAND } from '../src/rodline.js';
import { overheadCast } from '../src/stroke.js';
import { castById, buildCast, castStart, STANDARD_ID } from '../src/casts.js';

// ---- which cast -----------------------------------------------------------------
const argv = process.argv.slice(2);
const arg = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
const CAST_ARG = (argv.find((a) => a.startsWith('--cast=')) ?? '').slice(7) || null;
const ENTRY = castById(CAST_ARG ?? STANDARD_ID);
if (!ENTRY) throw new Error(`--cast=${CAST_ARG}: no such cast (ids are in src/casts.js)`);
if (Object.keys(ENTRY.physics).length) throw new Error(`${ENTRY.id} is a what-if cast: this study is for the shipped sim`);
const ID = ENTRY.id;
const SCRIPTED = ID === 'cast-0-scripted';
// The file figures.mjs writes for this version (essay/).
const FIGURES = SCRIPTED ? 'figures-old-cast.json' : ID === STANDARD_ID ? 'figures.json' : `figures-${ID.split('-').slice(0, 2).join('-')}.json`;

const r2 = (v, d = 2) => Number(v.toFixed(d));
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const FAMILY = [];
for (const power of [0.85, 0.92, 1, 1.08, 1.15]) for (const pauseAdd of [-0.08, 0, 0.08]) FAMILY.push({ power, pauseAdd });

const V = 3; // m/s, the published haul speed
const HAUL = 0.22; // s, the published haul's length in time
const ARM = 0.15; // s before the forward stop: the rod is deep in its bend, so the next straight is the one after the stop
const SHOOT = 0.3; // s the line is let go for

// ---- line models --------------------------------------------------------------
const MODELS = {
  old: LUMP_LINE_HAND, // the 2 g lump
  new: {}, // the default: the line threaded through the guides
};

// ---- conditions ---------------------------------------------------------------
// frame(dt, r, ctx) names the line hand at each frame (dt = frame start minus
// the forward stop), as figures.mjs does; init(r, ctx) sets the timed controls.
const shootWin = (dt) => (dt > 0.1 && dt < 0.4 ? 'shoot' : 'hold');
const ramp = (t0, T, v) => (t) => v * Math.min(1, Math.max(0, (t - t0) / T));
// A haul that builds from rest to v over T seconds, peaking at the stop, and
// carries on at v until the line is let go.
const through = (v, T, release) => ({
  opts: { releaseCarry: true },
  init(r, { stop }) {
    r.haulAt = ramp(stop - T, T, v);
    r.release = release(stop);
  },
  frame: (dt, r) => (r.release.t != null ? undefined : dt > -T ? 'haul' : 'hold'),
});
const atStraight = (stop) => ({ on: 'straight', after: stop - ARM, hold: SHOOT });
// Let go at rod-straight and never pinch: the line runs until the cast is over.
const atStraightFree = (stop) => ({ on: 'straight', after: stop - ARM });
const COND = {
  hold: { frame: () => 'hold' },
  // No haul, the published shoot: let go 0.1 to 0.4 s after the stop.
  none: { opts: { stripSpeed: V }, frame: shootWin },
  // No haul, let go as the rod passes straight.
  noneRS: { init: (r, { stop }) => (r.release = atStraight(stop)), frame: () => undefined },
  // The published haul: 3 m/s through the last 0.22 s of the stroke, dead stop, same shoot.
  pub: { opts: { stripSpeed: V }, frame: (dt) => (dt > -HAUL && dt < 0 ? 'strip' : shootWin(dt)) },
  // Builds to 3 m/s at the stop, dead stop, same shoot.
  build: {
    init: (r, { stop }) => (r.haulAt = ramp(stop - HAUL, HAUL, V)),
    frame: (dt) => (dt > -HAUL && dt < 0 ? 'haul' : shootWin(dt)),
  },
  // Builds to 3 m/s at the stop and carries through to rod-straight; let go there.
  thru: through(V, HAUL, atStraight),
  noneFree: { init: (r, { stop }) => (r.release = atStraightFree(stop)), frame: () => undefined },
  thruFree: through(V, HAUL, atStraightFree),
  // Speed against length (same carried-through haul).
  thruSlow: through(V / 2, HAUL * 2, atStraight), // same length, half the speed
  thruShort: through(V, HAUL / 2, atStraight), // half the length, same speed
  thruFast: through(V * 2, HAUL / 2, atStraight), // same length, twice the speed
};
// Let go `off` seconds from rod-straight, hauling until then. Rod-straight
// comes from the same stroke's thru cast (identical up to the earlier let-go).
const offset = (off, tStraight) => through(V, HAUL, () => ({ on: 'time', at: tStraight + off, hold: SHOOT }));
const noneOffset = (off, tStraight) => ({ init: (r) => (r.release = { on: 'time', at: tStraight + off, hold: SHOOT }), frame: () => undefined });

// ---- one cast -------------------------------------------------------------------
// The procedure is figures.mjs's cast(): settle 90 frames, cast, run 1.5 s on.
// Every version but the scripted one picks up with the tip at the water, so
// the line is laid out from the cast's start pose before it settles.
function cast(cond, st, opts) {
  const r = makeRig({ ...opts, ...(cond.opts || {}) });
  let h0;
  if (SCRIPTED) h0 = { ...r.hand };
  else {
    h0 = castStart(ID, r.o.hand, lineOutOf(r));
    r.hand = { ...h0 };
    layOut(r);
  }
  for (let f = 0; f < 90; f++) step(r, 1 / 60, () => h0);
  // Start state, to check every cast of a set begins the same.
  let sum = 0;
  for (let i = 0; i < r.n; i++) sum += r.x[i] + 2 * r.y[i] + 3 * r.vx[i] + 5 * r.vy[i];
  const start = [r.n, r.time, lineOutOf(r), r.feedV, sum].join(',');
  const t0 = r.time + 0.05;
  const c = SCRIPTED ? overheadCast(t0, h0, { lineOut: lineOutOf(r), ...st }) : buildCast(ID, t0, r.o.hand, { lineOut: lineOutOf(r), ...st });
  const at = (t) => (t < t0 ? h0 : c.at(t));
  const stop = c.keys[4].t;
  const ctx = { stop, backStop: c.keys[2].t, t0 };
  cond.init?.(r, ctx);
  const out0 = lineOutOf(r);
  let peakFly = 0, outMin = out0, outLet = null, tStraight = null, tipVStraight = null, bendMax = 0, handT = 0, minFlyX = Infinity, prevBend = null;
  const tipY = [];
  while (r.time < c.end + 1.5) {
    const dt = r.time - stop;
    const hand = cond.frame(dt, r, ctx);
    if (hand !== undefined) r.lineHand = hand;
    const wasShoot = r.lineHand === 'shoot';
    if (outLet === null && wasShoot) outLet = lineOutOf(r);
    step(r, 1 / 60, at);
    if (outLet === null && r.lineHand === 'shoot') outLet = Math.min(outMin, lineOutOf(r)); // let go inside the frame
    const d1 = r.time - stop;
    outMin = Math.min(outMin, lineOutOf(r));
    minFlyX = Math.min(minFlyX, r.x[r.n - 1]);
    if (r.time > stop - 0.4 && r.time < stop + 1.2) peakFly = Math.max(peakFly, speed(r, r.n - 1));
    if (d1 > -0.3 && d1 < 0.3) {
      const b = rodBend(r);
      if (d1 < 0.05) bendMax = Math.max(bendMax, b);
      if (tStraight === null && d1 > -ARM && prevBend !== null && prevBend > 0 && b <= 0) {
        tStraight = d1;
        tipVStraight = speed(r, r.tip);
      }
      prevBend = b;
      handT = Math.max(handT, r.handTension);
      tipY.push(r.y[r.tip]);
    }
  }
  const out = lineOutOf(r);
  return {
    start, past: r2(r.x[r.n - 1] - r.x[r.tip]), out: r2(out), peakFly: r2(peakFly, 1),
    straight: (r.x[r.n - 1] - r.x[r.tip]) / (out + r.o.leader),
    pulled: out0 - outMin, shot: out - (outLet ?? out), minFlyX,
    tStraight: r.release?.on === 'straight' && r.release.t != null ? r.release.t - stop : tStraight,
    tStraightAbs: r.release?.on === 'straight' ? r.release.t : null,
    tipVStraight, bendMax, handT, tipY, stopFrame: tipY.length - Math.round(0.3 * 60),
  };
}

// ---- jobs -----------------------------------------------------------------------
// A job is one condition over the fifteen strokes. Conditions that are timed
// off rod-straight (`rel`) first run the thru cast for each stroke.
function runJob(job) {
  const opts = { ...MODELS[job.model], lineOut: job.lineOut, ...(job.opts || {}) };
  return FAMILY.map((st0) => {
    const st = { ...st0, power: st0.power * (job.pscale ?? 1) };
    if (job.rel === undefined) return cast(COND[job.cond], st, opts);
    const ref = cast(job.cond === 'noneOffset' ? COND.noneRS : COND.thru, st, opts);
    if (ref.tStraightAbs == null) return { ...ref, failed: true };
    return cast((job.cond === 'noneOffset' ? noneOffset : offset)(job.rel, ref.tStraightAbs), st, opts);
  });
}

function row(runs, ref, base) {
  const d = runs.map((r, i) => r.past - ref[i].past);
  const m = (k, p = 2) => r2(mean(runs.map((r) => r[k] ?? NaN)), p);
  // The tip's height against the cast with no haul and no shoot (same stroke),
  // over the four frames after the forward stop: does the tip rise?
  const rise = runs.map((r, i) => {
    let hi = -Infinity;
    for (let f = 0; f < 4; f++) hi = Math.max(hi, r.tipY[r.stopFrame + f] - base[i].tipY[base[i].stopFrame + f]);
    return hi;
  });
  return {
    peakFly: m('peakFly', 1), past: m('past'), diff: r2(mean(d)), min: r2(Math.min(...d)), max: r2(Math.max(...d)),
    farther: d.filter((v) => v > 0).length, shot: m('shot'), pulled: m('pulled'), straight: m('straight'),
    tStraight: m('tStraight', 3), tipV: m('tipVStraight', 1), bendDeg: r2((mean(runs.map((r) => r.bendMax)) * 180) / Math.PI, 1),
    tipRiseCm: r2(mean(rise) * 100, 1), handN: m('handT', 1),
  };
}

// ---- child mode -------------------------------------------------------------------
if (arg('--job')) {
  process.stdout.write(JSON.stringify(runJob(JSON.parse(arg('--job')))));
  process.exit(0);
}

const SELF = fileURLToPath(import.meta.url);
function pool(jobs) {
  const width = Math.max(1, Number(arg('--jobs')) || Math.min(availableParallelism() - 1, 20));
  const res = new Array(jobs.length);
  let next = 0;
  return new Promise((resolve, reject) => {
    let live = 0;
    const go = () => {
      while (live < width && next < jobs.length) {
        const i = next++;
        live++;
        const ch = spawn(process.execPath, [SELF, `--cast=${ID}`, '--job', JSON.stringify(jobs[i])], { stdio: ['ignore', 'pipe', 'inherit'] });
        let buf = '';
        ch.stdout.on('data', (d) => (buf += d));
        ch.on('close', (code) => {
          if (code !== 0) return reject(new Error(`job ${JSON.stringify(jobs[i])} exited ${code}`));
          res[i] = JSON.parse(buf);
          live--;
          if (next >= jobs.length && live === 0) resolve(res);
          else go();
        });
      }
    };
    go();
  });
}

// ---- 1. the reproduction gate ---------------------------------------------------
// The defaults (9 m) must give the haul numbers in this cast's figures file
// exactly.
const FIGURES_URL = new URL(`../essay/${FIGURES}`, import.meta.url);
if (!existsSync(FIGURES_URL)) {
  console.log(`GATE FAIL: no essay/${FIGURES} for ${ID}. Write it with: node scripts/figures.mjs --cast=${ID}`);
  process.exit(1);
}
const SHIPPED = JSON.parse(readFileSync(FIGURES_URL, 'utf8'));
{
  const [hold, none, pub] = await pool(['hold', 'none', 'pub'].map((cond) => ({ model: 'new', lineOut: 9, cond })));
  const fig = (runs, ref) => {
    const d = runs.map((r, i) => r.past - ref[i].past);
    return { past: r2(mean(runs.map((r) => r.past))), straight: r2(mean(runs.map((r) => r2(r.straight)))), peakFly: r2(mean(runs.map((r) => r.peakFly)), 1),
      out: r2(mean(runs.map((r) => r.out))), diff: r2(mean(d)), diffMin: r2(Math.min(...d)), diffMax: r2(Math.max(...d)), farther: d.filter((v) => v > 0).length };
  };
  const mine = { without: fig(none, hold), with: fig(pub, hold), withVsWithout: fig(pub, none) };
  let ok = true;
  const lines = [];
  for (const [k, m] of Object.entries(mine)) for (const [f, v] of Object.entries(m)) {
    const s = SHIPPED.haul[k][f];
    if (s !== v) ok = false;
    lines.push(`${k}.${f} shipped ${s} here ${v}${s === v ? '' : '  MISMATCH'}`);
  }
  console.log(`GATE ${ok ? 'PASS' : 'FAIL'}: ${ID}, published haul numbers (essay/${FIGURES}), ${lines.length} values`);
  if (!ok || arg('--gate') !== undefined || argv.includes('--gate')) console.log(lines.join('\n'));
  if (!ok) process.exit(1);
  if (argv.includes('--gate')) process.exit(0);
}

// ---- 1b. the friction sweep -----------------------------------------------------
// The haul's gain at 9 m depends on how freely a let-go line runs. The default
// shoot has no break-loose force and no sliding drag (rodline.js DEFAULTS:
// guideStick, guideSlide) and a hand that stops dead (stripStop 0). Each row
// changes one of them; hauls are paired against the unhauled shoot of the
// same row.
const FRAGILE = 'The haul\'s gain on this cast depends on guide friction and break-loose force, which the default leaves at zero: node scripts/haul-study.mjs --friction-sweep';
if (argv.includes('--friction-sweep')) {
  const ROWS = {
    'default: the running line alone': {},
    'hand slows to rest over 0.08 s (stripStop)': { stripStop: 0.08 },
    '0.02 N to break a resting line loose (guideStick)': { guideStick: 0.02 },
    '0.02 N of drag, at rest and sliding (guideStick, guideSlide)': { guideStick: 0.02, guideSlide: 0.02 },
    '0.005 N of drag, at rest and sliding': { guideStick: 0.005, guideSlide: 0.005 },
    'guide friction coefficient halved (guideMu 0.075)': { guideMu: 0.075 },
    'guide friction coefficient doubled (guideMu 0.3)': { guideMu: 0.3 },
  };
  const conds = ['none', 'pub', 'build', 'thru'];
  const list = [];
  for (const [name, opts] of Object.entries(ROWS)) for (const cond of conds) list.push({ name, job: { model: 'new', lineOut: 9, cond, opts } });
  const res = await pool(list.map((j) => j.job));
  const of = (name, cond) => res[list.findIndex((j) => j.name === name && j.job.cond === cond)];
  const cell = (runs, ref) => { const d = runs.map((r, i) => r.past - ref[i].past); return `${r2(mean(d)) >= 0 ? '+' : ''}${r2(mean(d)).toFixed(2)} (${r2(Math.min(...d))}..${r2(Math.max(...d))}; ${d.filter((v) => v > 0).length}/15)`; };
  const table = {};
  for (const name of Object.keys(ROWS)) {
    const none = of(name, 'none');
    table[name] = { 'line shot, no haul (m)': r2(mean(none.map((r) => r.shot))), 'published haul': cell(of(name, 'pub'), none), 'builds to the stop': cell(of(name, 'build'), none), 'through, let go at straight': cell(of(name, 'thru'), none) };
  }
  console.log(`\n== Friction sweep, ${ID}, 9 m: haul minus the unhauled shoot (0.1 to 0.4 s), m: mean (min..max; strokes of fifteen farther)`);
  console.table(table);
  if (arg('--json')) writeFileSync(arg('--json'), JSON.stringify(table, null, 1));
  process.exit(0);
}

// ---- 2. the study -----------------------------------------------------------------
const LINES = (arg('--lines') || '9,12,15').split(',').map(Number);
const MAIN = ['hold', 'none', 'noneRS', 'noneFree', 'pub', 'build', 'thru', 'thruFree'];
const jobs = [];
for (const lineOut of LINES) for (const model of ['old', 'new']) for (const cond of MAIN) jobs.push({ lineOut, model, cond });
// Speed against length (every line length), and let-go timing about
// rod-straight (the first line length), both models.
const EXTRA_LINE = LINES[0];
for (const model of ['old', 'new']) {
  for (const lineOut of LINES) for (const cond of ['thruSlow', 'thruShort', 'thruFast']) jobs.push({ lineOut, model, cond });
  for (const rel of [-0.06, -0.03, 0.03, 0.06, 0.1]) {
    jobs.push({ lineOut: EXTRA_LINE, model, cond: 'offset', rel });
    jobs.push({ lineOut: EXTRA_LINE, model, cond: 'noneOffset', rel });
  }
}
// Guide friction is a guess: the main haul comparison at half and twice it.
for (const guideMu of [0.075, 0.3]) for (const cond of ['hold', 'none', 'noneRS', 'thru']) jobs.push({ lineOut: EXTRA_LINE, model: 'new', cond, opts: { guideMu } });
// The same strokes at half power, where 9 m of line is no longer overpowered.
const HALF = 0.5;
for (const model of ['old', 'new']) for (const cond of MAIN) jobs.push({ lineOut: EXTRA_LINE, model, cond, pscale: HALF });

const t1 = Date.now();
const results = await pool(jobs);
const get = (q) => results[jobs.findIndex((j) => j.lineOut === q.lineOut && j.model === q.model && j.cond === q.cond && j.rel === q.rel && j.pscale === q.pscale && JSON.stringify(j.opts) === JSON.stringify(q.opts))];

// Every cast of a (line, model, options) set must start from the same state.
const starts = {};
jobs.forEach((j, i) => {
  const k = `${j.lineOut} m, ${j.model}${j.opts ? ' ' + JSON.stringify(j.opts) : ''}`;
  for (const r of results[i]) (starts[k] ??= new Set()).add(r.start);
});
console.log(`\n${jobs.length} jobs, ${jobs.length * FAMILY.length} strokes, ${((Date.now() - t1) / 1000).toFixed(0)} s`);
console.log(FRAGILE);
console.log('Start states per set (must be 1):', Object.entries(starts).map(([k, v]) => `${k}: ${v.size}`).join('; '));
if (Object.values(starts).some((v) => v.size !== 1)) process.exit(1);

const OUT = {};
const show = (title, rows) => {
  console.log('\n== ' + title);
  console.table(rows);
  OUT[title] = rows;
};
const SETS = [];
for (const lineOut of LINES) for (const model of ['old', 'new']) SETS.push({ lineOut, model });
for (const model of ['old', 'new']) SETS.push({ lineOut: EXTRA_LINE, model, pscale: HALF });
for (const { lineOut, model, pscale } of SETS) {
  const get0 = get;
  const getS = (q) => get0({ ...q, pscale });
  const base = getS({ lineOut, model, cond: 'hold' });
  const none = getS({ lineOut, model, cond: 'none' });
  const noneRS = getS({ lineOut, model, cond: 'noneRS' });
  const noneFree = getS({ lineOut, model, cond: 'noneFree' });
  const rows = { 'hold (no shoot)': row(base, base, base) };
  rows['no haul, shoot 0.1-0.4'] = row(none, base, base);
  rows['no haul, let go at straight'] = row(noneRS, base, base);
  rows['no haul, let go at straight, no pinch'] = row(noneFree, base, base);
  rows['published haul vs no haul'] = row(getS({ lineOut, model, cond: 'pub' }), none, base);
  rows['haul builds to stop vs no haul'] = row(getS({ lineOut, model, cond: 'build' }), none, base);
  rows['haul through, let go at straight vs no haul 0.1-0.4'] = row(getS({ lineOut, model, cond: 'thru' }), none, base);
  rows['haul through, let go at straight vs no haul at straight'] = row(getS({ lineOut, model, cond: 'thru' }), noneRS, base);
  rows['haul through, no pinch vs no haul, no pinch'] = row(getS({ lineOut, model, cond: 'thruFree' }), noneFree, base);
  show(`${lineOut} m of line${pscale ? `, strokes at ${pscale} power` : ''}, ${model} line model (diff/min/max/farther: paired against the cast named after "vs"; the no-haul rows against hold)`, rows);
}
for (const model of ['old', 'new']) for (const lineOut of LINES) {
  const base = get({ lineOut, model, cond: 'hold' });
  const noneRS = get({ lineOut, model, cond: 'noneRS' });
  const rows = { 'thru: 3 m/s built over 0.22 s': row(get({ lineOut, model, cond: 'thru' }), noneRS, base) };
  rows['same length, half speed (1.5 m/s over 0.44 s)'] = row(get({ lineOut, model, cond: 'thruSlow' }), noneRS, base);
  rows['half length, same speed (3 m/s over 0.11 s)'] = row(get({ lineOut, model, cond: 'thruShort' }), noneRS, base);
  rows['same length, twice the speed (6 m/s over 0.11 s)'] = row(get({ lineOut, model, cond: 'thruFast' }), noneRS, base);
  show(`Haul speed against haul length, ${lineOut} m, ${model} model (paired against no haul, let go at straight)`, rows);
  if (lineOut !== EXTRA_LINE) continue;
  const rel = {};
  for (const off of [-0.06, -0.03, 0, 0.03, 0.06, 0.1]) {
    const n = off === 0 ? noneRS : get({ lineOut, model, cond: 'noneOffset', rel: off });
    const h = off === 0 ? get({ lineOut, model, cond: 'thru' }) : get({ lineOut, model, cond: 'offset', rel: off });
    rel[`no haul, let go ${off >= 0 ? '+' : ''}${off} s from straight`] = row(n, base, base);
    rel[`hauled,  let go ${off >= 0 ? '+' : ''}${off} s from straight`] = row(h, base, base);
  }
  show(`Let-go timing about rod-straight, ${lineOut} m, ${model} model (paired against hold)`, rel);
}
{
  const rows = {};
  for (const guideMu of [0.075, 0.15, 0.3]) {
    const o = guideMu === 0.15 ? undefined : { guideMu };
    const q = (cond) => get({ lineOut: EXTRA_LINE, model: 'new', cond, opts: o });
    rows[`guideMu ${guideMu}: no haul 0.1-0.4 vs hold`] = row(q('none'), q('hold'), q('hold'));
    rows[`guideMu ${guideMu}: no haul at straight vs hold`] = row(q('noneRS'), q('hold'), q('hold'));
    rows[`guideMu ${guideMu}: haul through vs no haul at straight`] = row(q('thru'), q('noneRS'), q('hold'));
  }
  show(`Guide friction (a guess) halved and doubled, ${EXTRA_LINE} m, new model`, rows);
}
if (arg('--json')) writeFileSync(arg('--json'), JSON.stringify(OUT, null, 1));
