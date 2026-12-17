// A casting stroke drawn as a curve: how fast the rod turns against time.
//
// The curve is a handful of points, [ms from the start of the stroke, degrees
// a second], joined by a monotone cubic from (0, 0). The last point is the
// stop: its time is when the stroke ends and its speed is always 0. The area
// under the curve is the arc the rod turns through, so how long the stroke is,
// how fast, and how the speed builds are all read off one drawing.
//
// designedCast() puts such a stroke in place of a scripted cast's forward
// stroke. The pickup, the back cast and the pause are the cast's own; through
// the stroke the hand keeps to the cast's own path, read by rod angle; after
// the stop the cast's own follow-through is played from wherever the rod
// stopped. In the address it is ?stroke=110:30,185:160,245:285,290:325,350:205,382:0

const RAD = Math.PI / 180;

// `mps` is the hand's speed limit on the second curve, the hand's travel.
// `reach` (m) and `pathPoints` bound a drawn hand path (?path=).
export const DESIGN_LIMITS = { ms: 600, dps: 800, mps: 5, gap: 15, points: 8, reach: 1.5, pathPoints: 16 };

// "110:30,185:160,..." to [[ms, dps], ...], or null if it is not a stroke.
export const parseStroke = (str) => parsePoints(str, DESIGN_LIMITS.dps);
// The hand's travel, "60:1.05,150:2.67,...": ms and metres a second.
export const parseTravel = (str) => parsePoints(str, DESIGN_LIMITS.mps);
function parsePoints(str, yMax) {
  if (typeof str !== 'string' || !str) return null;
  const pts = str.split(',').map((p) => p.split(':').map(Number));
  if (pts.length < 2 || pts.length > DESIGN_LIMITS.points) return null;
  let prev = 0;
  for (const p of pts) {
    if (p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
    if (p[0] < prev + DESIGN_LIMITS.gap || p[0] > DESIGN_LIMITS.ms || p[1] < 0 || p[1] > yMax) return null;
    prev = p[0];
  }
  pts[pts.length - 1][1] = 0;
  return pts;
}
export const formatStroke = (pts) => pts.map(([t, w]) => `${Math.round(t)}:${Math.round(w)}`).join(',');
export const formatTravel = (pts) => pts.map(([t, v]) => `${Math.round(t)}:${Number(v.toFixed(2))}`).join(',');

// The curve through the points: { T (s), w(t) (deg/s), swept(t) (deg turned
// by t), arc (deg), peak (deg/s), peakAt (s) }.
export function strokeCurve(pts) {
  const xs = [0, ...pts.map((p) => p[0] / 1000)];
  const ys = [0, ...pts.map((p) => p[1])];
  ys[ys.length - 1] = 0;
  const n = xs.length;
  const h = [], s = [];
  for (let i = 0; i < n - 1; i++) { h.push(xs[i + 1] - xs[i]); s.push((ys[i + 1] - ys[i]) / h[i]); }
  // Fritsch-Carlson slopes: no overshoot between points, so the curve never
  // goes below zero or above the highest point. It leaves 0 level and meets
  // the stop at the last segment's own slope.
  const d = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    if (s[i - 1] * s[i] > 0) {
      const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
      d[i] = (w1 + w2) / (w1 / s[i - 1] + w2 / s[i]);
    }
  }
  d[n - 1] = s[n - 2];
  const T = xs[n - 1];
  const w = (t) => {
    if (!(t > 0) || t >= T) return 0;
    let i = 0;
    while (i < n - 2 && t > xs[i + 1]) i++;
    const u = (t - xs[i]) / h[i];
    const u2 = u * u, u3 = u2 * u;
    return Math.max(0, (2 * u3 - 3 * u2 + 1) * ys[i] + (u3 - 2 * u2 + u) * h[i] * d[i] + (-2 * u3 + 3 * u2) * ys[i + 1] + (u3 - u2) * h[i] * d[i + 1]);
  };
  const N = Math.max(8, Math.ceil(T * 960));
  const dt = T / N;
  const cum = new Float64Array(N + 1);
  let peak = 0, peakAt = 0, was = 0;
  for (let k = 1; k <= N; k++) {
    const now = w(k * dt);
    cum[k] = cum[k - 1] + ((was + now) / 2) * dt;
    if (now > peak) { peak = now; peakAt = k * dt; }
    was = now;
  }
  const swept = (t) => {
    if (!(t > 0)) return 0;
    if (t >= T) return cum[N];
    const f = t / dt, k = Math.floor(f);
    return cum[k] + (cum[k + 1] - cum[k]) * (f - k);
  };
  return { T, w, swept, arc: cum[N], peak, peakAt };
}

const rateOf = (cast) => (t) => -(cast.at(t + 1e-4).a - cast.at(t - 1e-4).a) / 2e-4 / RAD;

// A cast's own forward stroke as [[ms, dps], ...] at `n` even steps, for
// drawing beside a designed one.
export function strokeSamples(cast, n = 80) {
  const { fwdStart, fwd } = cast.stops;
  const rate = rateOf(cast);
  const out = [];
  for (let k = 0; k <= n; k++) {
    const t = ((fwd - fwdStart) * k) / n;
    out.push([t * 1000, k === 0 || k === n ? 0 : Math.max(0, rate(fwdStart + t))]);
  }
  return out;
}

// Points that draw a cast's own forward stroke: its speed at a few moments,
// one of them its peak, scaled so the curve turns the rod through the same arc.
export function fitStroke(cast) {
  const { fwdStart, fwd } = cast.stops;
  const T = fwd - fwdStart;
  const rate = rateOf(cast);
  let pk = 0, tPk = T / 2;
  for (let t = 0; t <= T; t += 1 / 960) { const r = rate(fwdStart + t); if (r > pk) { pk = r; tPk = t; } }
  // The first point, at zero, is when the rod starts to turn: the last moment
  // its rate is under a hundredth of the peak.
  let t0 = 0;
  for (let t = 0; t < tPk; t += 1 / 960) if (rate(fwdStart + t) < 0.01 * pk) t0 = t;
  t0 = Math.max(t0, DESIGN_LIMITS.gap / 1000);
  const times = [t0 + 0.3 * (tPk - t0), t0 + 0.55 * (tPk - t0), t0 + 0.8 * (tPk - t0), tPk, tPk + 0.62 * (T - tPk)];
  const pts = [[t0 * 1000, 0], ...times.map((t) => [t * 1000, Math.max(0, rate(fwdStart + t))]), [T * 1000, 0]];
  const arc = (cast.at(fwdStart).a - cast.at(fwd).a) / RAD;
  const k = arc / strokeCurve(pts).arc;
  return pts.map(([t, w]) => [Math.round(t), Math.round(w * k)]);
}

const handSpeedOf = (cast) => (t) => { const a = cast.at(t - 1e-4), b = cast.at(t + 1e-4); return Math.hypot(b.x - a.x, b.y - a.y) / 2e-4; };
const handTravel = (cast) => {
  const { fwdStart, fwd } = cast.stops;
  let d = 0, was = cast.at(fwdStart);
  for (let k = 1; k <= 480; k++) { const p = cast.at(fwdStart + ((fwd - fwdStart) * k) / 480); d += Math.hypot(p.x - was.x, p.y - was.y); was = p; }
  return d;
};

// The hand's speed through a cast's own forward stroke, [[ms, m/s], ...].
export function travelSamples(cast, n = 80) {
  const { fwdStart, fwd } = cast.stops;
  const v = handSpeedOf(cast);
  const out = [];
  for (let k = 0; k <= n; k++) {
    const t = ((fwd - fwdStart) * k) / n;
    out.push([t * 1000, k === 0 || k === n ? 0 : v(fwdStart + t)]);
  }
  return out;
}

// Points that draw the hand's travel in a cast's own forward stroke, scaled so
// the curve moves the hand the same distance.
export function fitTravel(cast) {
  const { fwdStart, fwd } = cast.stops;
  const T = fwd - fwdStart;
  const v = handSpeedOf(cast);
  const pts = [...[0.15, 0.4, 0.55, 0.74, 0.9].map((u) => [u * T * 1000, v(fwdStart + u * T)]), [T * 1000, 0]];
  const k = handTravel(cast) / strokeCurve(pts).arc;
  return pts.map(([t, s]) => [Math.round(t), Number((s * k).toFixed(2))]);
}

// Reuse the forward fitting and path samplers on the interval after the lift.
// Only the rotation changes sign. A back stroke moves left in world coordinates.
function backInterval(cast) {
  const { liftEnd, back } = cast.stops;
  return {
    stops: { fwdStart: liftEnd, fwd: back },
    at(t) {
      const p = cast.at(t);
      return { ...p, a: -p.a };
    },
  };
}

// The reference curves and physical angles for the selected editor.
export function strokeReference(cast, back = false) {
  const interval = back ? backInterval(cast) : cast;
  const { fwdStart, fwd } = interval.stops;
  return {
    points: fitStroke(interval), samples: strokeSamples(interval),
    travel: { points: fitTravel(interval), samples: travelSamples(interval) },
    path: pathSamples(interval),
    startDeg: cast.at(fwdStart).a / RAD, stopDeg: cast.at(fwd).a / RAD,
    lowDeg: cast.at(cast.end).a / RAD,
  };
}

// Replace only the edited components. In particular, editing the hand alone
// keeps the actual wrist motion running out of the pickup, not its plotted fit.
// A changed back stop carries the same drift and pause into the forward stroke.
export function designedBack(cast, { rot, hand, path } = {}) {
  if (!rot && !hand && !path) return cast;
  const { liftEnd, back, fwdStart, fwd } = cast.stops;
  const start = cast.at(liftEnd), stop = cast.at(back);
  const turn = rot && strokeCurve(rot);
  const interval = backInterval(cast);
  const travel = hand || path ? strokeCurve(hand || fitTravel(interval)) : null;
  const route = travel && (path ? drawnPath(start, path) : forwardPath(interval));
  const duration = Math.max(turn?.T ?? back - liftEnd, travel?.T ?? back - liftEnd);
  const newBack = liftEnd + duration, shift = newBack - back;
  const low = cast.at(cast.end).a;
  const during = (t) => {
    const u = t - liftEnd;
    const ref = cast.at(Math.min(t, back));
    const p = route ? route.along(travel.swept(u)) : ref;
    const a = turn ? Math.min(Math.PI - low, start.a + turn.swept(u) * RAD) : ref.a;
    return { x: p.x, y: p.y, a };
  };
  const endPose = during(newBack);
  const dx = endPose.x - stop.x, dy = endPose.y - stop.y, da = endPose.a - stop.a;
  const at = (t) => {
    if (t <= liftEnd) return cast.at(t);
    if (t <= newBack) return during(t);
    const p = cast.at(t - shift);
    return { x: p.x + dx, y: p.y + dy, a: Math.max(low, p.a + da) };
  };
  const stops = { ...cast.stops, back: newBack, fwdStart: fwdStart + shift, fwd: fwd + shift };
  const keys = cast.keys.map(({ t }) => {
    const time = t >= back ? t + shift : t;
    return { t: time, ...at(time) };
  });
  return { ...cast, at, stops, keys, end: cast.end + shift, kind: 'designed' };
}

// `cast` ({ at, end, stops: { fwdStart, fwd } }, as standardCast returns) with
// its forward stroke replaced by the curve through `pts`.
//
// With `travel`, a second curve of the hand's speed (m/s) on the same clock,
// the hand moves along the cast's own forward path by the distance that curve
// has covered, whatever the rod's angle: the arm and the wrist each have their
// own timing. A hand sent past the end of the path keeps its last direction.
// The stroke ends when the later of the two curves does. Without `travel` the
// hand is read off the cast's path by rod angle.
//
// With `path` (offsets in metres from where the hand starts the stroke, as
// parsePath reads them) the hand moves along that drawn path instead of the
// cast's own; a path with no `travel` is timed by the cast's own hand speed.
export function designedCast(cast, pts, travel = null, path = null) {
  if (path && !travel) travel = fitTravel(cast);
  if (travel) return twoCurveCast(cast, pts, travel, path);
  const c = strokeCurve(pts);
  const { fwdStart, fwd } = cast.stops;
  // The hand by rod angle, from the cast's forward stroke and follow-through.
  const tab = [];
  for (let t = fwdStart; t <= cast.end; t += 1 / 480) {
    const p = cast.at(t);
    if (!tab.length || p.a < tab[tab.length - 1].a - 1e-9) tab.push(p);
  }
  const look = (a) => {
    let lo = 0, hi = tab.length - 1;
    if (a >= tab[0].a) return tab[0];
    if (a <= tab[hi].a) return tab[hi];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (a < tab[mid].a) lo = mid; else hi = mid;
    }
    const u = (a - tab[lo].a) / (tab[hi].a - tab[lo].a || 1);
    return { x: tab[lo].x + (tab[hi].x - tab[lo].x) * u, y: tab[lo].y + (tab[hi].y - tab[lo].y) * u };
  };
  const a0 = cast.at(fwdStart).a, low = tab[tab.length - 1].a, castStop = cast.at(fwd).a;
  const aStop = Math.max(low, a0 - c.arc * RAD);
  const tStop = fwdStart + c.T;
  const at = (t) => {
    if (t <= fwdStart) return cast.at(t);
    const a = t <= tStop
      ? Math.max(low, a0 - c.swept(t - fwdStart) * RAD)
      : Math.max(low, aStop + cast.at(Math.min(cast.end, fwd + (t - tStop))).a - castStop);
    const p = look(a);
    return { t, a, x: p.x, y: p.y };
  };
  return {
    ...cast, at, end: tStop + (cast.end - fwd), stops: { ...cast.stops, fwd: tStop }, kind: 'designed',
    design: { arcDeg: (a0 - aStop) / RAD, startDeg: a0 / RAD, stopDeg: aStop / RAD, lowDeg: low / RAD, seconds: c.T, peak: c.peak, peakAt: c.peakAt },
  };
}

// A cast's forward hand path by distance along it: { along(d) -> { x, y },
// total }. Past its end the path goes on in its last direction.
export function forwardPath(cast) {
  const { fwdStart, fwd } = cast.stops;
  const N = 480, P = [cast.at(fwdStart)], S = [0];
  for (let k = 1; k <= N; k++) {
    const p = cast.at(fwdStart + ((fwd - fwdStart) * k) / N);
    S.push(S[k - 1] + Math.hypot(p.x - P[k - 1].x, p.y - P[k - 1].y));
    P.push(p);
  }
  const total = S[N];
  // The path's direction over its last tenth, for a hand that goes on past it.
  let j = N;
  while (j > 0 && S[j] > 0.9 * total) j--;
  const span = Math.hypot(P[N].x - P[j].x, P[N].y - P[j].y) || 1;
  const dir = { x: (P[N].x - P[j].x) / span, y: (P[N].y - P[j].y) / span };
  const along = (d) => {
    if (d >= total) return { x: P[N].x + dir.x * (d - total), y: P[N].y + dir.y * (d - total) };
    let lo = 0, hi = N;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (S[mid] <= d) lo = mid; else hi = mid; }
    const u = (d - S[lo]) / (S[hi] - S[lo] || 1);
    return { x: P[lo].x + (P[hi].x - P[lo].x) * u, y: P[lo].y + (P[hi].y - P[lo].y) * u };
  };
  return { along, total };
}

function twoCurveCast(cast, pts, travel, path = null) {
  const c = strokeCurve(pts), h = strokeCurve(travel);
  const { fwdStart, fwd } = cast.stops;
  const { along, total } = path ? drawnPath(cast.at(fwdStart), path) : forwardPath(cast);
  const a0 = cast.at(fwdStart).a, castStop = cast.at(fwd);
  const low = cast.at(cast.end).a;
  const aStop = Math.max(low, a0 - c.arc * RAD);
  const T = Math.max(c.T, h.T);
  const tStop = fwdStart + T;
  const pStop = along(h.arc);
  const at = (t) => {
    if (t <= fwdStart) return cast.at(t);
    if (t <= tStop) {
      const p = along(h.swept(t - fwdStart));
      return { t, a: Math.max(low, a0 - c.swept(t - fwdStart) * RAD), x: p.x, y: p.y };
    }
    // The cast's own follow-through, from where this stroke stopped.
    const f = cast.at(Math.min(cast.end, fwd + (t - tStop)));
    return { t, a: Math.max(low, aStop + f.a - castStop.a), x: pStop.x + f.x - castStop.x, y: pStop.y + f.y - castStop.y };
  };
  return {
    ...cast, at, end: tStop + (cast.end - fwd), stops: { ...cast.stops, fwd: tStop }, kind: 'designed',
    design: { arcDeg: (a0 - aStop) / RAD, startDeg: a0 / RAD, stopDeg: aStop / RAD, lowDeg: low / RAD, seconds: T, peak: c.peak, peakAt: c.peakAt,
      handTravel: h.arc, handPeak: h.peak, handPeakAt: h.peakAt, pathLength: total },
  };
}


// ---- a drawn hand path ---------------------------------------------------------
// ?path=0:0,8:9,... : the hand's path through the forward stroke as offsets in
// centimetres (forward, up) from where it starts, the first always 0:0.
//
// Or, starting with c, one cubic Bezier from the hand's start: its two control
// points and its end, ?path=c18:16,45:20,57:0, sampled into such a path.
export function parsePath(str) {
  if (typeof str !== 'string' || !str) return null;
  if (str[0] === 'c') { const c = parseCubic(str); return c && cubicPoints(c); }
  const pts = str.split(',').map((p) => p.split(':').map(Number));
  if (pts.length < 2 || pts.length > DESIGN_LIMITS.pathPoints) return null;
  const lim = DESIGN_LIMITS.reach * 100;
  for (const p of pts) if (p.length !== 2 || !p.every((v) => Number.isFinite(v) && Math.abs(v) <= lim)) return null;
  if (pts[0][0] !== 0 || pts[0][1] !== 0) return null;
  const out = pts.map(([x, y]) => [x / 100, y / 100]);
  return polyLength(out) > 0.01 ? out : null;
}
export const formatPath = (pts) => pts.map(([x, y]) => `${Math.round(x * 100)}:${Math.round(y * 100)}`).join(',');
const polyLength = (P) => P.reduce((d, p, i) => (i ? d + Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0), 0);

// A cast's own forward hand path as offsets [[m, m], ...] from its start.
export function pathSamples(cast, n = 48) {
  const { fwdStart, fwd } = cast.stops;
  const o = cast.at(fwdStart);
  const out = [];
  for (let k = 0; k <= n; k++) { const p = cast.at(fwdStart + ((fwd - fwdStart) * k) / n); out.push([p.x - o.x, p.y - o.y]); }
  return out;
}

// Offsets from `start` as { along(d), total }, the same shape as forwardPath.
// Past its end the path goes on in its last segment's direction.
export function drawnPath(start, rel) {
  const P = rel.map(([x, y]) => ({ x: start.x + x, y: start.y + y }));
  const S = [0];
  for (let k = 1; k < P.length; k++) S.push(S[k - 1] + Math.hypot(P[k].x - P[k - 1].x, P[k].y - P[k - 1].y));
  const N = P.length - 1, total = S[N];
  let j = N - 1;
  while (j > 0 && S[N] - S[j] < 1e-6) j--;
  const span = Math.hypot(P[N].x - P[j].x, P[N].y - P[j].y) || 1;
  const dir = { x: (P[N].x - P[j].x) / span, y: (P[N].y - P[j].y) / span };
  const along = (d) => {
    if (d >= total) return { x: P[N].x + dir.x * (d - total), y: P[N].y + dir.y * (d - total) };
    if (!(d > 0)) return { ...P[0] };
    let lo = 0, hi = N;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (S[mid] <= d) lo = mid; else hi = mid; }
    const u = (d - S[lo]) / (S[hi] - S[lo] || 1);
    return { x: P[lo].x + (P[hi].x - P[lo].x) * u, y: P[lo].y + (P[hi].y - P[lo].y) * u };
  };
  return { along, total };
}

// A drag recorded as [[s, x m, y m], ...] made into a hand path and a travel
// curve: the path is the drag's shape (resampled to at most pathPoints points
// by distance), the travel curve its speed over time, scaled so the hand
// covers the path's length. A drag slower than the plot's time (`ms`) keeps
// its speed's shape and takes `fallbackMs`, the standard stroke's time.
export function fromDrag(samples, fallbackMs = 382) {
  if (!Array.isArray(samples) || samples.length < 3) return null;
  const t0 = samples[0][0];
  const S = [0];
  for (let k = 1; k < samples.length; k++) S.push(S[k - 1] + Math.hypot(samples[k][1] - samples[k - 1][1], samples[k][2] - samples[k - 1][2]));
  const total = S[S.length - 1];
  if (!(total > 0.02)) return null;
  // Time from first movement to last movement: a pause before or after does not count.
  let first = 0, last = samples.length - 1;
  while (first < last && S[first + 1] < 0.002) first++;
  while (last > first && total - S[last - 1] < 0.002) last--;
  const ta = samples[first][0], tb = samples[last][0];
  let T = (tb - ta) * 1000;
  if (!(T >= 60)) return null;
  const k = T > DESIGN_LIMITS.ms ? fallbackMs / T : 1;
  T *= k;
  // Distance covered against time, then speed at the fitting points.
  const dAt = (t) => {
    const ts = ta + t / k / 1000;
    let i = first;
    while (i < last && samples[i + 1][0] < ts) i++;
    if (i >= last) return total;
    const u = (ts - samples[i][0]) / (samples[i + 1][0] - samples[i][0] || 1);
    return S[i] + (S[i + 1] - S[i]) * Math.min(1, Math.max(0, u));
  };
  const win = Math.max(20, T * 0.08);
  const speed = (ms) => Math.max(0, (dAt(Math.min(T, ms + win / 2)) - dAt(Math.max(0, ms - win / 2))) / (win / 1000));
  const fr = [0.15, 0.32, 0.5, 0.66, 0.8, 0.92];
  let pts = [...fr.map((u) => [Math.round(u * T), speed(u * T)]), [Math.round(T), 0]];
  const amt = strokeCurve(pts).arc;
  if (!(amt > 0)) return null;
  const scale = total / amt;
  pts = pts.map(([t, v]) => [t, Math.min(DESIGN_LIMITS.mps, Number((v * scale).toFixed(2)))]);
  // The path: the drag's points, offsets from its first, every so often by distance.
  const n = DESIGN_LIMITS.pathPoints - 1;
  const path = [];
  for (let q = 0, i = 0; q <= n; q++) {
    const d = (total * q) / n;
    while (i < S.length - 2 && S[i + 1] < d) i++;
    const u = (d - S[i]) / (S[i + 1] - S[i] || 1);
    path.push([samples[i][1] + (samples[i + 1][1] - samples[i][1]) * u - samples[0][1], samples[i][2] + (samples[i + 1][2] - samples[i][2]) * u - samples[0][2]]);
  }
  path[0] = [0, 0];
  return { path: path.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]), travel: pts, length: total, ms: Math.round(T), squeezed: k < 1 };
}

// ---- the hand's path as one cubic Bezier ------------------------------------------
// [P1, P2, P3] in metres, P0 being the hand's start (0, 0).
export function parseCubic(str) {
  if (typeof str !== 'string' || str[0] !== 'c') return null;
  const pts = str.slice(1).split(',').map((p) => p.split(':').map(Number));
  const lim = DESIGN_LIMITS.reach * 100;
  if (pts.length !== 3 || !pts.every((p) => p.length === 2 && p.every((v) => Number.isFinite(v) && Math.abs(v) <= lim))) return null;
  const c = pts.map(([x, y]) => [x / 100, y / 100]);
  return Math.hypot(c[2][0], c[2][1]) > 0.01 ? c : null;
}
export const formatCubic = (c) => 'c' + c.map(([x, y]) => `${Math.round(x * 100)}:${Math.round(y * 100)}`).join(',');
export function cubicAt([p1, p2, p3], u) {
  const v = 1 - u, b1 = 3 * v * v * u, b2 = 3 * v * u * u, b3 = u * u * u;
  return [b1 * p1[0] + b2 * p2[0] + b3 * p3[0], b1 * p1[1] + b2 * p2[1] + b3 * p3[1]];
}
export function cubicPoints(c, n = 32) {
  return Array.from({ length: n + 1 }, (_, i) => cubicAt(c, i / n));
}
// The cubic from (0, 0) to the last point of `pts` ([[x, y], ...]) nearest to
// them all, the points placed on it by their share of the distance along them.
export function fitCubic(pts) {
  const n = pts.length - 1, end = pts[n];
  const S = [0];
  for (let i = 1; i <= n; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = S[n] || 1;
  // Least squares for P1 and P2 with the ends held: [a b; b c] [P1; P2] = [r1; r2].
  let a = 0, b = 0, cc = 0;
  const r1 = [0, 0], r2 = [0, 0];
  for (let i = 0; i <= n; i++) {
    const u = S[i] / L, v = 1 - u;
    const b1 = 3 * v * v * u, b2 = 3 * v * u * u, b3 = u * u * u;
    a += b1 * b1; b += b1 * b2; cc += b2 * b2;
    for (let k = 0; k < 2; k++) { const q = pts[i][k] - b3 * end[k]; r1[k] += b1 * q; r2[k] += b2 * q; }
  }
  const det = a * cc - b * b;
  if (!(Math.abs(det) > 1e-12)) return [[end[0] / 3, end[1] / 3], [(2 * end[0]) / 3, (2 * end[1]) / 3], [...end]];
  const p1 = [0, 1].map((k) => (cc * r1[k] - b * r2[k]) / det);
  const p2 = [0, 1].map((k) => (a * r2[k] - b * r1[k]) / det);
  const r = (v) => Math.round(v * 100) / 100;
  return [p1.map(r), p2.map(r), end.map(r)];
}

// ---- strokes to start from ------------------------------------------------------
// Each made from the standard cast's own stroke, { rot, hand, cubic } with
// cubic the Bezier fitted to its own path, so it stays true to the cast
// whatever the line out. It returns { rot, hand, cubic }, cubic null to keep
// the cast's own path. A curve run k times as long keeps its amount: times x k,
// speeds / k.
// Rotation speeds are whole degrees a second, hand speeds hundredths of a m/s.
const stretch = (pts, k, dp = 2) => pts.map(([t, v]) => [Math.round(t * k), Number((v / k).toFixed(dp))]);
const amount = (pts, k, dp = 2) => pts.map(([t, v]) => [t, Number((v * k).toFixed(dp))]);
// The rotation squeezed into its last `ms` before the stop.
const lateWrist = (rot, ms) => {
  const T = rot[rot.length - 1][0], s0 = rot[0][1] === 0 ? rot[0][0] : 0, k = ms / (T - s0);
  return rot.map(([t, w]) => [Math.round(T - (T - t) * k), Math.round(w / k)]);
};
const r2 = (v) => Math.round(v * 100) / 100;
export const STROKE_PRESETS = [
  { id: 'standard', group: 'cast', name: 'Standard stroke', make: (o) => ({ rot: o.rot, hand: o.hand, cubic: null }) },
  { id: 'wrist-only', group: 'cast', name: 'Wrist only, no arm', make: (o) => ({ rot: o.rot, hand: [[100, 0], [o.hand[o.hand.length - 1][0], 0]], cubic: null }) },
  { id: 'late-wrist', group: 'fault', name: 'Wrist late: tailing loop', make: (o) => ({ rot: lateWrist(o.rot, 150), hand: o.hand, cubic: null }) },
  { id: 'early-wrist', group: 'fault', name: 'Wrist done early: tails, lands short', make: (o) => ({ rot: stretch(o.rot, 0.7, 0), hand: o.hand, cubic: null }) },
  { id: 'narrow-arc', group: 'fault', name: 'Narrow arc: tailing loop', make: (o) => ({ rot: amount(o.rot, 0.7, 0), hand: o.hand, cubic: null }) },
  { id: 'wide-arc', group: 'fault', name: 'Wide arc: open loop', make: (o) => ({ rot: amount(o.rot, 1.3, 0), hand: o.hand, cubic: null }) },
  { id: 'slow', group: 'fault', name: 'Slow stroke: lands short', make: (o) => ({ rot: stretch(o.rot, 1.5, 0), hand: stretch(o.hand, 1.5), cubic: null }) },
  { id: 'fast', group: 'fault', name: 'Too much power: tailing loop', make: (o) => ({ rot: stretch(o.rot, 1 / 1.6, 0), hand: stretch(o.hand, 1 / 1.6), cubic: null }) },
  // The path half as long again, the hand covering it in the same time.
  { id: 'long', group: 'cast', name: 'Long hand stroke', make: (o) => ({ rot: o.rot, hand: amount(o.hand, 1.5), cubic: o.cubic.map(([x, y]) => [r2(x * 1.5), r2(y * 1.5)]) }) },
  // The hand straight to where its own path ends, with no arch.
  { id: 'straight', group: 'cast', name: 'Straight-line hand', make: (o) => {
    const [ex, ey] = o.cubic[2];
    return { rot: o.rot, hand: amount(o.hand, Math.hypot(ex, ey) / strokeCurve(o.hand).arc), cubic: [[r2(ex / 3), r2(ey / 3)], [r2((2 * ex) / 3), r2((2 * ey) / 3)], [ex, ey]] };
  } },
];
