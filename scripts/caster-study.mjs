// The caster (src/caster.js) against the keyframed overheadCast, by line
// length. Deterministic: fixed 1/60 s frames, no wall clock, every cast from
// a freshly made rig with the same 90-frame settle. Prints tables; `--json`
// prints the raw numbers instead.
//   node scripts/caster-study.mjs [--jobs=N] [--lines=6,9,12,15,18] [--json]
// About 200 casts: several minutes of CPU, spread over worker threads.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { makeRig, step, layOut, lineOutOf, findLoop, speed } from '../src/rodline.js';
import { overheadCast } from '../src/stroke.js';
import { casterCast, CASTER_DEFAULTS } from '../src/caster.js';

const still = (h) => () => h;
const toDeg = (r) => (r * 180) / Math.PI;

// ---- one cast -----------------------------------------------------------------

function buildCast(kind, t0, r, h0, lineOut, power, pauseAdd, extra) {
  if (kind === 'old') return overheadCast(t0, h0, { lineOut, power, pauseAdd });
  return casterCast(t0, r.o.hand, { lineOut, scaling: kind, power, pauseAdd, ...extra });
}

// Proper crossing of segments p1-p2 and p3-p4.
function crosses(ax, ay, bx, by, cx, cy, dx, dy) {
  const o = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return o(ax, ay, bx, by, cx, cy) * o(ax, ay, bx, by, dx, dy) < 0 && o(cx, cy, dx, dy, ax, ay) * o(cx, cy, dx, dy, bx, by) < 0;
}

// The forward loop: its nose (the line's farthest-forward point), its width
// 0.6 m behind the nose (fly leg above rod leg; negative when they have
// crossed there), and whether the fly leg crosses the rod leg anywhere.
export function loopShape(r) {
  const { n, tip, x, y, segLen } = r;
  let nose = -1;
  let mx = -Infinity;
  for (let i = tip + 1; i < n; i++) if (x[i] > mx) { mx = x[i]; nose = i; }
  const back = 0.6;
  if (nose <= tip + 2 || nose >= n - 3) return null;
  if (mx - x[n - 1] < back + 0.2 || mx - x[tip] < back + 0.2 || y[nose] < 0.3) return null;
  const xs = mx - back;
  let yRod = NaN;
  let yFly = NaN;
  for (let i = nose; i > tip; i--) if (x[i - 1] <= xs) { const f = (x[i] - xs) / (x[i] - x[i - 1] || 1); yRod = y[i] + (y[i - 1] - y[i]) * f; break; }
  for (let i = nose; i < n - 1; i++) if (x[i + 1] <= xs) { const f = (x[i] - xs) / (x[i] - x[i + 1] || 1); yFly = y[i] + (y[i + 1] - y[i]) * f; break; }
  let s = 0;
  for (let k = tip; k < nose; k++) s += segLen[k];
  let total = s;
  for (let k = nose; k < n - 1; k++) total += segLen[k];
  // The legs either side of the nose: does the fly leg cross the rod leg?
  let cross = false;
  for (let i = tip; i < nose - 2 && !cross; i++) {
    for (let j = nose + 2; j < n - 1; j++) {
      if (crosses(x[i], y[i], x[i + 1], y[i + 1], x[j], y[j], x[j + 1], y[j + 1])) { cross = true; break; }
    }
  }
  return { width: yFly - yRod, at: s / total, cross };
}

export function runCast({ lineOut, kind, power, pauseAdd, extra, rig, debug }) {
  const r = makeRig({ lineOut, ...rig });
  let h0 = { ...r.hand };
  if (kind !== 'old') {
    // The caster starts with the tip at the water and the line laid straight.
    h0 = casterCast(0, r.o.hand, { lineOut, scaling: kind, ...extra }).start;
    r.hand = { ...h0 };
    layOut(r);
  }
  for (let f = 0; f < 90; f++) step(r, 1 / 60, still(h0));
  const { tip } = r;
  const fly = () => r.n - 1;
  let len = 0;
  for (let k = tip; k < r.n - 1; k++) len += r.segLen[k];
  const slack = len - Math.hypot(r.x[fly()] - r.x[tip], r.y[fly()] - r.y[tip]);
  const tipHeight = r.y[tip];

  const t0 = r.time + 0.05;
  const c = buildCast(kind, t0, r, h0, lineOutOf(r), power, pauseAdd, extra);
  const fwdStart = c.keys[3].t;
  const stop = c.keys[4].t;
  let rodLen = 0;
  for (let k = 0; k < tip; k++) rodLen += r.segLen[k];

  // The hand callback runs at every inner rod step, so it can sample the tip
  // far finer than the 1/60 s frame without touching the solver.
  const S = [];
  let next = fwdStart - 0.05;
  const at = (t) => {
    const hp = t < t0 ? h0 : c.at(t);
    if (t >= next && t <= stop + 0.6) {
      next = t + 1 / 480;
      const ca = Math.cos(hp.a);
      const sa = Math.sin(hp.a);
      // Tip's offset from where a rigid rod would put it, across the butt's
      // direction: positive when the tip trails a forward stroke.
      const defl = ca * (r.y[tip] - hp.y) - sa * (r.x[tip] - hp.x);
      S.push({ t, x: r.x[tip], y: r.y[tip], defl, T: r.tipTension });
    }
    return hp;
  };

  let peakFly = 0;
  let minFlyX = Infinity;
  let backStraight = NaN;
  const widths = [];
  let crossFrames = 0;
  let loopFrames = 0;
  let turnover = 0; // straightest the line gets in the air after the forward stop
  // As figures.mjs runs it (1.5 s past the end of the hand's motion), then on
  // until the fly is down, so a long line's layout is read on the water.
  const endT = c.end + 1.5;
  while (r.time < endT || (r.y[r.n - 1] >= 0.05 && r.time < endT + 3)) {
    const before = r.time;
    step(r, 1 / 60, at);
    const fv = speed(r, fly());
    if (r.time > stop - 0.4 && r.time < stop + 1.2) peakFly = Math.max(peakFly, fv);
    minFlyX = Math.min(minFlyX, r.x[fly()]);
    if (before < fwdStart && r.time >= fwdStart) backStraight = Math.hypot(r.x[fly()] - r.x[tip], r.y[fly()] - r.y[tip]) / len;
    const dt = r.time - stop;
    if (dt > 0 && r.y[fly()] > 0.05) turnover = Math.max(turnover, Math.hypot(r.x[fly()] - r.x[tip], r.y[fly()] - r.y[tip]) / len);
    if (dt > 0 && dt < 1.5 && findLoop(r, 1) > 0) {
      const L = loopShape(r);
      if (L) {
        if (debug) debug(r, L, dt);
        loopFrames++;
        if (L.cross) crossFrames++;
        if (L.at > 0.3 && L.at < 0.8 && Number.isFinite(L.width)) widths.push(L.width);
      }
    }
  }
  const out = lineOutOf(r);
  const straight = (r.x[fly()] - r.x[tip]) / (out + r.o.leader);

  // Tip path through the power stroke: from where the tip first reaches a
  // quarter of its peak speed to the peak (about where the rod is straight).
  let pk = 0;
  let pv = 0;
  const v = S.map((s, i) => (i ? Math.hypot(s.x - S[i - 1].x, s.y - S[i - 1].y) / (s.t - S[i - 1].t) : 0));
  for (let i = 1; i < S.length; i++) if (S[i].t <= stop + 0.25 && v[i] > pv) { pv = v[i]; pk = i; }
  let st = pk;
  while (st > 1 && v[st - 1] >= 0.25 * pv) st--;
  const A = S[st];
  const B = S[pk];
  const chord = Math.hypot(B.x - A.x, B.y - A.y) || 1;
  let dome = 0;
  let dip = 0;
  for (let i = st; i <= pk; i++) {
    const d = ((B.x - A.x) * (S[i].y - A.y) - (B.y - A.y) * (S[i].x - A.x)) / chord; // above the chord: +
    dome = Math.max(dome, d);
    dip = Math.max(dip, -d);
  }
  let load = 0;
  let counter = 0;
  let tension = 0;
  for (const s of S) {
    if (s.t >= fwdStart && s.t <= stop + 0.15) { load = Math.max(load, s.defl); tension = Math.max(tension, s.T); }
    if (s.t >= stop && s.t <= stop + 0.5) counter = Math.max(counter, -s.defl);
  }
  widths.sort((a, b) => a - b);
  const loop = widths.length ? widths[Math.floor(widths.length / 2)] : NaN;
  return {
    slack, tipHeight,
    turnover, straight, lays: straight >= 0.8 && r.y[fly()] < 0.05 ? 1 : 0 /* the bar tests/cast.test.js sets */,
    past: r.x[fly()] - r.x[tip], peakFly, tipSpeed: pv,
    dome: dome * 100, dip: dip * 100, bend: Math.max(dome, dip) * 100, chord, chordAngle: toDeg(Math.atan2(B.y - A.y, B.x - A.x)),
    load: load * 100, counter: counter * 100, tension,
    loop: loop * 100, loopFrames, crossFrames, tails: crossFrames >= 2 ? 1 : 0,
    backReach: minFlyX, backStraight,
    rotPeak: c.peaks ? c.peaks.forward.rotSpeed : NaN,
    stretch: c.stretch ? Math.max(...Object.values(c.stretch)) : 1,
  };
}

// ---- the hand's motion alone: the pickup hitch -------------------------------

// Slowest rotation, and slowest tip of a rigid rod, between the middle of the
// lift and the back cast's fastest rotation.
function hitch(c, rodLen = 2.74) {
  const tA = (c.keys[0].t + c.keys[1].t) / 2;
  const h = 0.001;
  const rate = (t) => { const p = c.at(t + h); const q = c.at(t - h); return { w: toDeg(p.a - q.a) / (2 * h), v: Math.hypot(p.x + rodLen * Math.cos(p.a) - q.x - rodLen * Math.cos(q.a), p.y + rodLen * Math.sin(p.a) - q.y - rodLen * Math.sin(q.a)) / (2 * h) }; };
  let tB = tA;
  let wMax = 0;
  for (let t = c.keys[1].t; t < c.keys[2].t; t += h) { const w = Math.abs(rate(t).w); if (w > wMax) { wMax = w; tB = t; } }
  let wMin = Infinity;
  let vMin = Infinity;
  for (let t = tA; t <= tB; t += h) { const q = rate(t); wMin = Math.min(wMin, Math.abs(q.w)); vMin = Math.min(vMin, q.v); }
  return { rotMin: wMin, tipMin: vMin, rotPeak: wMax, joinRate: Math.abs(rate(c.keys[1].t - 2 * h).w) };
}

// ---- workers ---------------------------------------------------------------------

const direct = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (!isMainThread && workerData === 'caster-study') {
  parentPort.on('message', (task) => parentPort.postMessage({ id: task.id, res: runCast(task) }));
} else if (isMainThread && direct) {
  const arg = (k, d) => { const a = process.argv.find((s) => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
  const LINES = arg('lines', '6,9,12,15,18').split(',').map(Number);
  const jobs = Number(arg('jobs', Math.max(1, Math.min(16, os.availableParallelism() - 2))));
  const KINDS = ['old', 'travel', 'arc', 'blend'];
  const NEW_POWER = CASTER_DEFAULTS.power;
  // A family of strokes, as figures.mjs runs: powers x pauses about each
  // caster's own default.
  const FAMILY = [];
  for (const pm of [0.85, 1, 1.15]) for (const pauseAdd of [-0.08, 0, 0.08]) FAMILY.push({ pm, pauseAdd });

  const tasks = [];
  const add = (group, t) => tasks.push({ id: tasks.length, group, ...t });
  for (const lineOut of LINES) for (const kind of KINDS) for (const f of FAMILY) {
    add(`${lineOut}|${kind}`, { lineOut, kind, power: (kind === 'old' ? 1 : NEW_POWER) * f.pm, pauseAdd: f.pauseAdd });
  }
  // Power at 9 m: how little still lays the line out.
  const SWEEP = [0.35, 0.5, 0.7, 1, 1.4];
  for (const p of SWEEP) for (const kind of ['old', 'travel']) add(`power|${kind}|${p}`, { lineOut: 9, kind, power: p, pauseAdd: 0 });
  // The caster's own knobs at 9 and 15 m, one change each.
  const KNOBS = {
    base: {},
    'rotation with travel (delay 0)': { rotationDelay: 0 },
    'rotation later (delay 0.35)': { rotationDelay: 0.35 },
    'rotation peaks earlier (0.7)': { rotationPeak: 0.7 },
    'no drift': { drift: 0, driftTravel: 0 },
    'stop after the lift': { liftStop: true },
    'stops at 120 and 60': { back: 120, fwd: 60 },
    "overheadCast's pause (0.05 s/m)": { pausePerMetre: 0.05 },
    'no limits': { limits: null },
    'no limits, power 1': { limits: null, power: 1 / NEW_POWER },
  };
  const KNOB_LINES = [9, 12];
  for (const lineOut of KNOB_LINES) for (const [name, extra] of Object.entries(KNOBS)) for (const f of FAMILY) {
    const { power: pw = 1, ...rest } = extra;
    add(`knob|${lineOut}|${name}`, { lineOut, kind: 'travel', power: NEW_POWER * pw * f.pm, pauseAdd: f.pauseAdd, extra: rest });
  }

  // A different line, as a check on the scaling result and not the sim's line:
  // level belly all the way back (no thin running line), so the load keeps
  // growing with the line carried.
  const BELLY = { head: 40 };
  const BELLY_LINES = [12, 15];
  for (const lineOut of BELLY_LINES) for (const kind of KINDS) for (const f of FAMILY) {
    add(`belly|${lineOut}|${kind}`, { lineOut, kind, power: (kind === 'old' ? 1 : NEW_POWER) * f.pm, pauseAdd: f.pauseAdd, rig: BELLY });
  }

  const results = new Array(tasks.length);
  await new Promise((resolve, reject) => {
    let nextTask = 0;
    let done = 0;
    const n = Math.min(jobs, tasks.length);
    for (let w = 0; w < n; w++) {
      const worker = new Worker(new URL(import.meta.url), { workerData: 'caster-study' });
      const feed = () => { if (nextTask < tasks.length) worker.postMessage(tasks[nextTask++]); else worker.terminate(); };
      worker.on('message', ({ id, res }) => { results[id] = res; if (++done === tasks.length) resolve(); feed(); });
      worker.on('error', reject);
      feed();
    }
  });

  const groups = {};
  tasks.forEach((t, i) => (groups[t.group] ??= []).push(results[i]));
  const stat = (rows, k) => {
    const a = rows.map((r) => r[k]).filter(Number.isFinite);
    if (!a.length) return { mean: NaN, min: NaN, max: NaN };
    return { mean: a.reduce((x, y) => x + y, 0) / a.length, min: Math.min(...a), max: Math.max(...a) };
  };
  const METRICS = ['turnover', 'crossFrames', 'bend', 'dome', 'dip', 'load', 'counter', 'tension', 'loop', 'straight', 'peakFly', 'tipSpeed', 'backStraight', 'backReach', 'chord', 'chordAngle', 'slack', 'tipHeight', 'rotPeak', 'stretch', 'past'];
  const summarise = (rows) => {
    const s = { n: rows.length, lays: rows.reduce((a, r) => a + r.lays, 0), tails: rows.reduce((a, r) => a + r.tails, 0), noLoop: rows.filter((r) => !Number.isFinite(r.loop)).length };
    for (const k of METRICS) s[k] = stat(rows, k);
    return s;
  };
  const summary = {};
  for (const [g, rows] of Object.entries(groups)) summary[g] = summarise(rows);

  // The hand alone.
  const hand = { x: 0, y: 1.3, a: 0.26 };
  const pickup = {};
  for (const lineOut of LINES) {
    pickup[lineOut] = { old: hitch(overheadCast(0, hand, { lineOut })) };
    for (const kind of KINDS.slice(1)) {
      const c = casterCast(0, hand, { lineOut, scaling: kind });
      pickup[lineOut][kind] = { ...hitch(c), stroke: c.stroke, stretch: c.stretch, peaks: c.peaks };
    }
  }

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ lines: LINES, family: FAMILY, summary, pickup }, null, 1));
  } else {
    const f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
    const ms = (s, d = 1) => `${f(s.mean, d)} (${f(s.min, d)}..${f(s.max, d)})`;
    const pad = (s, n) => String(s).padEnd(n);
    console.log(`Family: ${FAMILY.length} strokes (power x0.85, x1, x1.15; pause -0.08, 0, +0.08 s). Mean (min..max).`);
    console.log(`Old = overheadCast at power 1. New = casterCast at power ${NEW_POWER}, by scaling rule.\n`);
    const cols = [['bend', 'tip path bend cm'], ['dip', 'dip cm'], ['load', 'rod load cm'], ['counter', 'counterflex cm'], ['loop', 'loop cm'], ['crossFrames', 'legs crossed, frames'], ['turnover', 'turnover in air'], ['straight', 'layout'], ['peakFly', 'fly m/s']];
    for (const lineOut of LINES) {
      console.log(`--- ${lineOut} m of line ---`);
      console.log(pad('', 8) + cols.map((c) => pad(c[1], 22)).join('') + 'lays  noloop');
      for (const kind of KINDS) {
        const s = summary[`${lineOut}|${kind}`];
        console.log(pad(kind, 8) + cols.map((c) => pad(ms(s[c[0]], c[0] === 'straight' || c[0] === 'turnover' ? 2 : 1), 22)).join('') + `${s.lays}/${s.n}   ${s.noLoop}/${s.n}`);
      }
      const s = summary[`${lineOut}|travel`];
      const o = summary[`${lineOut}|old`];
      console.log(`  slack at pickup: old ${f(o.slack.mean, 2)} m (tip ${f(o.tipHeight.mean, 2)} m up), new ${f(s.slack.mean, 2)} m (tip ${f(s.tipHeight.mean, 2)} m up)`);
      console.log(`  back cast straightness at the forward start: ${KINDS.map((k) => `${k} ${f(summary[`${lineOut}|${k}`].backStraight.mean, 2)}`).join(', ')}`);
      console.log(`  tip speed m/s: ${KINDS.map((k) => `${k} ${f(summary[`${lineOut}|${k}`].tipSpeed.mean)}`).join(', ')}; line pull at the tip N: ${KINDS.map((k) => `${k} ${f(summary[`${lineOut}|${k}`].tension.mean, 2)}`).join(', ')}`);
      const p = pickup[lineOut];
      console.log(`  pickup hitch, slowest rotation deg/s (slowest rigid tip m/s): ${KINDS.map((k) => `${k} ${f(p[k].rotMin, 0)} (${f(p[k].tipMin, 2)})`).join(', ')}`);
      console.log(`  stroke: ${KINDS.slice(1).map((k) => `${k} travel ${f(p[k].stroke.travel, 2)} m, arc ${f(p[k].stroke.arc, 0)}°, forward ${f(p[k].stroke.fwdTime, 2)} s, peak ${f(p[k].peaks.forward.rotSpeed, 0)}°/s, stretch ${f(Math.max(...Object.values(p[k].stretch)), 2)}`).join(' | ')}\n`);
    }
    console.log('--- power at 9 m (one stroke each) ---');
    for (const kind of ['old', 'travel']) {
      console.log(pad(kind, 8) + SWEEP.map((p) => { const s = summary[`power|${kind}|${p}`]; return `p${p}: layout ${f(s.straight.mean, 2)}, loop ${f(s.loop.mean, 0)} cm, load ${f(s.load.mean, 0)} cm, fly ${f(s.peakFly.mean, 0)}, stretch ${f(s.stretch.mean, 2)}`; }).join(' | '));
    }
    console.log('\n--- the caster\'s knobs, travel rule ---');
    const line = (label, s) => console.log(pad(label, 44) + `bend ${ms(s.bend)}  dip ${ms(s.dip)}  load ${f(s.load.mean, 0)}  loop ${ms(s.loop, 0)}  crossed ${f(s.crossFrames.mean, 0)}  layout ${ms(s.straight, 2)}  lays ${s.lays}/${s.n}  fly ${f(s.peakFly.mean, 0)}  stretch ${f(s.stretch.max, 2)}`);
    for (const lineOut of KNOB_LINES) for (const name of Object.keys(KNOBS)) line(`${lineOut} m ${name}`, summary[`knob|${lineOut}|${name}`]);
    console.log('\n--- a level belly all the way back (not the sim\'s line) ---');
    for (const lineOut of BELLY_LINES) for (const kind of KINDS) line(`${lineOut} m ${kind}`, summary[`belly|${lineOut}|${kind}`]);
  }
}
