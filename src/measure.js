// Run one cast on the sim's default rig and measure the motion and the line.
//
// Every cast gets a freshly made rig (makeRig({ lineOut: 9 }), default rod,
// line, leader and hand), the same 90 settling frames, and then the stroke.
// Nothing is carried between casts. The rig's physics are never changed
// here; the only rig field written is the line hand (hold / strip / shoot and
// the strip speed, which is how hard the caster's line hand pulls).
//
// Frame: x forward, y up, metres; the hand starts at (0, 1.3).
import { makeRig, step, lineOutOf, speed } from './rodline.js';
import { buildCast, lineHandFrom } from './faults.js';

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
  for (let j = front + 2; j < n; j++) {
    if (x[j] < x[tip] + 0.2 || x[j] > fx - 0.3 || y[j] < 0.2) continue;
    let top = -Infinity;
    for (let k = tip; k < front - 1; k++) {
      if ((x[k] - x[j]) * (x[k + 1] - x[j]) <= 0 && x[k] !== x[k + 1]) top = Math.max(top, y[k] + ((y[k + 1] - y[k]) * (x[j] - x[k])) / (x[k + 1] - x[k]));
    }
    if (top > 0.2) minGap = Math.min(minGap, y[j] - top);
  }
  // A hollow in the fly leg (the dip a tailing loop carries), and waves in
  // the rod leg.
  const fly = [];
  for (let j = front; j < n; j++) if (y[j] > 0.05) fly.push([x[j], y[j]]);
  const xs = [], ys = [];
  for (let k = tip; k <= front - 2; k++) { xs.push(x[k]); ys.push(y[k]); }
  return { front, frontX: fx, frontY: y[front], progress: s / total, height, minGap: Number.isFinite(minGap) ? minGap : null, flyLegDip: hollowDepth(fly).depth, rodLegWave: waveAmplitude(xs, ys) };
}

const median = (a) => { if (!a.length) return null; const b = [...a].sort((p, q) => p - q); return b[Math.floor(b.length / 2)]; };

// One cast. `spec` is a buildCast spec; `lineHand` is a list of windows
// [{ from, to, mode: 'strip' | 'shoot', speed }] in seconds from the forward
// stop. With record: true the result carries the series the figures draw.
export function runCast(spec = {}, { lineHand = [], record = false } = {}) {
  const lineOut0 = spec.lineOut ?? 9; // the only rig option a cast may set: how much line is out
  const r = makeRig({ lineOut: lineOut0 });
  const h0 = { ...r.hand };
  const still = () => h0;
  for (let f = 0; f < SETTLE_FRAMES; f++) step(r, FRAME, still);
  const settled = { time: r.time, flyX: r.x[r.n - 1], tipY: r.y[r.tip], out: lineOutOf(r) };
  const t0 = r.time + 0.05;
  const c = buildCast(t0, h0, { lineOut: lineOut0, ...spec });
  const m = c.marks;
  const stop = m.fwdStopNominal; // where a crisp stop falls (the real stop unless the rod follows through)

  // Tip path at TIP_HZ, read from inside the hand callback: the solver asks
  // for the hand 768 times a frame, so the state can be read between its
  // steps without changing them.
  const tipS = [];
  let nextS = t0 - 0.2;
  const at = (t) => {
    if (t >= nextS) {
      nextS += 1 / TIP_HZ;
      const a = r.hand.a;
      const tx = r.x[r.tip], ty = r.y[r.tip];
      // Tip offset across the butt's line; positive toward the caster's back.
      const defl = -(tx - r.hand.x) * Math.sin(a) + (ty - r.hand.y) * Math.cos(a);
      tipS.push({ t, x: tx, y: ty, defl, a, hx: r.hand.x, hy: r.hand.y, T: r.tipTension });
    }
    return t < t0 ? h0 : c.at(t);
  };

  for (const w of lineHand) if (w.speed) r.o.stripSpeed = w.speed;
  const handAt = lineHandFrom(lineHand, stop);
  const frames = [];
  const loops = [];
  let peakFly = 0, peakFlyBack = 0, minFlyX = Infinity, maxOut = 0, minOut = Infinity;
  let groundBehind = 0, lowBehind = Infinity;
  let atFwdStart = null;
  let tensAfter = 0, tensAfterN = 0;
  while (r.time < c.end + 1.5) {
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
    // Behind the caster, from the back stop to the forward stop.
    if (t > m.backStop && t <= m.fwdStop) {
      let g = 0;
      for (let k = tip; k < n - 1; k++) {
        if (x[k + 1] < -0.5) {
          lowBehind = Math.min(lowBehind, y[k + 1]);
          if (y[k + 1] <= 0.01) g += r.segLen[k];
        }
      }
      groundBehind = Math.max(groundBehind, g);
    }
    if (!atFwdStart && t >= m.fwdStart - 1e-9) {
      let low = Infinity;
      for (let i = tip + 1; i < n; i++) low = Math.min(low, y[i]);
      atFwdStart = {
        flyX: x[n - 1], flyY: y[n - 1], lowY: low,
        straight: Math.hypot(x[n - 1] - x[tip], y[n - 1] - y[tip]) / (out + r.o.leader),
        flySpeed: fv, tipTension: r.tipTension,
      };
    }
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
  // Rod-butt rotation speed from the stroke itself (not the rig).
  const rot = [];
  for (let t = m.backStart - 0.05; t < m.fwdStop + 0.3; t += 1 / TIP_HZ) {
    const w = ((c.at(t + 1e-4).a - c.at(t - 1e-4).a) / 2e-4) * DEG;
    rot.push({ t, w });
  }
  const fwdRot = rot.filter((p) => p.t >= m.fwdStart && p.t <= m.fwdStop);
  let pk = fwdRot[0];
  for (const p of fwdRot) if (-p.w > -pk.w) pk = p;
  const strokeDur = m.fwdStop - m.fwdStart;

  // Rod load through the forward stroke, the rod-straight instant, counterflex.
  const inStroke = tipS.filter((p) => p.t >= m.fwdStart && p.t <= m.fwdStop + 0.6);
  let load = inStroke[0];
  for (const p of inStroke) if (p.t <= m.fwdStop + 0.05 && p.defl > load.defl) load = p;
  let rsp = inStroke.find((p) => p.t > load.t && p.defl <= 0);
  let counter = rsp ?? load;
  if (rsp) for (const p of inStroke) if (p.t >= rsp.t && p.t < rsp.t + 0.35 && p.defl < counter.defl) counter = p;
  // Tip path over the stroke proper: from its start to the rod-straight
  // instant (or, if the rod never straightens, 0.15 s past the stop).
  const tEnd = rsp ? rsp.t : m.fwdStop + 0.15;
  const path = tipS.filter((p) => p.t >= m.fwdStart && p.t <= tEnd);
  const pa = path[0], pb = path[path.length - 1];
  const cl = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
  let dome = 0, below = 0;
  for (const p of path) {
    const d = ((pb.x - pa.x) * (p.y - pa.y) - (pb.y - pa.y) * (p.x - pa.x)) / cl; // + above the chord
    dome = Math.max(dome, d);
    below = Math.min(below, d);
  }
  const hollow = hollowDepth(path.map((p) => [p.x, p.y]));
  const last = path[path.length - 1], prev = path[Math.max(0, path.length - 6)];
  const launch = Math.atan2(last.y - prev.y, last.x - prev.x) * DEG;
  const tipV = Math.hypot(last.x - prev.x, last.y - prev.y) / (last.t - prev.t || 1);
  let peakT = { T: 0, t: m.fwdStart };
  for (const p of inStroke) if (p.t <= m.fwdStop + 0.2 && p.T > peakT.T) peakT = p;

  // ---- line pattern ----
  // Loop height over the middle of its travel; tailing and waves at their worst.
  const mid = loops.filter((l) => l.dt > 0 && l.progress > 0.25 && l.progress < 0.75 && l.height != null);
  const travel = loops.filter((l) => l.dt > 0);
  let tail = 0, tailAt = null, tailFrames = 0, dip = 0, wave = 0;
  for (const l of travel) {
    if (l.minGap != null && l.minGap < 0) {
      tailFrames++;
      if (-l.minGap > tail) { tail = -l.minGap; tailAt = l.dt; }
    }
    if (l.progress < 0.9) dip = Math.max(dip, l.flyLegDip);
    if (l.dt > 0.03 && l.dt < 0.5 && l.rodLegWave != null) wave = Math.max(wave, l.rodLegWave);
  }
  const { n, tip, x, y } = r;
  const out = lineOutOf(r);
  const cm = (v) => (v == null ? null : Number((v * 100).toFixed(1)));
  const r2 = (v, d = 2) => (v == null ? null : Number(v.toFixed(d)));

  const res = {
    // the stroke, in a caster's terms
    stroke: {
      backStopDeg: r2(c.keys[2].a * DEG, 1), fwdStartDeg: r2(c.keys[3].a * DEG, 1), fwdStopDeg: r2(c.keys[4].a * DEG, 1),
      arcDeg: r2((c.keys[3].a - c.keys[4].a) * DEG, 1),
      handTravelCm: cm(Math.hypot(c.keys[4].x - c.keys[3].x, c.keys[4].y - c.keys[3].y)),
      pauseS: r2(m.fwdStart - m.backStop, 3), strokeS: r2(strokeDur, 3),
      peakRotDegS: r2(-pk.w, 0), peakRotAt: r2((pk.t - m.fwdStart) / strokeDur, 2),
    },
    // motion signature
    tip: {
      domeCm: cm(dome), belowChordCm: cm(-below), dipCm: cm(hollow.depth), chordCm: cm(cl),
      launchDeg: r2(launch, 1), speedAtStraight: r2(tipV, 1),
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
      flyLegDipCm: cm(dip), rodLegWaveCm: cm(wave),
      rodLegTensionN: tensAfterN ? r2(tensAfter / tensAfterN, 3) : null,
      straight: r2((x[n - 1] - x[tip]) / (out + r.o.leader)),
      flyX: r2(x[n - 1]), flyY: r2(y[n - 1]), peakFly: r2(peakFly, 1),
      out: r2(out), shot: r2(out - lineOut0), minOut: r2(minOut),
    },
    // the back cast
    back: {
      reach: r2(minFlyX), peakFly: r2(peakFlyBack, 1),
      straightAtFwdStart: r2(atFwdStart?.straight), flyYAtFwdStart: r2(atFwdStart?.flyY), lowYAtFwdStart: r2(atFwdStart?.lowY),
      flySpeedAtFwdStart: r2(atFwdStart?.flySpeed, 1), tipTensionAtFwdStart: r2(atFwdStart?.tipTension, 3),
      lowestBehind: r2(Number.isFinite(lowBehind) ? lowBehind : null), groundBehindM: r2(groundBehind),
    },
    settled,
  };
  if (record) res.rec = { marks: m, stop, frames, tipS, rot, loops, rspT: rsp ? rsp.t : null, loadT: load.t, counterT: rsp ? counter.t : null, at: c.at, h0 };
  return res;
}

// Flatten a result to the numbers the family tables summarise.
export function flat(res) {
  const o = {};
  for (const g of ['stroke', 'tip', 'rod', 'line', 'back']) for (const [k, v] of Object.entries(res[g])) o[`${g}.${k}`] = v;
  return o;
}
