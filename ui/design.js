// Stroke designer (design.html): the forward stroke as two curves on one
// clock, the hand's speed along its path (the arm) and the rod's rotation
// speed (the wrist), drawn by dragging their points and cast in the engine.
// The hand's path is drawn too: a drag on its plot is the path's shape, and
// its length and speed set the hand's travel. The stroke's sizes can also be
// typed into the readout.
import "./header.js?v=b3c52c45a5";
import { strokeCurve, parseStroke, parseTravel, parsePath, formatStroke, formatTravel, formatPath, fromDrag, drawnPath, DESIGN_LIMITS } from "../src/design.js?v=1ca5ac4367";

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
let own = null; // the standard cast's own forward stroke: { rot, hand } points
const query = new URLSearchParams(location.search);
const state = { rot: parseStroke(query.get("stroke")), hand: parseTravel(query.get("travel")), path: parsePath(query.get("path")) };
const plots = {};

frame.addEventListener("load", () => {
  const w = frame.contentWindow;
  if (!w.__cast) return;
  engine = w.__cast;
  const style = w.document.createElement("style");
  style.textContent =
    "#read,#controls,#panelbar,#film,#grip{visibility:hidden!important}#controls{bottom:0;height:0;left:0;right:0}#paused{top:8px;left:12px;transform:none}";
  w.document.head.append(style);
  w.dispatchEvent(new w.Event("resize"));
  const o = engine.ownStroke();
  // The rotation's first point, at zero, is when the wrist starts.
  own = { ...o, rot: o.points, hand: o.travel.points };
  if (!state.rot) state.rot = copy(own.rot);
  if (!state.hand) state.hand = copy(own.hand);
  plots.hand = makePlot(get("hand-curve"), {
    key: "hand", yMax: DESIGN_LIMITS.mps, yStep: 1, unit: "m/s", round: (v) => Math.round(v * 100) / 100,
    samples: o.travel.samples, label: "Hand speed through the forward stroke", says: (v) => `${v} metres a second`,
  });
  pathPlot = makePathPlot(get("hand-path"), o.path);
  plots.rot = makePlot(get("curve"), {
    key: "rot", yMax: DESIGN_LIMITS.dps, yStep: 200, unit: "°/s", round: Math.round, start: true,
    samples: o.samples, label: "Rod rotation speed through the forward stroke", says: (v) => `${v} degrees a second`,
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
  get("cast").onclick = cast;
  get("standard").onclick = () => {
    state.rot = copy(own.rot);
    state.hand = copy(own.hand);
    state.path = null;
    drawnNote = "";
    plots.rot.build();
    plots.hand.build();
    pathPlot.build();
    changed(true);
  };
  form();
  setInterval(readResult, 150);
  document.body.dataset.ready = "true";
});
frame.src = engineURL.href;

const send = () => {
  engine.stroke = state.rot;
  engine.travel = state.hand;
  engine.path = state.path;
};
let pathPlot = null;
let drawnNote = "";

// ---- the cast's result ----------------------------------------------------------
let before = null;
const fmt = (r) => ({ tip: r.tip > 0.05 ? `${r.tip.toFixed(1)} m/s` : "–", lands: r.lands == null ? "–" : `${r.lands.toFixed(1)} m` });
function cast() {
  const r = engine.result;
  if (r.tip > 0.05) before = fmt(r);
  send();
  engine.cast();
  readResult();
}
function readResult() {
  const f = fmt(engine.result);
  if (get("tip").textContent !== f.tip) get("tip").textContent = f.tip;
  if (get("lands").textContent !== f.lands) get("lands").textContent = f.lands;
  const was = before ? `Cast before: ${before.tip}, ${before.lands}` : "";
  if (get("before").textContent !== was) get("before").textContent = was;
}

// The engine casts what is drawn; the address carries it once a change is finished.
function changed(settled) {
  if (engine) send();
  readout();
  if (!settled) return;
  const url = new URL(location.href);
  const std = same(state.rot, own.rot) && same(state.hand, own.hand) && !state.path;
  for (const k of ["stroke", "travel", "path"]) url.searchParams.delete(k);
  if (!std) {
    url.searchParams.set("stroke", formatStroke(state.rot));
    url.searchParams.set("travel", formatTravel(state.hand));
    if (state.path) url.searchParams.set("path", formatPath(state.path));
  }
  history.replaceState(null, "", url.pathname + url.search.replace(/%3A/g, ":").replace(/%2C/g, ","));
}

function readout() {
  const r = strokeCurve(state.rot), h = strokeCurve(state.hand);
  const stopDeg = Math.max(own.lowDeg, own.startDeg - r.arc);
  const starts = state.rot[0][1] === 0 ? state.rot[0][0] : 0;
  // A field being typed in keeps what is typed until it is committed.
  const put = (id, v) => { const f = get(id); if (document.activeElement !== f) f.value = v; };
  put("arc", (own.startDeg - stopDeg).toFixed(0));
  get("starts").textContent = `${starts} ms in`;
  put("takes", Math.round(r.T * 1000) - starts);
  get("peak").textContent = `${r.peak.toFixed(0)}°/s`;
  put("travel", h.arc.toFixed(2));
  put("hand-takes", Math.round(h.T * 1000));
  get("hand-peak").textContent = `${h.peak.toFixed(1)} m/s`;
  if (get("drawn").textContent !== drawnNote) get("drawn").textContent = drawnNote;
  if (pathPlot) pathPlot.paint();
  dial(stopDeg);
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
  const scaleTo = (key, yMax, round, amount) => {
    const k = amount / strokeCurve(state[key]).arc;
    if (!(k > 0) || state[key].some(([, v]) => v * k > yMax)) return;
    state[key] = state[key].map(([t, v]) => [t, round(v * k)]);
    plots[key].build();
    changed(true);
  };
  const retime = (key, ms) => {
    const p = state[key], n = p.length - 1;
    const s = key === "rot" && p[0][1] === 0 ? p[0][0] : 0;
    plots[key].moveEnd(n, s + ms);
    changed(true);
  };
  commit("travel", (m) => scaleTo("hand", DESIGN_LIMITS.mps, (v) => Math.round(v * 100) / 100, m));
  commit("arc", (deg) => scaleTo("rot", DESIGN_LIMITS.dps, Math.round, deg));
  commit("hand-takes", (ms) => retime("hand", ms));
  commit("takes", (ms) => retime("rot", ms));
}

// ---- a curve ----------------------------------------------------------------------
// One plot of state[key]. Points drag freely between their neighbours. The
// stop (and with `start`, the first point, on the baseline) are the stroke's
// ends: dragging one squeezes or stretches the whole curve in time and scales
// its height to match, so the amount (the arc, or the distance) stays as it is
// and only when it happens, and how fast, change.
function makePlot(box, { key, yMax, yStep, unit, round, samples, label, says, start = false }) {
  let g = null; // geometry and the nodes that change with the curve
  const pts = () => state[key];
  const isEnd = (i) => i === pts().length - 1 || (start && i === 0);

  function build() {
    const W = Math.max(280, Math.round(box.clientWidth));
    const H = W < 520 ? 230 : 250;
    const m = { l: 56, r: 18, t: 30, b: 30 };
    const sx = (ms) => m.l + (ms / X_MAX) * (W - m.l - m.r);
    const sy = (v) => H - m.b - (v / yMax) * (H - m.t - m.b);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "group", "aria-label": label });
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
      h.setAttribute("aria-valuenow", end ? p[i][0] : p[i][1]);
      h.setAttribute("aria-valuetext", end ? `${p[i][0]} milliseconds` : `${says(p[i][1])} at ${p[i][0]} milliseconds`);
    });
  }
  new ResizeObserver(() => {
    if (g && Math.round(box.clientWidth) !== g.W) build();
  }).observe(box);
  build();
  return { build, moveEnd };
}

// ---- the hand's path ----------------------------------------------------------------
// The hand's path through the forward stroke, drawn to scale (metres, the
// caster facing right) from where the back cast leaves the hand. A drag
// anywhere on the plot draws a new path from the hand's start: its shape is
// the path and its pace, sampled as it is drawn, is the hand's speed.
function makePathPlot(box, ownPath) {
  let g = null;
  const X0 = -0.2, X1 = 1.2; // metres shown either side of the start, forward
  function build() {
    const W = Math.max(280, Math.round(box.clientWidth));
    const m = { l: 56, r: 18, t: 18, b: 30 };
    const k = (W - m.l - m.r) / (X1 - X0); // px a metre, the same both ways
    // Tall enough for 0.3 m above and below the start where the width allows.
    const H = Math.round(Math.min(380, Math.max(230, m.t + m.b + 0.6 * k)));
    const yHalf = (H - m.t - m.b) / 2 / k;
    const sx = (x) => m.l + (x - X0) * k;
    const sy = (y) => m.t + (yHalf - y) * k;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": "The hand's path through the forward stroke, to scale" });
    const step = W < 520 ? 0.4 : 0.2;
    for (let x = Math.ceil(X0 / step) * step; x <= X1 + 1e-9; x += step) {
      el("line", { class: "grid", x1: sx(x), x2: sx(x), y1: sy(yHalf), y2: sy(-yHalf) }, svg);
      el("text", { x: sx(x), y: H - m.b + 20, "text-anchor": "middle" }, svg).textContent = x.toFixed(1);
    }
    for (let y = -Math.floor(yHalf / step) * step; y <= yHalf + 1e-9; y += step) {
      el("line", { class: "grid", x1: sx(X0), x2: sx(X1), y1: sy(y), y2: sy(y) }, svg);
      el("text", { x: m.l - 8, y: sy(y) + 5, "text-anchor": "end" }, svg).textContent = y.toFixed(1);
    }
    el("text", { x: sx(X1), y: m.t + 14, "text-anchor": "end" }, svg).textContent = "m";
    el("path", { class: "ghost", d: "M" + ownPath.map(([x, y]) => `${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join("L") }, svg);
    const line = el("path", { class: "line" }, svg);
    const stop = el("circle", { class: "end", r: 6 }, svg);
    el("circle", { class: "start", cx: sx(0), cy: sy(0), r: 7 }, svg);
    svg.addEventListener("pointerdown", draw);
    box.replaceChildren(svg);
    g = { W, k, sx, sy, svg, line, stop };
    paint();
  }
  // The route the hand takes: the drawn path, cut short or carried on in its
  // last direction to the distance the hand-speed curve covers.
  function paint(live = null) {
    if (!g) return;
    let p = live;
    if (!p) {
      const { along, total } = drawnPath({ x: 0, y: 0 }, state.path ?? ownPath);
      const d = state.hand ? strokeCurve(state.hand).arc : total;
      p = Array.from({ length: 97 }, (_, i) => { const q = along((d * i) / 96); return [q.x, q.y]; });
    }
    g.line.setAttribute("d", "M" + p.map(([x, y]) => `${g.sx(x).toFixed(1)},${g.sy(y).toFixed(1)}`).join("L"));
    g.line.classList.toggle("own", !live && !state.path);
    const [ex, ey] = p[p.length - 1];
    g.stop.setAttribute("cx", g.sx(ex).toFixed(1));
    g.stop.setAttribute("cy", g.sy(ey).toFixed(1));
  }
  // A drag, sampled at every pointer event the browser delivers (coalesced
  // ones included), as [[s, forward m, up m], ...] from where it began.
  function draw(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    g.svg.setPointerCapture(e.pointerId);
    const r = g.svg.getBoundingClientRect(), px = g.W / r.width; // CSS px to viewBox px
    const o = { x: e.clientX, y: e.clientY };
    const samples = [[e.timeStamp / 1000, 0, 0]];
    const add = (ev) => samples.push([ev.timeStamp / 1000, ((ev.clientX - o.x) * px) / g.k, (-(ev.clientY - o.y) * px) / g.k]);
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
        state.path = d.path;
        state.hand = d.travel;
        drawnNote = `Drawn: ${d.length.toFixed(2)} m in ${d.squeezed ? "over 600 ms, timed as the standard stroke" : `${d.ms} ms`}`;
        plots.hand.build();
        changed(true);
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
  el("path", { class: "wedge", d: `M${P.x},${P.y}L${ax.toFixed(1)},${ay.toFixed(1)}A78,78 0 0 1 ${bx.toFixed(1)},${by.toFixed(1)}Z` }, svg);
  rod(own.stopDeg, "ghost");
  rod(own.startDeg, "rod from");
  rod(stopDeg, "rod");
  get("dial").replaceChildren(svg);
}
