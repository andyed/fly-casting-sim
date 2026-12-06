// The film strip: one small picture per key moment of the cast in progress
// (src/moments.js finds them), and the held moment drawn over the scene.
//
// Each picture is the rod and line at that instant, drawn by scene.js's
// drawScene from a stored copy of the state. Every sim step's state goes into
// a short ring of copies, because several moments are only known a little
// after they happen (a peak is a peak once the rate has fallen): the picture
// is the state at the moment, not at the step that confirmed it. A moment
// older than the ring is dropped rather than drawn from a later state.
//
// Framing is per picture, of two kinds. Rod moments (the stops, peak
// rotation, deepest bend, rod straight, counterflex) all use one window
// around the grip at one scale, so the rod's angle and bend compare from
// picture to picture. Line moments (straight behind, the loop, turnover,
// touchdown) fit the whole rod and line, because where the line is differs
// by 25 m between them and one shared window would shrink the rod to a tick.
//
// A new cast (a new back stroke) replaces the strip; false casting therefore
// shows the latest back cast and forward cast, not a growing stack. Reset and
// Demo clear it.
//
// Selecting a picture holds that moment: it is drawn full size over the live
// scene, which keeps running underneath. Selecting it again, Escape, the
// "Back to live" button or a new cast lets go.
//
// The rod tip's path through the cast is kept here too, from the start of the
// cast's back stroke, because it belongs to the same cast as the pictures: the
// live scene draws it, a held moment draws it marked at its instant, and each
// rod picture draws it up to its own instant. Its shape is the instructor's
// diagnostic (a straight path, a tight loop; a dome, a wide one; a dip, a tail).
// The back stroke is dashed and the forward stroke solid, split where the
// detector finds the forward stroke's start, with arrowheads at the back stop
// and at rod-straight: the two strokes run close together and must not be
// confused.
//
// Nothing here writes to the rig.
import { drawScene, lineColor } from './scene.js?v=afd0df5e1e';
import { makeMoments, MOMENTS } from './moments.js?v=d9cc7bc0cf';
import { findLoop } from './rodline.js?v=81abe73c75';

const RING = 180; // sim steps of history: 3 s
const STEP = 1 / 60;
const WEIGHT = 1.5; // drawScene's strokes, thickened to read at thumbnail size
const ROD_SPAN = 4.9; // m of height in a rod picture: water to above a vertical rod's tip
const ROD_W = 108; // px, also the widest label
const TEXT = 54; // px of the strip's height that is not picture: padding, label, time, scrollbar
const MINUS = '−';
const PATH_MAX = 900; // tip points kept for one cast: 15 s, past any cast's length
const PATH_GREY = '#a9b0b6'; // the tip path: 9:1 on --bg
const PATH_DIM = '#5d6267'; // the path after a held instant: still there, plainly not yet
const DASH = [7, 5]; // back stroke, in px at full size

const fmt = (dt, plus) => `${plus || dt > 0.004 ? '+' : dt < -0.004 ? MINUS : ''}${Math.abs(dt).toFixed(2)} s`;

export function makeFilmstrip({ host, liveBtn, onHold = () => {} }) {
  const det = makeMoments();
  let enabled = true; // off only for the determinism check (probe)
  let cap = 0;
  let ring = null; // { x, y, tension, segDia: Float64Array(RING * cap), meta: [] }
  let head = 0; // next slot
  let count = 0;
  let frames = []; // { id, t, value, snap, el, canvas, fl, ft }
  let held = null;
  let thumbH = 0;
  let path = []; // the current cast's rod-tip path: { t, x, y }, oldest first
  let fwdT = Infinity; // when this cast's forward stroke starts, once the detector knows
  let stopT = Infinity; // when its back stop is, likewise
  let rspT = Infinity; // and its forward stroke's rod-straight moment
  const cost = { on: false, ms: 0, steps: 0, overlayMs: 0, draws: 0 };

  const none = document.createElement('span');
  none.className = 'none';
  none.textContent = 'No cast yet';
  host.append(none);

  // ---- the ring of recent states -------------------------------------------
  function keep(rig) {
    if (cap !== rig.cap) {
      cap = rig.cap;
      const F = () => new Float64Array(RING * cap);
      ring = { x: F(), y: F(), tension: F(), segDia: F(), meta: new Array(RING).fill(null) };
      head = 0;
      count = 0;
    }
    const o = head * cap;
    const n = rig.n;
    ring.x.set(rig.x.subarray(0, n), o);
    ring.y.set(rig.y.subarray(0, n), o);
    ring.tension.set(rig.tension.subarray(0, n), o);
    ring.segDia.set(rig.segDia.subarray(0, n), o);
    ring.meta[head] = { t: rig.time, n, tip: rig.tip, hx: rig.hand.x, hy: rig.hand.y, ha: rig.hand.a,
      tx: rig.x[rig.tip], ty: rig.y[rig.tip] };
    head = (head + 1) % RING;
    if (count < RING) count++;
  }

  // The stored state nearest sim time t, as a rig-shaped copy drawScene can
  // draw; null when it has left the ring.
  function stateAt(t) {
    let best = -1;
    let d = Infinity;
    for (let k = 0; k < count; k++) {
      const i = (head - 1 - k + RING) % RING;
      const e = Math.abs(ring.meta[i].t - t);
      if (e < d) { d = e; best = i; }
      else if (ring.meta[i].t < t) break; // older still: only farther away
    }
    if (best < 0 || d > STEP) return null;
    const m = ring.meta[best];
    const o = best * cap;
    const snap = {
      time: m.t, n: m.n, tip: m.tip, hand: { x: m.hx, y: m.hy, a: m.ha },
      x: ring.x.slice(o, o + m.n), y: ring.y.slice(o, o + m.n),
      tension: ring.tension.slice(o, o + m.n), segDia: ring.segDia.slice(o, o + m.n),
    };
    snap.loopNode = findLoop(snap, m.ha > Math.PI / 2 ? -1 : 1);
    return snap;
  }

  // ---- taps on the sim loop --------------------------------------------------
  let inner = null;
  let innerRig = null;
  const tapped = (t) => {
    const hp = inner(t); // the one call the solver would have made
    det.sample(t, hp, innerRig);
    return hp;
  };
  // Wrap the hand callback for one sim step so the detector can read the rod
  // between the solver's inner steps.
  function tap(at, rig) {
    if (!enabled) return at;
    inner = at;
    innerRig = rig;
    return tapped;
  }

  function step(rig) {
    if (!enabled) return;
    const t0 = cost.on ? performance.now() : 0;
    keep(rig);
    const events = det.step(rig);
    let fresh = false;
    for (const e of events) {
      if (e.id === 'cast') { clear(); startPath(e.t); fresh = true; }
      else {
        if (e.id === 'fwdStart') fwdT = e.t;
        if (e.id === 'backStop') stopT = e.t;
        if (e.id === 'rsp') rspT = e.t;
        add(e);
      }
    }
    // A new cast's path was rebuilt from the ring, this step included.
    if (!fresh && path.length) {
      path.push({ t: rig.time, x: rig.x[rig.tip], y: rig.y[rig.tip] });
      if (path.length > PATH_MAX) path.shift();
    }
    if (cost.on) { cost.ms += performance.now() - t0; cost.steps++; }
  }

  // A new rig (Reset, or Demo laying the line out again): the detector and the
  // ring start over, and the strip is cleared with any held moment, because its
  // pictures are of a line that is no longer there.
  function reset() {
    clear();
    path = [];
    fwdT = Infinity;
    stopT = Infinity;
    rspT = Infinity;
    det.reset();
    count = 0;
    head = 0;
  }

  // The cast is known a little after its back stroke starts (the start is found
  // looking back), so its path begins from the ring's copies since then.
  function startPath(t0) {
    path = [];
    fwdT = Infinity;
    stopT = Infinity;
    rspT = Infinity;
    for (let k = count - 1; k >= 0; k--) {
      const m = ring.meta[(head - 1 - k + RING) % RING];
      if (m.t >= t0 - 1e-9) path.push({ t: m.t, x: m.tx, y: m.ty });
    }
  }

  // Draw the path, points before time `until` (and `end`, a point to finish
  // on, such as the drawn tip), the back stroke dashed and the forward solid.
  // `k` scales the dash and arrowhead for small pictures.
  function drawPath(ctx, sx, sy, { until = Infinity, end = null, color = PATH_GREY, width = 2, k = 1, arrow = true } = {}) {
    let n = 0;
    while (n < path.length && path[n].t < until) n++;
    const pts = path.slice(0, n);
    if (end) pts.push(end);
    if (pts.length < 2) return;
    let split = 0;
    while (split < pts.length && pts[split].t < fwdT) split++;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const run = (i0, i1, dash) => {
      if (i1 - i0 < 2) return;
      ctx.setLineDash(dash ? DASH.map((d) => d * k) : []);
      ctx.beginPath();
      ctx.moveTo(sx(pts[i0].x), sy(pts[i0].y));
      for (let i = i0 + 1; i < i1; i++) ctx.lineTo(sx(pts[i].x), sy(pts[i].y));
      ctx.stroke();
    };
    run(0, split, true);
    run(Math.max(0, split - 1), pts.length, false);
    ctx.setLineDash([]);
    // Arrowheads at the back stop and at the forward stroke's rod-straight,
    // pointing along the tip's travel over the 0.12 s before each: which way
    // each stroke went. (The tip drifts a little after the back stop before
    // the forward stroke, so the end of the dashed run is not the place.)
    if (arrow) for (const at of [stopT, rspT]) {
      let i = 0;
      while (i < pts.length && pts[i].t < at) i++;
      if (i === 0 || i >= pts.length) continue;
      const a = pts[i];
      let j = i;
      while (j > 0 && a.t - pts[j].t < 0.12) j--;
      const ax = sx(a.x), ay = sy(a.y);
      const dx = ax - sx(pts[j].x), dy = ay - sy(pts[j].y);
      if (Math.hypot(dx, dy) < 2) continue;
      const ang = Math.atan2(dy, dx);
      const L = 12 * k, W = 0.45;
      ctx.beginPath();
      ctx.moveTo(ax + 3 * k * Math.cos(ang), ay + 3 * k * Math.sin(ang));
      ctx.lineTo(ax - L * Math.cos(ang - W), ay - L * Math.sin(ang - W));
      ctx.lineTo(ax - L * Math.cos(ang + W), ay - L * Math.sin(ang + W));
      ctx.closePath();
      ctx.fill();
    }
  }

  // ---- the strip ---------------------------------------------------------------
  function clear() {
    release();
    for (const f of frames) f.el.remove();
    frames = [];
    none.hidden = false;
  }

  function add(e) {
    const snap = stateAt(e.t);
    if (!snap) return; // too old to draw truthfully
    const info = MOMENTS[e.id];
    const closest = e.id === 'straight' && e.value !== undefined;
    const f = { id: e.id, t: e.t, value: e.value, kind: info.frame, snap,
      label: closest ? `${Math.round(e.value * 100)}% unrolled` : info.label };
    f.el = document.createElement('button');
    f.el.type = 'button';
    f.el.className = `fr ${f.kind}`;
    f.el.setAttribute('aria-pressed', 'false');
    f.canvas = document.createElement('canvas');
    f.fl = document.createElement('span');
    f.fl.className = 'fl';
    f.fl.textContent = f.label;
    f.ft = document.createElement('span');
    f.ft.className = 'ft';
    f.el.append(f.canvas, f.fl, f.ft);
    f.el.addEventListener('click', () => (held === f ? release() : hold(f)));
    // Enter selects, as on any button; the page's Space is the line hand.
    none.hidden = true;
    let i = frames.length;
    while (i > 0 && frames[i - 1].t > f.t) i--;
    frames.splice(i, 0, f);
    host.insertBefore(f.el, i + 1 < frames.length ? frames[i + 1].el : null);
    paint(f);
    times();
    // Keep the newest picture in view.
    const right = f.el.offsetLeft + f.el.offsetWidth + 4;
    if (right > host.scrollLeft + host.clientWidth) host.scrollLeft = right - host.clientWidth;
    else if (f.el.offsetLeft < host.scrollLeft) host.scrollLeft = f.el.offsetLeft - 4;
  }

  // Times are from rod-straight once the cast has one (that picture reads
  // 0.00 s, highlighted). Until then, and for a cast that never loads the rod,
  // they are time elapsed since the cast's first moment, every one with a plus
  // sign and none highlighted, so they cannot be read as times from rod-straight.
  function times() {
    const rsp = frames.find((f) => f.id === 'rsp');
    const base = rsp ? rsp.t : frames[0].t;
    const from = rsp ? 'from rod straight' : 'from the start of the cast';
    for (const f of frames) {
      const txt = fmt(f.t - base, !rsp);
      f.rel = f.t - base;
      if (f.ft.textContent !== txt) f.ft.textContent = txt;
      f.el.classList.toggle('zero', !!rsp && Math.abs(f.rel) < 0.005);
      f.el.setAttribute('aria-label', `${f.label}, ${txt.replace(' s', ' seconds')} ${from}`);
    }
  }

  function paint(f) {
    if (thumbH < 8) return;
    const h = thumbH;
    const w = f.kind === 'rod' ? ROD_W : Math.max(ROD_W, Math.round(h * 2.1));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const c = f.canvas;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    c.style.width = `${w}px`;
    c.style.height = `${h}px`;
    const ctx = c.getContext('2d');
    // drawScene works in CSS px with its own stroke floors; drawing it into a
    // space WEIGHT times smaller and scaling up thickens every stroke alike.
    const k = dpr * WEIGHT;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const vw = w / WEIGHT;
    const vh = h / WEIGHT;
    const s0 = f.snap;
    const water = Math.max(3, vh * 0.07); // px of water under the surface
    let s, cx;
    if (f.kind === 'rod') {
      s = (vh - water) / ROD_SPAN;
      cx = s0.hand.x;
    } else {
      let lo = -0.35, hi = -0.35, top = 3;
      for (let i = 0; i < s0.n; i++) {
        if (s0.x[i] < lo) lo = s0.x[i];
        if (s0.x[i] > hi) hi = s0.x[i];
        if (s0.y[i] > top) top = s0.y[i];
      }
      s = Math.min(vw / (hi - lo + 1.2), (vh - water) / (top + 0.4));
      cx = (lo + hi) / 2;
    }
    const ox = vw / 2 - s * cx;
    const oy = vh - water;
    drawScene(ctx, s0, { s, ox, oy, w: vw, h: vh }, { bg: '#0e1218' });
    if (f.kind === 'rod') {
      // The tip's path up to this instant; grey, as in the scene, so it is not
      // read as line (high-tension line is cream). It ends at the drawn tip.
      drawPath(ctx, (v) => ox + v * s, (v) => oy - v * s, { until: s0.time + 1e-9, width: 0.9, k: 0.45 });
    }
  }

  function resize() {
    const h = Math.max(0, host.clientHeight - TEXT);
    if (h === thumbH) return;
    thumbH = h;
    for (const f of frames) paint(f);
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(host);
  addEventListener('resize', resize);

  // ---- holding a moment ----------------------------------------------------------
  function hold(f) {
    if (held) held.el.setAttribute('aria-pressed', 'false');
    held = f;
    f.el.setAttribute('aria-pressed', 'true');
    liveBtn.classList.add('on');
    liveBtn.disabled = false;
    liveBtn.removeAttribute('aria-hidden');
    liveBtn.removeAttribute('tabindex');
    if (f.el.offsetLeft < host.scrollLeft) host.scrollLeft = f.el.offsetLeft - 4;
    else if (f.el.offsetLeft + f.el.offsetWidth > host.scrollLeft + host.clientWidth) host.scrollLeft = f.el.offsetLeft + f.el.offsetWidth + 4 - host.clientWidth;
    onHold(f);
  }
  function release() {
    if (!held) return;
    const was = held;
    held.el.setAttribute('aria-pressed', 'false');
    held = null;
    // Focus must not stay on a button that is about to become invisible.
    if (liveBtn.ownerDocument.activeElement === liveBtn) was.el.focus();
    idle();
    onHold(null);
  }
  function nudge(d) {
    if (!frames.length) return;
    const i = held ? frames.indexOf(held) + d : d > 0 ? 0 : frames.length - 1;
    if (i >= 0 && i < frames.length) hold(frames[i]);
  }
  // Nothing held: the button keeps its box (so nothing in the bar moves when it
  // appears) but is not painted, focusable or announced.
  function idle() {
    liveBtn.classList.remove('on');
    liveBtn.disabled = true;
    liveBtn.setAttribute('aria-hidden', 'true');
    liveBtn.setAttribute('tabindex', '-1');
  }
  idle();
  liveBtn.addEventListener('click', release);
  addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'Escape') release();
    else if (e.code === 'Period') nudge(1);
    else if (e.code === 'Comma') nudge(-1);
  });

  // The held moment over the live scene: the live picture is dimmed a little
  // (a quarter, which keeps its landing label at 8.7:1), and the moment is
  // drawn at full strength and heavier, named on a plate.
  function overlay(ctx, view) {
    if (!held) return;
    const t0 = cost.on ? performance.now() : 0;
    const { x, y, n, tip, segDia, tension, loopNode } = held.snap;
    const sx = (v) => view.ox + v * view.s;
    const sy = (v) => view.oy - v * view.s;
    ctx.fillStyle = 'rgba(10,10,15,0.25)';
    ctx.fillRect(0, 0, view.w, view.sideBottom);
    ctx.lineCap = 'round';
    const seg = (k) => {
      ctx.beginPath();
      ctx.moveTo(sx(x[k]), sy(y[k]));
      ctx.lineTo(sx(x[k + 1]), sy(y[k + 1]));
      ctx.stroke();
    };
    // Line: a dark halo, then the tension colours, 3 px or more.
    ctx.strokeStyle = '#0a0a0f';
    for (let k = tip; k < n - 1; k++) { ctx.lineWidth = Math.max(3, segDia[k] * 2600) + 3; seg(k); }
    for (let k = tip; k < n - 1; k++) {
      const [r, g, b] = lineColor(tension[k]);
      ctx.strokeStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
      ctx.lineWidth = Math.max(3, segDia[k] * 2600);
      seg(k);
    }
    ctx.fillStyle = '#f0e2a0';
    ctx.beginPath();
    ctx.arc(sx(x[n - 1]), sy(y[n - 1]), 4.5, 0, Math.PI * 2);
    ctx.fill();
    if (loopNode > 0) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx(x[loopNode]), sy(y[loopNode]), 10, 0, Math.PI * 2);
      ctx.stroke();
    }
    // The tip's path through the whole cast: solid up to this instant, dim after
    // it, so the held rod sits at the point where the two meet.
    const until = held.snap.time + 1e-9;
    drawPath(ctx, sx, sy, { color: PATH_DIM, width: 2, arrow: false });
    drawPath(ctx, sx, sy, { until, color: '#0a0a0f', width: 6, arrow: false });
    drawPath(ctx, sx, sy, { until, color: '#e6e4d2', width: 2.5 });
    // Rod: the accent underneath marks it as the held one, not the live rod.
    for (const [col, extra] of [['#7fd3e3', 4], ['#e6e4d2', 0]]) {
      ctx.strokeStyle = col;
      for (let k = 0; k < tip; k++) { ctx.lineWidth = Math.max(2.2, segDia[k] * 640) + extra; seg(k); }
    }
    // Plate: cream on --raised is 13.5:1.
    const text = `${held.label}  ${held.ft.textContent}`;
    ctx.font = '700 15px system-ui, sans-serif';
    const tw = ctx.measureText(text).width;
    const pw = tw + 20;
    const px = Math.round((view.w - pw) / 2);
    const py = Math.round((view.sideTop || 0) + 10);
    ctx.fillStyle = '#171b22';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(px, py, pw, 28, 6);
    else ctx.rect(px, py, pw, 28);
    ctx.fill();
    ctx.fillStyle = '#e6e4d2';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, px + 10, py + 14.5);
    ctx.textBaseline = 'alphabetic';
    if (cost.on) { cost.overlayMs += performance.now() - t0; cost.draws++; }
  }

  return {
    tap, step, reset, overlay, hold, release, nudge, cost,
    get held() { return held ? held.snap : null; },
    get path() { return path; },
    drawPath,
    get heldFrame() { return held; },
    get frames() { return frames.map((f) => ({ id: f.id, label: f.label, t: f.t, rel: f.rel, time: f.ft.textContent, value: f.value })); },
    get phase() { return det.phase; },
    get enabled() { return enabled; },
    set enabled(v) { enabled = !!v; },
  };
}
