// The caster's hand: a scripted overhead cast, or a servo that points the rod
// where the player points.
//
// Angles are radians from +x (forward), counter-clockwise; PI/2 is a vertical
// rod. On a caster's clock face, a forward stop at 11 o'clock is 60° and a
// back stop at 1 o'clock is 120°.

const deg = (d) => (d * Math.PI) / 180;

// Stroke shape: the rod speeds up through the stroke and stops at the end
// with zero velocity; peak speed comes late, as in a good casting stroke.
export const shape = (u) => (1 - Math.cos(Math.PI * Math.pow(Math.min(1, Math.max(0, u)), 1.5))) / 2;

// Keyframes: { t, a, x, y } at the END of each move; each move eases with
// `shape` from the previous keyframe.
function player(keys) {
  return (t) => {
    if (t <= keys[0].t) return { ...keys[0] };
    for (let k = 1; k < keys.length; k++) {
      if (t < keys[k].t) {
        const p = keys[k - 1];
        const q = keys[k];
        const s = q.hold ? 0 : shape((t - p.t) / (q.t - p.t));
        return { t, a: p.a + (q.a - p.a) * s, x: p.x + (q.x - p.x) * s, y: p.y + (q.y - p.y) * s };
      }
    }
    return { ...keys[keys.length - 1] };
  };
}

// One overhead cast starting at time t0: pick the line up off the water, back
// cast, pause while the loop unrolls behind, forward cast, follow the line
// down. `pause` defaults to a time that scales with the line out.
export function overheadCast(t0, hand, { lineOut = 9, back = 120, fwd = 62, power = 1, pauseAdd = 0 } = {}) {
  const pause = 0.25 + 0.05 * lineOut + pauseAdd;
  const dur = 0.32 / Math.sqrt(power);
  const { x, y } = hand;
  let t = t0;
  const keys = [{ t, a: hand.a, x, y }];
  const add = (dt, a, dx = 0, dy = 0, hold = false) => {
    t += dt;
    keys.push({ t, a: deg(a), x: x + dx, y: y + dy, hold });
  };
  add(0.45, 40, 0, 0.05); // lift: slide the line toward you off the water
  add(dur, back, -0.15, 0.12); // back cast, sharp stop
  add(pause, back, -0.15, 0.12, false); // pause (hold the stop)
  add(dur, fwd, 0.1, 0.05); // forward cast, sharp stop
  add(0.9, 12, 0.15, -0.15); // follow the line down to the water
  return { at: player(keys), end: t, keys };
}

// False casting: back and forth without touching the water, n strokes.
export function falseCasts(t0, hand, { lineOut = 9, back = 120, fwd = 62, n = 4 } = {}) {
  const pause = 0.25 + 0.05 * lineOut;
  const dur = 0.32;
  const { x, y } = hand;
  let t = t0;
  const keys = [{ t, a: hand.a, x, y }];
  const add = (dt, a, dx = 0, dy = 0) => {
    t += dt;
    keys.push({ t, a: deg(a), x: x + dx, y: y + dy });
  };
  add(0.45, 40, 0, 0.05);
  for (let i = 0; i < n; i++) {
    add(dur, back, -0.15, 0.12);
    add(pause, back, -0.15, 0.12);
    add(dur, fwd, 0.1, 0.05);
    add(pause, fwd, 0.1, 0.05);
  }
  add(0.9, 12, 0.15, -0.15);
  return { at: player(keys), end: t, keys };
}

// Point-the-rod servo: a critically damped follower with a speed limit, so a
// flick of the pointer becomes a stroke a wrist could make.
export function makeServo(hand, { wn = 30, maxRate = 14 } = {}) {
  const st = { a: hand.a, rate: 0, target: hand.a, x: hand.x, y: hand.y, t: 0 };
  return {
    st,
    setTarget(a) {
      st.target = Math.min(deg(170), Math.max(deg(-5), a));
    },
    at(t) {
      const dt = Math.min(0.01, Math.max(0, t - st.t));
      st.t = t;
      const acc = wn * wn * (st.target - st.a) - 2 * wn * st.rate;
      st.rate = Math.max(-maxRate, Math.min(maxRate, st.rate + acc * dt));
      st.a += st.rate * dt;
      return { a: st.a, x: st.x, y: st.y };
    },
  };
}

// Stroke-at-a-time control for the keyboard: each command is one full
// casting stroke from wherever the rod is to that stroke's stop, shaped like
// the scripted cast. The player's skill is the timing between strokes (the
// pause while the loop unrolls), which keys make exact.
export const STOPS = {
  back: { a: 120, x: -0.15, y: 0.12 }, // back-cast stop
  forward: { a: 62, x: 0.1, y: 0.05 }, // forward-cast stop
  down: { a: 12, x: 0.15, y: -0.15 }, // rod lowered to the water
};

export function makeStroker(hand, rest = { x: 0, y: 1.3 }) {
  let cur = { a: hand.a, x: hand.x, y: hand.y };
  let move = null;
  return {
    command(kind, t) {
      const stop = STOPS[kind];
      if (!stop) return;
      const from = this.at(t);
      const a1 = deg(stop.a);
      const span = Math.abs(a1 - from.a) * (180 / Math.PI);
      // About 0.32 s for a 58° casting arc; slower to lower the rod.
      const dur = kind === 'down' ? 0.9 : Math.max(0.22, 0.0055 * span);
      move = { t0: t, dur, from, to: { a: a1, x: rest.x + stop.x, y: rest.y + stop.y } };
    },
    at(t) {
      if (move) {
        const u = (t - move.t0) / move.dur;
        const s = shape(u);
        const { from, to } = move;
        cur = { a: from.a + (to.a - from.a) * s, x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s };
        if (u >= 1) move = null;
      }
      return cur;
    },
  };
}
