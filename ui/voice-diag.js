// Optional live audio waveform & envelope diagnostic for Voice mode (?voice=1).
// Docked outside the simulation canvas so it never overlays the cast.

export function mountVoiceDiag(slot, getVoice) {
  slot.innerHTML = `
    <div class="vdiag-head">
      <div class="vdiag-title">
        <strong>Audio diagnostic</strong>
        <span class="vdiag-pill" data-el="state">Mic off</span>
        <span class="vdiag-meta" data-el="device"></span>
      </div>
      <div class="vdiag-actions">
        <button type="button" data-act="mic">Enable mic</button>
        <button type="button" data-act="test" title="Send a synthetic WH-U-P envelope through the detector and cast">Test whump</button>
        <button type="button" data-act="close" aria-label="Hide audio diagnostic">Hide</button>
      </div>
    </div>
    <canvas class="vdiag-canvas" width="720" height="128" aria-label="Live microphone level envelope and whump thresholds"></canvas>
    <div class="vdiag-stats">
      <span><small>Level</small> <b data-el="db">–</b></span>
      <span><small>Floor</small> <b data-el="floor">–</b></span>
      <span><small>Above floor</small> <b data-el="rel">–</b></span>
      <span><small>Signal</small> <b data-el="sig">–</b></span>
      <span><small>Last</small> <b data-el="last">–</b></span>
    </div>
    <div class="vdiag-tune">
      <label><span>Onset <b data-el="onset-v">+12 dB</b></span>
        <input type="range" data-tune="onsetDb" min="4" max="24" step="1" value="12" /></label>
      <label><span>Stop drop <b data-el="drop-v">15 dB</b></span>
        <input type="range" data-tune="dropDb" min="6" max="24" step="1" value="15" /></label>
      <label><span>Mic gain <b data-el="gain-v">0 dB</b></span>
        <input type="range" data-tune="gainDb" min="-6" max="24" step="1" value="0" /></label>
    </div>
  `;

  const el = (name) => slot.querySelector(`[data-el="${name}"]`);
  const canvas = slot.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const btnMic = slot.querySelector('[data-act="mic"]');
  const btnTest = slot.querySelector('[data-act="test"]');
  const btnClose = slot.querySelector('[data-act="close"]');

  const syncSliders = () => {
    const v = getVoice();
    if (!v?.detector) return;
    const o = v.detector.o;
    const set = (key, val, text) => {
      const inp = slot.querySelector(`[data-tune="${key}"]`);
      if (inp && document.activeElement !== inp) inp.value = String(Math.round(val));
      const out = el(key === 'onsetDb' ? 'onset-v' : key === 'dropDb' ? 'drop-v' : 'gain-v');
      if (out) out.textContent = text;
    };
    set('onsetDb', o.onsetDb, `+${Math.round(o.onsetDb)} dB`);
    set('dropDb', o.dropDb, `${Math.round(o.dropDb)} dB`);
    set('gainDb', o.gainDb || 0, `${(o.gainDb || 0) >= 0 ? '+' : ''}${Math.round(o.gainDb || 0)} dB`);
  };

  for (const inp of slot.querySelectorAll('[data-tune]')) {
    inp.addEventListener('input', () => {
      const v = getVoice();
      if (!v?.detector) return;
      const key = inp.dataset.tune;
      const val = Number(inp.value);
      v.detector.configure({ [key]: val });
      syncSliders();
    });
  }

  btnMic.addEventListener('click', () => {
    const v = getVoice();
    if (!v) return;
    if (v.state === 'on') v.restart?.();
    else v.enable?.();
  });

  btnTest.addEventListener('click', () => {
    const v = getVoice();
    v?.testWhump?.();
  });

  let onHide = null;
  btnClose.addEventListener('click', () => onHide?.());

  const LABELS = {
    off: 'Mic off',
    asking: 'Asking…',
    on: 'Listening',
    suspended: 'Audio suspended',
    wump: 'Whump!',
    denied: 'Mic blocked',
    none: 'No mic',
  };

  const DB_MIN = -85;
  const DB_MAX = 0;
  const yOf = (db, h) => {
    const u = (Math.max(DB_MIN, Math.min(DB_MAX, db)) - DB_MIN) / (DB_MAX - DB_MIN);
    return h - 14 - u * (h - 28);
  };

  let raf = 0;
  function draw() {
    raf = 0;
    if (slot.hidden) return;
    const v = getVoice();
    if (!v?.detector) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = Math.max(280, Math.round(canvas.clientWidth || 720));
    const cssH = 128;
    if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
      canvas.width = cssW * dpr;
      canvas.height = cssH * dpr;
    }
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#0a0a0f';
    ctx.fillRect(0, 0, cssW, cssH);

    // Gridlines: -20, -40, -60, -80 dB
    ctx.font = '600 11px ui-monospace, "SF Mono", Menlo, monospace';
    ctx.textBaseline = 'middle';
    for (const db of [-20, -40, -60, -80]) {
      const y = yOf(db, cssH);
      ctx.strokeStyle = '#1e2832';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(42, y);
      ctx.lineTo(cssW - 8, y);
      ctx.stroke();
      ctx.fillStyle = '#c2cbd0';
      ctx.fillText(`${db}`, 6, y);
    }

    const hist = v.detector.history || [];
    const padL = 44;
    const plotW = cssW - padL - 8;
    const o = v.detector.o;

    if (hist.length < 2) {
      ctx.fillStyle = '#c2cbd0';
      ctx.font = '600 13px "Figtree", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Click "Enable mic" (or tap the water) to see live audio, or press "Test whump"', padL + plotW / 2, cssH / 2);
      ctx.restore();
    } else {
      const maxN = o.historyLen || 400;
      const xOf = (i) => padL + ((i + (maxN - hist.length)) / (maxN - 1)) * plotW;

      // Active WHUMP spans + raw peak bars
      for (let i = 0; i < hist.length; i++) {
        const s = hist[i];
        const x = xOf(i);
        if (s.phase === 'wump') {
          ctx.fillStyle = 'rgba(127, 211, 227, 0.16)';
          ctx.fillRect(x, 10, Math.max(2, plotW / maxN + 0.5), cssH - 22);
        }
        if (s.peak > 0.0005) {
          const barH = Math.min(cssH - 28, Math.pow(s.peak, 0.45) * (cssH - 36));
          ctx.fillStyle = 'rgba(127, 211, 227, 0.22)';
          ctx.fillRect(x, cssH - 14 - barH, 1.5, barH);
        }
      }

      // Adaptive floor (dashed)
      ctx.strokeStyle = '#8da1ad';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      hist.forEach((s, i) => {
        const x = xOf(i), y = yOf(s.floor, cssH);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Onset threshold (floor + onsetDb, dotted cream)
      ctx.strokeStyle = '#f2e6a8';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      hist.forEach((s, i) => {
        const x = xOf(i), y = yOf(s.floor + o.onsetDb, cssH);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      // Envelope dB trace
      ctx.strokeStyle = '#7fd3e3';
      ctx.lineWidth = 2;
      ctx.beginPath();
      hist.forEach((s, i) => {
        const x = xOf(i), y = yOf(s.db, cssH);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Event markers (WH, P, fade, long)
      ctx.font = '700 10px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.textAlign = 'center';
      for (let i = 0; i < hist.length; i++) {
        const ev = hist[i].ev;
        if (!ev) continue;
        const x = xOf(i);
        const isOnset = ev === 'onset';
        ctx.strokeStyle = isOnset ? '#e6e4d2' : ev === 'p' ? '#7fd3e3' : '#f2e6a8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, 14);
        ctx.lineTo(x, cssH - 12);
        ctx.stroke();
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fillText(isOnset ? 'WH' : ev.toUpperCase(), x, 8);
      }
      ctx.restore();
    }

    // Telemetry strip
    const shown = v.state === 'on' && v.control?.stroke ? 'wump' : v.state;
    const stateEl = el('state');
    stateEl.textContent = LABELS[shown] || shown;
    stateEl.dataset.state = shown;
    btnMic.textContent = v.state === 'on' ? 'Restart mic' : v.state === 'suspended' ? 'Resume mic' : 'Enable mic';

    const diag = v.mic?.diag;
    const devParts = [];
    if (diag?.deviceLabel) devParts.push(diag.deviceLabel);
    if (diag?.sampleRate) devParts.push(`${Math.round(diag.sampleRate / 100) / 10} kHz`);
    if (diag?.ctxState) devParts.push(diag.ctxState);
    if (diag?.error) devParts.push(diag.error);
    el('device').textContent = devParts.join(' · ');

    const st = v.detector.st;
    const db = st.lastDb;
    const floor = st.floor;
    el('db').textContent = Number.isFinite(db) && db > -150 ? `${db.toFixed(1)} dB` : '–';
    el('floor').textContent = floor !== null ? `${floor.toFixed(1)} dB` : '–';
    el('rel').textContent = floor !== null && db > -150 ? `${db - floor >= 0 ? '+' : ''}${(db - floor).toFixed(1)} dB` : '–';

    if (!diag) el('sig').textContent = 'Mic off';
    else if (diag.ctxState === 'suspended') el('sig').textContent = 'Suspended (click Resume)';
    else if (diag.frames === 0) el('sig').textContent = '0 frames yet';
    else if (diag.nonZeroFrames === 0) el('sig').textContent = `${diag.frames} frames · silent/muted`;
    else el('sig').textContent = `${diag.frames} frames · live`;

    const lastStop = [...(v.log || [])].reverse().find((e) => e.type === 'stop');
    const lastOn = [...(v.log || [])].reverse().find((e) => e.type === 'onset');
    if (lastStop) {
      el('last').textContent = `${lastOn?.stroke || 'stroke'} · ${(lastStop.length || 0).toFixed(2)}s · ${lastStop.kind.toUpperCase()} (+${Math.round(lastStop.peak || 0)} dB)`;
    } else if (lastOn) {
      el('last').textContent = `${lastOn.stroke || 'stroke'} active`;
    } else {
      el('last').textContent = 'None yet';
    }

    syncSliders();
    raf = requestAnimationFrame(draw);
  }

  return {
    show(visible) {
      slot.hidden = !visible;
      if (visible && !raf) {
        syncSliders();
        raf = requestAnimationFrame(draw);
      } else if (!visible && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    },
    onHide(fn) {
      onHide = fn;
    },
  };
}
