// One cast with the caster (src/caster.js) on the sim's default rig, measured
// with the fault gallery's own measures (src/measure.js: loop height, tail
// drop, fly-leg dip, tip-path hollow) beside the caster study's.
//
// Every cast: a freshly made rig, the hand put in the caster's start pose
// (tip at the water, line laid straight), the same 90 settling frames, then
// the stroke at fixed 1/60 s frames. Only `lineOut` is passed to the rig
// unless the caller passes `rig` options itself.
import { makeRig, step, layOut, lineOutOf, speed } from './rodline.js';
import { casterCast } from './caster.js';
import { loopGeometry, hollowDepth, FRAME, SETTLE_FRAMES } from './measure.js';

const DEG = 180 / Math.PI;
// How far the back cast has unrolled: the share of the line between the tip
// and the back loop's front (the node farthest behind). 1 when the fly is the
// farthest thing back, which is turnover.
export function backUnroll(r) {
  const { tip, n, x, segLen } = r;
  let front = tip;
  for (let i = tip + 1; i < n; i++) if (x[i] < x[front]) front = i;
  let s = 0, total = 0;
  for (let k = tip; k < n - 1; k++) { if (k < front) s += segLen[k]; total += segLen[k]; }
  return s / total;
}

const median = (a) => { if (!a.length) return null; const b = [...a].sort((p, q) => p - q); return b[Math.floor(b.length / 2)]; };

export function runCaster(opts = {}, { rig = {} } = {}) {
  const lineOut = opts.lineOut ?? 9;
  const r = makeRig({ lineOut, ...rig });
  const start = casterCast(0, r.o.hand, opts).start;
  r.hand = { ...start };
  layOut(r);
  for (let f = 0; f < SETTLE_FRAMES; f++) step(r, FRAME, () => start);
  const { tip } = r;
  const fly = () => r.n - 1;
  let len = 0;
  for (let k = tip; k < r.n - 1; k++) len += r.segLen[k];
  const t0 = r.time + 0.05;
  const c = casterCast(t0, r.o.hand, { ...opts, lineOut: lineOutOf(r) });
  const fwdStart = c.stops.fwdStart;
  const stop = c.stops.fwd;

  // Tip path at 480 Hz, read inside the hand callback (the solver asks for the
  // hand at every inner rod step, so nothing about its stepping changes).
  const S = [];
  let next = fwdStart - 0.05;
  const at = (t) => {
    const hp = t < t0 ? start : c.at(t);
    if (t >= next && t <= stop + 0.6) {
      next = t + 1 / 480;
      // Tip's offset across the butt's line: + when the tip trails a forward stroke.
      const defl = Math.cos(hp.a) * (r.y[tip] - hp.y) - Math.sin(hp.a) * (r.x[tip] - hp.x);
      S.push({ t, x: r.x[tip], y: r.y[tip], defl, T: r.tipTension });
    }
    return hp;
  };

  // When the power comes on: the butt's rotation reaches half its peak rate.
  let wPk = 0, tRotPk = fwdStart, tPower = fwdStart;
  const rate = (t) => -(c.at(t + 1e-4).a - c.at(t - 1e-4).a) / 2e-4;
  for (let t = fwdStart; t <= stop; t += 1 / 960) { const w = rate(t); if (w > wPk) { wPk = w; tRotPk = t; } }
  for (let t = fwdStart; t <= stop; t += 1 / 960) if (rate(t) >= 0.5 * wPk) { tPower = t; break; }

  let peakFly = 0, minFlyX = Infinity, turnover = 0, back = null, atPower = null, tTurn = NaN;
  const loops = [];
  const endT = c.end + 1.5; // as figures.mjs; then on until the fly is down
  while (r.time < endT || (r.y[fly()] >= 0.05 && r.time < endT + 3)) {
    const before = r.time;
    step(r, FRAME, at);
    const { n, x, y } = r;
    const fv = speed(r, n - 1);
    if (r.time > stop - 0.4 && r.time < stop + 1.2) peakFly = Math.max(peakFly, fv);
    minFlyX = Math.min(minFlyX, x[n - 1]);
    if (before < fwdStart && r.time >= fwdStart) {
      let low = Infinity;
      for (let i = tip + 1; i < n; i++) low = Math.min(low, y[i]);
      // The fault gallery's unroll state: tip-to-fly distance over the length.
      back = { unroll: backUnroll(r), straight: Math.hypot(x[n - 1] - x[tip], y[n - 1] - y[tip]) / len, flySpeed: fv, flyVx: r.vx[n - 1], lowY: low, flyY: y[n - 1] };
    }
    if (before < tPower && r.time >= tPower) atPower = { unroll: backUnroll(r), flyVx: r.vx[n - 1], flySpeed: fv };
    // Back cast turnover: the first frame the fly is the farthest thing back.
    if (Number.isNaN(tTurn) && r.time > c.stops.back && r.time < stop && backUnroll(r) >= 0.999) tTurn = r.time;
    const dt = r.time - stop;
    if (dt > 0 && y[n - 1] > 0.05) turnover = Math.max(turnover, Math.hypot(x[n - 1] - x[tip], y[n - 1] - y[tip]) / len);
    if (dt > 0 && dt < 1.5) {
      const g = loopGeometry(r);
      if (g) loops.push({ dt, ...g });
    }
  }
  const { n, x, y } = r;
  const out = lineOutOf(r);

  // Rod load, the rod-straight instant and counterflex (as measure.js).
  const inStroke = S.filter((p) => p.t >= fwdStart);
  let load = inStroke[0];
  for (const p of inStroke) if (p.t <= stop + 0.05 && p.defl > load.defl) load = p;
  const rsp = inStroke.find((p) => p.t > load.t && p.defl <= 0);
  let counter = 0, tCounter = NaN;
  if (rsp) for (const p of inStroke) if (p.t >= rsp.t && p.t < rsp.t + 0.35 && -p.defl > counter) { counter = -p.defl; tCounter = p.t; }
  // The gallery's tip dip: hollow under the tip path's upper hull, from the
  // start of the forward stroke to rod-straight.
  const tEnd = rsp ? rsp.t : stop + 0.15;
  const whole = S.filter((p) => p.t >= fwdStart && p.t <= tEnd);
  const tipDipWhole = hollowDepth(whole.map((p) => [p.x, p.y])).depth;
  // The power stroke only: from a quarter of the tip's peak speed to the peak.
  const v = S.map((s, i) => (i ? Math.hypot(s.x - S[i - 1].x, s.y - S[i - 1].y) / (s.t - S[i - 1].t) : 0));
  let pk = 1;
  for (let i = 1; i < S.length; i++) if (S[i].t <= stop + 0.25 && v[i] > v[pk]) pk = i;
  let st = pk;
  while (st > 1 && v[st - 1] >= 0.25 * v[pk]) st--;
  const A = S[st], B = S[pk];
  const chord = Math.hypot(B.x - A.x, B.y - A.y) || 1;
  let dome = 0, below = 0;
  for (let i = st; i <= pk; i++) {
    const d = ((B.x - A.x) * (S[i].y - A.y) - (B.y - A.y) * (S[i].x - A.x)) / chord;
    dome = Math.max(dome, d);
    below = Math.max(below, -d);
  }
  const power = S.slice(st, pk + 1);
  const tipDip = hollowDepth(power.map((p) => [p.x, p.y])).depth;
  // Tip speed in the 50 ms before the stop.
  let preStop = 0;
  for (let i = 1; i < S.length; i++) if (S[i].t > stop - 0.05 && S[i].t <= stop) preStop = Math.max(preStop, v[i]);

  // Line pattern (the gallery's definitions).
  const mid = loops.filter((l) => l.progress > 0.25 && l.progress < 0.75 && l.height != null);
  let tail = 0, tailEarly = 0, tailFrames = 0, flyLegDip = 0;
  for (const l of loops) {
    if (l.minGap != null && l.minGap < 0) {
      tailFrames++;
      tail = Math.max(tail, -l.minGap);
      if (l.progress < 0.9) tailEarly = Math.max(tailEarly, -l.minGap);
    }
    if (l.progress < 0.9) flyLegDip = Math.max(flyLegDip, l.flyLegDip);
  }
  // The leader at rest: its butt-to-fly reach over its length.
  let lb = n - 1, ll = 0;
  while (lb > tip && r.lc[lb - 1] <= 1e-9) { lb--; ll += r.segLen[lb]; }
  const loop = median(mid.map((l) => l.height));
  return {
    lineOut: out,
    // The back cast when the forward stroke first moves, and when its power comes on.
    backUnrollAtStart: back?.unroll ?? NaN, backUnrollAtPower: atPower?.unroll ?? NaN, backFlyVxAtPower: atPower?.flyVx ?? NaN,
    strokeLeadsTurnover: tTurn - fwdStart, // s the forward stroke starts before the back cast turns over (NaN: never turned over)
    powerAfterTurnover: tPower - tTurn,
    // Timing against rod-straight (RSP), for the published measurements.
    rotPeakBeforeRsp: rsp ? rsp.t - tRotPk : NaN, bendBeforeRsp: rsp ? rsp.t - load.t : NaN, counterAfterRsp: rsp ? tCounter - rsp.t : NaN,
    tipSpeedAtRsp: rsp ? v[S.indexOf(rsp)] : NaN, halfCycle: stop - c.stops.back,
    backStraight: back?.straight ?? NaN, backFlySpeed: back?.flySpeed ?? NaN, backFlyVx: back?.flyVx ?? NaN, backLowY: back?.lowY ?? NaN, backReach: minFlyX,
    tailCm: tail * 100, tailEarlyCm: tailEarly * 100, tailFrames, flyLegDipCm: flyLegDip * 100,
    loopCm: loop == null ? NaN : loop * 100, loopFrames: mid.length,
    tipDipCm: tipDip * 100, tipDipWholeCm: tipDipWhole * 100, domeCm: dome * 100, belowChordCm: below * 100, chordM: chord,
    aimDeg: Math.atan2(B.y - A.y, B.x - A.x) * DEG,
    loadCm: load.defl * 100, counterCm: counter * 100, straightAt: rsp ? rsp.t - stop : NaN,
    tipSpeed: v[pk], tipSpeedAt: S[pk].t - stop, tipSpeedPreStop: preStop,
    peakFly, turnover,
    layout: (x[n - 1] - x[tip]) / (out + r.o.leader), leaderLayout: ll > 0 ? (x[n - 1] - x[lb]) / ll : NaN,
    flyX: x[n - 1], flyDown: y[n - 1] < 0.05 ? 1 : 0,
    fwdTime: c.stroke.fwdTime, pause: c.stroke.pause, fwdArc: c.stroke.fwdArc,
    rotPeak: c.peaks.forward.rotSpeed, stretch: Math.max(...Object.values(c.stretch)),
  };
}
