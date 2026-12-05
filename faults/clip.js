// Comparison clips of casting faults: the standard cast (or the fault's own
// well-timed reference) above, the fault below, same rig, same settle, same
// camera, aligned at the forward stop, drawn frame by frame.
//
// Nothing here reads a clock. Both casts are simulated up front at the sim's
// fixed 1/60 s step and every step is kept; frame i of the clip is then a pure
// function of i (renderFrame), so frames can be drawn in any order and a
// second run gives the same pixels; the camera's path is worked out up front
// from the same stored states. Slow motion is made by drawing between
// steps: node positions are interpolated linearly between two neighbouring
// 1/60 s states. The solver is never stepped finer than the sim page steps it.
//
// Used by clip.html (the renderer page, driven by scripts/render-clips.mjs)
// and by videos.html (which only needs the fault list).
import { makeRig, step, findLoop } from '../src/rodline.js';
import * as SOURCE from '../src/faults.js';
import { drawScene, rampColor } from '../src/scene.js';

// ---- the fault list -----------------------------------------------------------
// src/faults.js exports CLEAN and FAULTS, each entry
//   { id, title, motion, pattern, verdict, confidence, key, rigOptions, build(rig) }
// with build(rig) -> { at(t), lineHandAt(t) | null, stop, end, marks } for a
// rig made with rigOptions and settled SETTLE_FRAMES frames.
const usable = (f) => f && typeof f.id === 'string' && typeof f.build === 'function';
const CLEAN = SOURCE.CLEAN;
const FAULTS = (SOURCE.FAULTS ?? []).filter(usable);

// What a fault is shown against: the sim's standard cast, or for a line-hand
// fault (a mistimed haul or release) the standard cast with the line hand well
// timed, from the entry's `refLineHand` windows (seconds from the forward
// stop, read with the fault module's lineHandFrom). An entry may also carry
// its own `reference` ({ title, build(rig) }).
function referenceFor(fault) {
  const ref = fault.reference;
  if (ref && typeof ref.build === 'function') return { label: ref.title ?? 'Reference', def: ref };
  const windows = fault.refLineHand;
  if (Array.isArray(windows) && windows.length && typeof SOURCE.lineHandFrom === 'function') {
    return {
      label: windows[0].mode === 'shoot' ? 'Well-timed release' : 'Well-timed haul',
      def: {
        rigOptions: CLEAN.rigOptions,
        prepare: CLEAN.prepare,
        build: (rig) => {
          const script = CLEAN.build(rig);
          // A haul's speed is how hard the line hand pulls (as the fault module sets it).
          for (const w of windows) if (w.speed) rig.o.stripSpeed = w.speed;
          return { ...script, lineHandAt: SOURCE.lineHandFrom(windows, script.stop) };
        },
      },
    };
  }
  return { label: 'Standard cast', def: CLEAN };
}

// What the page of videos shows for each fault (no functions).
export function faultList() {
  return FAULTS.map((f) => ({
    id: f.id, title: f.title, motion: f.motion ?? '', pattern: f.pattern ?? '', verdict: f.verdict ?? null,
    confidence: typeof f.confidence === 'string' ? f.confidence : null, key: f.key ?? null,
    reference: referenceFor(f).label, castVersion: typeof f.castVersion === 'string' ? f.castVersion : null,
  }));
}

// ---- clip constants -----------------------------------------------------------
export const W = 960; // square: two panels stacked, each tall enough to zoom in on the loop
export const H = 960;
export const FPS = 30;
const DT = 1 / 60; // the sim's step
const SETTLE_FRAMES = SOURCE.SETTLE_FRAMES ?? 90;
const ROLLOUT_S = 1.5; // after the hand stops, while the line lays out
const MOTION_S = 10; // clip seconds given to the cast
const HOLD_S = 1; // clip seconds held on the final layout
const MIN_SPEED = 0.25; // never slower than the sim page's slow motion
const BIN = 0.15; // m of line per tension-strip column, as the sim page
const PATH_HZ = 480; // rod-tip and hand path sampling

const BG = '#0B0B0E';
const BG_RGB = [11, 11, 14];
const RAISE = '#121216';
const RULE = '#2C2C35';
const INK = '#EDEDF2'; // 16.8:1 on BG
const INK2 = '#B9BCC8';
const HAND = '#e8ae62'; // the hand's path
const FLY = [240, 226, 160];
const LABEL_FONT = '700 34px -apple-system, "SF Pro Display", system-ui, "Segoe UI", sans-serif';

// Panel geometry (px). Each panel: side view, then a band holding the hand
// inset and the tension strip.
const PANEL_H = H / 2;
const SCENE_H = PANEL_H - 110;
const WATER_PAD = 16; // px of water under the water line, always in view
const BAND_PAD = 8;
const INSET = { x: 12, w: 148 };
const STRIP_X = INSET.x + INSET.w + 12;

// ---- simulation ---------------------------------------------------------------
function snapshot(rig, loop) {
  const { n } = rig;
  return {
    t: rig.time, n, tip: rig.tip, loop,
    x: rig.x.slice(0, n), y: rig.y.slice(0, n),
    tension: rig.tension.slice(0, n), segDia: rig.segDia.slice(0, n), segLen: rig.segLen.slice(0, n),
    hand: { x: rig.hand.x, y: rig.hand.y, a: rig.hand.a },
  };
}

// A fresh rig, settled; the cast's script is built from it but not yet run.
function prepare(def) {
  const rig = makeRig({ lineOut: 9, ...(def.rigOptions ?? {}) });
  // The standard cast picks up with the tip at the water: lay the line out
  // from the script's own start pose before settling, so build() takes the
  // rig as it is and the clip opens on that pose.
  if (typeof def.prepare === 'function') def.prepare(rig);
  const h0 = { ...rig.hand };
  const still = () => h0;
  for (let f = 0; f < SETTLE_FRAMES; f++) step(rig, DT, still);
  const script = def.build(rig);
  return { rig, script, t0: rig.time };
}

function run({ rig, script, t0 }, steps) {
  const snaps = [snapshot(rig, -1)];
  const tipPath = [];
  const handPath = [];
  // The solver asks for the hand many times a step; reading the rig there
  // gives the tip's path between steps without changing the run.
  let nextS = t0;
  let seenLoop = false;
  let missing = 0;
  let unrolled = false;
  const at = (t) => {
    const h = script.at(t);
    if (t >= nextS) {
      nextS += 1 / PATH_HZ;
      tipPath.push({ t, x: rig.x[rig.tip], y: rig.y[rig.tip] });
      handPath.push({ t, x: h.x, y: h.y });
    }
    return h;
  };
  for (let k = 0; k < steps; k++) {
    const mode = script.lineHandAt ? script.lineHandAt(rig.time) : 'hold';
    rig.lineHand = typeof mode === 'string' ? mode : 'hold';
    step(rig, DT, at);
    const dir = rig.hand.a > Math.PI / 2 ? -1 : 1;
    let loop = findLoop(rig, dir);
    // The forward loop is over once the fly is down in front, or once no loop
    // has been found for a tenth of a second after one was: from then on the
    // line hanging from the tip to the water is not marked as a loop.
    if (rig.time > script.stop) {
      const fly = rig.n - 1;
      if (loop > 0) {
        seenLoop = true;
        missing = 0;
      } else if (seenLoop && ++missing >= 6) unrolled = true;
      if (rig.time > script.stop + 0.2 && rig.y[fly] < 0.03 && rig.x[fly] > rig.x[rig.tip]) unrolled = true;
      if (unrolled) loop = -1;
    }
    snaps.push(snapshot(rig, loop));
  }
  return { snaps, tipPath, handPath, t0, stop: script.stop, end: script.end, fwdStart: script.marks?.fwdStart ?? script.stop - 0.45 };
}

// One strip row per step: tension by distance out along the line from the tip
// in BIN-metre columns, the fly's column cream, the loop white (as main.js).
function kymoRows(snaps, cols) {
  const rows = new Uint8ClampedArray(snaps.length * cols * 4);
  snaps.forEach((s, r) => {
    const o = r * cols * 4;
    let k = s.tip;
    let s0 = 0;
    let loopCol = -1;
    let flyMarked = false;
    for (let c = 0; c < cols; c++) {
      const mid = (c + 0.5) * BIN;
      while (k < s.n - 1 && s0 + s.segLen[k] < mid) {
        s0 += s.segLen[k];
        k++;
        if (k === s.loop) loopCol = c;
      }
      const past = k >= s.n - 1;
      let rgb = past ? BG_RGB : rampColor(s.tension[k]);
      if (past && !flyMarked) {
        rgb = FLY;
        flyMarked = true;
      }
      rows[o + c * 4] = rgb[0];
      rows[o + c * 4 + 1] = rgb[1];
      rows[o + c * 4 + 2] = rgb[2];
      rows[o + c * 4 + 3] = 255;
    }
    if (loopCol >= 0) rows.set([255, 255, 255], o + loopCol * 4);
  });
  return rows;
}

// ---- the clip -----------------------------------------------------------------
// Builds everything a clip needs; returns { meta, renderFrame(ctx, i) }.
export function makeClip(id, { speed: speedOpt = null } = {}) {
  const fault = FAULTS.find((f) => f.id === id);
  if (!fault) throw new Error(`no fault "${id}" (have: ${FAULTS.map((f) => f.id).join(', ')})`);
  const reference = referenceFor(fault);
  const prepared = [prepare(reference.def), prepare(fault)];
  // The panels are aligned at the forward stop: the cast that reaches its stop
  // sooner holds its first frame until the other has caught up.
  const stopLatest = Math.max(...prepared.map((p) => p.script.stop - p.t0));
  for (const p of prepared) p.delay = stopLatest - (p.script.stop - p.t0);
  const simS = Math.max(...prepared.map((p) => p.delay + p.script.end - p.t0)) + ROLLOUT_S;
  const steps = Math.ceil(simS / DT);
  const runs = prepared.map((p) => ({ ...run(p, steps), delay: p.delay }));
  const labels = [reference.label, fault.title];

  let outMax = 0;
  for (const r of runs) {
    for (const s of r.snaps) {
      let len = 0;
      for (let i = s.tip; i < s.n - 1; i++) len += s.segLen[i];
      if (len > outMax) outMax = len;
    }
  }
  const measure = new OffscreenCanvas(8, 8).getContext('2d');
  measure.font = LABEL_FONT;
  const plateW = labels.map((l) => Math.ceil(measure.measureText(l).width) + 20);
  const PLATE = { m: 8, h: 46 };
  const cols = Math.ceil((outMax + 0.6) / BIN);
  const rows = runs.map((r) => kymoRows(r.snaps, cols));
  // The strip's history is the clip's own length, so it has just filled when
  // the clip ends (the sim page keeps a rolling 6 s).
  const KYMO_ROWS = steps + 1;
  const kymoCanvas = new OffscreenCanvas(cols, KYMO_ROWS);
  const kymoCtx = kymoCanvas.getContext('2d');
  const kymoImg = kymoCtx.createImageData(cols, KYMO_ROWS);

  // The hand inset: one mapping for both panels, fitted to both hand paths.
  let hx0 = Infinity, hx1 = -Infinity, hy0 = Infinity, hy1 = -Infinity;
  for (const r of runs) {
    for (const p of r.handPath) {
      hx0 = Math.min(hx0, p.x); hx1 = Math.max(hx1, p.x);
      hy0 = Math.min(hy0, p.y); hy1 = Math.max(hy1, p.y);
    }
  }
  const bandH = PANEL_H - SCENE_H - BAND_PAD * 2;
  const stub = 30; // px of rod drawn from the hand
  const insetS = Math.min(700, (INSET.w - 2 * stub - 8) / Math.max(0.05, hx1 - hx0), (bandH - stub - 30) / Math.max(0.05, hy1 - hy0));
  const hcx = (hx0 + hx1) / 2;
  const hcy = (hy0 + hy1) / 2;

  const speed = Math.max(MIN_SPEED, speedOpt ?? (steps * DT) / MOTION_S);
  const motionFrames = Math.ceil((steps * DT) / speed * FPS) + 1;
  const holdFrames = Math.round(HOLD_S * FPS);
  const stopS = stopLatest;
  const meta = {
    id, title: fault.title, reference: reference.label, width: W, height: H, fps: FPS,
    frames: motionFrames + holdFrames, motionFrames, holdFrames,
    speed, simSeconds: steps * DT, simStep: DT,
    // Poster: the loops in the air, 0.25 s after the forward stop.
    posterFrame: Math.min(motionFrames - 1, Math.round(((stopS + 0.25) / speed) * FPS)),
    stopFrame: Math.round((stopS / speed) * FPS),
  };
  // A run's own time (seconds from its settle) at clip time ts.
  const local =(r, ts) => Math.min(steps * DT, Math.max(0, ts - r.delay));
  const clipTime = (frame) => Math.min(steps * DT, (Math.min(frame, motionFrames - 1) * speed) / FPS);

  // ---- the camera ----
  // One moving camera for both panels, worked out here for every frame so a
  // frame is still a pure function of its number. At each frame the target is
  // the box around what both casts are drawing then (rod, line, fly, caster).
  // The box is first widened to cover the next and last CAM_WIN frames, then
  // averaged twice over CAM_WIN / 2 frames each way: the average of boxes
  // that each contain this frame's box contains it too, so the camera glides
  // and still never crops. The water line stays at the foot of the panel, and
  // the top FIT_TOP px are kept clear for the panel's name.
  const CAM_WIN = Math.round(0.6 * FPS);
  const MX = 0.7; // m of margin at each side
  const MY = 0.15; // and above
  const FIT_TOP = PLATE.m + PLATE.h + 6;
  const FIT_H = SCENE_H - WATER_PAD - FIT_TOP;
  const S_MAX = (0.5 * SCENE_H) / 2.74; // the rod never taller than half the side view
  const raw = { lo: new Float64Array(motionFrames), hi: new Float64Array(motionFrames), top: new Float64Array(motionFrames) };
  for (let f = 0; f < motionFrames; f++) {
    let lo = -0.35; // the caster
    let hi = 0.2;
    let top = 1.85;
    for (const r of runs) {
      const st = stateAt(r, local(r, clipTime(f)));
      for (let i = 0; i < st.n; i++) {
        if (st.x[i] < lo) lo = st.x[i];
        if (st.x[i] > hi) hi = st.x[i];
        if (st.y[i] > top) top = st.y[i];
      }
    }
    // From the forward stroke on, the tip's path through that stroke stays in
    // frame: its shape (straight, domed or dipped) is what a fault changes.
    for (const r of runs) {
      const now = r.t0 + local(r, clipTime(f));
      if (now < r.fwdStart) continue;
      for (let i = upTo(r.tipPath, r.fwdStart); i < r.tipPath.length && r.tipPath[i].t <= Math.min(now, r.stop + 0.1); i++) {
        const q = r.tipPath[i];
        if (q.x < lo) lo = q.x;
        if (q.x > hi) hi = q.x;
        if (q.y > top) top = q.y;
      }
    }
    raw.lo[f] = lo - MX;
    raw.hi[f] = hi + MX;
    raw.top[f] = top + MY;
  }
  const windowed = (a, half, pick) => a.map((_, f) => {
    let v = a[f];
    for (let g = Math.max(0, f - half); g <= Math.min(a.length - 1, f + half); g++) v = pick(v, a[g]);
    return v;
  });
  const boxed = (a, half) => a.map((_, f) => {
    let sum = 0;
    for (let g = f - half; g <= f + half; g++) sum += a[Math.min(a.length - 1, Math.max(0, g))];
    return sum / (2 * half + 1);
  });
  const half = Math.floor(CAM_WIN / 2);
  const glide = (a, pick) => boxed(boxed(windowed(a, CAM_WIN, pick), half), half);
  const camLo = glide(raw.lo, Math.min);
  const camHi = glide(raw.hi, Math.max);
  const camTop = glide(raw.top, Math.max);
  const cams = [];
  for (let f = 0; f < motionFrames; f++) {
    const s = Math.min(S_MAX, W / (camHi[f] - camLo[f]), FIT_H / camTop[f]);
    cams.push({ s, ox: W / 2 - ((camLo[f] + camHi[f]) / 2) * s, oy: SCENE_H - WATER_PAD, w: W, h: SCENE_H });
  }
  // Checks the capture script reads: how close anything drawn comes to the
  // panel's edge (px; negative would be a crop), and the camera's largest
  // move between two frames.
  let flyMargin = Infinity;
  let lineMargin = Infinity;
  let tipPathMargin = Infinity;
  let maxPan = 0;
  let maxZoom = 0;
  for (let f = 0; f < motionFrames; f++) {
    const c = cams[f];
    for (const r of runs) {
      const st = stateAt(r, local(r, clipTime(f)));
      for (let i = 0; i < st.n; i++) {
        const px = c.ox + st.x[i] * c.s;
        const py = c.oy - st.y[i] * c.s;
        const m = Math.min(px, W - px, py, SCENE_H - py);
        if (m < lineMargin) lineMargin = m;
        if (i === st.n - 1 && m < flyMargin) flyMargin = m;
      }
    }
    for (const r of runs) {
      const now = r.t0 + local(r, clipTime(f));
      for (let i = upTo(r.tipPath, r.fwdStart); i < r.tipPath.length && r.tipPath[i].t <= Math.min(now, r.stop + 0.1); i++) {
        const px = c.ox + r.tipPath[i].x * c.s;
        const py = c.oy - r.tipPath[i].y * c.s;
        tipPathMargin = Math.min(tipPathMargin, px, W - px, py, SCENE_H - py);
      }
    }
    if (f > 0) {
      const b = cams[f - 1];
      // How far a point at the panel's centre and one at its edge shift.
      const mid = (W / 2 - b.ox) / b.s;
      maxPan = Math.max(maxPan, Math.abs(c.ox + mid * c.s - W / 2));
      maxZoom = Math.max(maxZoom, Math.abs(Math.log(c.s / b.s)));
    }
  }
  meta.camera = {
    flyMarginPx: Number(flyMargin.toFixed(2)), drawnMarginPx: Number(lineMargin.toFixed(2)), strokeTipPathMarginPx: Number(tipPathMargin.toFixed(2)),
    maxPanPxPerFrame: Number(maxPan.toFixed(3)), maxZoomPctPerFrame: Number((100 * (Math.exp(maxZoom) - 1)).toFixed(3)),
    scaleMin: Number(Math.min(...cams.map((c) => c.s)).toFixed(1)), scaleMax: Number(Math.max(...cams.map((c) => c.s)).toFixed(1)),
  };

  // The rig's state at its own time ts.
  function stateAt(r, ts) {
    const t0 = r.t0;
    const f = Math.min(steps, Math.max(0, ts / DT));
    const k = Math.min(steps - 1, Math.floor(f));
    const u = f - k;
    const a = r.snaps[k];
    const b = r.snaps[k + 1];
    const near = u < 0.5 ? a : b;
    // A strip or a shoot adds or removes a node at the tip; across that, show
    // the nearer step rather than blend unlike chains.
    if (a.n !== b.n || a.tip !== b.tip || u === 0) return { ...(u === 0 ? a : near), time: t0 + ts, step: k + (u >= 0.5 ? 1 : 0) };
    const mix = (p, q) => {
      const out = new Float64Array(p.length);
      for (let i = 0; i < p.length; i++) out[i] = p[i] + (q[i] - p[i]) * u;
      return out;
    };
    return {
      time: t0 + ts, step: k + (u >= 0.5 ? 1 : 0), n: a.n, tip: a.tip, loop: near.loop,
      x: mix(a.x, b.x), y: mix(a.y, b.y), tension: mix(a.tension, b.tension), segDia: a.segDia, segLen: a.segLen,
      hand: { x: a.hand.x + (b.hand.x - a.hand.x) * u, y: a.hand.y + (b.hand.y - a.hand.y) * u, a: a.hand.a + (b.hand.a - a.hand.a) * u },
    };
  }

  // Samples of a path up to time t (the paths are sorted by time).
  function upTo(path, t) {
    let lo = 0;
    let hi = path.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (path[mid].t <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function polyline(ctx, path, count, px, py) {
    if (count < 2) return;
    ctx.beginPath();
    ctx.moveTo(px(path[0].x), py(path[0].y));
    for (let i = 1; i < count; i++) ctx.lineTo(px(path[i].x), py(path[i].y));
    ctx.stroke();
  }

  // Stroke widths for drawScene, which reads them from segDia: rod 7.5 px at
  // the grip to 4 px at the tip, fly line 3.6 px, leader 3 px.
  function drawWidths(st) {
    const d = new Float64Array(st.n);
    for (let k = 0; k < st.tip; k++) d[k] = (4 + 3.5 * (1 - k / Math.max(1, st.tip - 1))) / 380;
    for (let k = st.tip; k < st.n; k++) d[k] = (st.segDia[k] >= 0.0007 ? 3.6 : 3) / 1500;
    return d;
  }

  function drawPanel(ctx, p, ts, view) {
    const r = runs[p];
    const tr = local(r, ts);
    const st = stateAt(r, tr);
    const tNow = r.t0 + tr;
    const y0 = p * PANEL_H;
    ctx.save();
    ctx.translate(0, y0);
    ctx.beginPath();
    ctx.rect(0, 0, W, PANEL_H);
    ctx.clip();

    // Side view, with the rod tip's whole path so far.
    const nTip = upTo(r.tipPath, tNow);
    const trail = r.tipPath.slice(0, nTip);
    trail.push({ t: tNow, x: st.x[st.tip], y: st.y[st.tip] });
    drawScene(ctx, { ...st, segDia: drawWidths(st) }, view, { bg: BG });
    const sx = (x) => view.ox + x * view.s;
    const sy = (y) => view.oy - y * view.s;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(230,228,210,0.6)';
    ctx.lineWidth = 2.5;
    polyline(ctx, trail, trail.length, sx, sy);
    // The fly and the loop marker, sized to the heavier line.
    ctx.fillStyle = '#f0e2a0';
    ctx.beginPath();
    ctx.arc(sx(st.x[st.n - 1]), sy(st.y[st.n - 1]), 5.5, 0, Math.PI * 2);
    ctx.fill();
    if (st.loop > 0) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(sx(st.x[st.loop]), sy(st.y[st.loop]), 16, 0, Math.PI * 2);
      ctx.stroke();
    }

    // The hand's path at the scene's own scale, and the hand.
    const nHand = upTo(r.handPath, tNow);
    ctx.strokeStyle = HAND;
    ctx.lineWidth = 2.5;
    polyline(ctx, r.handPath, nHand, sx, sy);
    ctx.fillStyle = HAND;
    ctx.beginPath();
    ctx.arc(sx(st.hand.x), sy(st.hand.y), 5, 0, Math.PI * 2);
    ctx.fill();

    // Band under the scene.
    const by = SCENE_H + BAND_PAD;
    ctx.fillStyle = BG;
    ctx.fillRect(0, SCENE_H, W, PANEL_H - SCENE_H);

    // Hand inset: the same path enlarged, with the first stretch of rod so
    // the rotation at the hand shows. The fault's inset carries the top
    // panel's path in grey underneath.
    ctx.fillStyle = RAISE;
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(INSET.x + 0.5, by + 0.5, INSET.w - 1, bandH - 1, 6);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(INSET.x + 1, by + 1, INSET.w - 2, bandH - 2, 6);
    ctx.clip();
    const ix = (x) => INSET.x + INSET.w / 2 + (x - hcx) * insetS;
    const iy = (y) => by + (bandH + stub) / 2 - 8 - (y - hcy) * insetS; // room under the path for the hand's dot
    if (p === 1) {
      ctx.strokeStyle = INK2;
      ctx.lineWidth = 2;
      polyline(ctx, runs[0].handPath, upTo(runs[0].handPath, runs[0].t0 + local(runs[0], ts)), ix, iy);
    }
    ctx.strokeStyle = HAND;
    ctx.lineWidth = 3;
    polyline(ctx, r.handPath, nHand, ix, iy);
    const px = ix(st.hand.x);
    const py = iy(st.hand.y);
    ctx.strokeStyle = '#e6e4d2';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + Math.cos(st.hand.a) * stub, py - Math.sin(st.hand.a) * stub);
    ctx.stroke();
    ctx.fillStyle = HAND;
    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Tension strip: tip at the left, fly at the right, newest step on top.
    const data = kymoImg.data;
    const src = rows[p];
    for (let row = 0; row < KYMO_ROWS; row++) {
      const k = st.step - row;
      const o = row * cols * 4;
      if (k >= 0) data.set(src.subarray(k * cols * 4, (k + 1) * cols * 4), o);
      else for (let c = 0; c < cols; c++) data.set([BG_RGB[0], BG_RGB[1], BG_RGB[2], 255], o + c * 4);
    }
    kymoCtx.putImageData(kymoImg, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(kymoCanvas, STRIP_X, by, W - STRIP_X - 12, bandH);
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 1;
    ctx.strokeRect(STRIP_X + 0.5, by + 0.5, W - STRIP_X - 13, bandH - 1);

    // The panel's name, on a solid plate so nothing shows through it.
    ctx.font = LABEL_FONT;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const lx = PLATE.m;
    ctx.fillStyle = BG;
    ctx.beginPath();
    ctx.roundRect(lx, PLATE.m, plateW[p], PLATE.h, 6);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.fillText(labels[p], lx + 10, PLATE.m + PLATE.h / 2);
    ctx.restore();
  }

  function renderFrame(ctx, i) {
    const frame = Math.min(meta.frames - 1, Math.max(0, Math.round(i)));
    const ts = clipTime(frame);
    const view = cams[Math.min(frame, motionFrames - 1)];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    drawPanel(ctx, 0, ts, view);
    drawPanel(ctx, 1, ts, view);
    ctx.fillStyle = RULE;
    ctx.fillRect(0, PANEL_H - 1, W, 2);
  }

  return { meta, renderFrame };
}

// ---- the renderer page --------------------------------------------------------
// clip.html?id=<fault id>[&speed=<0.25..1>][&play=0]
// Exposes window.clipFaults (the list), window.clipMeta and
// window.renderFrame(i) -> Promise, which draws frame i and resolves when the
// canvas holds it. Without play=0 the page also previews the clip in a loop;
// that preview paces itself with requestAnimationFrame timestamps, and the
// capture script never uses it.
export function boot(canvas, status) {
  const params = new URLSearchParams(location.search);
  window.clipFaults = faultList();
  const id = params.get('id') ?? FAULTS[0]?.id;
  const sp = Number(params.get('speed'));
  let clip;
  try {
    clip = makeClip(id, { speed: Number.isFinite(sp) && sp > 0 ? Math.min(1, sp) : null });
  } catch (err) {
    window.clipError = String(err.message || err);
    if (status) status.textContent = window.clipError;
    return;
  }
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false });
  window.clipMeta = clip.meta;
  window.renderFrame = async (i) => {
    clip.renderFrame(ctx, i);
    return i;
  };
  document.title = `${clip.meta.title} · clip`;
  clip.renderFrame(ctx, params.get('play') === '0' ? 0 : clip.meta.posterFrame);
  if (params.get('play') === '0') return;
  let start = null;
  const tick = (now) => {
    if (start === null) start = now;
    clip.renderFrame(ctx, Math.floor(((now - start) / 1000) * FPS) % clip.meta.frames);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
