// Draw one cast as a strobe figure in SVG: the rod and line at twelve evenly
// spaced instants through the back cast, and again through the forward cast,
// with the tip path, the hand path enlarged in an inset, the water, a 1 m
// grid, and the launch angles and lowest clearance written on it.
//   node scripts/cast-strobe.mjs --preset=REFERENCE --line=9 --out=cast.svg [--title="..."]
//   node scripts/cast-strobe.mjs --stroke=@stroke.json --line=9 [--rig=@options.json] --out=cast.svg
// --preset names an export of src/caster.js (REFERENCE, REFERENCE_V1, ...).
// No dependencies. Text is 14 px or larger, near-black on white (over 15:1).
import { readFileSync, writeFileSync } from 'node:fs';
import { makeRig, step, layOut, lineOutOf } from '../src/rodline.js';
import * as caster from '../src/caster.js';
import { runCaster } from '../src/caster-run.js';

const arg = (k, d) => { const a = process.argv.find((s) => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const json = (v) => (v == null ? null : JSON.parse(v.startsWith('@') ? readFileSync(v.slice(1), 'utf8') : v));
const L = Number(arg('line', 9));
const preset = arg('preset', 'REFERENCE');
const stroke = json(arg('stroke', null));
const rigOpts = json(arg('rig', null)) ?? {};
const opts = stroke ? { lineOut: L, scaling: 'none', ...stroke } : caster[preset][L];
if (!opts) throw new Error(`no ${preset}[${L}]`);
const title = arg('title', stroke ? `searched stroke, ${L} m of line` : `${preset}[${L}]`);
const out = arg('out', 'cast-strobe.svg');
const N = 12;

// ---- run the cast, keeping every frame ---------------------------------------
const r = makeRig({ lineOut: L, ...rigOpts });
const start = caster.casterCast(0, r.o.hand, opts).start;
r.hand = { ...start };
layOut(r);
for (let f = 0; f < 90; f++) step(r, 1 / 60, () => start);
const t0 = r.time + 0.05;
const c = caster.casterCast(t0, r.o.hand, { ...opts, lineOut: lineOutOf(r) });
const at = (t) => (t < t0 ? start : c.at(t));
const frames = [];
while (r.time < c.end + 1.5) {
  step(r, 1 / 60, at);
  const h = at(r.time);
  frames.push({ t: r.time, n: r.n, tip: r.tip, x: Array.from(r.x.subarray(0, r.n)), y: Array.from(r.y.subarray(0, r.n)), hx: h.x, hy: h.y });
}
const m = runCaster(opts, { rig: rigOpts });

// ---- layout ---------------------------------------------------------------------
const PX = 38; // px per metre
const X0 = -15, X1 = 17, Y0 = -0.6, Y1 = 10.6;
const W = (X1 - X0) * PX;
const PH = (Y1 - Y0) * PX; // one panel
const HEAD = 96, GAP = 44, FOOT = 190;
const H = HEAD + PH + GAP + PH + FOOT;
const INK = '#111111';
const f1 = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : 'n/a');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
// Twelve instants, early to late: blue to orange, all dark enough to read on white.
const hue = (i) => `hsl(${220 - (190 * i) / (N - 1)}, 85%, ${38 - (6 * i) / (N - 1)}%)`;

function panel(top, label, tA, tB, note) {
  const sx = (x) => (x - X0) * PX;
  const sy = (y) => top + (Y1 - y) * PX;
  let s = `<g>`;
  s += `<rect x="0" y="${top}" width="${W}" height="${PH}" fill="#ffffff" stroke="#888888"/>`;
  for (let gx = Math.ceil(X0); gx <= X1; gx++) s += `<line x1="${sx(gx)}" y1="${top}" x2="${sx(gx)}" y2="${top + PH}" stroke="${gx % 5 === 0 ? '#b8b8b8' : '#e4e4e4'}" stroke-width="1"/>`;
  for (let gy = 0; gy <= Y1; gy++) s += `<line x1="0" y1="${sy(gy)}" x2="${W}" y2="${sy(gy)}" stroke="${gy % 5 === 0 ? '#b8b8b8' : '#e4e4e4'}" stroke-width="1"/>`;
  // Water.
  s += `<rect x="0" y="${sy(0)}" width="${W}" height="${sy(Y0) - sy(0)}" fill="#cfe3f5"/><line x1="0" y1="${sy(0)}" x2="${W}" y2="${sy(0)}" stroke="#1d4f7a" stroke-width="2"/>`;
  for (const gx of [-10, -5, 0, 5, 10, 15]) s += `<text x="${sx(gx) + 4}" y="${sy(0) + 18}" font-size="14" fill="${INK}">${gx} m</text>`;
  for (const gy of [5, 10]) s += `<text x="6" y="${sy(gy) + 17}" font-size="14" fill="${INK}">${gy} m up</text>`;
  // Tip path over the window.
  const win = frames.filter((f) => f.t >= tA && f.t <= tB);
  s += `<polyline fill="none" stroke="#111111" stroke-width="1.5" stroke-dasharray="6 4" points="${win.map((f) => `${sx(f.x[f.tip]).toFixed(1)},${sy(f.y[f.tip]).toFixed(1)}`).join(' ')}"/>`;
  // The strobe.
  for (let i = 0; i < N; i++) {
    const t = tA + ((tB - tA) * i) / (N - 1);
    const f = frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    const pts = (a, b) => { let p = ''; for (let k = a; k <= b; k++) p += `${sx(f.x[k]).toFixed(1)},${sy(Math.max(f.y[k], Y0)).toFixed(1)} `; return p; };
    s += `<polyline fill="none" stroke="${hue(i)}" stroke-width="1.6" points="${pts(f.tip, f.n - 1)}"/>`;
    s += `<polyline fill="none" stroke="${hue(i)}" stroke-width="3.4" stroke-linecap="round" points="${pts(0, f.tip)}"/>`;
    s += `<circle cx="${sx(f.x[f.n - 1]).toFixed(1)}" cy="${sy(f.y[f.n - 1]).toFixed(1)}" r="3.2" fill="${hue(i)}"/>`;
  }
  s += `<text x="76" y="${top + 24}" font-size="18" font-weight="700" fill="${INK}">${esc(label)}</text>`;
  s += `<text x="76" y="${top + 46}" font-size="14" fill="${INK}">${esc(note)}</text>`;
  // The hand path, eight times life size, in an inset.
  const K = 8 * PX, iw = 250, ih = 230, ix = W - iw - 12, iy = top + 12;
  const hw = frames.filter((f) => f.t >= tA && f.t <= tB);
  const cx = (Math.min(...hw.map((f) => f.hx)) + Math.max(...hw.map((f) => f.hx))) / 2;
  const cy = (Math.min(...hw.map((f) => f.hy)) + Math.max(...hw.map((f) => f.hy))) / 2;
  // Below the inset's caption and above its scale bar.
  const hxp = (x) => ix + iw / 2 + (x - cx) * K * 0.6;
  const hyp = (y) => iy + 28 + (ih - 60) / 2 - (y - cy) * K * 0.6;
  s += `<rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="#ffffff" stroke="${INK}"/>`;
  s += `<text x="${ix + 8}" y="${iy + 20}" font-size="14" fill="${INK}">hand path, 4.8 times the scale</text>`;
  s += `<polyline fill="none" stroke="${INK}" stroke-width="2" points="${hw.map((f) => `${hxp(f.hx).toFixed(1)},${hyp(f.hy).toFixed(1)}`).join(' ')}"/>`;
  for (let i = 0; i < N; i++) {
    const t = tA + ((tB - tA) * i) / (N - 1);
    const f = frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    s += `<circle cx="${hxp(f.hx).toFixed(1)}" cy="${hyp(f.hy).toFixed(1)}" r="4.5" fill="${hue(i)}"/>`;
  }
  // 20 cm bar in the inset.
  s += `<line x1="${ix + 10}" y1="${iy + ih - 12}" x2="${ix + 10 + 0.2 * K * 0.6}" y2="${iy + ih - 12}" stroke="${INK}" stroke-width="3"/><text x="${ix + 16 + 0.2 * K * 0.6}" y="${iy + ih - 7}" font-size="14" fill="${INK}">20 cm</text>`;
  // 1 m scale bar.
  s += `<line x1="${sx(X0 + 1)}" y1="${top + PH - 34}" x2="${sx(X0 + 2)}" y2="${top + PH - 34}" stroke="${INK}" stroke-width="4"/><text x="${sx(X0 + 2) + 8}" y="${top + PH - 29}" font-size="14" fill="${INK}">1 m (grid lines are 1 m apart)</text>`;
  return s + `</g>`;
}

const S = c.stops;
const fwdEnd = Math.min(S.fwd + 0.9, frames[frames.length - 1].t);
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica, Arial, sans-serif">`;
svg += `<rect width="${W}" height="${H}" fill="#ffffff"/>`;
svg += `<text x="12" y="30" font-size="22" font-weight="700" fill="${INK}">${esc(title)}</text>`;
svg += `<text x="12" y="54" font-size="14" fill="${INK}">${esc(`${L} m of line, caster facing right. Twelve instants per panel, evenly spaced in time, early (blue) to late (orange). Dashed: the rod tip's path.`)}</text>`;
svg += `<text x="12" y="76" font-size="14" fill="${INK}">${esc(`Back stop ${f1(c.keys[2].a * 57.2958, 0)}°, forward stop ${f1(c.keys[4].a * 57.2958, 0)}° (90° is a vertical rod, 60° is 11 o'clock, 120° is 1 o'clock). Pause ${f1(c.stroke.pause, 2)} s, half cycle ${f1(m.halfCycle, 2)} s.`)}</text>`;
svg += panel(HEAD, `Back cast: lift's end to the start of the forward stroke (${f1(S.fwdStart - S.liftEnd, 2)} s)`, S.liftEnd, S.fwdStart,
  `Fly leg launched ${f1(m.backFlyLegDeg, 0)}° above level; tip to loop front ${f1(m.backApexDeg, 0)}°. Fly turns over ${f1(m.flyYAtTurnover)} m up, ${f1(m.backStraightenAboveTip)} m above the rod tip.`);
svg += panel(HEAD + PH + GAP, `Forward cast: start of the forward stroke to 0.9 s after the stop (${f1(fwdEnd - S.fwdStart, 2)} s)`, S.fwdStart, fwdEnd,
  `Fly leg launched ${f1(m.fwdFlyLegDeg, 0)}° (minus is down); tip to loop front ${f1(m.fwdApexDeg, 0)}°. Leader straightens ${f1(m.flyYAtFwdTurnover)} m up. Loop ${f1(m.loopCm, 0)} cm.`);
const fy = HEAD + PH + GAP + PH + 30;
const lines = [
  `Lowest point of the line behind the caster: ${f1(m.backClear, 2)} m before the forward stop, ${f1(m.backClearAfterStop, 2)} m after it while the fly leg comes through.`,
  `Back cast against forward cast: ${f1(m.backFlyLegDeg, 0)}° up going back, ${f1(m.fwdFlyLegDeg, 0)}° going forward; ${f1(Math.abs(m.oppositeDeg), 0)}° away from a straight line through the caster (the 180-degree rule).`,
  `Timing: forward stroke starts ${f1(m.strokeLeadsTurnover, 2)} s before the back cast turns over; power comes on ${f1(m.powerAfterApex, 2)} s after its apex; peak rotation ${f1(m.rotPeak, 0)}°/s; tip ${f1(m.tipSpeedAtRsp)} m/s at rod-straight.`,
  `Forward loop: tail ${f1(m.tailEarlyCm, 0)} cm, tip-path dip ${f1(m.tipDipCm)} cm, laid out ${f1(m.layout, 2)} of its length, leader ${f1(m.leaderLayout, 2)}, fly lands ${f1(m.flyX)} m out.`,
  Object.keys(rigOpts).length ? `WHAT-IF physics, not the shipped sim: ${JSON.stringify(rigOpts)}.` : `Rod, line, drag and solver as shipped. One cast (the plain stroke of its family), 1/60 s frames.`,
];
lines.forEach((t, i) => { svg += `<text x="12" y="${fy + i * 28}" font-size="16" fill="${INK}">${esc(t)}</text>`; });
svg += `</svg>`;
writeFileSync(out, svg);
console.log(`${out}: ${title}`);
