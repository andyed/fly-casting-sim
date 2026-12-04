// Side-view drawing of a rig, shared by the essay's live figures: water,
// caster, line coloured by tension, fly, rod, and the rod tip's recent path.
// (The casting sim's own page keeps its drawing in main.js.)

export const T_LO = 0.01; // N, bottom of the tension colour scale
export const T_HI = 3;

// Tension → colour. Log scale, slate to teal to cream; luminance rises
// monotonically so line and strip read as one quantity. The slack end has to
// stay visible on the night background.
const RAMP = [
  [34, 52, 64],
  [16, 62, 82],
  [30, 132, 150],
  [127, 211, 227],
  [240, 226, 160],
  [255, 250, 235],
];
// The line in a side view has to read as the subject even when slack, so its
// slack end starts lighter than the strip's (critique 2026-12-03: the line was
// the least visible thing in the figure meant to show it).
const LINE_RAMP = [
  [98, 128, 142],
  [70, 140, 160],
  [60, 170, 190],
  [127, 211, 227],
  [240, 226, 160],
  [255, 250, 235],
];
export function lineColor(T) {
  return rampAt(LINE_RAMP, T);
}
export function rampColor(T) {
  return rampAt(RAMP, T);
}
function rampAt(RAMP, T) {
  const u = Math.min(1, Math.max(0, Math.log(Math.max(T, T_LO) / T_LO) / Math.log(T_HI / T_LO)));
  const f = u * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(f));
  const t = f - i;
  const a = RAMP[i];
  const b = RAMP[i + 1];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// Fit a world box into a canvas box (CSS px), the water line `pad` px above
// the bottom so a ruler fits under it.
export function fitView(world, w, h, pad = 26) {
  const s = Math.min(w / (world.x1 - world.x0), (h - pad) / world.y1);
  return {
    s,
    ox: (w - s * (world.x1 - world.x0)) / 2 - s * world.x0,
    oy: h - pad,
    w,
    h,
  };
}

export function drawScene(ctx, rig, view, { trail = [], trailS = 1, trailAll = false, loopNode = -1, bg = '#0B0B0E', ruler = null, ghosts = [] } = {}) {
  const { w, h } = view;
  const sx = (x) => view.ox + x * view.s;
  const sy = (y) => view.oy - y * view.s;
  const { x, y, tip, n, segDia, tension } = rig;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#0f1d24';
  ctx.fillRect(0, sy(0), w, h - sy(0));
  ctx.strokeStyle = '#2d5866';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, sy(0));
  ctx.lineTo(w, sy(0));
  ctx.stroke();

  // A metre ruler along the water, measured from the rod tip (readouts say
  // "past the tip"), and ghost landings from earlier casts.
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  if (ruler) {
    ctx.strokeStyle = '#4b6470';
    ctx.fillStyle = '#B9BCC8';
    for (let d = 0; d <= ruler.max; d += ruler.step) {
      const px = sx(ruler.x0 + d);
      if (px < 24 || px > w - 24) continue; // keep the label whole
      ctx.beginPath();
      ctx.moveTo(px, sy(0));
      ctx.lineTo(px, sy(0) + 5);
      ctx.stroke();
      if (h - sy(0) > 22) ctx.fillText(d === 0 ? 'tip' : `${d} m`, px, sy(0) + 6);
    }
  }
  for (const g of ghosts) {
    const px = sx(g.x);
    ctx.strokeStyle = '#efe9dc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, sy(0) - 14);
    ctx.lineTo(px, sy(0) + 2);
    ctx.stroke();
    ctx.fillStyle = '#EDEDF2';
    ctx.textBaseline = 'bottom';
    ctx.fillText(g.label, px, sy(0) - 16 - (g.row || 0) * 18);
    ctx.textBaseline = 'top';
  }
  ctx.textAlign = 'left';

  // Caster.
  const hx = rig.hand.x;
  const hy = rig.hand.y;
  ctx.strokeStyle = '#5b6570';
  ctx.fillStyle = '#5b6570';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2.5, view.s * 0.12);
  ctx.beginPath();
  ctx.moveTo(sx(-0.35), sy(0));
  ctx.lineTo(sx(-0.3), sy(1.45));
  ctx.lineTo(sx(-0.25), sy(1.15));
  ctx.lineTo(sx(hx), sy(hy));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx(-0.3), sy(1.72), Math.max(3.5, view.s * 0.13), 0, Math.PI * 2);
  ctx.fill();

  // Rod tip's path, fading: the instructor's view of the stroke.
  for (let k = 1; k < trail.length; k++) {
    const age = rig.time - trail[k].t;
    const u = trailAll ? 0.85 : Math.max(0, 1 - age / trailS);
    ctx.strokeStyle = `rgba(230,228,210,${(0.6 * u).toFixed(3)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(sx(trail[k - 1].x), sy(trail[k - 1].y));
    ctx.lineTo(sx(trail[k].x), sy(trail[k].y));
    ctx.stroke();
  }

  // Line and leader: a dark halo first, so the line stays separate from the
  // water's edge and the rod-tip trace, then the line itself, 2 px or more.
  ctx.lineCap = 'round';
  ctx.strokeStyle = bg;
  for (let k = tip; k < n - 1; k++) {
    ctx.lineWidth = Math.max(2, segDia[k] * 1500) + 2;
    ctx.beginPath();
    ctx.moveTo(sx(x[k]), sy(y[k]));
    ctx.lineTo(sx(x[k + 1]), sy(y[k + 1]));
    ctx.stroke();
  }
  for (let k = tip; k < n - 1; k++) {
    const [r, g, b] = lineColor(tension[k]);
    ctx.strokeStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    ctx.lineWidth = Math.max(2, segDia[k] * 1500);
    ctx.beginPath();
    ctx.moveTo(sx(x[k]), sy(y[k]));
    ctx.lineTo(sx(x[k + 1]), sy(y[k + 1]));
    ctx.stroke();
  }
  ctx.fillStyle = '#f0e2a0';
  ctx.beginPath();
  ctx.arc(sx(x[n - 1]), sy(y[n - 1]), 3.5, 0, Math.PI * 2);
  ctx.fill();
  if (loopNode > 0) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(sx(x[loopNode]), sy(y[loopNode]), 11, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Rod.
  ctx.strokeStyle = '#e6e4d2';
  for (let k = 0; k < tip; k++) {
    ctx.lineWidth = Math.max(1.2, segDia[k] * 380);
    ctx.beginPath();
    ctx.moveTo(sx(x[k]), sy(y[k]));
    ctx.lineTo(sx(x[k + 1]), sy(y[k + 1]));
    ctx.stroke();
  }
}
