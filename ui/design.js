// Stroke designer (design.html): the forward stroke as a curve of rod rotation
// speed against time, drawn by dragging its points, and cast in the engine.
import "./header.js?v=b3c52c45a5";
import { strokeCurve, parseStroke, formatStroke, DESIGN_LIMITS } from "../src/design.js?v=40eebd8bd5";

const NS = "http://www.w3.org/2000/svg";
const el = (name, attrs = {}, parent = null) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.append(n);
  return n;
};
const get = (id) => document.getElementById(id);
const same = (a, b) => a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);

// ---- the engine ---------------------------------------------------------------
const frame = get("engine");
const engineURL = new URL("engine.html", location.href);
engineURL.search = "?tension=0&film=0&slow=0";
let engine = null; // the engine's probe (window.__cast), once it has loaded
let own = null; // the standard cast's own forward stroke
let pts = parseStroke(new URLSearchParams(location.search).get("stroke"));

frame.addEventListener("load", () => {
  const w = frame.contentWindow;
  if (!w.__cast) return;
  engine = w.__cast;
  const style = w.document.createElement("style");
  style.textContent =
    "#read,#controls,#panelbar,#film,#grip{visibility:hidden!important}#controls{bottom:0;height:0;left:0;right:0}#paused{top:8px;left:12px;transform:none}";
  w.document.head.append(style);
  w.dispatchEvent(new w.Event("resize"));
  own = engine.ownStroke();
  if (!pts) pts = own.points.map((p) => [...p]);
  engine.stroke = pts;
  build();
  get("slow").onclick = () => {
    const b = w.document.getElementById("slow");
    b.click();
    get("slow").setAttribute("aria-pressed", b.getAttribute("aria-pressed"));
  };
  get("cast").onclick = cast;
  get("standard").onclick = () => {
    pts = own.points.map((p) => [...p]);
    build();
    changed(true);
  };
  setInterval(readResult, 150);
  document.body.dataset.ready = "true";
});
frame.src = engineURL.href;

// ---- the cast's result ----------------------------------------------------------
let before = null;
const fmt = (r) => ({ tip: r.tip > 0.05 ? `${r.tip.toFixed(1)} m/s` : "–", lands: r.lands == null ? "–" : `${r.lands.toFixed(1)} m` });
function cast() {
  const r = engine.result;
  if (r.tip > 0.05) before = fmt(r);
  engine.stroke = pts;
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

// ---- the curve --------------------------------------------------------------------
const box = get("curve");
const X_MAX = DESIGN_LIMITS.ms, Y_MAX = DESIGN_LIMITS.dps;
let plot = null; // geometry and the nodes that change as the curve does

function build() {
  if (!own || !pts) return;
  const W = Math.max(280, Math.round(box.clientWidth));
  const H = W < 520 ? 280 : 300;
  const m = { l: 56, r: 18, t: 30, b: 50 };
  const sx = (ms) => m.l + (ms / X_MAX) * (W - m.l - m.r);
  const sy = (w) => H - m.b - (w / Y_MAX) * (H - m.t - m.b);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "group", "aria-label": "Rod rotation speed through the forward stroke" });
  for (let w = 200; w <= Y_MAX; w += 200) {
    el("line", { class: "grid", x1: sx(0), x2: sx(X_MAX), y1: sy(w), y2: sy(w) }, svg);
    el("text", { x: m.l - 8, y: sy(w) + 5, "text-anchor": "end" }, svg).textContent = w;
  }
  const xStep = W < 520 ? 200 : 100;
  for (let ms = 0; ms <= X_MAX; ms += xStep) {
    if (ms) el("line", { class: "grid", x1: sx(ms), x2: sx(ms), y1: sy(0), y2: sy(Y_MAX) }, svg);
    el("text", { x: sx(ms), y: H - m.b + 20, "text-anchor": "middle" }, svg).textContent = ms;
  }
  el("text", { x: m.l - 8, y: m.t - 12, "text-anchor": "end" }, svg).textContent = "°/s";
  el("text", { x: sx(X_MAX), y: H - 8, "text-anchor": "end" }, svg).textContent = W < 520 ? "ms into the stroke" : "milliseconds from the start of the stroke";
  el("line", { class: "axis", x1: sx(0), x2: sx(X_MAX), y1: sy(0), y2: sy(0) }, svg);
  el("line", { class: "axis", x1: sx(0), x2: sx(0), y1: sy(0), y2: sy(Y_MAX) }, svg);
  // The standard cast's own stroke, and which line is which.
  el("path", { class: "ghost", d: "M" + own.samples.map(([t, w]) => `${sx(t).toFixed(1)},${sy(w).toFixed(1)}`).join("L") }, svg);
  const lx = sx(X_MAX) - 158;
  el("path", { class: "ghost", d: `M${lx},${m.t + 8}h30` }, svg);
  el("text", { x: lx + 38, y: m.t + 13 }, svg).textContent = "Standard cast";
  el("path", { class: "line", d: `M${lx},${m.t + 32}h30` }, svg);
  el("text", { class: "own-label", x: lx + 38, y: m.t + 37 }, svg).textContent = "This stroke";
  const area = el("path", { class: "area" }, svg);
  const line = el("path", { class: "line" }, svg);
  const handles = pts.map((_, i) => {
    const stop = i === pts.length - 1;
    const g = el("g", { class: stop ? "handle stop" : "handle", tabindex: 0, role: "slider" }, svg);
    el("circle", { class: "hit", r: 22 }, g);
    el("circle", { class: "ring", r: 14 }, g);
    if (stop) el("rect", { class: "dot", x: -6, y: -11, width: 12, height: 22, rx: 2 }, g);
    else el("circle", { class: "dot", r: 8 }, g);
    g.addEventListener("pointerdown", (e) => grab(e, i, g));
    g.addEventListener("keydown", (e) => nudge(e, i));
    g.addEventListener("keyup", () => changed(true));
    return g;
  });
  box.replaceChildren(svg);
  plot = { svg, W, H, m, sx, sy, area, line, handles };
  paint();
}

// Move point i, kept between its neighbours and inside the plot.
function move(i, ms, dps) {
  const stop = i === pts.length - 1;
  const lo = (i ? pts[i - 1][0] : 0) + DESIGN_LIMITS.gap;
  const hi = stop ? X_MAX : pts[i + 1][0] - DESIGN_LIMITS.gap;
  pts[i][0] = Math.round(Math.min(hi, Math.max(lo, ms)));
  pts[i][1] = stop ? 0 : Math.round(Math.min(Y_MAX, Math.max(0, dps)));
  paint();
  changed(false);
}
function grab(e, i, g) {
  e.preventDefault();
  g.focus();
  g.setPointerCapture(e.pointerId);
  g.classList.add("dragging");
  const { sx, sy } = plot;
  // Where in the handle it was taken, so it does not jump to the pointer.
  const dx = e.clientX - sx(pts[i][0]), dy = e.clientY - sy(pts[i][1]);
  const span = { x: sx(X_MAX) - sx(0), y: sy(0) - sy(Y_MAX) };
  const onMove = (ev) => move(i, ((ev.clientX - dx - sx(0)) / span.x) * X_MAX, ((sy(0) - (ev.clientY - dy)) / span.y) * Y_MAX);
  const done = () => {
    g.classList.remove("dragging");
    g.removeEventListener("pointermove", onMove);
    g.removeEventListener("pointerup", done);
    g.removeEventListener("pointercancel", done);
    changed(true);
  };
  g.addEventListener("pointermove", onMove);
  g.addEventListener("pointerup", done);
  g.addEventListener("pointercancel", done);
}
function nudge(e, i) {
  const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
  if (!step) return;
  e.preventDefault();
  move(i, pts[i][0] + step[0], pts[i][1] + step[1]);
}

// The engine casts what is drawn; the address carries it once a change is finished.
function changed(settled) {
  if (engine) engine.stroke = pts;
  if (!settled) return;
  const url = new URL(location.href);
  if (same(pts, own.points)) url.searchParams.delete("stroke");
  else url.searchParams.set("stroke", formatStroke(pts));
  history.replaceState(null, "", url.pathname + url.search.replace(/%3A/g, ":").replace(/%2C/g, ","));
}

function paint() {
  const { sx, sy, area, line, handles } = plot;
  const c = strokeCurve(pts);
  let d = "";
  const N = 120;
  for (let k = 0; k <= N; k++) {
    const t = (c.T * k) / N;
    d += `${k ? "L" : "M"}${sx(t * 1000).toFixed(1)},${sy(c.w(t)).toFixed(1)}`;
  }
  line.setAttribute("d", d);
  area.setAttribute("d", `${d}L${sx(c.T * 1000).toFixed(1)},${sy(0)}L${sx(0)},${sy(0)}Z`);
  handles.forEach((g, i) => {
    const stop = i === pts.length - 1;
    g.setAttribute("transform", `translate(${sx(pts[i][0]).toFixed(1)},${sy(pts[i][1]).toFixed(1)})`);
    g.setAttribute("aria-label", stop ? "The stop" : `Point ${i + 1} of ${pts.length - 1}`);
    g.setAttribute("aria-valuenow", stop ? pts[i][0] : pts[i][1]);
    g.setAttribute("aria-valuetext", stop ? `${pts[i][0]} milliseconds` : `${pts[i][1]} degrees a second at ${pts[i][0]} milliseconds`);
  });
  const stopDeg = Math.max(own.lowDeg, own.startDeg - c.arc);
  get("arc").textContent = `${(own.startDeg - stopDeg).toFixed(0)}°`;
  get("time").textContent = `${Math.round(c.T * 1000)} ms`;
  get("peak").innerHTML = `${c.peak.toFixed(0)}°/s <small>${Math.round((100 * c.peakAt) / c.T)}% in</small>`;
  dial(stopDeg);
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

new ResizeObserver(() => {
  if (plot && Math.round(box.clientWidth) !== plot.W) build();
}).observe(box);
