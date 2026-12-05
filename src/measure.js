// Run one cast on the sim's default rig and measure the motion and the line.
//
// Every cast gets a freshly made rig (makeRig({ lineOut: 9 }), default rod,
// line, leader and hand), laid out from the cast's own start pose (the
// standard cast picks up with the tip at the water), the same 90 settling
// frames, and then the stroke. Nothing is carried between casts. The rig's
// physics are never changed here; the only rig fields written are the start
// pose and the line hand (hold / strip / shoot and the strip speed, which is
// how hard the caster's line hand pulls). `rig` options (the opt-in
// running-line model) are passed through to makeRig when a caller asks.
//
// Frame: x forward, y up, metres; the hand rests at (0, 1.3).
import { makeRig, step, layOut, lineOutOf, speed } from './rodline.js';
import { castScript, lineHandFrom } from './faults.js';

export const FRAME = 1 / 60;
export const SETTLE_FRAMES = 90;
const TIP_HZ = 480; // tip path sampling, read between the solver's own steps
const DEG = 180 / Math.PI;

// Largest vertical gap between a set of points and their upper convex hull:
// zero for a path that only domes upward, the depth of the hollow for one
// that dips and comes back up. Points need not be ordered.
export function hollowDepth(pts) {
  if (pts.length < 3) return { depth: 0, at: null };
  const p = pts.map(([x, y], i) => ({ x, y, i })).sort((a, b) => a.x - b.x || a.y - b.y);
  const hull = [];
  for (const q of p) {
    while (hull.length >= 2) {
      const a = hull[hull.length - 2];
      const b = hull[hull.length - 1];
      // Drop b if it lies on or below the line a -> q.
      if ((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x) >= 0) hull.pop();
      else break;
    }
    hull.push(q);
  }
  let depth = 0;
  let at = null;
  let h = 0;
  for (const q of p) {
    while (h < hull.length - 2 && hull[h + 1].x < q.x) h++;
    const a = hull[h];
    const b = hull[h + 1];
    if (!b || b.x === a.x) continue;
    const yh = a.y + ((b.y - a.y) * (q.x - a.x)) / (b.x - a.x);
    if (yh - q.y > depth) {
      depth = yh - q.y;
      at = q.i;
    }
  }
  return { depth, at };
}

// Peak-to-peak residual of y against a quadratic in x (the leg's sag and
// slope are the quadratic; what is left is waves).
function waveAmplitude(xs, ys) {
  const n = xs.length;
  if (n < 8) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  let s0 = n, s1 = 0, s2 = 0, s3 = 0, s4 = 0, t0 = 0, t1 = 0, t2 = 0;
  for (let i = 0; i < n; i++) {
    const x = xs[i] - mx;
    const x2 = x * x;
    s1 += x; s2 += x2; s3 += x2 * x; s4 += x2 * x2;
    t0 += ys[i]; t1 += ys[i] * x; t2 += ys[i] * x2;
  }
  // Solve the 3x3 normal equations by Cramer's rule.
  const det = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s3 * s2) + s2 * (s1 * s3 - s2 * s2);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const c0 = (t0 * (s2 * s4 - s3 * s3) - s1 * (t1 * s4 - s3 * t2) + s2 * (t1 * s3 - s2 * t2)) / det;
  const c1 = (s0 * (t1 * s4 - s3 * t2) - t0 * (s1 * s4 - s3 * s2) + s2 * (s1 * t2 - t1 * s2)) / det;
  const c2 = (s0 * (s2 * t2 - t1 * s3) - s1 * (s1 * t2 - t1 * s2) + t0 * (s1 * s3 - s2 * s2)) / det;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = xs[i] - mx;
    const res = ys[i] - (c0 + c1 * x + c2 * x * x);
    lo = Math.min(lo, res);
    hi = Math.max(hi, res);
  }
  return hi - lo;
}

// The loop on a forward cast, from the rig's node positions. The loop front
// is the line node farthest forward; the rod leg runs from the tip to it, the
// fly leg from it to the fly. Returns null when there is no loop in the air.
export function loopGeometry(r) {
  const { tip, n, x, y, segLen } = r;
  let front = -1;
  let fx = -Infinity;
  for (let i = tip + 1; i < n; i++) if (x[i] > fx) { fx = x[i]; front = i; }
  if (front < tip + 3 || front > n - 3 || fx < x[tip] + 0.3 || y[front] < 0.2) return null;
  let s = 0, total = 0;
  for (let k = tip; k < n - 1; k++) { if (k < front) s += segLen[k]; total += segLen[k]; }
  // y of a leg where it crosses x = xs, walking away from the front.
  const legY = (xs, dir) => {
    for (let i = front; dir < 0 ? i > tip : i < n - 1; i += dir) {
      const a = i, b = i + dir;
      if ((x[a] - xs) * (x[b] - xs) <= 0 && x[a] !== x[b]) return y[a] + ((y[b] - y[a]) * (xs - x[a])) / (x[b] - x[a]);
    }
    return null;
  };
  // Loop height: the legs' vertical separation 1 m behind the front.
  const yr = legY(fx - 1, -1);
  const yf = legY(fx - 1, 1);
  const height = yr != null && yf != null && yr > 0.1 ? yf - yr : null;
  // Tailing: the lowest the fly leg gets against the rod leg at the same x
  // (negative when it has crossed below). Rod leg height is the highest rod
  // leg segment over that x.
  let minGap = Infinity;
  let gapNode = -1;
  for (let j = front + 2; j < n; j++) {
    if (x[j] < x[tip] + 0.2 || x[j] > fx - 0.3 || y[j] < 0.2) continue;
    let top = -Infinity;
    for (let k = tip; k < front - 1; k++) {
      if ((x[k] - x[j]) * (x[k + 1] - x[j]) <= 0 && x[k] !== x[k + 1]) top = Math.max(top, y[k] + ((y[k + 1] - y[k]) * (x[j] - x[k])) / (x[k + 1] - x[k]));
    }
    if (top > 0.2 && y[j] - top < minGap) { minGap = y[j] - top; gapNode = j; }
  }
  // Shape of a crossing: how far the fly leg climbs again between its lowest
  // crossing point and the fly. A leg that dips below the rod leg and comes
  // back up is the tailing-loop shape; one whose far end simply hangs below
  // has no rise.
  let gapRise = null;
  if (gapNode > 0) {
    let hi = y[gapNode];
    for (let k = gapNode + 1; k < n; k++) hi = Math.max(hi, y[k]);
    gapRise = hi - y[gapNode];
  }
  // A hollow in the fly leg (the dip a tailing loop carries), and waves in
  // the rod leg.
  // Only the part of the fly leg that lies over the rod leg (ahead of the rod
  // tip) counts: the rest is line still coming from the back cast, whose sag
  // is not a tailing dip.
  const fly = [];
  for (let j = front; j < n; j++) if (y[j] > 0.05 && x[j] > x[tip]) fly.push([x[j], y[j]]);

  const xs = [], ys = [];
  for (let k = tip; k <= front - 2; k++) { xs.push(x[k]); ys.push(y[k]); }
  return { front, frontX: fx, frontY: y[front], progress: s / total, height, minGap: Number.isFinite(minGap) ? minGap : null, gapRise, flyLegDip: hollowDepth(fly).depth, rodLegWave: waveAmplitude(xs, ys) };
}

const median = (a) => { if (!a.length) return null; const b = [...a].sort((p, q) => p - q); return b[Math.floor(b.length / 2)]; };

// How far the back cast has unrolled: the share of the line between the tip
// and the back loop's front (the node farthest behind). 1 when the fly is the
// farthest thing back, which is turnover. (As src/caster-run.js.)
export function backUnroll(r) {
  const { tip, n, x, segLen } = r;
  let front = tip;
  for (let i = tip + 1; i < n; i++) if (x[i] < x[front]) front = i;
  let s = 0, total = 0;
  for (let k = tip; k < n - 1; k++) { if (k < front) s += segLen[k]; total += segLen[k]; }
  return s / total;
}

// One cast. `spec` is a castScript spec (src/faults.js); `lineHand` is a list
// of windows [{ from, to, mode: 'strip' | 'shoot', speed }] in seconds from
// the forward stop. With record: true the result carries the series the
// figures draw.
export function runCast(spec = {}, { lineHand = [], record = false, rig = {} } = {}) {
  const lineOut0 = spec.lineOut ?? 9; // how much line is out
  const r = makeRig({ lineOut: lineOut0, ...rig });
  const rest = { ...r.o.hand };
  const start = castScript(0, rest, { lineOut: lineOut0, ...spec }).start;
  r.hand = { ...start };
  layOut(r);
  const still = () => start;
  for (let f = 0; f < SETTLE_FRAMES; f++) step(r, FRAME, still);
  const settled = { time: r.time, flyX: r.x[r.n - 1], tipY: r.y[r.tip], out: lineOutOf(r) };
  const t0 = r.time + 0.05;
  const c = castScript(t0, rest, { lineOut: lineOut0, ...spec });
  const m = { t0, backStart: c.stops.backStart, backStop: c.stops.back, fwdStart: c.stops.fwdStart, fwdStop: c.stops.fwdEnd, fwdStopNominal: c.stops.fwd, end: c.end };
  const stop = m.fwdStopNominal; // where a crisp stop falls (the real stop unless the rod follows through)
  const cat = (t) => (t < t0 ? start : c.at(t));

  // Rod-butt rotation speed from the stroke itself, and when the power comes
  // on: the first time the rotation reaches half its peak rate.
  const rate = (t) => -((cat(t + 1e-4).a - cat(t - 1e-4).a) / 2e-4) * DEG;
  const rot = [];
  for (let t = m.fwdStart - 0.1; t < m.fwdStop + 0.3; t += 1 / TIP_HZ) rot.push({ t, w: rate(t) });
  const fwdRot = rot.filter((p) => p.t >= m.fwdStart && p.t <= m.fwdStop);
  let pk = fwdRot[0];
  for (const p of fwdRot) if (p.w > pk.w) pk = p;
  const tPower = (fwdRot.find((p) => p.w >= 0.5 * pk.w) ?? pk).t;
  const strokeDur = m.fwdStop - m.fwdStart;

  // Tip path at TIP_HZ, read from inside the hand callback: the solver asks
  // for the hand 768 times a frame, so the state can be read between its
  // steps without changing them.
  const tipS = [];
  let nextS = m.fwdStart - 0.2;
  const at = (t) => {
    if (t >= nextS) {
      nextS += 1 / TIP_HZ;
      const a = r.hand.a;
      const tx = r.x[r.tip], ty = r.y[r.tip];
      // Tip offset across the butt's line; positive toward the caster's back.
      const defl = -(tx - r.hand.x) * Math.sin(a) + (ty - r.hand.y) * Math.cos(a);
      tipS.push({ t, x: tx, y: ty, defl, a, hx: r.hand.x, hy: r.hand.y, T: r.tipTension });
    }
    return cat(t);
  };

  for (const w of lineHand) if (w.speed) r.o.stripSpeed = w.speed;
  const handAt = lineHandFrom(lineHand, stop);
  const frames = [];
  const loops = [];
  let peakFly = 0, peakFlyBack = 0, minFlyX = Infinity, maxOut = 0, minOut = Infinity;
  let groundBehind = 0;
  // Lowest point of the line behind the caster, in the pause and from the
  // start of the forward stroke on; and the fly's own lowest point behind.
  const lowPause = { y: Infinity, x: null, t: null };
  const lowFwd = { y: Infinity, x: null, dt: null };
  const flyLow = { y: Infinity, x: null, dt: null };
  const pauseLows = []; // lowest line point behind at each frame of the pause
  let atFwdStart = null, atPower = null, tTurn = null;
  let tensAfter = 0, tensAfterN = 0;
  const endT = c.end + 1.5; // then on until the fly is down, as tests/standard.test.js
  while (r.time < endT || (r.y[r.n - 1] >= 0.05 && r.time < endT + 3)) {
    const before = r.time;
    r.lineHand = handAt ? handAt(r.time) : 'hold';
    step(r, FRAME, at);
    const { n, tip, x, y } = r;
    for (let i = 0; i < n; i++) if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) throw new Error(`node ${i} not finite at ${r.time}`);
    const t = r.time;
    const fv = speed(r, n - 1);
    if (t > stop - 0.4 && t < stop + 1.2) peakFly = Math.max(peakFly, fv);
    if (t > m.backStart && t < m.fwdStart) peakFlyBack = Math.max(peakFlyBack, fv);
    minFlyX = Math.min(minFlyX, x[n - 1]);
    const out = lineOutOf(r);
    maxOut = Math.max(maxOut, out);
    minOut = Math.min(minOut, out);
    // Behind the caster (more than 0.5 m behind the hand's rest position).
    if (t > m.backStop && t <= stop + 1.0) {
      let g = 0, low = Infinity, lowX = null;
      for (let k = tip; k < n - 1; k++) {
        if (x[k + 1] < -0.5) {
          if (y[k + 1] < low) { low = y[k + 1]; lowX = x[k + 1]; }
          if (y[k + 1] <= 0.01) g += r.segLen[k];
        }
      }
      groundBehind = Math.max(groundBehind, g);
      if (t <= m.fwdStart) {
        if (low < lowPause.y) Object.assign(lowPause, { y: low, x: lowX, t: t - m.backStop });
        if (Number.isFinite(low)) pauseLows.push({ t: t - m.backStop, y: low, flyY: y[n - 1] });
      } else if (low < lowFwd.y) Object.assign(lowFwd, { y: low, x: lowX, dt: t - stop });
      if (t > m.fwdStart && x[n - 1] < -0.5 && y[n - 1] < flyLow.y) Object.assign(flyLow, { y: y[n - 1], x: x[n - 1], dt: t - stop });
    }
    if (tTurn == null && t > m.backStop && t < stop && backUnroll(r) >= 0.999) tTurn = t;
    if (before < m.fwdStart && t >= m.fwdStart) {
      let low = Infinity;
      for (let i = tip + 1; i < n; i++) low = Math.min(low, y[i]);
      atFwdStart = { unroll: backUnroll(r), flyX: x[n - 1], flyY: y[n - 1], lowY: low, flySpeed: fv, flyVx: r.vx[n - 1], tipTension: r.tipTension };
    }
    if (before < tPower && t >= tPower) atPower = { unroll: backUnroll(r), flyVx: r.vx[n - 1] };
    // The loop, from just before the stop until it is gone.
    if (t > stop - 0.05 && t < stop + 1.5) {
      const g = loopGeometry(r);
      if (g) loops.push({ dt: t - stop, ...g });
    }
    if (t > stop + 0.05 && t < stop + 0.3) {
      const g = loopGeometry(r);
      if (g && g.front - tip >= 4) {
        let s = 0;
        for (let k = tip; k < g.front; k++) s += r.tension[k];
        tensAfter += s / (g.front - tip);
        tensAfterN++;
      }
    }
    if (record) {
      const hp = { a: r.hand.a, x: r.hand.x, y: r.hand.y };
      frames.push({ t, hand: hp, tip, n, x: Array.from(x.subarray(0, n)), y: Array.from(y.subarray(0, n)) });
    }
  }

  // ---- motion signature ----
  // The hand's path over the forward stroke: its length, and how far it bows
  // above the straight line between its ends.
  let handPath = 0, bow = 0, handChord = 0;
  {
    const A = cat(m.fwdStart), B = cat(stop);
    const d = Math.hypot(B.x - A.x, B.y - A.y) || 1;
    handChord = d;
    let prev = A;
    for (let i = 1; i <= 200; i++) {
      const p = cat(m.fwdStart + ((stop - m.fwdStart) * i) / 200);
      handPath += Math.hypot(p.x - prev.x, p.y - prev.y);
      bow = Math.max(bow, ((B.x - A.x) * (p.y - A.y) - (B.y - A.y) * (p.x - A.x)) / d);
      prev = p;
    }
  }

  // Rod load through the forward stroke, the rod-straight instant, counterflex.
  const inStroke = tipS.filter((p) => p.t >= m.fwdStart && p.t <= m.fwdStop + 0.6);
  let load = inStroke[0];
  for (const p of inStroke) if (p.t <= m.fwdStop + 0.05 && p.defl > load.defl) load = p;
  const rsp = inStroke.find((p) => p.t > load.t && p.defl <= 0);
  let counter = rsp ?? load;
  if (rsp) for (const p of inStroke) if (p.t >= rsp.t && p.t < rsp.t + 0.35 && p.defl < counter.defl) counter = p;
  // The tip path of the power stroke: from the instant the tip reaches a
  // quarter of its peak speed to that peak (as src/caster-run.js). Before
  // that the tip is only being carried by the hand and the unrolling back
  // cast, and its wandering is not what shapes the loop. `dipWholeCm` is the
  // earlier measure, from the first motion of the forward stroke to
  // rod-straight.
  const S = inStroke;
  const v = S.map((s, i) => (i ? Math.hypot(s.x - S[i - 1].x, s.y - S[i - 1].y) / (s.t - S[i - 1].t) : 0));
  let ipk = 1;
  for (let i = 1; i < S.length; i++) if (S[i].t <= m.fwdStop + 0.25 && v[i] > v[ipk]) ipk = i;
  let ist = ipk;
  while (ist > 1 && v[ist - 1] >= 0.25 * v[ipk]) ist--;
  const path = S.slice(ist, ipk + 1);
  const pa = path[0], pb = path[path.length - 1];
  const cl = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
  let dome = 0, below = 0;
  for (const p of path) {
    const d = ((pb.x - pa.x) * (p.y - pa.y) - (pb.y - pa.y) * (p.x - pa.x)) / cl; // + above the chord
    dome = Math.max(dome, d);
    below = Math.min(below, d);
  }
  const hollow = hollowDepth(path.map((p) => [p.x, p.y]));
  const tEnd = rsp ? rsp.t : m.fwdStop + 0.15;
  const hollowWhole = hollowDepth(S.filter((p) => p.t <= tEnd).map((p) => [p.x, p.y]));
  const aim = Math.atan2(pb.y - pa.y, pb.x - pa.x) * DEG;
  let peakT = { T: 0, t: m.fwdStart };
  for (const p of inStroke) if (p.t <= m.fwdStop + 0.2 && p.T > peakT.T) peakT = p;

  // ---- line pattern ----
  // Loop height over the middle of its travel; tailing and waves at their worst.
  const mid = loops.filter((l) => l.dt > 0 && l.progress > 0.25 && l.progress < 0.75 && l.height != null);
  const travel = loops.filter((l) => l.dt > 0);
  let tail = 0, tailAt = null, tailFrames = 0, dip = 0, wave = 0, tailRise = null, tailProgress = null;
  for (const l of travel) {
    if (l.minGap != null && l.minGap < 0) {
      tailFrames++;
      if (-l.minGap > tail) { tail = -l.minGap; tailAt = l.dt; tailRise = l.gapRise; tailProgress = l.progress; }
    }
    if (l.progress < 0.9) dip = Math.max(dip, l.flyLegDip);
    if (l.dt > 0.03 && l.dt < 0.5 && l.rodLegWave != null) wave = Math.max(wave, l.rodLegWave);
  }
  const { n, tip, x, y } = r;
  const out = lineOutOf(r);
  const cm = (val) => (val == null || !Number.isFinite(val) ? null : Number((val * 100).toFixed(1)));
  const r2 = (val, d = 2) => (val == null || !Number.isFinite(val) ? null : Number(val.toFixed(d)));
  // Is the back cast dropping while the caster waits? Lowest line point behind
  // at the first frame it is all behind and airborne, and at the end of the pause.
  const lowEarly = pauseLows.find((p) => p.t >= 0.3) ?? pauseLows[0];
  const lowLate = pauseLows[pauseLows.length - 1];

  const res = {
    // the stroke, in a caster's terms
    stroke: {
      kind: c.kind,
      backStopDeg: r2(cat(m.backStop).a * DEG, 1), fwdStartDeg: r2(cat(m.fwdStart).a * DEG, 1), fwdStopDeg: r2(cat(m.fwdStop).a * DEG, 1),
      arcDeg: r2((cat(m.fwdStart).a - cat(m.fwdStop).a) * DEG, 1),
      handTravelCm: cm(handChord), handPathCm: cm(handPath), handBowCm: cm(bow),
      pauseS: r2(m.fwdStart - m.backStop, 3), strokeS: r2(strokeDur, 3),
      peakRotDegS: r2(pk.w, 0), peakRotAt: r2((pk.t - m.fwdStart) / strokeDur, 2), powerOnAt: r2((tPower - m.fwdStart) / strokeDur, 2),
      stretched: c.caster.stretch ? r2(Math.max(...Object.values(c.caster.stretch)), 2) : null,
    },
    // motion signature
    tip: {
      dipCm: cm(hollow.depth), dipWholeCm: cm(hollowWhole.depth), domeCm: cm(dome), belowChordCm: cm(-below), chordCm: cm(cl),
      aimDeg: r2(aim, 1), peakSpeed: r2(v[ipk], 1),
    },
    rod: {
      loadCm: cm(load.defl), loadAt: r2((load.t - m.fwdStart) / strokeDur, 2),
      straightAt: rsp ? r2(rsp.t - stop, 3) : null,
      counterflexCm: rsp ? cm(-counter.defl) : null,
      peakTensionN: r2(peakT.T, 2), peakTensionAt: r2(peakT.t - stop, 3),
    },
    // line pattern
    line: {
      loopHeightCm: cm(median(mid.map((l) => l.height))), loopFrames: mid.length,
      tailCm: cm(tail), tailAtS: r2(tailAt, 2), tailFrames,
      // At the deepest crossing: how far the fly leg rises again beyond it, and
      // which shape that is ('dip': below the rod leg and back up by 15 cm or
      // more, the tailing-loop shape; 'end': the far end of the fly leg is the
      // low point; null: no crossing), and how far the loop had travelled.
      tailRiseCm: cm(tailRise), tailShape: tail > 0.02 ? (tailRise >= 0.15 ? 'dip' : 'end') : null, tailAtProgress: r2(tailProgress),
      flyLegDipCm: cm(dip), rodLegWaveCm: cm(wave),
      rodLegTensionN: tensAfterN ? r2(tensAfter / tensAfterN, 3) : null,
      straight: r2((x[n - 1] - x[tip]) / (out + r.o.leader)),
      flyX: r2(x[n - 1]), flyY: r2(y[n - 1]), peakFly: r2(peakFly, 1),
      out: r2(out), shot: r2(out - lineOut0), minOut: r2(minOut),
    },
    // the back cast
    back: {
      reach: r2(minFlyX), peakFly: r2(peakFlyBack, 1),
      unrollAtFwdStart: r2(atFwdStart?.unroll), unrollAtPower: r2(atPower?.unroll),
      turnoverBeforePower: tTurn == null ? null : r2(tPower - tTurn, 3),
      flyYAtFwdStart: r2(atFwdStart?.flyY), flySpeedAtFwdStart: r2(atFwdStart?.flySpeed, 1),
      lowInPause: r2(lowPause.y), lowInPauseX: r2(lowPause.x), lowInPauseAt: r2(lowPause.t),
      lowEarlyInPause: r2(lowEarly?.y), lowAtFwdStart: r2(lowLate?.y), dropInPause: lowEarly && lowLate ? r2(lowEarly.y - lowLate.y) : null,
      lowAfterFwdStart: r2(lowFwd.y), lowAfterFwdStartX: r2(lowFwd.x), lowAfterFwdStartDt: r2(lowFwd.dt),
      flyLowBehind: r2(flyLow.y), flyLowBehindX: r2(flyLow.x), flyLowBehindDt: r2(flyLow.dt),
      lowestBehind: r2(Math.min(lowPause.y, lowFwd.y)), groundBehindM: r2(groundBehind),
    },
    settled,
  };
  if (record) res.rec = { marks: m, stop, frames, tipS, rot: rot.map((p) => ({ t: p.t, w: -p.w })), loops, rspT: rsp ? rsp.t : null, loadT: load.t, counterT: rsp ? counter.t : null, powerT: path[0].t, peakT: pb.t, at: cat, start };
  return res;
}

// Flatten a result to the numbers the family tables summarise.
export function flat(res) {
  const o = {};
  for (const g of ['stroke', 'tip', 'rod', 'line', 'back']) for (const [k, v] of Object.entries(res[g])) o[`${g}.${k}`] = v;
  return o;
}
