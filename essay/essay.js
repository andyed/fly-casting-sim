// The casting essay's live figures and charts. Live figures run the model in
// src/ (the same code as the casting sim); charts draw figures.json,
// written by scripts/figures.mjs from the same model, where every
// comparison runs over fifteen strokes.

import { makeRig, step, layOut, findLoop, lineOutOf, lineProps, DEFAULTS } from '../src/rodline.js?v=81abe73c75';
import { standardCast, standardStart } from '../src/standard.js?v=1143afd899';
import { drawScene, fitView, rampColor, T_LO, T_HI } from '../src/scene.js?v=afd0df5e1e';

// x0: the standard cast's back cast reaches 12.9 m behind the caster.
const WORLD = { x0: -13.5, x1: 16.5, y1: 6.8 };
const BIN = 0.15; // m of line per strip row
const STRIP_BINS = 84; // 12.6 m of line
const STRIP_FRAMES = 240; // 4 s
// Five rods: the model's stiffness profile scaled (figures.mjs, section 3).
const EIS = [0.25, 0.5, 1, 2, 4];
const EI_BUTT = 29.7; // N·m², the model rod's EI at the top of the grip
const eiName = (s) => (s === 1 ? 'the model’s rod' : `${{ 0.25: '¼', 0.5: '½', 2: '2', 4: '4' }[s]}× as stiff`);
const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–');
const signed = (v, d = 1) => `${v >= 0 ? '+' : '−'}${fmt(Math.abs(v), d)}`;
const pct = (v) => `${Math.round(v * 100)}%`;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = () => innerWidth < 560;

// ---- live figures -----------------------------------------------------------

class CastFigure {
  constructor(el, cfg) {
    this.el = el;
    this.cfg = { world: WORLD, ...cfg };
    this.stage = el.querySelector('canvas.stage');
    this.stripCv = el.querySelector('canvas.strip');
    this.out = el.querySelector('output');
    this.slow = el.querySelector('[data-act="slow"]')?.getAttribute('aria-pressed') === 'true';
    this.ghosts = new Map(cfg.ghosts || []); // label -> landing x, kept across casts
    this.running = false;
    this.visible = false;
    this.played = false;
    this.acc = 0;
    // One button: Cast when idle, Pause while the cast runs, Resume when held.
    // Selecting the picture does the same while a cast is under way.
    this.paused = false;
    this.playBtn = el.querySelector('[data-act="play"]');
    this.playBtn.addEventListener('click', () => (this.running ? this.togglePause() : this.play()));
    this.stage.addEventListener('click', () => this.running && this.togglePause());
    const slowBtn = el.querySelector('[data-act="slow"]');
    if (slowBtn) {
      slowBtn.addEventListener('click', () => {
        this.slow = !this.slow;
        slowBtn.setAttribute('aria-pressed', String(this.slow));
      });
    }
    this.reset();
    new IntersectionObserver((es) => {
      this.visible = es[0].isIntersecting;
      // Each figure plays once on its own when it first comes into view.
      if (this.visible && !this.played && !reduced) this.play();
      if (this.visible) this.tick();
    }, { threshold: 0.35 }).observe(el);
    addEventListener('resize', () => this.draw());
  }

  reset() {
    this.rig = makeRig(this.cfg.rig());
    // The standard cast picks up with the tip at the water: lay the line out
    // from its start pose, as scripts/figures.mjs does.
    this.hand0 = standardStart(this.rig.o.hand, lineOutOf(this.rig));
    this.rig.hand = { ...this.hand0 };
    layOut(this.rig);
    const hold = () => this.hand0;
    // 90 frames, as scripts/figures.mjs, so readouts match the prose.
    for (let f = 0; f < 90; f++) step(this.rig, 1 / 60, hold);
    this.tipX0 = this.rig.x[this.rig.tip];
    this.at = hold;
    this.trail = [];
    this.loops = [];
    this.lastLoop = null;
    this.loopNode = -1;
    if (this.stripCv) {
      this.kymo = new ImageData(STRIP_FRAMES, STRIP_BINS);
      for (let i = 0; i < this.kymo.data.length; i += 4) this.kymo.data.set([11, 11, 14, 255], i);
    }
    this.draw();
  }

  play() {
    this.played = true;
    this.reset();
    const t0 = this.rig.time + 0.05;
    const c = standardCast(t0, this.rig.o.hand, { lineOut: lineOutOf(this.rig) });
    // Runs as long as scripts/figures.mjs does (the line is still creeping at
    // 1.3 s), so the readouts match figures.json.
    this.cast = { t0, stop: c.stops.fwd, end: c.end + 1.5 };
    this.at = (t) => (t < t0 ? this.hand0 : c.at(t));
    this.running = true;
    this.paused = false;
    this.showPlayState();
    if (this.out) this.out.innerHTML = '&nbsp;';
    this.tick();
  }

  togglePause() {
    this.paused = !this.paused;
    this.showPlayState();
    if (!this.paused) this.tick();
  }

  showPlayState() {
    this.playBtn.textContent = !this.running ? '▶ Cast' : this.paused ? '▶ Resume' : '❚❚ Pause';
    this.stage.style.cursor = this.running ? 'pointer' : '';
  }

  tick() {
    if (this.raf) return;
    let last = performance.now();
    const frame = (now) => {
      this.raf = 0;
      if (!this.running || !this.visible || this.paused) return; // offscreen figures pause
      const dt = 1 / 60;
      this.acc += Math.min(0.05, (now - last) / 1000) * (this.slow ? 0.25 : 1);
      last = now;
      let n = 0;
      while (this.acc >= dt && n < 3) {
        this.advance(dt);
        this.acc -= dt;
        n++;
      }
      if (n === 3) this.acc = 0;
      this.draw();
      if (this.rig.time >= this.cast.end) {
        this.running = false;
        this.showPlayState();
        this.finish();
        if (this.cfg.loop) setTimeout(() => this.visible && this.play(), 1500);
        return;
      }
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  advance(dt) {
    const r = this.rig;
    const since = r.time - this.cast.stop;
    r.lineHand = this.cfg.lineHand ? this.cfg.lineHand(since) : 'hold';
    step(r, dt, this.at);
    this.trail.push({ t: r.time, x: r.x[r.tip], y: r.y[r.tip] });
    if (!this.cfg.trailAll) while (this.trail.length && r.time - this.trail[0].t > 1) this.trail.shift();
    // Loop speed against the fly leg's horizontal speed, after the forward stop.
    const L = since > 0 && since < 1 ? findLoop(r, 1) : -1;
    this.loopNode = L;
    if (L > 0) {
      let s = 0;
      for (let i = L; i < r.n; i++) s += r.vx[i];
      const leg = s / (r.n - L);
      if (this.lastLoop) {
        const lv = (r.x[L] - this.lastLoop.x) / (r.time - this.lastLoop.t);
        if (leg > 3 && Number.isFinite(lv) && Math.abs(lv) < 60) this.loops.push({ loop: lv, leg });
      }
      this.lastLoop = { t: r.time, x: r.x[L] };
    } else this.lastLoop = null;
    if (this.kymo) this.pushStrip();
    if (this.cfg.live) this.cfg.live(this);
  }

  // Strip: time runs left to right (newest column at the right), distance
  // out from the rod tip runs up, as in Figure 2b.
  pushStrip() {
    const { width: w, height: h, data } = this.kymo;
    for (let y = 0; y < h; y++) data.copyWithin(y * w * 4, y * w * 4 + 4, (y + 1) * w * 4);
    const r = this.rig;
    const L = findLoop(r, r.hand.a > Math.PI / 2 ? -1 : 1);
    let k = r.tip;
    let s0 = 0;
    let loopBin = -1;
    let flyBin = -1;
    for (let b = 0; b < h; b++) {
      const mid = (b + 0.5) * BIN;
      while (k < r.n - 1 && s0 + r.segLen[k] < mid) {
        s0 += r.segLen[k];
        k++;
        if (k === L) loopBin = b;
      }
      const past = k >= r.n - 1;
      if (past && flyBin < 0) flyBin = b;
      const i = ((h - 1 - b) * w + (w - 1)) * 4;
      if (past) data.set([11, 11, 14, 255], i);
      else {
        const [rr, g, bb] = rampColor(r.tension[k]);
        data.set([rr, g, bb, 255], i);
      }
    }
    const mark = (b, c) => {
      for (const bb of [b, b + 1]) if (bb >= 0 && bb < h) data.set(c, ((h - 1 - bb) * w + (w - 1)) * 4);
    };
    if (flyBin >= 0) mark(flyBin, [240, 226, 160, 255]);
    if (loopBin >= 0) mark(loopBin, [255, 255, 255, 255]);
  }

  finish() {
    const res = this.result();
    if (this.cfg.ghostLabel) {
      this.ghosts.set(this.cfg.ghostLabel(), this.rig.x[this.rig.n - 1]);
      this.draw();
    }
    if (this.cfg.done && this.out) this.out.innerHTML = this.cfg.done(res);
  }

  result() {
    const r = this.rig;
    const past = r.x[r.n - 1] - r.x[r.tip];
    const ratios = this.loops.map((l) => l.loop / l.leg).sort((a, b) => a - b);
    return {
      past,
      out: lineOutOf(r),
      straight: past / (lineOutOf(r) + r.o.leader),
      ratio: ratios.length ? ratios[Math.floor(ratios.length / 2)] : NaN,
    };
  }

  draw() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const cv = this.stage;
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr)) cv.width = Math.round(w * dpr);
    if (cv.height !== Math.round(h * dpr)) cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const view = fitView(this.cfg.world, w, h);
    // Ghost labels that would collide go up a row.
    const gs = [...this.ghosts].map(([label, x]) => ({ label, x })).sort((a, b) => a.x - b.x);
    let lastPx = -1e9;
    let row = 0;
    for (const g of gs) {
      const px = view.ox + g.x * view.s;
      row = px - lastPx < 70 ? row + 1 : 0;
      g.row = row;
      lastPx = px;
    }
    drawScene(ctx, this.rig, view, {
      trail: this.trail,
      trailAll: this.cfg.trailAll,
      loopNode: this.cfg.ring ? this.loopNode : -1,
      ruler: { x0: this.tipX0, step: narrow() ? 4 : 2, max: 16 },
      ghosts: gs,
    });
    if (this.stripCv && this.kymo) this.drawStrip(dpr);
  }

  drawStrip(dpr) {
    const sc = this.stripCv;
    const sw = sc.clientWidth;
    const sh = sc.clientHeight;
    if (!sw || !sh) return;
    if (sc.width !== Math.round(sw * dpr)) sc.width = Math.round(sw * dpr);
    if (sc.height !== Math.round(sh * dpr)) sc.height = Math.round(sh * dpr);
    const sctx = sc.getContext('2d');
    const tmp = this.tmp || (this.tmp = document.createElement('canvas'));
    tmp.width = this.kymo.width;
    tmp.height = this.kymo.height;
    tmp.getContext('2d').putImageData(this.kymo, 0, 0);
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.imageSmoothingEnabled = false;
    sctx.drawImage(tmp, 0, 0, sc.width, sc.height);
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Labels on dark plates, so the brightest columns can't wash them out.
    sctx.font = '600 15px system-ui, sans-serif';
    sctx.textBaseline = 'top';
    const plate = (text, x, y, right) => {
      const tw = sctx.measureText(text).width;
      const x0 = right ? x - tw - 8 : x;
      sctx.fillStyle = 'rgba(11,11,14,0.88)';
      sctx.fillRect(x0, y, tw + 8, 21);
      sctx.fillStyle = '#EDEDF2';
      sctx.fillText(text, x0 + 4, y + 3);
    };
    plate(`${fmt(STRIP_BINS * BIN, 1)} m`, 4, 4, false);
    plate('rod tip', 4, sh - 25, false);
    plate('now', sw - 4, 4, true);
  }
}

// Let go d seconds after the forward stop, for len seconds.
const shootWindow = (d, len = 0.3) => (s) => (s > d && s < d + len ? 'shoot' : 'hold');
const landed = (res) => `Fly landed <b>${fmt(res.past)} m</b> past the tip · line and leader <b>${pct(res.straight)}</b> straight`;

function setupFigures(F) {
  const q = (id) => document.getElementById(id);

  // Figure 0: the whole cast, on a loop.
  new CastFigure(q('w-hero'), {
    rig: () => ({}),
    world: { ...WORLD, x1: 17.5 },
    // As the sim's Demo: let go 0.1 to 0.3 s after the stop.
    lineHand: shootWindow(0.1, 0.2),
    loop: true,
    done: (res) => `Line out after the shoot: <b>${fmt(res.out)} m</b> · fly landed <b>${fmt(res.past)} m</b> past the tip`,
  });

  // Figure 1: dry fly or bass bug.
  const flyEl = q('w-fly');
  let fly = 'dry';
  const flyFig = new CastFigure(flyEl, {
    rig: () => (fly === 'bug' ? { flyMass: 0.001, flyCdA: 2e-4 } : {}),
    // The line is let go after the stop. Held, this stroke lays either fly
    // out to the end of the line and the two land together; distance only
    // separates them once line can shoot.
    world: { ...WORLD, x1: 18 },
    lineHand: shootWindow(0.1),
    ghostLabel: () => (fly === 'bug' ? '1 g' : '0.1 g'),
    done: landed,
  });
  for (const b of flyEl.querySelectorAll('[data-fly]')) {
    b.addEventListener('click', () => {
      fly = b.dataset.fly;
      for (const o of flyEl.querySelectorAll('[data-fly]')) o.setAttribute('aria-pressed', String(o === b));
      flyFig.play();
    });
  }

  // Figure 2: the wave, with the tension strip and the loop ringed.
  new CastFigure(q('w-wave'), {
    rig: () => ({}),
    ring: true,
    live: (f) => {
      const l = f.loops[f.loops.length - 1];
      if (l && f.out) f.out.innerHTML = `Loop at <b>${fmt(l.loop / l.leg, 2)}×</b> the fly leg’s speed · loop ${fmt(l.loop)} m/s, fly leg ${fmt(l.leg)} m/s`;
    },
    done: (res) => `Loop ran at <b>${fmt(res.ratio, 2)}×</b> the fly leg’s speed (median, this cast)`,
  });

  // Figure 3: rod stiffness, with the tip's whole path kept.
  const rodEl = q('w-rod');
  const eiIn = rodEl.querySelector('[data-param="ei"]');
  const eiLabel = q('ei-v');
  const showEi = () => {
    const s = EIS[+eiIn.value];
    eiLabel.textContent = `${eiName(s)} (butt ${Math.round(EI_BUTT * s)} N·m²)`;
  };
  showEi();
  const rodFig = new CastFigure(rodEl, {
    rig: () => ({ eiScale: EIS[+eiIn.value] }),
    trailAll: true,
    ghostLabel: () => (EIS[+eiIn.value] === 1 ? 'model' : `${EIS[+eiIn.value]}×`),
    done: landed,
  });
  eiIn.addEventListener('input', showEi);
  eiIn.addEventListener('change', () => rodFig.play());

  // Figure 4: when to let go, against the same stroke with no shoot.
  const shEl = q('w-shoot');
  const dIn = shEl.querySelector('[data-param="delay"]');
  const dLabel = q('delay-v');
  const dText = (d) => (Math.abs(d) < 1e-9 ? 'at the stop' : `${signed(d, 2)} s`);
  const showD = () => {
    dLabel.textContent = dText(+dIn.value);
  };
  showD();
  const heldX = F.base.flyX;
  const heldPast = F.base.past;
  const shFig = new CastFigure(shEl, {
    rig: () => ({}),
    world: { ...WORLD, x1: 19 },
    ghosts: [['no shoot', heldX]],
    lineHand: (s) => shootWindow(+dIn.value)(s),
    ghostLabel: () => dText(+dIn.value),
    done: (res) => `Shot <b>${fmt(res.out - 9)} m</b> of line · fly landed <b>${signed(res.past - heldPast)} m</b> against no shoot · line and leader <b>${pct(res.straight)}</b> straight`,
  });
  dIn.addEventListener('input', showD);
  dIn.addEventListener('change', () => shFig.play());
}

// ---- charts -------------------------------------------------------------------

const NS = 'http://www.w3.org/2000/svg';
function el(tag, attrs = {}, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}

// Charts are drawn at the host's CSS width, so 15 px text stays 15 px on a
// phone. A chart is a function of width; all are redrawn on resize.
const charts = [];
function addChart(host, fn) {
  charts.push({ host, fn });
}
function renderCharts() {
  for (const { host, fn } of charts) {
    const W = Math.max(300, Math.round(host.clientWidth));
    if (host.dataset.w === String(W)) continue;
    host.dataset.w = String(W);
    host.replaceChildren(fn(W));
  }
}

// A small x/y chart. x/y: { min, max, log, ticks, fmt, label }. series:
// [{ pts: [[x, y]], cls, dots, line, r }]. Labels are ink; colour marks data.
// vlines: [{ x, label, row }] are events on the time axis: a dashed vertical
// line with its label above the plot, on row 0 or 1 so neighbours don't collide
// (pass `top` to make room for the rows).
function xy(W, { x, y, series = [], bars = [], shade, rings = [], notes = [], refs = [], vlines = [], aria, height, top }) {
  const H = height || (W < 500 ? 250 : 270);
  const m = { l: 78, r: 20, t: top || 26, b: 52 };
  const sx = (v) => {
    const t = x.log ? (Math.log(v) - Math.log(x.min)) / (Math.log(x.max) - Math.log(x.min)) : (v - x.min) / (x.max - x.min);
    return m.l + t * (W - m.l - m.r);
  };
  const sy = (v) => H - m.b - ((v - y.min) / (y.max - y.min)) * (H - m.t - m.b);
  const svg = el('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': aria });
  if (shade) {
    svg.append(el('rect', { class: 'shade', x: sx(shade.x0), y: m.t, width: sx(shade.x1) - sx(shade.x0), height: H - m.t - m.b }));
    // Label at the foot of the band, clear of the data.
    if (shade.label) svg.append(el('text', { class: 'note', x: (sx(shade.x0) + sx(shade.x1)) / 2, y: H - m.b - 8, 'text-anchor': 'middle' }, shade.label));
  }
  for (const t of y.ticks) {
    svg.append(el('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: sy(t), y2: sy(t) }));
    svg.append(el('text', { class: 'tick', x: m.l - 8, y: sy(t) + 5, 'text-anchor': 'end' }, (y.fmt || String)(t)));
  }
  svg.append(el('line', { class: 'axis', x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b }));
  const xt = W < 480 && x.ticksNarrow ? x.ticksNarrow : x.ticks;
  for (const t of xt) svg.append(el('text', { class: 'tick', x: sx(t), y: H - m.b + 20, 'text-anchor': 'middle' }, (x.fmt || String)(t)));
  svg.append(el('text', { class: 'axis-label', x: (m.l + W - m.r) / 2, y: H - 8, 'text-anchor': 'middle' }, x.label));
  // Y title horizontal, above the plot, clear of the tick numbers.
  svg.append(el('text', { class: 'axis-label', x: 8, y: 15 }, y.label));
  for (const r of refs) {
    svg.append(el('line', { class: 'line s-ref', x1: m.l, x2: W - m.r, y1: sy(r.y), y2: sy(r.y) }));
    svg.append(el('text', { class: 'note', x: W - m.r, y: sy(r.y) - 7, 'text-anchor': 'end' }, r.label));
  }
  for (const b of bars) svg.append(el('line', { class: 'range', x1: sx(b.x), x2: sx(b.x), y1: sy(b.lo), y2: sy(b.hi) }));
  for (const s of series) {
    const pts = s.pts.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (s.line !== false) svg.append(el('polyline', { class: `line ${s.cls}`, points: pts.map((p) => `${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join(' ') }));
    if (s.dots) for (const p of pts) svg.append(el('circle', { class: `dot ${s.cls}`, cx: sx(p[0]), cy: sy(p[1]), r: s.r || 4.5 }));
  }
  for (const r of rings) svg.append(el('circle', { class: 'ring', cx: sx(r.x), cy: sy(r.y), r: 9 }));
  for (const v of vlines) {
    svg.append(el('line', { class: 'vline', x1: sx(v.x), x2: sx(v.x), y1: m.t - (v.row ? 4 : 22), y2: H - m.b }));
    if (v.label) svg.append(el('text', { class: 'note', x: sx(v.x), y: m.t - (v.row ? 8 : 26), 'text-anchor': 'middle' }, v.label));
  }
  for (const n of notes) svg.append(el('text', { class: 'note', x: sx(n.x) + (n.dx || 0), y: sy(n.y) + (n.dy || 0), 'text-anchor': n.anchor || 'start' }, n.text));
  return svg;
}

function setupCharts(F) {
  const q = (id) => document.getElementById(id);

  // 1b: what the rod moves, in grams.
  {
    const o = DEFAULTS;
    const mass = (c0, c1) => {
      let m = 0;
      const dc = 0.005;
      for (let c = c0; c < c1; c += dc) m += lineProps(o, c + dc / 2)[0] * dc;
      return m * 1000;
    };
    const rows = [
      ['Fly line, 9 m out', mass(0, o.lineOut), ''],
      ['Leader, 2.7 m', mass(-o.leader, 0), 'dim'],
      ['Bass bug', 1, 'dim'],
      ['Dry fly', 0.1, 'dim'],
    ];
    addChart(q('c-mass'), (W) => {
      const rowH = 40;
      const stack = W < 480; // labels above the bars on a phone
      const lw = stack ? 0 : 150;
      const per = rowH + (stack ? 20 : 0);
      const H = rows.length * per + 40;
      const svg = el('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': 'Masses the rod moves' });
      const max = 10;
      const sx = (g) => lw + 8 + (g / max) * (W - lw - 80);
      rows.forEach(([label, g, cls], i) => {
        const y0 = 8 + i * per + (stack ? 20 : 0);
        svg.append(el('text', { class: 'end', x: stack ? lw + 8 : lw, y: stack ? y0 - 4 : y0 + 21, 'text-anchor': stack ? 'start' : 'end' }, label));
        svg.append(el('rect', { class: `bar ${cls}`, x: lw + 8, y: y0 + 6, width: Math.max(2, sx(g) - lw - 8), height: rowH - 16, rx: 3 }));
        svg.append(el('text', { class: 'tick', x: sx(g) + 8, y: y0 + 23 }, g < 1 ? `${fmt(g, 2)} g` : `${fmt(g, 1)} g`));
      });
      svg.append(el('line', { class: 'axis', x1: lw + 8, x2: sx(max), y1: H - 24, y2: H - 24 }));
      for (const t of [0, 5, 10]) svg.append(el('text', { class: 'tick', x: sx(t), y: H - 6, 'text-anchor': 'middle' }, `${t} g`));
      return svg;
    });
  }

  // 2b: the whole cast's tension map, with the loop's position.
  {
    const wrap = q('c-kymo').parentElement;
    const K = F.base.kymo;
    const rows = STRIP_BINS;
    const draw = () => {
      const cv = q('c-kymo');
      const dpr = Math.min(2, devicePixelRatio || 1);
      const W = wrap.clientWidth;
      const H = Math.round(W >= 640 ? W * 0.36 : W * 0.75);
      cv.style.height = `${H}px`;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const m = { l: 56, r: 12, t: 12, b: 44 };
      ctx.fillStyle = '#0B0B0E';
      ctx.fillRect(0, 0, W, H);
      const pw = (W - m.l - m.r) / K.length;
      const ph = (H - m.t - m.b) / rows;
      for (let f = 0; f < K.length; f++) {
        for (let b = 0; b < rows; b++) {
          const v = K[f][b];
          if (v == null || v < 0) continue;
          const [r, g, bl] = rampColor(v);
          ctx.fillStyle = `rgb(${r | 0},${g | 0},${bl | 0})`;
          ctx.fillRect(m.l + f * pw, H - m.b - (b + 1) * ph, Math.ceil(pw), Math.ceil(ph));
        }
      }
      const Y = (s) => H - m.b - (s / BIN) * ph;
      const X = (f) => m.l + (f + 0.5) * pw;
      // Half the fly leg's median speed, from the forward stop, for comparison.
      const f0 = F.base.frameStop;
      const half = F.base.legMedian / 2; // m/s
      const top = rows * BIN;
      const fEnd = Math.min(K.length - 1, f0 + (top / half) * 60);
      ctx.strokeStyle = '#EDEDF2';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(X(f0), Y(0));
      ctx.lineTo(X(fEnd), Y(Math.min(top, ((fEnd - f0) / 60) * half)));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(X(f0), m.t);
      ctx.lineTo(X(f0), H - m.b);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffffff';
      F.base.loopS.forEach((sl, f) => {
        if (sl == null) return;
        ctx.beginPath();
        ctx.arc(X(f), Y(sl), W < 500 ? 1.8 : 2.4, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.font = '600 15px system-ui, sans-serif';
      ctx.textBaseline = 'alphabetic';
      const plate = (t, x, y, align = 'left') => {
        const tw = ctx.measureText(t).width;
        const x0 = align === 'right' ? x - tw - 8 : x;
        ctx.fillStyle = 'rgba(11,11,14,0.88)';
        ctx.fillRect(x0, y - 15, tw + 8, 21);
        ctx.fillStyle = '#EDEDF2';
        ctx.textAlign = 'left';
        ctx.fillText(t, x0 + 4, y);
      };
      plate('forward stop', X(f0) - 6, m.t + 18, 'right');
      // The half-speed label sits beside the dashed line's middle.
      const midF = f0 + (fEnd - f0) / 2;
      plate('½ fly leg', X(midF) + 10, Y(((midF - f0) / 60) * half) + 6);
      ctx.fillStyle = '#B9BCC8';
      ctx.textAlign = 'center';
      const stepS = W < 500 ? 2 : 1;
      for (let s = 0; s <= K.length / 60; s += stepS) ctx.fillText(`${s} s`, m.l + s * 60 * pw, H - m.b + 20);
      ctx.fillText('time from the start of the cast', (m.l + W - m.r) / 2, H - 6);
      ctx.textAlign = 'right';
      for (const d of [0, 4, 8, 12]) ctx.fillText(`${d} m`, m.l - 8, Y(d) + 5);
    };
    draw();
    addEventListener('resize', draw);
    // Tension key, under the map.
    const key = q('k-tension');
    const stops = [];
    for (let i = 0; i <= 10; i++) {
      const T = T_LO * Math.pow(T_HI / T_LO, i / 10);
      const [r, g, b] = rampColor(T);
      stops.push(`rgb(${r | 0},${g | 0},${b | 0}) ${i * 10}%`);
    }
    key.innerHTML = `<span>tension, log</span><span>${T_LO} N</span><i style="background:linear-gradient(90deg,${stops.join(',')})"></i><span>${T_HI} N</span>`;
  }

  // 2c: loop speed over fly-leg speed, against one half.
  {
    const S = F.base.series;
    const pts = [];
    S.t.forEach((t, i) => {
      if (S.loopV[i] != null && S.legV[i] > 3) pts.push([t, S.loopV[i] / S.legV[i]]);
    });
    addChart(q('c-ratio'), (W) =>
      xy(W, {
        aria: 'Loop speed over fly leg speed after the forward stop',
        x: { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1], ticksNarrow: [0, 0.5, 1], fmt: (v) => `${v} s`, label: 'time after the forward stop' },
        y: { min: 0, max: 1.2, ticks: [0, 0.25, 0.5, 0.75, 1], fmt: (v) => v.toFixed(2), label: 'loop speed ÷ fly leg speed' },
        refs: [{ y: 0.5, label: 'one half' }],
        series: [{ pts: pts.filter((p) => p[1] >= 0 && p[1] <= 1.2), cls: 's-main', line: false, dots: true, r: 3.5 }],
        notes: [{ x: 0.02, y: 1.08, text: `median ${fmt(F.base.ratioMedian, 2)}` }],
      }),
    );
  }

  // 3b: where the fly lands, by rod stiffness, over fifteen strokes.
  {
    const rows = F.stiffness;
    addChart(q('c-stiff'), (W) =>
      xy(W, {
        aria: 'Landing distance by rod stiffness, over fifteen strokes',
        x: { min: 0.19, max: 5.4, log: true, ticks: EIS, fmt: (v) => `${{ 0.25: '¼', 0.5: '½' }[v] ?? v}×`, label: W < 480 ? 'stiffness, × the model’s rod (log)' : 'rod stiffness, as a multiple of the model’s rod (log scale)' },
        y: { min: 4, max: 12, ticks: [4, 6, 8, 10, 12], fmt: (v) => `${v} m`, label: 'fly lands past the tip' },
        bars: rows.map((r) => ({ x: r.eiScale, lo: r.pastLo, hi: r.pastHi })),
        series: [{ pts: rows.map((r) => [r.eiScale, r.past]), cls: 's-main', line: false, dots: true }],
        rings: [{ x: 1, y: rows.find((r) => r.eiScale === 1).past }],
        notes: [
          ...rows.map((r) => ({ x: r.eiScale, y: r.pastHi, dy: -10, anchor: 'middle', text: pct(r.straight) })),
          { x: 1, y: rows.find((r) => r.eiScale === 1).pastLo - 0.7, anchor: 'middle', text: 'the model’s rod' },
        ],
      }),
    );
  }

  // 3c: the solver: sag against rod steps.
  {
    const rows = F.solver;
    addChart(q('c-solver'), (W) =>
      xy(W, {
        aria: 'Rod sag against solver steps',
        x: { min: 0.8, max: 80, log: true, ticks: rows.map((r) => r.rodSubsteps), label: 'rod steps per line step, log scale' },
        y: { min: 0, max: 20, ticks: [0, 5, 10, 15, 20], fmt: (v) => `${v} cm`, label: 'sag held level' },
        series: [{ pts: rows.map((r) => [r.rodSubsteps, r.sag * 100]), cls: 's-main', dots: true }],
        rings: [{ x: 16, y: rows.find((r) => r.rodSubsteps === 16).sag * 100 }],
        notes: [{ x: 16, y: rows.find((r) => r.rodSubsteps === 16).sag * 100, dy: -16, anchor: 'middle', text: 'the model: 16' }],
      }),
    );
  }

  // 4b: shoot timing, over fifteen strokes.
  {
    const rows = F.shoot.rows;
    addChart(q('c-shoot'), (W) =>
      xy(W, {
        aria: 'Extra landing distance against when the line is let go, over fifteen strokes',
        x: { min: -0.12, max: 0.42, ticks: [-0.1, 0, 0.1, 0.2, 0.3, 0.4], ticksNarrow: [-0.1, 0, 0.2, 0.4], fmt: (v) => (v === 0 ? 'stop' : `${signed(v, 1)} s`), label: 'let go, from the forward stop' },
        y: { min: -12, max: 2, ticks: [-12, -9, -6, -3, 0], fmt: (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} m`, label: 'fly lands farther than with no shoot' },
        // The two let-go times with a mean gain (the caption says so; the band is too narrow for a label).
        shade: { x0: 0.1, x1: 0.15 },
        bars: rows.map((r) => ({ x: r.delay, lo: r.diffLo, hi: r.diffHi })),
        series: [{ pts: rows.map((r) => [r.delay, r.diff]), cls: 's-main', dots: true }],
        notes: [{ x: -0.1, y: rows[0].diff, dx: 12, dy: -10, text: 'collapsed' }],
      }),
    );
  }

  renderCharts();
  let rt = 0;
  addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(renderCharts, 120);
  });

  // Section 5 table.
  {
    const tb = q('t-unknown');
    const rows = [
      ...F.variants.map((v, i) => [v.name, v, i === 0]),
      ['Shoot 0.1 s after the stop', F.haul.without, false],
      ['Same shoot, with a 3 m/s haul', F.haul.with, false],
    ];
    for (const [name, v, isBase] of rows) {
      const tr = document.createElement('tr');
      const vs = isBase ? '—' : `${signed(v.diff)} m (${signed(v.diffLo)} to ${signed(v.diffHi)})`;
      tr.innerHTML = `<td>${name}</td><td class="num">${fmt(v.past)} m</td><td class="num">${vs}</td><td class="num">${isBase ? '—' : `${v.farther} of ${v.n}`}</td><td class="num">${pct(v.straight)}</td>`;
      tb.append(tr);
    }
    const note = document.createElement('tr');
    note.innerHTML = '<td colspan="5" class="small">Means over fifteen strokes; the bracket is the 10th to 90th percentile of the stroke-by-stroke difference.</td>';
    tb.append(note);
  }
}

// figures.json sits beside the page (essay/ in the repo).
// ---- section 3: the lever and the bend (lever.json, scripts/lever.mjs) ----------

function setupLever(Lv) {
  const q = (id) => document.getElementById(id);
  const S = Lv.base.series; // [t from RSP, bending tip speed, rigid lever tip speed, chord, butt rate]
  const E = Lv.base.events;
  const X0 = -0.5;
  const X1 = 0.15;
  const rows = S.filter((p) => p[0] >= X0 && p[0] <= X1);
  const xAxis = { min: X0, max: X1, ticks: [-0.4, -0.2, 0], fmt: (v) => (v === 0 ? '0' : `−${fmt(-v, 1)}`), label: 'time from rod-straight (RSP), s' };
  // Labels on two rows: MAV and MCL, and RSP and MCF, sit too close for one.
  const events = [
    { x: E.MAV.t, label: 'MAV', row: 0 },
    { x: E.MCL.t, label: 'MCL', row: 1 },
    { x: E.RSP.t, label: 'RSP', row: 0 },
    { x: E.MCF.t, label: 'MCF', row: 1 },
  ];
  const at = (t, k) => rows.reduce((b, p) => (Math.abs(p[0] - t) < Math.abs(b[0] - t) ? p : b), rows[0])[k];
  addChart(q('c-lever'), (W) =>
    xy(W, {
      aria: 'Tip speed of the bending rod and of the ideal rigid lever through the forward stroke, against time from rod-straight',
      height: W < 500 ? 300 : 320,
      top: 62,
      x: xAxis,
      y: { min: 0, max: 25, ticks: [0, 5, 10, 15, 20, 25], label: 'tip speed, m/s' },
      vlines: events,
      series: [
        { pts: rows.map((p) => [p[0], p[2]]), cls: 's-off' },
        { pts: rows.map((p) => [p[0], p[1]]), cls: 's-main' },
      ],
      notes: [
        { x: -0.3, y: at(-0.3, 2), dx: -8, dy: -12, anchor: 'end', text: 'rigid lever' },
        // Right of the peak, the one clear patch at phone width.
        { x: 0.03, y: 15, dx: 6, text: W < 500 ? 'rod' : 'bending rod' },
      ],
    }),
  );
  addChart(q('c-chord'), (W) =>
    xy(W, {
      aria: 'The rod’s chord length through the forward stroke, against time from rod-straight',
      height: 240,
      top: 62,
      x: xAxis,
      y: { min: 2.3, max: 2.8, ticks: [2.3, 2.4, 2.5, 2.6, 2.7, 2.8], fmt: (v) => v.toFixed(1), label: 'chord length, grip to tip, m' },
      vlines: events,
      series: [{ pts: rows.map((p) => [p[0], p[3]]), cls: 's-main' }],
    }),
  );

  // The table: Løvoll and Borger's four casts beside the model's fifteen strokes.
  const NAMES = {
    MAV: 'MAV: butt rotation peaks',
    MCL: 'MCL: deepest bend',
    'MAV/2': 'MAV/2: rotation at half its peak',
    RSP: 'RSP: rod straight',
    MCF: 'MCF: maximum counterflex',
    ILS: 'ILS: ideal rigid lever’s peak',
  };
  const span = (lo, hi, f) => (f(lo) === f(hi) ? f(lo) : `${f(lo)} to ${f(hi)}`);
  const tFmt = (v) => (Math.abs(v) < 5e-4 ? '0' : `${v < 0 ? '−' : '+'}${fmt(Math.abs(v), 3)}`);
  const lo = (a) => Math.min(...a);
  const hi = (a) => Math.max(...a);
  const tb = q('t-lever');
  for (const [k, name] of Object.entries(NAMES)) {
    const p = Lv.published[k];
    const m = Lv.family[k];
    const tr = document.createElement('tr');
    tr.innerHTML =
      `<td>${name}</td>` +
      `<td class="num">${span(lo(p.t), hi(p.t), tFmt)}</td><td class="num">${span(m.t.min, m.t.max, tFmt)}</td>` +
      `<td class="num">${span(lo(p.v), hi(p.v), (v) => fmt(v, 0))}</td><td class="num">${span(m.v.min, m.v.max, (v) => fmt(v, 1))}</td>` +
      `<td class="num">${p.pct ? span(lo(p.pct), hi(p.pct), (v) => fmt(v, 0)) : '–'}</td><td class="num">${m.pct ? span(m.pct.min, m.pct.max, (v) => fmt(v, 0)) : "–"}</td>`;
    tb.append(tr);
  }
}

// ---- section 2: tension at the loop against mu v^2 (loop-tension.json, scripts/loop-tension.mjs)
function setupLoopTension(LT) {
  const S = LT.base.series; // [t after the forward stop, T at the loop, mu v^2, v, sqrt(T/mu), distance out]
  const top = Math.ceil((Math.max(...S.map((p) => Math.max(p[1], p[2]))) * 1.15) / 0.04) * 0.04;
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += 0.04) ticks.push(Number(v.toFixed(2)));
  addChart(document.getElementById('c-looptension'), (W) =>
    xy(W, {
      aria: 'Tension at the loop and the line’s mass per metre times the feed speed squared, against time after the forward stop',
      x: { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1], ticksNarrow: [0, 0.5, 1], fmt: (v) => `${v} s`, label: 'time after the forward stop' },
      y: { min: 0, max: top, ticks, fmt: (v) => v.toFixed(2), label: 'tension at the loop, N' },
      series: [
        { pts: S.map((p) => [p[0], p[2]]), cls: 's-off' },
        { pts: S.map((p) => [p[0], p[1]]), cls: 's-main' },
      ],
      notes: [
        // In the clear band above the curves' dip.
        { x: 0.62, y: top * 0.9, anchor: 'middle', text: 'solid: the model' },
        { x: 0.62, y: top * 0.9, dy: 20, anchor: 'middle', text: 'dashed: μv²' },
      ],
    }),
  );
}

Promise.all([fetch('figures.json').then((r) => r.json()), fetch('lever.json').then((r) => r.json()), fetch('loop-tension.json').then((r) => r.json())])
  .then(([F, Lv, LT]) => {
    setupLever(Lv);
    setupLoopTension(LT);
    setupCharts(F);
    setupFigures(F);
  });
