// Stroke designer (design.html): each stroke as two curves on one
// clock, the hand's speed along its path (the arm) and the rod's rotation
// speed (the wrist), drawn by dragging their points and cast in the engine.
// The hand's path is drawn too: a drag on its plot is the path's shape, and
// its length and speed set the hand's travel. The stroke's sizes can also be
// typed into the readout.
import "./header.js?v=bd7a946e94";
import { strokeCurve, parseStroke, parseTravel, parsePath, formatStroke, formatTravel, fromDrag, drawnPath, parseCubic, formatCubic, cubicPoints, fitCubic, STROKE_PRESETS, DESIGN_LIMITS } from "../src/design.js?v=ef2dae2cbf";

const NS = "http://www.w3.org/2000/svg";
const el = (name, attrs = {}, parent = null) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.append(n);
  return n;
};
const get = (id) => document.getElementById(id);
const same = (a, b) => a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);
const copy = (pts) => pts.map((p) => [...p]);
const X_MAX = DESIGN_LIMITS.ms, GAP = DESIGN_LIMITS.gap;

// ---- the engine ---------------------------------------------------------------
const frame = get("engine");
const engineURL = new URL("engine.html", location.href);
engineURL.search = "?tension=0&film=0&slow=0";
let engine = null; // the engine's probe (window.__cast), once it has loaded
let own = null; // the selected reference stroke: { rot, hand } points
const query = new URLSearchParams(location.search);
// False cast (?from=forward): the back cast starts from a perfect forward
// cast, the line straight out in the air, instead of from the water, so the
// pickup's slack and early load stay out of the stroke being designed.
if (query.get("from") === "forward") engineURL.searchParams.set("from", "forward");
// Each stroke owns its three plots. An untouched back curve stays with the
// engine so the continuous pickup and the airborne start keep their own motion.
function readStroke(rot, hand, path) {
  const q = query.get(path), cubic = parseCubic(q);
  const poly = !cubic && parsePath(q);
  return { rot: parseStroke(query.get(rot)), hand: parseTravel(query.get(hand)),
    cubic: cubic || (poly ? fitCubic(poly) : null), note: "" };
}
const forward = readStroke("stroke", "travel", "path");
const back = readStroke("backStroke", "backTravel", "backPath");
let editingBack = query.get("edit") === "back";
let state, backRef, forwardRef;
const plots = {};
const pathOf = (stroke) => stroke.cubic ? cubicPoints(stroke.cubic) : null;
const overrides = () => ({
  rot: same(back.rot, backRef.rot) ? null : back.rot,
  hand: same(back.hand, backRef.hand) ? null : back.hand,
  path: pathOf(back),
});
const standard = (s, ref) => !s.cubic && same(s.rot, ref.rot) && same(s.hand, ref.hand);
function reference(isBack) {
  const o = engine.ownStroke(isBack);
  return { ...o, rot: o.points, hand: o.travel.points, cubic: fitCubic(o.path) };
}
function loadReferences() {
  // Keep explicit edits when the start changes, refresh only the defaults.
  const edits = backRef ? overrides() : back;
  if (backRef) back.preset = "";
  backRef = reference(true);
  back.rot = edits.rot || copy(backRef.rot);
  back.hand = edits.hand || copy(backRef.hand);
  engine.backDesign = overrides();
  forwardRef = reference(false);
  forward.rot ??= copy(forwardRef.rot);
  forward.hand ??= copy(forwardRef.hand);
}
function selectStroke(isBack) {
  editingBack = isBack;
  state = isBack ? back : forward;
  own = isBack ? backRef : forwardRef;
  get("edit-back").setAttribute("aria-pressed", String(isBack));
  get("edit-forward").setAttribute("aria-pressed", String(!isBack));
  get("stroke-name").textContent = isBack ? "Back stroke" : "Forward stroke";
  get("direction").textContent = isBack ? "Draw left on the plot" : "Draw right on the plot";
  presets();
  if (pathPlot) { rebuild(); readout(); }
}
function saveAddress() {
  const url = new URL(location.href), q = url.searchParams;
  const set = (key, value) => value ? q.set(key, value) : q.delete(key);
  set("edit", editingBack && "back");
  set("from", engine.from === "forward" && "forward");
  const custom = !standard(forward, forwardRef);
  set("stroke", custom && formatStroke(forward.rot));
  set("travel", custom && formatTravel(forward.hand));
  set("path", forward.cubic && formatCubic(forward.cubic));
  const edits = overrides();
  set("backStroke", edits.rot && formatStroke(edits.rot));
  set("backTravel", edits.hand && formatTravel(edits.hand));
  set("backPath", back.cubic && formatCubic(back.cubic));
  history.replaceState(null, "", url.pathname + url.search.replace(/%3A/g, ":").replace(/%2C/g, ",") + url.hash);
}

frame.addEventListener("load", () => {
  const w = frame.contentWindow;
  if (!w.__cast) return;
  engine = w.__cast;
  const style = w.document.createElement("style");
  style.textContent =
    "#read,#controls,#panelbar,#film,#grip{visibility:hidden!important}#controls{bottom:0;height:0;left:0;right:0}#paused{top:8px;left:12px;transform:none}";
  w.document.head.append(style);
  w.dispatchEvent(new w.Event("resize"));
  loadReferences();
  selectStroke(editingBack);
  for (const id of ["edit-back", "edit-forward"]) get(id).onclick = () => {
    selectStroke(id === "edit-back");
    saveAddress();
  };
  plots.hand = makePlot(get("hand-curve"), {
    key: "hand", yMax: DESIGN_LIMITS.mps, yStep: 1, unit: "m/s", round: (v) => Math.round(v * 100) / 100,
    label: "Hand speed", says: (v) => `${v} metres a second`,
  });
  pathPlot = makePathPlot(get("hand-path"));
  plots.rot = makePlot(get("curve"), {
    key: "rot", yMax: DESIGN_LIMITS.dps, yStep: 200, unit: "°/s", round: Math.round, start: true,
    label: "Rod rotation speed", says: (v) => `${v} degrees a second`,
  });
  send();
  readout();
  const SPEED_NAME = { 1: "1×", 0.5: "½×", 0.25: "¼×", 0.125: "⅛×" };
  const showSpeed = () => {
    get("slow").textContent = `${SPEED_NAME[engine.speed]} speed`;
    get("slow").setAttribute("aria-pressed", String(engine.speed < 1));
  };
  get("slow").onclick = () => {
    w.document.getElementById("slow").click();
    showSpeed();
  };
  showSpeed();
  const showFrom = () => get("from").setAttribute("aria-pressed", String(engine.from === "forward"));
  get("from").onclick = () => {
    engine.from = engine.from === "forward" ? "pickup" : "forward";
    showFrom();
    loadReferences();
    selectStroke(editingBack);
    saveAddress();
    cast();
  };
  showFrom();
  get("cast").onclick = cast;
  // The page hands over its own address. An in-app browser's Copy link can
  // give the address the page was opened at, which has no stroke in it.
  const shareBtn = get("share");
  let shareTimer = 0;
  shareBtn.onclick = async () => {
    saveAddress();
    const url = location.href;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ title: document.title, url }); return; }
      catch (e) { if (e.name === "AbortError") return; }
    }
    if (!(await copyText(url))) { prompt("Copy this link", url); return; }
    shareBtn.textContent = "Copied";
    clearTimeout(shareTimer);
    shareTimer = setTimeout(() => { shareBtn.textContent = "Share"; }, 1800);
  };
  const reset = (id, fn) => (get(id).onclick = () => { fn(); state.note = ""; rebuild(); changed(true); });
  reset("reset-path", () => { state.cubic = null; });
  reset("reset-hand", () => { state.hand = copy(own.hand); });
  reset("reset-rot", () => { state.rot = copy(own.rot); });
  form();
  setInterval(readResult, 150);
  document.body.dataset.ready = "true";
});
frame.src = engineURL.href;

// The clipboard API needs a secure page and permission; the older command
// covers the browsers and web views that refuse it.
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  const t = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
  t.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  document.body.append(t);
  t.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* refused */ }
  t.remove();
  return ok;
}

const send = () => {
  engine.stroke = forward.rot;
  engine.travel = forward.hand;
  engine.path = pathOf(forward);
  engine.backDesign = overrides();
};
let pathPlot = null;
const rebuild = () => { plots.rot.build(); plots.hand.build(); pathPlot.build(); };

// ---- strokes to start from -------------------------------------------------------
// A menu of strokes made from the standard cast's own: casts that work, and
// faults. Choosing one loads all three of its parts; any edit after that
// shows as Your stroke.
function makePreset(p) {
  return p.make({ rot: copy(own.rot), hand: copy(own.hand), cubic: copy(own.cubic) });
}
function presets() {
  const sel = get("preset");
  sel.replaceChildren();
  const opt = (value, text, parent, extra = {}) => Object.assign(parent.appendChild(document.createElement("option")), { value, textContent: text, ...extra });
  opt("", "Your stroke", sel, { hidden: true });
  for (const [group, label] of [["cast", "Casts"], ["fault", "Faults"]]) {
    const g = sel.appendChild(document.createElement("optgroup"));
    g.label = label;
    for (const p of STROKE_PRESETS.filter((q) => q.group === group)) {
      const { rot, hand } = makePreset(p);
      // Some forward presets would exceed the faster back stroke's limits.
      if (!parseStroke(formatStroke(rot)) || !parseTravel(formatTravel(hand))) continue;
      opt(p.id, editingBack ? p.name.split(":")[0] : p.name, g);
    }
  }
  sel.value = standard(state, own) ? "standard" : state.preset || "";
  sel.onchange = () => {
    const p = STROKE_PRESETS.find((q) => q.id === sel.value);
    if (!p) return;
    Object.assign(state, makePreset(p));
    state.note = "";
    rebuild();
    changed(true, p.id);
  };
}

// ---- the cast's result ----------------------------------------------------------
let before = null;
const fmt = (r) => ({ back: r.backTip > 0.05 ? `${r.backTip.toFixed(1)} m/s` : "–", tip: r.tip > 0.05 ? `${r.tip.toFixed(1)} m/s` : "–", lands: r.lands == null ? "–" : `${r.lands.toFixed(1)} m` });
function cast() {
  const r = engine.result;
  if (r.tip > 0.05) before = fmt(r);
  send();
  engine.cast();
  readResult();
}
function readResult() {
  const f = fmt(engine.result);
  if (get("back-tip").textContent !== f.back) get("back-tip").textContent = f.back;
  if (get("tip").textContent !== f.tip) get("tip").textContent = f.tip;
  if (get("lands").textContent !== f.lands) get("lands").textContent = f.lands;
  const was = before ? `Previous cast · back ${before.back}, forward ${before.tip}, landed ${before.lands}` : "";
  if (get("before").textContent !== was) get("before").textContent = was;
}

// The engine casts what is drawn; the address carries it once a change is finished.
function changed(settled, preset = "") {
  send();
  state.preset = standard(state, own) ? "standard" : preset;
  get("preset").value = state.preset;
  readout();
  if (!settled) return;
  // The back stop sets the next stroke's starting angle, including drift.
  if (editingBack) forwardRef = reference(false);
  saveAddress();
}

const angleAt = (arc) => editingBack
  ? Math.min(180 - own.lowDeg, own.startDeg + arc)
  : Math.max(own.lowDeg, own.startDeg - arc);

function readout() {
  const r = strokeCurve(state.rot), h = strokeCurve(state.hand);
  const stopDeg = angleAt(r.arc);
  const starts = state.rot[0][1] === 0 ? state.rot[0][0] : 0;
  // A field being typed in keeps what is typed until it is committed.
  const put = (id, v) => { const f = get(id); if (document.activeElement !== f) f.value = v; };
  put("arc", Math.abs(own.startDeg - stopDeg).toFixed(0));
  get("starts").textContent = `${starts} ms in`;
  put("takes", Math.round(r.T * 1000) - starts);
  get("peak").textContent = `${r.peak.toFixed(0)}°/s`;
  put("travel", h.arc.toFixed(2));
  put("hand-takes", Math.round(h.T * 1000));
  get("hand-peak").textContent = `${h.peak.toFixed(1)} m/s`;
  if (get("drawn").textContent !== state.note) get("drawn").textContent = state.note;
  if (pathPlot) pathPlot.paint();
  dial(stopDeg);
}

// A curve's amount (the hand's distance, the rod's arc) set by scaling its
// height, its timing kept; refused, returning false, past the plot's top.
const LIMIT = { hand: [DESIGN_LIMITS.mps, (v) => Math.round(v * 100) / 100], rot: [DESIGN_LIMITS.dps, Math.round] };
function scaleTo(key, amount, settled = true) {
  const [yMax, round] = LIMIT[key];
  const k = amount / strokeCurve(state[key]).arc;
  if (!(k > 0) || state[key].some(([, v]) => v * k > yMax)) return false;
  state[key] = state[key].map(([t, v]) => [t, round(v * k)]);
  plots[key].paint();
  changed(settled);
  return true;
}

// ---- the readout as a form ---------------------------------------------------------
// How far and how long, typed: an amount scales a curve's height (its timing
// stays), a time moves its stop (its amount stays). A value the curve cannot
// take (past the plot) is refused and the field shows the curve again.
function form() {
  const commit = (id, apply) => {
    const f = get(id);
    const go = () => {
      const v = Number(f.value);
      if (Number.isFinite(v) && v > 0) apply(v);
      f.blur();
      readout();
    };
    f.addEventListener("change", go);
    f.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  };
  const retime = (key, ms) => {
    const p = state[key], n = p.length - 1;
    const s = key === "rot" && p[0][1] === 0 ? p[0][0] : 0;
    plots[key].moveEnd(n, s + ms);
    changed(true);
  };
  commit("travel", (m) => scaleTo("hand", m));
  commit("arc", (deg) => scaleTo("rot", deg));
  commit("hand-takes", (ms) => retime("hand", ms));
  commit("takes", (ms) => retime("rot", ms));
}

// ---- a curve ----------------------------------------------------------------------
// One plot of state[key]. Points drag freely between their neighbours. The
// stop (and with `start`, the first point, on the baseline) are the stroke's
// ends: dragging one squeezes or stretches the whole curve in time and scales
// its height to match, so the amount (the arc, or the distance) stays as it is
// and only when it happens, and how fast, change.
function makePlot(box, { key, yMax, yStep, unit, round, label, says, start = false }) {
  let g = null; // geometry and the nodes that change with the curve
  const pts = () => state[key];
  const isEnd = (i) => i === pts().length - 1 || (start && i === 0);

  function build() {
    const samples = key === "hand" ? own.travel.samples : own.samples;
    const W = Math.max(280, Math.round(box.clientWidth));
    const H = W < 520 ? 230 : 250;
    const m = { l: 56, r: 18, t: 30, b: 30 };
    const sx = (ms) => m.l + (ms / X_MAX) * (W - m.l - m.r);
    const sy = (v) => H - m.b - (v / yMax) * (H - m.t - m.b);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "group", "aria-label": label + (editingBack ? " on the back stroke" : " on the forward stroke") });
    for (let v = yStep; v <= yMax; v += yStep) {
      el("line", { class: "grid", x1: sx(0), x2: sx(X_MAX), y1: sy(v), y2: sy(v) }, svg);
      el("text", { x: m.l - 8, y: sy(v) + 5, "text-anchor": "end" }, svg).textContent = v;
    }
    const xStep = W < 520 ? 200 : 100;
    for (let ms = 0; ms <= X_MAX; ms += xStep) {
      if (ms) el("line", { class: "grid", x1: sx(ms), x2: sx(ms), y1: sy(0), y2: sy(yMax) }, svg);
      el("text", { x: sx(ms), y: H - m.b + 20, "text-anchor": ms === X_MAX ? "end" : "middle" }, svg).textContent = ms === X_MAX ? `${ms} ms` : ms;
    }
    el("text", { x: m.l - 8, y: m.t - 12, "text-anchor": "end" }, svg).textContent = unit;
    el("line", { class: "axis", x1: sx(0), x2: sx(X_MAX), y1: sy(0), y2: sy(0) }, svg);
    el("line", { class: "axis", x1: sx(0), x2: sx(0), y1: sy(0), y2: sy(yMax) }, svg);
    el("path", { class: "ghost", d: "M" + samples.map(([t, v]) => `${sx(t).toFixed(1)},${sy(v).toFixed(1)}`).join("L") }, svg);
    const lx = sx(X_MAX) - 150;
    el("path", { class: "ghost", d: `M${lx},${m.t + 6}h30` }, svg);
    el("text", { x: lx + 38, y: m.t + 11 }, svg).textContent = "Standard cast";
    const area = el("path", { class: "area" }, svg);
    const line = el("path", { class: "line" }, svg);
    const handles = pts().map((_, i) => {
      const end = isEnd(i);
      const h = el("g", { class: end ? "handle stop" : "handle", tabindex: 0, role: "slider" }, svg);
      el("circle", { class: "hit", r: 22 }, h);
      el("circle", { class: "ring", r: 14 }, h);
      if (end) el("rect", { class: "dot", x: -6, y: -11, width: 12, height: 22, rx: 2 }, h);
      else el("circle", { class: "dot", r: 8 }, h);
      h.addEventListener("pointerdown", (e) => grab(e, i, h));
      h.addEventListener("keydown", (e) => nudge(e, i));
      h.addEventListener("keyup", () => changed(true));
      return h;
    });
    box.replaceChildren(svg);
    g = { W, sx, sy, area, line, handles };
    paint();
  }

  // Move one end to `ms`: every point keeps its place between the two ends,
  // and heights scale so the area under the curve does not change.
  function moveEnd(i, ms) {
    const p = pts(), n = p.length - 1;
    const s = start ? p[0][0] : 0, e = p[n][0];
    let s2 = s, e2 = e;
    if (i === 0) s2 = Math.round(Math.max(GAP, ms));
    else e2 = Math.round(Math.min(X_MAX, ms));
    const k = (e2 - s2) / (e - s);
    if (!(k > 0)) return;
    const next = p.map(([t, v], j) => (start && j === 0 ? [s2, 0] : j === n ? [e2, 0] : [Math.round(s2 + (t - s) * k), round(v / k)]));
    // Refused if it would crowd two points together or push one off the plot.
    for (let j = 0; j <= n; j++) {
      if (next[j][0] < (j ? next[j - 1][0] : 0) + GAP || next[j][1] > yMax) return;
    }
    state[key] = next;
    paint();
    changed(false);
  }
  function move(i, ms, v) {
    if (isEnd(i)) return moveEnd(i, ms);
    const p = pts();
    const lo = (i ? p[i - 1][0] : 0) + GAP, hi = p[i + 1][0] - GAP;
    p[i][0] = Math.round(Math.min(hi, Math.max(lo, ms)));
    p[i][1] = round(Math.min(yMax, Math.max(0, v)));
    paint();
    changed(false);
  }
  function grab(e, i, h) {
    e.preventDefault();
    h.focus();
    h.setPointerCapture(e.pointerId);
    h.classList.add("dragging");
    const { sx, sy } = g;
    // Where in the handle it was taken, so it does not jump to the pointer.
    const dx = e.clientX - sx(pts()[i][0]), dy = e.clientY - sy(pts()[i][1]);
    const span = { x: sx(X_MAX) - sx(0), y: sy(0) - sy(yMax) };
    const onMove = (ev) => move(i, ((ev.clientX - dx - sx(0)) / span.x) * X_MAX, ((sy(0) - (ev.clientY - dy)) / span.y) * yMax);
    const done = () => {
      h.classList.remove("dragging");
      h.removeEventListener("pointermove", onMove);
      h.removeEventListener("pointerup", done);
      h.removeEventListener("pointercancel", done);
      changed(true);
    };
    h.addEventListener("pointermove", onMove);
    h.addEventListener("pointerup", done);
    h.addEventListener("pointercancel", done);
  }
  function nudge(e, i) {
    const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, yMax / 80], ArrowDown: [0, -yMax / 80] }[e.key];
    if (!step) return;
    e.preventDefault();
    move(i, pts()[i][0] + step[0], pts()[i][1] + step[1]);
  }
  function paint() {
    const { sx, sy, area, line, handles } = g;
    const p = pts(), c = strokeCurve(p);
    let d = "";
    const N = 120;
    for (let k = 0; k <= N; k++) {
      const t = (c.T * k) / N;
      d += `${k ? "L" : "M"}${sx(t * 1000).toFixed(1)},${sy(c.w(t)).toFixed(1)}`;
    }
    line.setAttribute("d", d);
    area.setAttribute("d", `${d}L${sx(c.T * 1000).toFixed(1)},${sy(0)}L${sx(0)},${sy(0)}Z`);
    handles.forEach((h, i) => {
      const end = isEnd(i);
      h.setAttribute("transform", `translate(${sx(p[i][0]).toFixed(1)},${sy(p[i][1]).toFixed(1)})`);
      h.setAttribute("aria-label", end ? (i ? "The stop" : "The start") : `Point ${i + (start ? 0 : 1)}`);
      h.setAttribute("aria-valuemin", end ? GAP : 0);
      h.setAttribute("aria-valuemax", end ? X_MAX : yMax);
      h.setAttribute("aria-valuenow", end ? p[i][0] : p[i][1]);
      h.setAttribute("aria-valuetext", end ? `${p[i][0]} milliseconds` : `${says(p[i][1])} at ${p[i][0]} milliseconds`);
    });
  }
  new ResizeObserver(() => {
    if (g && Math.round(box.clientWidth) !== g.W) build();
  }).observe(box);
  build();
  return { build, moveEnd, paint: () => g && paint() };
}

// ---- the hand's path and the wrist ----------------------------------------------
// Each stroke in space, to scale in metres, the caster facing right.
// The black dot marks the start of the selected stroke. The hand's path is
// one cubic Bezier: its end is the stop and its two handles shape it. A drag
// anywhere else draws a new path, fitted with one, and the drag's pace is the
// hand's speed. The rod is drawn short at its angle every eighth of the
// stroke, so the wrist's turn shows where it happens along the path: the
// handle on the last rod's tip sets the angle it stops at (the arc), and the
// marker on the path is where the wrist starts to turn.
const ROD = 0.2; // metres: the rod drawn short
const RAD = Math.PI / 180;
const r2 = (v) => Math.round(v * 100) / 100;
const pathLength = (c) => drawnPath({ x: 0, y: 0 }, cubicPoints(c)).total;
function makePathPlot(box) {
  let g = null;
  const cubic = () => state.cubic ?? own.cubic;

  // Where the hand and the rod are through the stroke, from the two curves.
  function motion() {
    const c = strokeCurve(state.rot), h = strokeCurve(state.hand);
    const { along } = drawnPath({ x: 0, y: 0 }, cubicPoints(cubic()));
    const T = Math.max(c.T, h.T);
    const pos = (t) => along(h.swept(t));
    const ang = (t) => angleAt(c.swept(t));
    const wristAt = state.rot[0][1] === 0 ? state.rot[0][0] / 1000 : 0;
    return { h, along, T, pos, ang, wristAt };
  }

  function build() {
    const W = Math.max(280, Math.round(box.clientWidth));
    const m = { l: 56, r: 18, t: 18, b: 30 };
    const mo = motion(), end = mo.pos(mo.T);
    const xs = [end.x, ...cubic().map(([x]) => x)];
    const ys = [end.y, ...cubic().map(([, y]) => y)];
    const X0 = Math.min(editingBack ? -1 : -0.3, Math.min(...xs) - 0.22);
    const right = Math.max(editingBack ? 0.3 : 1, Math.max(...xs) + 0.22);
    const Y0 = Math.min(-0.25, Math.min(...ys) - 0.08);
    const Y1 = Math.max(0.45, Math.max(...ys) + 0.23);
    const k = Math.min((W - m.l - m.r) / (right - X0), (420 - m.t - m.b) / (Y1 - Y0));
    const H = Math.round(m.t + m.b + (Y1 - Y0) * k);
    const X1 = X0 + (W - m.l - m.r) / k;
    const sx = (x) => m.l + (x - X0) * k;
    const sy = (y) => m.t + (Y1 - y) * k;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "group", "aria-label": `Hand path and rod angle on the ${editingBack ? "back" : "forward"} stroke` });
    const tick = k < 200 ? 0.4 : 0.2;
    for (let x = Math.ceil(X0 / tick) * tick; x <= X1 + 1e-9; x += tick) {
      el("line", { class: "grid", x1: sx(x), x2: sx(x), y1: sy(Y1), y2: sy(Y0) }, svg);
      if (x < X1 - 0.05) el("text", { x: sx(x), y: H - m.b + 20, "text-anchor": "middle" }, svg).textContent = (Math.abs(x) < 1e-9 ? 0 : x).toFixed(1);
    }
    for (let y = Math.ceil(Y0 / 0.2) * 0.2; y <= Y1 + 1e-9; y += 0.2) {
      el("line", { class: "grid", x1: sx(X0), x2: sx(X1), y1: sy(y), y2: sy(y) }, svg);
      el("text", { x: m.l - 8, y: sy(y) + 5, "text-anchor": "end" }, svg).textContent = (Math.abs(y) < 1e-9 ? 0 : y).toFixed(1);
    }
    el("text", { x: sx(X1) - 4, y: m.t + 14, "text-anchor": "end" }, svg).textContent = "m";
    el("path", { class: "ghost", d: "M" + own.path.map(([x, y]) => `${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join("L") }, svg);
    const rods = el("g", { class: "rods" }, svg);
    const line = el("path", { class: "line" }, svg);
    const arms = el("path", { class: "arm" }, svg);
    el("circle", { class: "start", cx: sx(0), cy: sy(0), r: 7 }, svg);
    const angle = el("text", { class: "angle" }, svg);
    const wristText = el("text", { class: "angle" }, svg);
    wristText.textContent = "wrist";
    svg.addEventListener("pointerdown", draw);
    box.replaceChildren(svg);
    // Pointer position in metres.
    const toM = (ev) => {
      const r = svg.getBoundingClientRect(), px = W / r.width;
      return [X0 + ((ev.clientX - r.left) * px - m.l) / k, Y1 - ((ev.clientY - r.top) * px - m.t) / k];
    };
    g = { W, k, sx, sy, svg, line, arms, rods, angle, wristText, toM };
    g.p1 = handle("ctrl", "Path handle 1", (x, y) => setCtrl(0, x, y), (dx, dy) => setCtrl(0, cubic()[0][0] + dx, cubic()[0][1] + dy));
    g.p2 = handle("ctrl", "Path handle 2", (x, y) => setCtrl(1, x, y), (dx, dy) => setCtrl(1, cubic()[1][0] + dx, cubic()[1][1] + dy));
    g.p3 = handle("stop", "The hand's stop", (x, y) => setCtrl(2, x, y), (dx, dy) => setCtrl(2, cubic()[2][0] + dx, cubic()[2][1] + dy));
    g.tip = handle("tip", "The rod's stop angle", (x, y) => setStopAngle(x, y), (dx, dy) => setStopDeg(stopDeg() + (dx || dy) * 100));
    g.wrist = handle("wrist", "Where the wrist starts to turn", (x, y) => setWrist(x, y), (dx, dy) => setWristMs(motion().wristAt * 1000 + (dx || dy) * 500));
    paint();
  }

  // A handle: dragged by pointer (metres) or nudged by arrow keys (1 cm a press).
  function handle(cls, label, drag, nudge) {
    const h = el("g", { class: `handle ${cls}`, tabindex: 0, role: "button", "aria-label": label }, g.svg);
    el("circle", { class: "hit", r: 22 }, h);
    el("circle", { class: "ring", r: 14 }, h);
    el("circle", { class: "dot", r: cls === "ctrl" ? 7 : 8 }, h);
    h.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      h.focus();
      h.setPointerCapture(e.pointerId);
      h.classList.add("dragging");
      const onMove = (ev) => drag(...g.toM(ev));
      const done = () => {
        h.classList.remove("dragging");
        h.removeEventListener("pointermove", onMove);
        h.removeEventListener("pointerup", done);
        h.removeEventListener("pointercancel", done);
        settle();
      };
      h.addEventListener("pointermove", onMove);
      h.addEventListener("pointerup", done);
      h.addEventListener("pointercancel", done);
    });
    h.addEventListener("keydown", (e) => {
      const st = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, 0.01], ArrowDown: [0, -0.01] }[e.key];
      if (!st) return;
      e.preventDefault();
      nudge(...st);
    });
    h.addEventListener("keyup", settle);
    return h;
  }
  function settle() {
    plots.hand.build();
    plots.rot.build();
    changed(true);
    paint();
  }

  // A path point moved: the hand still covers the whole path, so its travel
  // scales to the path's new length (the timing is kept).
  function setCtrl(i, x, y) {
    const lim = DESIGN_LIMITS.reach;
    const c = cubic().map((p) => [...p]);
    c[i] = [r2(Math.min(lim, Math.max(-lim, x))), r2(Math.min(lim, Math.max(-lim, y)))];
    if (Math.hypot(c[2][0], c[2][1]) < 0.05) return;
    state.cubic = c;
    if (!scaleTo("hand", pathLength(c), false)) changed(false);
    paint();
  }
  const stopDeg = () => angleAt(strokeCurve(state.rot).arc);
  function setStopDeg(deg) {
    const arc = Math.max(5, editingBack ? deg - own.startDeg : own.startDeg - deg);
    scaleTo("rot", Math.abs(angleAt(arc) - own.startDeg), false);
    paint();
  }
  function setStopAngle(x, y) {
    const mo = motion(), p = mo.pos(mo.T);
    setStopDeg(Math.atan2(y - p.y, x - p.x) / RAD);
  }
  // The wrist's start, by where along the path the hand is when it starts.
  function setWristMs(ms) {
    const p = state.rot, end = p[p.length - 1][0];
    if (p[0][1] !== 0 || !(ms < end - 2 * DESIGN_LIMITS.gap)) return;
    plots.rot.moveEnd(0, ms);
    paint();
  }
  function setWrist(x, y) {
    const mo = motion();
    let best = 0, near = Infinity;
    for (let i = 0; i <= 120; i++) {
      const t = (mo.T * i) / 120, q = mo.pos(t), dd = Math.hypot(q.x - x, q.y - y);
      if (dd < near) { near = dd; best = t; }
    }
    setWristMs(best * 1000);
  }

  function paint(live = null) {
    if (!g) return;
    const { sx, sy } = g;
    const P = (x, y) => `${sx(x).toFixed(1)},${sy(y).toFixed(1)}`;
    const place = (h, x, y) => h.setAttribute("transform", `translate(${sx(x).toFixed(1)},${sy(y).toFixed(1)})`);
    const c = cubic();
    if (live) {
      g.line.setAttribute("d", "M" + live.map(([x, y]) => P(x, y)).join("L"));
      for (const n of [g.rods, g.arms, g.p1, g.p2, g.p3, g.tip, g.wrist, g.angle, g.wristText]) n.style.visibility = "hidden";
      return;
    }
    for (const n of [g.rods, g.arms, g.p1, g.p2, g.p3, g.tip, g.wrist, g.angle, g.wristText]) n.style.visibility = "";
    const mo = motion();
    // The route the hand takes: the path, cut short or carried on in its last
    // direction to the distance the hand-speed curve covers.
    const d = mo.h.arc;
    g.line.setAttribute("d", "M" + Array.from({ length: 65 }, (_, i) => { const q = mo.along((d * i) / 64); return P(q.x, q.y); }).join("L"));
    g.line.classList.toggle("own", !state.cubic);
    g.arms.setAttribute("d", `M${P(0, 0)}L${P(...c[0])}M${P(...c[2])}L${P(...c[1])}`);
    place(g.p1, ...c[0]);
    place(g.p2, ...c[1]);
    place(g.p3, ...c[2]);
    // The rod every eighth of the stroke.
    const kids = [];
    for (let i = 0; i <= 8; i++) {
      const t = (mo.T * i) / 8, p = mo.pos(t), a = mo.ang(t) * RAD;
      const n = document.createElementNS(NS, "line");
      n.setAttribute("class", i === 0 || i === 8 ? "rod key" : "rod");
      n.setAttribute("x1", sx(p.x).toFixed(1)); n.setAttribute("y1", sy(p.y).toFixed(1));
      n.setAttribute("x2", sx(p.x + ROD * Math.cos(a)).toFixed(1)); n.setAttribute("y2", sy(p.y + ROD * Math.sin(a)).toFixed(1));
      kids.push(n);
    }
    g.rods.replaceChildren(...kids);
    const pe = mo.pos(mo.T), ae = mo.ang(mo.T) * RAD;
    const tx = pe.x + ROD * Math.cos(ae), ty = pe.y + ROD * Math.sin(ae);
    place(g.tip, tx, ty);
    const labelLeft = sx(tx) > g.W - 66;
    g.angle.setAttribute("text-anchor", labelLeft ? "end" : "start");
    g.angle.setAttribute("x", (sx(tx) + (labelLeft ? -16 : 16)).toFixed(1));
    g.angle.setAttribute("y", (sy(ty) + 5).toFixed(1));
    g.angle.textContent = `${Math.round(mo.ang(mo.T))}°`;
    const pw = mo.pos(mo.wristAt);
    place(g.wrist, pw.x, pw.y);
    // Leave the handles clear even on a narrow screen.
    const wristLeft = sx(pw.x) > g.W - 62;
    g.wristText.setAttribute("text-anchor", wristLeft ? "end" : "start");
    g.wristText.setAttribute("x", (sx(pw.x) + (wristLeft ? -6 : 6)).toFixed(1));
    g.wristText.setAttribute("y", (sy(pw.y) + (editingBack && g.W < 400 ? 38 : 30)).toFixed(1));
    g.tip.setAttribute("aria-valuetext", `${Math.round(mo.ang(mo.T))} degrees`);
    g.wrist.setAttribute("aria-valuetext", `${Math.round(mo.wristAt * 1000)} milliseconds into the stroke`);
  }

  // A drag on the plot, sampled at every pointer event the browser delivers
  // (coalesced ones included), as [[s, forward m, up m], ...] from where it
  // began: the new path is the Bezier nearest its shape, from the hand's start.
  function draw(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    g.svg.setPointerCapture(e.pointerId);
    const o = g.toM(e);
    const samples = [[e.timeStamp / 1000, 0, 0]];
    const add = (ev) => { const [x, y] = g.toM(ev); samples.push([ev.timeStamp / 1000, x - o[0], y - o[1]]); };
    const onMove = (ev) => {
      for (const c of ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev]) add(c);
      paint(samples.map(([, x, y]) => [x, y]));
    };
    const done = (ev) => {
      g.svg.removeEventListener("pointermove", onMove);
      g.svg.removeEventListener("pointerup", done);
      g.svg.removeEventListener("pointercancel", done);
      if (ev.type === "pointerup") add(ev);
      const d = fromDrag(samples, Math.round(strokeCurve(own.hand).T * 1000));
      if (d) {
        const cubic = fitCubic(d.path);
        if (!parseTravel(formatTravel(d.travel)) || !parseCubic(formatCubic(cubic))) {
          state.note = "Try a slower drag within the plot.";
          readout();
          return;
        }
        state.cubic = cubic;
        state.hand = d.travel;
        scaleTo("hand", pathLength(state.cubic), false);
        build();
        state.note = `Drawn: ${d.length.toFixed(2)} m in ${d.squeezed ? "over 600 ms, timed as the standard stroke" : `${d.ms} ms`}`;
        settle();
      }
      paint();
    };
    g.svg.addEventListener("pointermove", onMove);
    g.svg.addEventListener("pointerup", done);
    g.svg.addEventListener("pointercancel", done);
  }
  new ResizeObserver(() => {
    if (g && Math.round(box.clientWidth) !== g.W) build();
  }).observe(box);
  build();
  return { build, paint };
}

// The rod at the start of the stroke and at its stop, the caster facing right.
function dial(stopDeg) {
  const svg = el("svg", { viewBox: "0 0 250 128", role: "img", "aria-label": `The rod turns from ${own.startDeg.toFixed(0)} to ${stopDeg.toFixed(0)} degrees above level` });
  const P = { x: 125, y: 118 }, R = 104;
  const tip = (deg, r = R) => [P.x + r * Math.cos((deg * Math.PI) / 180), P.y - r * Math.sin((deg * Math.PI) / 180)];
  const rod = (deg, cls) => {
    const [x, y] = tip(deg);
    el("line", { class: cls, x1: P.x, y1: P.y, x2: x.toFixed(1), y2: y.toFixed(1) }, svg);
  };
  el("line", { class: "ground", x1: 8, x2: 242, y1: P.y, y2: P.y }, svg);
  const [ax, ay] = tip(own.startDeg, 78), [bx, by] = tip(stopDeg, 78);
  el("path", { class: "wedge", d: `M${P.x},${P.y}L${ax.toFixed(1)},${ay.toFixed(1)}A78,78 0 0 ${editingBack ? 0 : 1} ${bx.toFixed(1)},${by.toFixed(1)}Z` }, svg);
  rod(own.stopDeg, "ghost");
  rod(own.startDeg, "rod from");
  rod(stopDeg, "rod");
  get("dial").replaceChildren(svg);
}
