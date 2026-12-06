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

// Drag with the hand on a cast's own path (?drag=path). The pointer sets the
// rod's angle through the same kind of follower as makeServo, and the hand's
// position is read off a scripted cast at that angle: its back stroke while
// the rod swings back, its forward stroke and follow-through while it swings
// forward. The player supplies how fast the rod turns, how that speed builds,
// where it stops and how the rod is lowered after; the hand's path is the
// cast's. `cast` is { at, end, stops: { fwdStart } } built at time `t0`.
//
// The follower is stiffer than makeServo's (wn 60 against 30): at 30 a swipe
// of the same speed reaches about 2 m/s less at the rod tip.
//
// `stops` (?drag=stops) holds the rod between the cast's two stops, so a drag
// of any length ends at the stop and what the player varies is its speed.
// Until the rod has first been lifted past the forward stop it is free below
// it (the pickup). A forward stroke that reaches its stop is followed, 0.05 s
// later, by the cast's follow-through: the rod is lowered over 0.8 s. A drag
// back cancels that, for a false cast.
export function makePathServo(hand, cast, { t0 = 0, wn = 60, maxRate = 14, blend = 0.12, stops = false } = {}) {
  // Hand positions by rod angle, each table monotonic in angle.
  const back = [], fwd = [];
  for (let t = t0; t <= cast.stops.fwdStart; t += 1 / 480) {
    const h = cast.at(t);
    if (!back.length || h.a > back[back.length - 1].a + 1e-9) back.push(h);
  }
  for (let t = cast.stops.fwdStart; t <= cast.end; t += 1 / 480) {
    const h = cast.at(t);
    if (!fwd.length || h.a < fwd[fwd.length - 1].a - 1e-9) fwd.push(h);
  }
  const look = (tab, a, dir) => {
    let lo = 0, hi = tab.length - 1;
    if ((a - tab[0].a) * dir <= 0) return tab[0];
    if ((a - tab[hi].a) * dir >= 0) return tab[hi];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if ((a - tab[mid].a) * dir > 0) lo = mid; else hi = mid;
    }
    const u = (a - tab[lo].a) / (tab[hi].a - tab[lo].a || 1);
    return { x: tab[lo].x + (tab[hi].x - tab[lo].x) * u, y: tab[lo].y + (tab[hi].y - tab[lo].y) * u };
  };
  // w: 0 on the back stroke's path, 1 on the forward stroke's.
  const on = (a, w) => {
    const b = look(back, a, 1), f = look(fwd, a, -1);
    return { x: b.x + (f.x - b.x) * w, y: b.y + (f.y - b.y) * w };
  };
  const backStop = back[back.length - 1].a, fwdStop = cast.at(cast.stops.fwd).a, low = fwd[fwd.length - 1].a;
  const st = { a: hand.a, rate: 0, target: hand.a, w: 0, t: 0, lo: Math.min(hand.a, fwdStop), atStop: null, follow: null };
  // The hand starts where it is, not on the path: the difference is given up
  // as the rod turns, so nothing moves until the player moves it.
  const p0 = on(hand.a, 0);
  const off = { x: hand.x - p0.x, y: hand.y - p0.y };
  return {
    st,
    stops: { back: backStop, fwd: fwdStop },
    // Returns the angle the rod is now sent to, which with `stops` can differ
    // from the one asked for.
    setTarget(a) {
      if (!stops) return (st.target = Math.min(deg(170), Math.max(deg(-5), a)));
      if (st.follow) {
        if (a <= st.a + deg(1)) return st.target; // still pushing forward: the follow-through goes on
        st.follow = null;
        st.lo = Math.min(st.a, fwdStop);
      }
      return (st.target = Math.min(backStop, Math.max(st.lo, a)));
    },
    at(t) {
      const dt = Math.min(0.01, Math.max(0, t - st.t));
      st.t = t;
      if (stops) {
        if (st.a > fwdStop + deg(2)) st.lo = fwdStop;
        // At the forward stop after a forward stroke: lower the rod.
        const there = st.w === 1 && st.lo === fwdStop && st.target === fwdStop && st.a < fwdStop + deg(1.5);
        if (!there) st.atStop = null;
        else if (st.atStop == null) st.atStop = t;
        else if (!st.follow && t - st.atStop >= 0.05) { st.follow = { t0: t, a0: st.a }; st.lo = low; }
        if (st.follow) {
          const u = Math.min(1, (t - st.follow.t0) / 0.8);
          st.target = st.follow.a0 + (low - st.follow.a0) * (1 - Math.cos(Math.PI * u)) / 2;
        }
      }
      const acc = wn * wn * (st.target - st.a) - 2 * wn * st.rate;
      st.rate = Math.max(-maxRate, Math.min(maxRate, st.rate + acc * dt));
      st.a += st.rate * dt;
      if (st.rate < -0.5) st.w = Math.min(1, st.w + dt / blend);
      else if (st.rate > 0.5) st.w = Math.max(0, st.w - dt / blend);
      const keep = Math.exp(-3 * Math.abs(st.rate) * dt);
      off.x *= keep;
      off.y *= keep;
      const p = on(st.a, st.w);
      return { a: st.a, x: p.x + off.x, y: p.y + off.y };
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
    // Ease to a pose that is not one of the stops, over `dur` seconds.
    moveTo(pose, t, dur) {
      move = { t0: t, dur, from: this.at(t), to: { a: pose.a, x: pose.x, y: pose.y } };
    },
    // Hand the rod to a script, (t) => { a, x, y }, until time `until`.
    follow(script, t, until) {
      this.at(t);
      move = { script, until };
    },
    at(t) {
      if (move && move.script) {
        const p = move.script(Math.min(t, move.until));
        cur = { a: p.a, x: p.x, y: p.y };
        if (t >= move.until) move = null;
        return cur;
      }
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
