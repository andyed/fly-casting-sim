// A forward stroke drawn as a curve: how fast the rod turns against time.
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

export const DESIGN_LIMITS = { ms: 600, dps: 800, gap: 15, points: 8 };

// "110:30,185:160,..." to [[ms, dps], ...], or null if it is not a stroke.
export function parseStroke(str) {
  if (typeof str !== 'string' || !str) return null;
  const pts = str.split(',').map((p) => p.split(':').map(Number));
  if (pts.length < 2 || pts.length > DESIGN_LIMITS.points) return null;
  let prev = 0;
  for (const p of pts) {
    if (p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
    if (p[0] < prev + DESIGN_LIMITS.gap || p[0] > DESIGN_LIMITS.ms || p[1] < 0 || p[1] > DESIGN_LIMITS.dps) return null;
    prev = p[0];
  }
  pts[pts.length - 1][1] = 0;
  return pts;
}
export const formatStroke = (pts) => pts.map(([t, w]) => `${Math.round(t)}:${Math.round(w)}`).join(',');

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
  const times = [0.37 * tPk, 0.62 * tPk, 0.83 * tPk, tPk, tPk + 0.62 * (T - tPk)];
  const pts = [...times.map((t) => [t * 1000, Math.max(0, rate(fwdStart + t))]), [T * 1000, 0]];
  const arc = (cast.at(fwdStart).a - cast.at(fwd).a) / RAD;
  const k = arc / strokeCurve(pts).arc;
  return pts.map(([t, w]) => [Math.round(t), Math.round(w * k)]);
}

// `cast` ({ at, end, stops: { fwdStart, fwd } }, as standardCast returns) with
// its forward stroke replaced by the curve through `pts`.
export function designedCast(cast, pts) {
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
