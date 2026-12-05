// Rod bench: the model's rod on Ekander's test rig, beside his measurements.
//
// Ekander (willmanco.se, "Verification fly rod") clamped a 9 ft 5-weight by
// its handle, held it level, hung weights from the tip-top (here a dead force on the tip node, `tipLoad`) and measured the
// tip's drop (loaded minus unloaded, so the rod's own sag cancels) and the
// tip's angle; he also timed the first clamped mode. This script does the
// same to the model's rod, for one or more rod profiles.
//
//   node scripts/rod-bench.mjs            both rods (--converged adds a converged run)
//   node scripts/rod-bench.mjs --json     machine-readable, for figures/tests
import { makeRig, layOut, step, DEFAULTS } from '../src/rodline.js';

// Ekander's complete-rod measurements (willmanco.se/verif_rod.htm, read 2026-12-04).
export const MEASURED = {
  loads: [
    { g: 25.0, mm: 304, deg: 31 },
    { g: 66.8, mm: 650, deg: 59 },
    { g: 110.8, mm: 861, deg: 73 },
    { g: 139.1, mm: 960, deg: 78 },
  ],
  hz: 3.17, // first clamped mode, complete rod
  // Upper sections clamped at their thick end, level, a weight on the tip:
  // top section alone, top two, top three. Section lengths aren't on his page;
  // taken as a 9 ft four-piece's 0.685 m each, clamp setback ignored.
  sections: [
    { len: 0.685, g: 20.39, mm: 85.3 },
    { len: 1.37, g: 11.07, mm: 91.5 },
    { len: 2.055, g: 6.71, mm: 75.2 },
  ],
  sagMm: 52, // unloaded rod's own sag, "about"
};

const held = (h) => () => ({ x: h.x, y: h.y, a: h.a });

// Settle the rod level with `g` grams hanging from the tip on a short,
// near-massless line; return the tip's height and angle (mean of the last second).
// Heavier rod damping and a wind-free short settle: a static answer doesn't
// depend on how fast the rod gets there, only that it does.
// `how` picks the solver settings. AS_CAST is what the sim page runs (a 1/60 s
// frame, the default substeps); with one constraint pass per substep the rod
// is a little softer than the converged CONVERGED run, so AS_CAST is the rod
// the caster actually sees.
export const AS_CAST = { secs: 14, dt: 1 / 60 };
export const CONVERGED = { secs: 12, dt: 1 / 120, rodSubsteps: 64 };
function settle(opts, g, { secs = 12, dt = 1 / 120, rodSubsteps, rodDamping = 0.012 } = {}) {
  const r = makeRig({ lineOut: 0.15, leader: 0.15, flyMass: 1e-7, runningLine: false, tipLoad: (g / 1000) * 9.81, rodDamping, ...opts, ...(rodSubsteps ? { rodSubsteps } : {}) });
  r.hand.a = 0;
  layOut(r);
  const h = held(r.hand);
  let ySum = 0;
  let aSum = 0;
  let cnt = 0;
  const frames = Math.round(secs / dt);
  for (let f = 0; f < frames; f++) {
    step(r, dt, h);
    if (f >= frames - Math.round(1 / dt)) {
      ySum += r.y[r.tip];
      aSum += Math.atan2(r.y[r.tip - 1] - r.y[r.tip], r.x[r.tip] - r.x[r.tip - 1]);
      cnt++;
    }
  }
  return { y: ySum / cnt, deg: ((aSum / cnt) * 180) / Math.PI, handY: r.hand.y };
}

// First clamped mode: flick the tip, count zero crossings.
function firstMode(opts) {
  const r = makeRig({ lineOut: 0.15, leader: 0.15, flyMass: 1e-7, runningLine: false, ...opts });
  r.hand.a = 0;
  layOut(r);
  const h = held(r.hand);
  for (let f = 0; f < 300; f++) step(r, 1 / 60, h);
  r.vy[r.tip] += 0.3;
  const ys = [];
  for (let f = 0; f < 480; f++) {
    step(r, 1 / 240, h);
    ys.push(r.y[r.tip]);
  }
  const mean = ys.reduce((a, b) => a + b) / ys.length;
  const z = [];
  for (let i = 1; i < ys.length; i++) if ((ys[i - 1] - mean) * (ys[i] - mean) < 0) z.push(i);
  return (z.length - 1) / 2 / ((z.at(-1) - z[0]) / 240);
}

// A section on the bench: the rig's rod cut to the top `len` metres (the
// profile is indexed from the tip, so it carries over), clamped by a 2 cm stub.
// The tube rule tapers over whatever length the rig has, so a cut-down rig
// would get a butt at its own butt. On the section bench the original rod is
// sampled from its rule, by distance from the tip, into the same tables the
// profiles use (log-linear between 0.1 m samples, close to the cubic rule).
function tubeTables() {
  const o = DEFAULTS;
  const d = Array.from({ length: 28 }, (_, i) => Math.min(o.rodLength, i * 0.1));
  const t = (x) => 1 - x / o.rodLength;
  return {
    mu: [[0, o.rodMuTip], [o.rodLength, o.rodMuButt]],
    ei: d.map((x) => [x, o.eiButt * ((o.rodDiaButt + (o.rodDiaTip - o.rodDiaButt) * t(x)) / o.rodDiaButt) ** 3]),
  };
}

function sectionDrop(opts, sec, how) {
  if (opts.rod === 'tube') opts = { ...opts, rod: tubeTables() };
  const seg = (DEFAULTS.rodLength - DEFAULTS.gripLength) / DEFAULTS.rodSegs; // keep the cast's segment length
  const cut = { rodLength: sec.len + 0.02, gripLength: 0.02, rodSegs: Math.max(2, Math.round(sec.len / seg)) };
  const free = settle({ ...opts, ...cut }, 0, how);
  const s = settle({ ...opts, ...cut }, sec.g, how);
  return (free.y - s.y) * 1000;
}

export function bench(opts = {}, how = {}) {
  const free = settle(opts, 0, how);
  const loads = MEASURED.loads.map((m) => {
    const s = settle(opts, m.g, how);
    return { g: m.g, mm: (free.y - s.y) * 1000, deg: s.deg };
  });
  const sections = how.sections === false ? [] : MEASURED.sections.map((sec) => ({ ...sec, model: sectionDrop(opts, sec, how) }));
  return { loads, sections, hz: firstMode(opts), sagMm: (free.handY - free.y) * 1000 };
}

// Mean absolute percentage error of the tip drops against the measurements.
export const dropError = (b) => b.loads.reduce((s, l, i) => s + Math.abs(l.mm / MEASURED.loads[i].mm - 1), 0) / b.loads.length;

export function table(rows) {
  const pad = (s, n) => String(s).padStart(n);
  const out = [];
  out.push(`${pad('load g', 7)} ${pad('measured mm', 12)} ${rows.map((r) => pad(r.name + ' mm', 14)).join(' ')}   ${pad('meas °', 7)} ${rows.map((r) => pad(r.name + ' °', 12)).join(' ')}`);
  MEASURED.loads.forEach((m, i) => {
    out.push(`${pad(m.g, 7)} ${pad(m.mm, 12)} ${rows.map((r) => pad(r.b.loads[i].mm.toFixed(0), 14)).join(' ')}   ${pad(m.deg, 7)} ${rows.map((r) => pad(r.b.loads[i].deg.toFixed(0), 12)).join(' ')}`);
  });
  out.push(`${pad('f1 Hz', 7)} ${pad(MEASURED.hz, 12)} ${rows.map((r) => pad(r.b.hz.toFixed(2), 14)).join(' ')}`);
  out.push(`${pad('sag mm', 7)} ${pad('~' + MEASURED.sagMm, 12)} ${rows.map((r) => pad(r.b.sagMm.toFixed(0), 14)).join(' ')}`);
  MEASURED.sections.forEach((sec, i) => {
    out.push(`${pad('sec ' + (i + 1), 7)} ${pad(sec.mm + ' (' + sec.g + ' g)', 12)} ${rows.map((r) => pad(r.b.sections[i] ? r.b.sections[i].model.toFixed(1) : '-', 14)).join(' ')}`);
  });
  out.push(`${pad('drop err', 7)} ${pad('', 12)} ${rows.map((r) => pad((dropError(r.b) * 100).toFixed(1) + '%', 14)).join(' ')}`);
  return out.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = ['tube', 'ekander'].map((rod) => ({ name: rod, b: bench({ rod }, AS_CAST) }));
  if (process.argv.includes('--converged')) rows.push({ name: 'ekander conv.', b: bench({ rod: 'ekander' }, CONVERGED) });
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 1));
  else console.log(table(rows));
}
