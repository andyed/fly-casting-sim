// One cast with the caster (src/caster.js) on the sim's default rig, measured
// with the fault gallery's own measures (src/measure.js: loop height, tail
// drop, fly-leg dip, tip-path hollow) beside the caster study's.
//
// Every cast: a freshly made rig, the hand put in the caster's start pose
// (tip at the water, line laid straight), the same 90 settling frames, then
// the stroke at fixed 1/60 s frames. Only `lineOut` is passed to the rig
// unless the caller passes `rig` options itself.
import { makeRig, step, layOut, lineOutOf, speed, G } from './rodline.js';
import { casterCast } from './caster.js';
import { makeMoments } from './moments.js';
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

// Total turning less net turning along a polyline, in degrees: 0 when it bends
// one way only. Points i0..i1 of x, y, taking every `stride`-th.
function wiggleDeg(x, y, i0, i1, stride) {
  let prev = null, total = 0, first = null, last = null;
  for (let i = i0; i + stride <= i1; i += stride) {
    const dx = x[i + stride] - x[i], dy = y[i + stride] - y[i];
    if (dx * dx + dy * dy < 1e-10) continue;
    let h = Math.atan2(dy, dx);
    if (prev != null) { while (h - prev > Math.PI) h -= 2 * Math.PI; while (h - prev < -Math.PI) h += 2 * Math.PI; total += Math.abs(h - prev); }
    if (first == null) first = h;
    prev = h; last = h;
  }
  return first == null ? 0 : (total - Math.abs(last - first)) * DEG;
}

// The tip through the pickup, from its 480 Hz path: the largest fall of its
// speed (smoothed over 5 samples) below an earlier value, and its path's wiggle.
function pickupTip(Sb, tA, tB) {
  const P = Sb.filter((p) => p.t >= tA - 0.05 && p.t <= tB);
  if (P.length < 12) return { pickupTipDip: NaN, pickupTipWiggleDeg: NaN };
  const v = P.map((p, i) => (i ? Math.hypot(p.x - P[i - 1].x, p.y - P[i - 1].y) / (p.t - P[i - 1].t) : NaN));
  const sm = v.map((_, i) => { let s = 0, n = 0; for (let j = Math.max(1, i - 2); j <= Math.min(v.length - 1, i + 2); j++) { s += v[j]; n++; } return s / n; });
  let hi = -Infinity, dip = 0;
  for (let i = 1; i < sm.length; i++) { if (P[i].t >= tA) dip = Math.max(dip, hi - sm[i]); hi = Math.max(hi, sm[i]); }
  const Q = P.filter((p) => p.t >= tA);
  return { pickupTipDip: Math.max(0, dip), pickupTipWiggleDeg: wiggleDeg(Q.map((p) => p.x), Q.map((p) => p.y), 0, Q.length - 1, 5) };
}

const median = (a) => { if (!a.length) return null; const b = [...a].sort((p, q) => p - q); return b[Math.floor(b.length / 2)]; };

// `rig` passes options to makeRig (sensitivity studies only). `noGravity`
// cancels the line's weight with an equal upward impulse on every line node
// after each frame: a check on how much of a back cast's sink is fall, not a
// way to cast (the rod keeps its weight, and nothing lands).
export function runCaster(opts = {}, extra = {}) {
  return runBuilt((t0, hand, lineOut) => casterCast(t0, hand, lineOut == null ? opts : { ...opts, lineOut }), { ...extra, lineOut: opts.lineOut ?? 9 });
}

// The same run and measures for any cast: `build(t0, hand, lineOut)` returns
// { at, end, start, stops: { liftEnd, back, fwdStart, fwd } } (standardCast,
// src/casts.js buildCast, ...). The first call is made with lineOut null, for
// the start pose. `record` adds every frame and the cast itself to the result.
// `shoot: [a, b]` lets go of the line from a to b seconds after the forward
// stop (the demo's shoot is [0.1, 0.3]). `moments` runs the sim's key-moment
// detector (src/moments.js) and reports whether it saw the leader turn over.
export function runBuilt(build, { lineOut = 9, rig = {}, noGravity = false, record = false, shoot = null, moments = false } = {}) {
  const r = makeRig({ lineOut, ...rig });
  const start = build(0, r.o.hand, null).start;
  r.hand = { ...start };
  layOut(r);
  for (let f = 0; f < SETTLE_FRAMES; f++) step(r, FRAME, () => start);
  const { tip } = r;
  const fly = () => r.n - 1;
  let len = 0;
  for (let k = tip; k < r.n - 1; k++) len += r.segLen[k];
  const t0 = r.time + 0.05;
  const c = build(t0, r.o.hand, lineOutOf(r));
  const frames = [];
  const fwdStart = c.stops.fwdStart;
  const stop = c.stops.fwd;

  // Tip path at 480 Hz, read inside the hand callback (the solver asks for the
  // hand at every inner rod step, so nothing about its stepping changes).
  const S = [];
  let next = fwdStart - 0.05;
  // The tip through the back stroke, for the back cast's launch angle.
  const Sb = [];
  let nextB = c.stops.liftEnd - 0.1;
  const det = moments ? makeMoments() : null;
  let sawTurnover = 0;
  const at = (t) => {
    const hp = t < t0 ? start : c.at(t);
    if (det) det.sample(t, hp, r);
    if (t >= nextB && t <= c.stops.back + 0.25) { nextB = t + 1 / 480; Sb.push({ t, x: r.x[tip], y: r.y[tip] }); }
    if (t >= next && t <= stop + 0.6) {
      next = t + 1 / 480;
      // Tip's offset across the butt's line: + when the tip trails a forward stroke.
      const defl = Math.cos(hp.a) * (r.y[tip] - hp.y) - Math.sin(hp.a) * (r.x[tip] - hp.x);
      S.push({ t, x: r.x[tip], y: r.y[tip], defl, T: r.tipTension, chord: Math.hypot(r.x[tip] - hp.x, r.y[tip] - hp.y) });
    }
    return hp;
  };

  // When the power comes on: the butt's rotation reaches half its peak rate.
  let wPk = 0, tRotPk = fwdStart, tPower = fwdStart;
  const rate = (t) => -(c.at(t + 1e-4).a - c.at(t - 1e-4).a) / 2e-4;
  for (let t = fwdStart; t <= stop; t += 1 / 960) { const w = rate(t); if (w > wPk) { wPk = w; tRotPk = t; } }
  for (let t = fwdStart; t <= stop; t += 1 / 960) if (rate(t) >= 0.5 * wPk) { tPower = t; break; }

  // The pickup: the back stroke's fastest rotation, and the slowest between
  // the lift's end and it.
  const backRate = (t) => (c.at(t + 1e-4).a - c.at(t - 1e-4).a) / 2e-4;
  let tBackPk = c.stops.liftEnd, wBackPk = -Infinity;
  for (let t = c.stops.liftEnd; t <= c.stops.back; t += 1 / 960) { const w = backRate(t); if (w > wBackPk) { wBackPk = w; tBackPk = t; } }
  const rotAtLiftEnd = backRate(c.stops.liftEnd - 2e-4);
  let rotMinPickup = Infinity;
  for (let t = c.stops.liftEnd + 2e-4; t <= tBackPk; t += 1 / 960) rotMinPickup = Math.min(rotMinPickup, backRate(t));
  let pickupLineWiggle = 0;

  let peakFly = 0, minFlyX = Infinity, turnover = 0, back = null, atPower = null, tTurn = NaN;
  // The back cast behind the caster (line, leader and fly nodes more than
  // 0.5 m behind the hand's rest position): its lowest point, and its mean
  // height, frame by frame from the back stop.
  let lowAfterStop = Infinity;
  // Launch directions: the fly leg's mean velocity over the first half of each
  // unroll, and the line from the rod tip to the loop's front half way through.
  let bVx = 0, bVy = 0, fVx = 0, fVy = 0, backApexDeg = NaN, fwdApexDeg = NaN, tipYAtTurn = NaN, flyYFwdTurn = NaN, tipYFwdTurn = NaN;
  let lowToPower = Infinity, lowToStop = Infinity, highMean = -Infinity, meanAtPower = NaN, meanFirst = NaN, tApex = NaN, flyYAtTurn = NaN, tipYAtBackStop = NaN, wave = 0;
  const loops = [];
  const endT = c.end + 1.5; // as figures.mjs; then on until the fly is down
  while (r.time < endT || (r.y[fly()] >= 0.05 && r.time < endT + 3)) {
    const before = r.time;
    if (shoot) { const ds = r.time - stop; r.lineHand = ds > shoot[0] && ds < shoot[1] ? 'shoot' : 'hold'; }
    step(r, FRAME, at);
    if (det) for (const e of det.step(r)) if (e.id === 'turnover') sawTurnover = 1;
    if (noGravity) for (let i = tip + 1; i < r.n; i++) r.vy[i] += G * FRAME;
    // The line through the pickup: how much it wiggles (see pickupLineWiggleDeg below).
    if (r.time >= c.stops.liftEnd && r.time <= tBackPk + 0.1) {
      let end = tip;
      while (end < r.n - 1 && r.y[end + 1] > 0.05) end++;
      pickupLineWiggle = Math.max(pickupLineWiggle, wiggleDeg(r.x, r.y, tip, end, 1));
    }
    if (record) { const h = r.time < t0 ? start : c.at(r.time); frames.push({ t: r.time, n: r.n, tip, x: Array.from(r.x.subarray(0, r.n)), y: Array.from(r.y.subarray(0, r.n)), hx: h.x, hy: h.y }); }
    const { n, x, y } = r;
    if (before < c.stops.back && r.time >= c.stops.back) tipYAtBackStop = y[tip];
    // After the forward stop the fly leg is still behind for a while, on its way through.
    if (r.time > stop && r.time < stop + 1.5) for (let i = tip + 1; i < n; i++) if (x[i] < r.o.hand.x - 0.5) lowAfterStop = Math.min(lowAfterStop, y[i]);
    if (r.time >= c.stops.back && r.time <= stop) {
      let low = Infinity, sum = 0, cnt = 0;
      for (let i = tip + 1; i < n; i++) if (x[i] < r.o.hand.x - 0.5) { low = Math.min(low, y[i]); sum += y[i]; cnt++; }
      lowToStop = Math.min(lowToStop, low);
      if (r.time <= tPower + FRAME) {
        lowToPower = Math.min(lowToPower, low);
        if (cnt > (n - tip) / 2) {
          if (Number.isNaN(meanFirst)) meanFirst = sum / cnt;
          if (sum / cnt > highMean) { highMean = sum / cnt; tApex = r.time; }
          meanAtPower = sum / cnt;
        }
      }
    }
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
    if (Number.isNaN(tTurn) && r.time > c.stops.back && r.time < stop && backUnroll(r) >= 0.999) { tTurn = r.time; flyYAtTurn = y[n - 1]; tipYAtTurn = y[tip]; }
    if (Number.isNaN(tTurn) && r.time > c.stops.back && r.time < stop) {
      const u = backUnroll(r);
      let front = tip;
      for (let i = tip + 1; i < n; i++) if (x[i] < x[front]) front = i;
      if (u > 0.05 && u <= 0.5) for (let i = front; i < n; i++) { bVx += r.vx[i]; bVy += r.vy[i]; }
      if (u >= 0.5 && Number.isNaN(backApexDeg)) backApexDeg = Math.atan2(y[front] - y[tip], -(x[front] - x[tip])) * DEG;
    }
    const dt = r.time - stop;
    if (dt > 0 && y[n - 1] > 0.05) {
      const to = Math.hypot(x[n - 1] - x[tip], y[n - 1] - y[tip]) / len;
      if (to > turnover) { turnover = to; flyYFwdTurn = y[n - 1]; tipYFwdTurn = y[tip]; }
    }
    if (dt > 0 && dt < 1.5) {
      const g = loopGeometry(r);
      if (g) loops.push({ dt, ...g });
      if (g && g.progress > 0.05 && g.progress <= 0.5) for (let i = g.front; i < n; i++) { fVx += r.vx[i]; fVy += r.vy[i]; }
      if (g && g.progress >= 0.5 && Number.isNaN(fwdApexDeg)) fwdApexDeg = Math.atan2(y[g.front] - y[tip], x[g.front] - x[tip]) * DEG;
      if (g && dt > 0.03 && dt < 0.5 && g.rodLegWave != null) wave = Math.max(wave, g.rodLegWave);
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

  // ---- Løvoll and Borger's events, forward cast, timed from rod-straight ----
  // ("The Rod & The Cast": four unhauled casts filmed at 500 fps.)
  //   MAV    the butt's rotation rate at its maximum
  //   MCL    minimum chord length: the deepest bend. Chord is the straight
  //          distance from the hand to the rod tip (theirs is from the handle,
  //          so their unloaded chord is 2.56 m and this rod's is 2.74 m).
  //   MAV/2  the butt's rate fallen to half its maximum, after MAV
  //   RSP    rod straight: the tip crosses the butt's line
  //   MCF    maximum counterflex: the tip farthest ahead of the butt's line
  //   ILS    ideal lever speed: the tip speed of a rigid rod of this rod's
  //          length carried exactly as the grip is. Computed from the grip's
  //          own path alone, tip = hand + L (cos a, sin a), differenced at
  //          960 Hz; no rod, line or solver is involved. Its peak, and when.
  // Tip speeds are the real tip's, from its 480 Hz path, at the sample nearest
  // each event.
  const ev = {};
  if (rsp) {
    const iRsp = S.indexOf(rsp);
    const vRsp = v[iRsp];
    const nearest = (t) => { let b = 1; for (let i = 1; i < S.length; i++) if (Math.abs(S[i].t - t) < Math.abs(S[b].t - t)) b = i; return b; };
    let tHalf = NaN;
    for (let t = tRotPk; t <= stop + 0.2; t += 1 / 960) if (rate(t) <= 0.5 * wPk) { tHalf = t; break; }
    let iMcl = 1;
    for (let i = 1; i <= iRsp; i++) if (S[i].t >= fwdStart && S[i].chord < S[iMcl].chord) iMcl = i;
    const iMcf = Number.isFinite(tCounter) ? nearest(tCounter) : -1;
    let rodLen = 0;
    for (let k = 0; k < tip; k++) rodLen += r.segLen[k];
    const lever = (t) => { const h = c.at(t); return [h.x + rodLen * Math.cos(h.a), h.y + rodLen * Math.sin(h.a)]; };
    let ils = 0, tIls = NaN;
    for (let t = fwdStart; t <= stop + 0.1; t += 1 / 960) { const a = lever(t - 1 / 1920), b = lever(t + 1 / 1920); const sp = Math.hypot(b[0] - a[0], b[1] - a[1]) * 960; if (sp > ils) { ils = sp; tIls = t; } }
    // The butt after rod-straight: its slowest, and any second peak before +0.1 s.
    let wMin = Infinity, tMin = rsp.t, w2 = -Infinity;
    for (let t = rsp.t; t <= rsp.t + 0.1; t += 1 / 960) { const w = rate(t); if (w < wMin) { wMin = w; tMin = t; } }
    for (let t = tMin; t <= rsp.t + 0.1; t += 1 / 960) w2 = Math.max(w2, rate(t));
    const at = (i) => (i > 0 ? v[i] : NaN);
    const iMav = nearest(tRotPk), iHalf = Number.isFinite(tHalf) ? nearest(tHalf) : -1;
    Object.assign(ev, {
      lbMavT: tRotPk - rsp.t, lbMavTip: at(iMav), lbMavPct: (100 * at(iMav)) / vRsp,
      lbMclT: S[iMcl].t - rsp.t, lbMclTip: at(iMcl), lbMclPct: (100 * at(iMcl)) / vRsp, lbMclChord: S[iMcl].chord,
      lbHalfT: tHalf - rsp.t, lbHalfTip: at(iHalf), lbHalfPct: (100 * at(iHalf)) / vRsp,
      lbRspTip: vRsp, lbRspChord: rsp.chord,
      lbMcfT: iMcf > 0 ? S[iMcf].t - rsp.t : NaN, lbMcfTip: at(iMcf), lbMcfPct: (100 * at(iMcf)) / vRsp, lbMcfChord: iMcf > 0 ? S[iMcf].chord : NaN,
      lbIlsT: tIls - rsp.t, lbIlsSpeed: ils, lbIlsPct: (100 * ils) / vRsp,
      lbButtMinAfterRsp: wMin * DEG, lbButtSecondPeak: w2 * DEG,
      lbMaxTipT: S[pk].t - rsp.t,
      // Chord as a share of the straight rod, to set beside theirs (measured from the handle).
      lbMclChordPct: (100 * S[iMcl].chord) / rodLen, lbRspChordPct: (100 * rsp.chord) / rodLen, lbMcfChordPct: iMcf > 0 ? (100 * S[iMcf].chord) / rodLen : NaN,
    });
  }
  // The back cast's launch: the tip's direction at its fastest in the back
  // stroke, in degrees above level (0 is straight back, + is rising).
  let bk = 1, bv = 0;
  for (let i = 1; i < Sb.length; i++) { const sp = Math.hypot(Sb[i].x - Sb[i - 1].x, Sb[i].y - Sb[i - 1].y) / (Sb[i].t - Sb[i - 1].t); if (sp > bv) { bv = sp; bk = i; } }
  const k0 = Math.max(0, bk - 6);
  const backLaunch = Sb.length > 8 ? Math.atan2(Sb[bk].y - Sb[k0].y, -(Sb[bk].x - Sb[k0].x)) * DEG : NaN;
  const res = {
    lineOut: out,
    // The back cast when the forward stroke first moves, and when its power comes on.
    backUnrollAtStart: back?.unroll ?? NaN, backUnrollAtPower: atPower?.unroll ?? NaN, backFlyVxAtPower: atPower?.flyVx ?? NaN,
    strokeLeadsTurnover: tTurn - fwdStart, // s the forward stroke starts before the back cast turns over (NaN: never turned over)
    powerAfterTurnover: tPower - tTurn,
    // Timing against rod-straight (RSP), for the published measurements.
    rotPeakBeforeRsp: rsp ? rsp.t - tRotPk : NaN, bendBeforeRsp: rsp ? rsp.t - load.t : NaN, counterAfterRsp: rsp ? tCounter - rsp.t : NaN,
    tipSpeedAtRsp: rsp ? v[S.indexOf(rsp)] : NaN, halfCycle: stop - c.stops.back,
    // The back cast's height. Clearance: the lowest any part of the line behind
    // the caster gets, from the back stop to the power coming on, and on to
    // the forward stop. Sink: how far the mean height of the line behind falls
    // from its highest (the apex) to the moment the power comes on.
    backClearToPower: lowToPower, backClear: lowToStop, backSink: highMean - meanAtPower,
    // The same fall measured from the first frame after the back stop with more
    // than half the line behind (negative: the line behind ends higher than it
    // began), and how long the power waits after the apex.
    backSinkFromStop: meanFirst - meanAtPower, powerAfterApex: tPower - tApex, startAfterApex: fwdStart - tApex,
    backTouches: lowToStop <= 0.01 ? 1 : 0,
    // Lowest point behind the caster after the forward stop, while the fly leg comes through.
    backClearAfterStop: Number.isFinite(lowAfterStop) ? lowAfterStop : NaN,
    backLaunchDeg: backLaunch, backTipSpeed: bv, tipYAtBackStop, flyYAtTurnover: flyYAtTurn, backUnrollTime: tTurn - c.stops.back,
    rodLegWaveCm: wave * 100,
    // The pickup, from the lift's end to the back stroke's fastest rotation.
    // RotDip: how far the butt's rotation rate falls below the rate at the
    // lift's end (0 for one continuous motion). TipDip: the most the real
    // tip's speed falls below a value it had already reached in that stretch.
    // TipWiggle: how much the tip's path turns back on its own curve, in
    // degrees of heading (total turning less net turning; 0 for a path that
    // bends one way). LineWiggle: the same for the line in the air, at its
    // worst frame up to 0.1 s past the peak.
    pickupRotAtLiftEnd: rotAtLiftEnd * DEG, pickupRotMin: rotMinPickup * DEG, pickupRotDip: Math.max(0, rotAtLiftEnd - rotMinPickup) * DEG,
    pickupRotPeak: wBackPk * DEG, ...pickupTip(Sb, c.stops.liftEnd, tBackPk), pickupLineWiggleDeg: pickupLineWiggle,
    // Trajectory. Back cast: degrees above level, going back (0 is straight
    // back, + rising). Forward cast: degrees above level, going forward (- is
    // aimed down). `oppositeDeg` is their sum: 0 when the two casts are in line
    // (the 180-degree rule), + when the pair is tilted open upward.
    backFlyLegDeg: bVx || bVy ? Math.atan2(bVy, -bVx) * DEG : NaN, backApexDeg,
    fwdFlyLegDeg: fVx || fVy ? Math.atan2(fVy, fVx) * DEG : NaN, fwdApexDeg,
    oppositeDeg: (bVx || bVy) && (fVx || fVy) ? Math.atan2(bVy, -bVx) * DEG + Math.atan2(fVy, fVx) * DEG : NaN,
    // Heights where each cast straightens: the fly at back-cast turnover against
    // the rod tip then, and the fly when the forward cast is at its straightest.
    backStraightenAboveTip: flyYAtTurn - tipYAtTurn, flyYAtFwdTurnover: flyYFwdTurn, tipYAtFwdTurnover: tipYFwdTurn,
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
    fwdTime: stop - fwdStart, pause: fwdStart - c.stops.back, fwdArc: (c.at(fwdStart).a - c.at(stop).a) * DEG,
    rotPeak: c.peaks ? c.peaks.forward.rotSpeed : wPk * DEG, stretch: c.stretch ? Math.max(...Object.values(c.stretch)) : 1,
  };
  Object.assign(res, ev);
  if (det) res.momentsTurnover = sawTurnover;
  if (record) { res.frames = frames; res.cast = c; res.t0 = t0; }
  return res;
}
