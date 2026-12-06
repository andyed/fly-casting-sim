// The lower visualization panel: which views it shows (the tension strip, the
// film strip of key moments, both or neither), how tall it is, and where that
// leaves the scene.
//
// Top to bottom the page is: scene, grip, tension strip, film strip, view bar,
// control band. The view bar (the two show/hide toggles) sits directly on the
// control band, whose height never changes, so the toggles stay where they are
// whatever is shown; everything above them is what moves. Hiding a view gives
// its height to the scene.
//
// Size is one number, a scale on each view's preferred height, so it means the
// same thing whichever views are shown. The grip between scene and panel sets
// it by drag or by keys (the scene canvas takes drags to cast, so the resize
// has its own element). Limits: the scene keeps SCENE_MIN px, and a view never
// goes under K_MIN of its preferred height.
//
// The choice is kept in localStorage (KEY) and can be set in the address:
//   ?tension=0|1   ?film=0|1   ?panel=<percent, 75 to 200>
// In main.js's compact layout (a short landscape phone) neither view is shown
// until asked for, and only one at a time.
// The address wins over storage. Storage that throws (private mode, blocked)
// leaves the page working from its defaults.

const KEY = 'flycast.panel.v1';
const PREF = { film: 122, tension: 120 }; // px at 100%
const BAR = 44; // the view bar
const PAD = 6; // between the bar and the views
const GRIP = 16; // the band the grip sits in, between scene and panel
const GAP = 8; // between two views
const K_MIN = 0.75;
const K_MAX = 2;
const SCENE_MIN_PORTRAIT = 120;
const SCENE_MIN_LANDSCAPE = 240;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function stored() {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || 'null');
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}

export function makePanel({ params, onChange, externalControls = false }) {
  // What is shown until the reader chooses (by a toggle, the address, or a
  // stored choice), by the layout in force:
  //   compact (main.js's short landscape phone layout, which gives the cast
  //     everything above the hand controls): neither view;
  //   taller than wide, or under 600 px high: the film strip alone, because
  //     both would leave the scene less than the 9 m its camera draws;
  //   otherwise both.
  // A default follows the layout as the phone turns; a choice does not.
  const defaults = (w, h, compact) => (compact ? { tension: false, film: false } : { tension: w >= h && h >= 600, film: true });
  const dockFilm = externalControls;
  const state = { ...defaults(window.innerWidth, window.innerHeight, false), k: 1 };
  const chosen = { tension: false, film: false };
  // What place() last laid out: the choice, or the default, and in the
  // compact layout never both (there is not the height: the film strip stays).
  const shown = { tension: state.tension, film: state.film };
  let compactNow = false;
  const s = stored();
  if (typeof s.tension === 'boolean') { state.tension = s.tension; chosen.tension = true; }
  if (typeof s.film === 'boolean') { state.film = s.film; chosen.film = true; }
  if (Number.isFinite(s.k)) state.k = clamp(s.k, K_MIN, K_MAX);
  for (const name of ['tension', 'film']) {
    const v = params.get(name);
    if (v === '0' || v === '1') { state[name] = v === '1'; chosen[name] = true; }
  }
  if (params.has('panel')) {
    const p = Number(params.get('panel'));
    if (Number.isFinite(p)) state.k = clamp(p / 100, K_MIN, K_MAX);
  }

  const el = {
    bar: document.getElementById('panelbar'),
    tension: document.getElementById('vt'),
    film: document.getElementById('vf'),
    strip: document.getElementById('film'),
    grip: document.getElementById('grip'),
  };
  let geo = null;

  function save() {
    try {
      // Only what was chosen: a default must stay free to follow the layout.
      const keep = { k: state.k };
      for (const name of ['tension', 'film']) if (chosen[name]) keep[name] = state[name];
      localStorage.setItem(KEY, JSON.stringify(keep));
    } catch {
      // No storage: the choice lasts for this page only.
    }
  }
  function changed(keep = true) {
    if (keep) save();
    paint();
    onChange();
  }
  function paint() {
    if (el.tension.getAttribute('aria-pressed') !== String(shown.tension)) el.tension.setAttribute('aria-pressed', String(shown.tension));
    if (el.film.getAttribute('aria-pressed') !== String(shown.film)) el.film.setAttribute('aria-pressed', String(shown.film));
  }

  // Styles are written only when they change: the camera calls place() on
  // every frame while it eases.
  const put = (node, prop, v) => {
    if (node.style[prop] !== v) node.style[prop] = v;
  };

  // The layout for a stage from `top` (the scene's top) to `bottom` (just
  // above the control band), in CSS px.
  function place({ w, h, top, bottom, compact = false }) {
    const portrait = w < h;
    compactNow = compact && !dockFilm;
    const d = dockFilm ? { film: true, tension: false } : defaults(w, h, compact);
    shown.tension = chosen.tension ? state.tension : d.tension;
    shown.film = chosen.film ? state.film : d.film;
    if (compactNow && shown.film && shown.tension) shown.tension = false;
    paint();
    const barTop = externalControls ? bottom : bottom - BAR;
    const viewsBottom = externalControls ? barTop : barTop - PAD;
    const filmInScene = shown.film && !dockFilm;
    const both = filmInScene && shown.tension;
    const pref = (filmInScene ? PREF.film : 0) + (shown.tension ? PREF.tension : 0);
    const any = pref > 0;
    const stage = viewsBottom - top;
    const sceneMin = portrait ? SCENE_MIN_PORTRAIT : Math.min(SCENE_MIN_LANDSCAPE, stage * 0.5);
    const room = stage - sceneMin - GRIP - (both ? GAP : 0);
    // On a window too short for the scene's minimum and the views' own, the
    // views give way first, down to half size.
    const kMax = any ? clamp(room / pref, 0.5, K_MAX) : K_MAX;
    const kMin = Math.min(K_MIN, kMax);
    const k = clamp(state.k, kMin, kMax);
    const filmH = shown.film ? Math.round(PREF.film * k) : 0;
    const tensionH = shown.tension ? Math.round(PREF.tension * k) : 0;
    const filmTop = viewsBottom - (filmInScene ? filmH : 0);
    const tensionBottom = filmTop - (both ? GAP : 0);
    const tensionTop = tensionBottom - tensionH;
    const sceneBottom = any ? tensionTop - GRIP : viewsBottom;
    geo = { w, h, top, bottom, barTop, viewsBottom, filmTop, filmH, tensionTop, tensionBottom, sceneBottom, k, kMin, kMax, pref, both, any,
      tension: shown.tension, film: shown.film, compact };

    put(el.bar, 'top', `${barTop}px`);
    el.strip.hidden = !shown.film;
    if (!dockFilm) put(el.strip, 'top', `${filmTop}px`);
    put(el.strip, 'height', `${filmH}px`);
    el.grip.hidden = !any;
    if (any) {
      const gh = el.grip.offsetHeight || GRIP;
      put(el.grip, 'top', `${Math.round(sceneBottom + GRIP / 2 - gh / 2)}px`);
      const now = String(Math.round(k * 100));
      if (el.grip.getAttribute('aria-valuenow') !== now) {
        el.grip.setAttribute('aria-valuenow', now);
        el.grip.setAttribute('aria-valuemin', String(Math.round(kMin * 100)));
        el.grip.setAttribute('aria-valuemax', String(Math.round(kMax * 100)));
        el.grip.setAttribute('aria-valuetext', `${now}%`);
      }
    }
    return geo;
  }

  function setK(k, keep = true) {
    if (!geo) return;
    const next = clamp(k, geo.kMin, geo.kMax);
    if (Math.abs(next - state.k) < 1e-4) return;
    state.k = next;
    changed(keep);
  }
  function toggle(name) {
    const other = name === 'film' ? 'tension' : 'film';
    // From what is on screen, which may be a default or the compact layout's one view.
    state[name] = !shown[name];
    chosen[name] = true;
    if (compactNow && state[name]) {
      // One view at a time there: showing one puts the other away.
      state[other] = false;
      chosen[other] = true;
    }
    changed();
  }

  el.tension.addEventListener('click', () => toggle('tension'));
  el.film.addEventListener('click', () => toggle('film'));

  // Grip: drag. The panel's views end at viewsBottom, so the pointer's height
  // above it, less the fixed gaps, is the views' combined height.
  let dragging = null;
  el.grip.addEventListener('pointerdown', (e) => {
    if (!geo || !geo.any) return;
    e.preventDefault();
    el.grip.setPointerCapture(e.pointerId);
    // Keep the grip under the pointer where it was taken.
    dragging = { id: e.pointerId, dy: e.clientY - (geo.sceneBottom + GRIP / 2) };
    el.grip.classList.add('drag');
  });
  el.grip.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== dragging.id) return;
    const edge = e.clientY - dragging.dy + GRIP / 2; // the views' top
    const views = geo.viewsBottom - edge - (geo.both ? GAP : 0);
    setK(views / geo.pref, false);
  });
  const endDrag = (e) => {
    if (!dragging || e.pointerId !== dragging.id) return;
    dragging = null;
    el.grip.classList.remove('drag');
    save();
    // A pointer drag must not leave the arrow keys resizing instead of casting.
    el.grip.blur();
  };
  el.grip.addEventListener('pointerup', endDrag);
  el.grip.addEventListener('pointercancel', endDrag);
  el.grip.addEventListener('dblclick', () => setK(1));
  // Grip: keys, only while it has focus. Up makes the panel taller (the grip
  // moves up), as a separator's arrow keys move it. The page's own arrow keys
  // cast, so these stop here.
  el.grip.addEventListener('keydown', (e) => {
    if (!geo) return;
    const moves = { ArrowUp: 0.1, ArrowDown: -0.1, PageUp: 0.3, PageDown: -0.3 };
    let k = null;
    // From the size in force here: the stored one may be past this window's limits.
    if (e.code in moves) k = geo.k + moves[e.code];
    else if (e.code === 'Home') k = geo.kMin;
    else if (e.code === 'End') k = geo.kMax;
    else if (e.code === 'Escape') { el.grip.blur(); return; }
    else return;
    e.preventDefault();
    e.stopPropagation();
    setK(k);
  });

  addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'KeyT') toggle('tension');
    else if (e.code === 'KeyF') toggle('film');
  });

  paint();
  return { place, state, shown, get geo() { return geo; }, setK, toggle, KEY };
}
