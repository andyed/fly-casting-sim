// The two rods side by side: on Ekander's bench, through a forward stroke,
// and over the essay's fifteen-stroke family.
//
//   node scripts/rod-compare.mjs [out.svg]   (default docs/rod-compare.svg)
// Prints the numbers; writes an SVG figure.
import { writeFileSync } from 'node:fs';
import { makeRig, step, lineOutOf, speed, layOut } from '../src/rodline.js';
import { overheadCast } from '../src/stroke.js';
import { bench, MEASURED, AS_CAST, table } from './rod-bench.mjs';

const RODS = [
  { name: 'tube', label: 'Original rod (computed tube)', color: '#F0C060' },
  { name: 'ekander', label: 'Fitted to Ekander’s rod', color: '#7FD3E3' },
];
const FAMILY = [];
for (const power of [0.85, 0.92, 1, 1.08, 1.15]) for (const pauseAdd of [-0.08, 0, 0.08]) FAMILY.push({ power, pauseAdd });

const held = (h) => () => h;

// Tip offset from the line through the grip, + toward the cast's back side.
function bend(r) {
  const gx = r.x[1] - r.x[0];
  const gy = r.y[1] - r.y[0];
  const L = Math.hypot(gx, gy) || 1;
  return ((r.x[r.tip] - r.x[1]) * gy - (r.y[r.tip] - r.y[1]) * gx) / L;
}

function cast(rod, { power = 1, pauseAdd = 0 } = {}, snapAt = []) {
  const r = makeRig({ rod });
  const h0 = { ...r.hand };
  for (let f = 0; f < 90; f++) step(r, 1 / 60, held(h0));
  const t0 = r.time + 0.05;
  const c = overheadCast(t0, h0, { lineOut: lineOutOf(r), power, pauseAdd });
  const at = (t) => (t < t0 ? h0 : c.at(t));
  const fwdStart = c.keys[3].t;
  const stop = c.keys[4].t;
  let peakFly = 0, maxBend = 0, loadSign = 1, counter = 0;
  const after = [];
  const snaps = [];
  const tipPath = [];
  const want = snapAt.map((dt) => stop + dt);
  // Fine frames around the forward stroke so the snapshots land on time.
  while (r.time < c.end + 1.5) {
    const fine = r.time > fwdStart - 0.05 && r.time < stop + 0.3;
    step(r, fine ? 1 / 240 : 1 / 60, at);
    const fv = speed(r, r.n - 1);
    if (r.time > stop - 0.4 && r.time < stop + 1.2) peakFly = Math.max(peakFly, fv);
    if (r.time > fwdStart && r.time <= stop) { const b = bend(r); if (Math.abs(b) > maxBend) { maxBend = Math.abs(b); loadSign = Math.sign(b); } }
    if (r.time > stop && r.time < stop + 0.4) after.push(bend(r));
    if (r.time > fwdStart && r.time < stop + 0.25) tipPath.push([r.x[r.tip], r.y[r.tip]]);
    while (want.length && r.time >= want[0] - 1e-9) {
      want.shift();
      snaps.push(Array.from({ length: r.tip + 1 }, (_, i) => [r.x[i], r.y[i]]));
    }
  }
  // Counterflex: the tip's largest swing past straight, the other way, after the stop.
  counter = Math.max(0, ...after.map((b) => -loadSign * b));
  return { peakFly, landX: r.x[r.n - 1], maxBend, counter, snaps, tipPath };
}

const SNAP_DT = [-0.16, -0.08, 0, 0.06, 0.14]; // s from the forward stop
const out = process.argv[2] || 'docs/rod-compare.svg';
const LOADS = [0, 12.5, 25, 45, 66.8, 90, 110.8, 139.1, 160];

const res = RODS.map((rod) => {
  const b = bench({ rod: rod.name }, AS_CAST);
  // Curve: settle at more loads (bench() only does Ekander's four).
  const curve = LOADS.map((g) => ({ g, ...pointAt(rod.name, g) }));
  const one = cast(rod.name, {}, SNAP_DT);
  const fam = FAMILY.map((f) => cast(rod.name, f));
  const mean = (k) => fam.reduce((s, x) => s + x[k], 0) / fam.length;
  const range = (k) => [Math.min(...fam.map((x) => x[k])), Math.max(...fam.map((x) => x[k]))];
  return { ...rod, b, curve, one, fam: { peakFly: mean('peakFly'), landX: mean('landX'), maxBend: mean('maxBend'), counter: mean('counter'), landRange: range('landX') }, famRaw: fam };
});

// One load on the bench rig, at the cast's settings (as rod-bench's AS_CAST).
function pointAt(rod, g) { return benchOne(rod, g); }
function benchOne(rod, g) {
  const settleOne = (load) => {
    const r = makeRig({ lineOut: 0.15, leader: 0.15, flyMass: 1e-7, runningLine: false, tipLoad: (load / 1000) * 9.81, rod });
    r.hand.a = 0;
    layOut(r);
    const h = held({ ...r.hand });
    let y = 0, a = 0, n = 0;
    const frames = Math.round(AS_CAST.secs * 60);
    for (let f = 0; f < frames; f++) {
      step(r, 1 / 60, h);
      if (f >= frames - 60) {
        y += r.y[r.tip];
        a += Math.atan2(r.y[r.tip - 1] - r.y[r.tip], r.x[r.tip] - r.x[r.tip - 1]);
        n++;
      }
    }
    return { y: y / n, deg: ((a / n) * 180) / Math.PI };
  };
  const free = settleOne(0);
  const s = settleOne(g);
  return { mm: (free.y - s.y) * 1000, deg: s.deg };
}

// ---- numbers ------------------------------------------------------------------
console.log(table(res.map((r) => ({ name: r.name, b: r.b }))));
console.log('\nFifteen-stroke family (means):');
for (const r of res) {
  console.log(`${r.name.padEnd(8)} peak fly ${r.fam.peakFly.toFixed(1)} m/s · lands at x ${r.fam.landX.toFixed(2)} m (${r.fam.landRange.map((v) => v.toFixed(2)).join('–')}) · max bend ${(r.fam.maxBend * 100).toFixed(1)} cm · counterflex ${(r.fam.counter * 100).toFixed(1)} cm`);
}
const d = res[1].famRaw.map((x, i) => x.landX - res[0].famRaw[i].landX);
console.log(`landing, fitted minus original, per stroke: ${d.map((v) => v.toFixed(2)).join(' ')}`);

// ---- figure -------------------------------------------------------------------
const W = 1200, H = 760, BG = '#0B0B0E', INK = '#EDEDF2', MUTED = '#B9BCC8', GRID = '#2A2E36';
const svg = [];
const T = (x, y, s, { size = 16, anchor = 'start', color = INK, weight = 500 } = {}) =>
  svg.push(`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}" font-family="system-ui, -apple-system, sans-serif">${s}</text>`);
const P = (pts, color, w = 2, dash = '') => svg.push(`<polyline fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" ${dash ? `stroke-dasharray="${dash}"` : ''} points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}"/>`);
svg.push(`<rect width="${W}" height="${H}" fill="${BG}"/>`);
T(40, 44, 'The rod on Ekander’s bench, and through a forward cast', { size: 24, weight: 650 });
T(40, 72, 'Rod held level by the grip, weight hung from the tip-top. Dots: his measured 9 ft 5-weight. Lines: the model at the sim’s own solver settings.', { size: 16, color: MUTED });

// Panel A: drop vs load.
function panel(x0, y0, w, h, xmax, ymax, xlab, ylab, xt, yt) {
  const sx = (v) => x0 + (v / xmax) * w;
  const sy = (v) => y0 + h - (v / ymax) * h;
  for (const v of yt) { svg.push(`<line x1="${x0}" x2="${x0 + w}" y1="${sy(v)}" y2="${sy(v)}" stroke="${GRID}"/>`); T(x0 - 8, sy(v) + 5, v, { anchor: 'end', color: MUTED }); }
  for (const v of xt) T(sx(v), y0 + h + 22, v, { anchor: 'middle', color: MUTED });
  T(x0 + w / 2, y0 + h + 46, xlab, { anchor: 'middle', color: MUTED });
  T(x0, y0 - 12, ylab, { color: MUTED });
  return { sx, sy };
}
const A = panel(90, 130, 300, 250, 160, 1000, 'weight on the tip (g)', 'tip drop (mm)', [0, 40, 80, 120, 160], [0, 250, 500, 750, 1000]);
const B = panel(500, 130, 300, 250, 160, 90, 'weight on the tip (g)', 'tip angle below level (°)', [0, 40, 80, 120, 160], [0, 30, 60, 90]);
for (const r of res) {
  P(r.curve.map((p) => [A.sx(p.g), A.sy(p.mm)]), r.color, 3);
  P(r.curve.map((p) => [B.sx(p.g), B.sy(Math.max(0, p.deg))]), r.color, 3);
}
for (const m of MEASURED.loads) {
  svg.push(`<circle cx="${A.sx(m.g)}" cy="${A.sy(m.mm)}" r="6" fill="${INK}"/>`);
  svg.push(`<circle cx="${B.sx(m.g)}" cy="${B.sy(m.deg)}" r="6" fill="${INK}"/>`);
}
// Direct labels at each curve's right end.
for (const r of res) {
  const e = r.curve.at(-1);
  T(A.sx(e.g) + 8, A.sy(e.mm) + 5, r.name === 'tube' ? 'original' : 'fitted', { color: r.color, weight: 650 });
}
T(A.sx(66.8) + 12, A.sy(650) + 22, 'measured', { color: INK });

// Panel C: frequency and numbers.
const cx0 = 880;
T(cx0, 142, 'First clamped mode', { color: MUTED });
T(cx0, 168, `measured ${MEASURED.hz.toFixed(2)} Hz`);
res.forEach((r, i) => T(cx0, 194 + i * 26, `${r.name === 'tube' ? 'original' : 'fitted'} ${r.b.hz.toFixed(2)} Hz`, { color: r.color }));
T(cx0, 262, 'Fifteen casts, mean', { color: MUTED });
res.forEach((r, i) => {
  const y = 288 + i * 78;
  T(cx0, y, r.name === 'tube' ? 'original' : 'fitted', { color: r.color, weight: 650 });
  T(cx0, y + 24, `fly peak ${r.fam.peakFly.toFixed(1)} m/s · lands ${r.fam.landX.toFixed(1)} m`);
  T(cx0, y + 48, `tip bend ${(r.fam.maxBend * 100).toFixed(0)} cm · counterflex ${(r.fam.counter * 100).toFixed(0)} cm`);
});

// Panel D: forward stroke snapshots, both rods overlaid.
const dy0 = 480, dh = 250;
T(40, dy0 - 10, `Forward stroke at ${SNAP_DT.map((t) => (t === 0 ? 'the stop' : `${t > 0 ? '+' : '−'}${Math.abs(t).toFixed(2)} s`)).join(', ')} (left to right), and the tip’s path through the stroke`, { color: MUTED });
const SC = 70; // px per metre: a 2.7 m rod stands about 190 px
SNAP_DT.forEach((_, k) => {
  const ox = 150 + k * 140;
  for (const r of res) {
    const sn = r.one.snaps[k];
    if (!sn) continue;
    const base = sn[0];
    P(sn.map(([x, y]) => [ox + (x - base[0]) * SC, dy0 + dh - (y - base[1]) * SC - 30]), r.color, 3);
  }
});
// Tip paths through the forward stroke and stop, in their own column, same scale.
// Placed by its own extent, so it starts right of the last frame.
const allX = res.flatMap((r) => r.one.tipPath.map(([x]) => x - r.one.snaps[0][0][0]));
const tpx = 150 + 4 * 140 + 170 - Math.min(...allX) * SC;
for (const r of res) {
  const b0 = r.one.snaps[0][0];
  P(r.one.tipPath.map(([x, y]) => [tpx + (x - b0[0]) * SC, dy0 + dh - (y - b0[1]) * SC - 30]), r.color, 2);
}
T(tpx + ((Math.max(...allX) + Math.min(...allX)) / 2) * SC, dy0 + 150, 'tip paths', { color: MUTED, anchor: 'middle' });

writeFileSync(out, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">\n${svg.join('\n')}\n</svg>\n`);
console.log('wrote', out);
