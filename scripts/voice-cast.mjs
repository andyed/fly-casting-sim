// Cast ?voice=1 end to end in a headless Chromium, with a synthesized WAV of
// two WUMPs as the microphone: a pickup WUMP, a pause, a forward WUMP ending
// in a sharp cut. Prints the detector's events, the rod's angle through the
// cast and window.__cast.result (tip speed, landing).
//
//   node scripts/voice-cast.mjs [--start key|click] [--slow 0.25] [--pause 0.9] [--fade]
//
// The WUMPs peak near -29 dB re full scale over a -67 dB room, about a voice at
// arm's length from a laptop mic.
// --start key presses ↓ (the rod to the water, so the first WUMP is the pickup)
// and that key starts the mic; --start click clicks the scene instead (the rod
// at rest, so the first WUMP is the plain back cast). --fade ends the forward
// WUMP with a fade instead of a P. Playwright is found as scripts/render-clips.mjs
// finds it; WebGL runs on Metal.
import http from 'node:http';
import path from 'node:path';
import { readFile, readdir, writeFile, mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const START = option('--start', 'key');
const SLOW = Number(option('--slow', '1'));
const PAUSE = Number(option('--pause', '0.9'));
const FADE = args.includes('--fade');

// ---- the WAV ------------------------------------------------------------------
const SR = 48000;
const LEAD = 1.5; // s of room before the first WUMP: the floor, and ↓ settling the rod
function wumpSamples(len, peak, fade) {
  // WH: breath noise rising over 60 ms; U: a 140 Hz voiced buzz swelling to
  // `peak`; P: cut to nothing in 2 ms (or a 500 ms fade).
  const wh = 0.06, n = Math.round((wh + len + (fade ? 0.5 : 0.002)) * SR), out = new Float32Array(n);
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let amp, voiced;
    if (t < wh) { amp = peak * 0.25 * (t / wh); voiced = 0.3; }
    else if (t < wh + len) { const u = (t - wh) / len; amp = peak * (0.25 + 0.75 * Math.sin((Math.PI / 2) * Math.min(1, u * 1.4))); voiced = 1; }
    // A fade falls evenly in dB (60 dB in 0.5 s), as a voice trailing off does;
    // a P falls to nothing in 2 ms.
    else if (fade) { const u = (t - wh - len) / 0.5; amp = peak * Math.pow(10, (-60 * u) / 20); voiced = 1; }
    else { const u = (t - wh - len) / 0.002; amp = peak * Math.max(0, 1 - u); voiced = 1; }
    const buzz = Math.sin(2 * Math.PI * 140 * t) + 0.5 * Math.sin(2 * Math.PI * 280 * t) + 0.25 * Math.sin(2 * Math.PI * 420 * t);
    out[i] = amp * (voiced * buzz / 1.75 + (1 - voiced) * rnd());
  }
  return out;
}
function wav(parts) {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const buf = Buffer.alloc(44 + total * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + total * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(total * 2, 40);
  let o = 44, seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (const p of parts) for (const v of p) { buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v + 0.0008 * rnd())) * 32767), o); o += 2; }
  return buf;
}
const silence = (s) => new Float32Array(Math.round(s * SR));
// In slow motion the caster speaks at the pace of the slow picture: the lead
// (the rod settling at the water), the swells and the pause all stretch by
// 1/speed. The P stays a 2 ms cut.
const K = 1 / SLOW;
const BACK_LEN = 0.3 * K, FWD_LEN = 0.35 * K;
const audio = wav([silence(LEAD * K), wumpSamples(BACK_LEN, 0.05, false), silence(PAUSE * K), wumpSamples(FWD_LEN, 0.08, FADE), silence(6)]);
const dir = await mkdtemp(path.join(tmpdir(), 'voice-cast-'));
const wavPath = path.join(dir, 'wumps.wav');
await writeFile(wavPath, audio);

// ---- Playwright, as scripts/render-clips.mjs finds it -----------------------------
async function findPlaywright(launchArgs) {
  const dirs = [root];
  if (process.env.PLAYWRIGHT_DIR) dirs.push(process.env.PLAYWRIGHT_DIR);
  for (const up of ['..', '../..', '../../../..', '../../../../..']) {
    const base = path.resolve(root, up);
    try { for (const name of (await readdir(base)).sort()) dirs.push(path.join(base, name)); } catch { /* skip */ }
  }
  for (const d of dirs) {
    if (!existsSync(path.join(d, 'node_modules', 'playwright'))) continue;
    try {
      const pw = createRequire(path.join(d, 'package.json'))('playwright');
      return { browser: await pw.chromium.launch({ args: launchArgs }), from: d };
    } catch { /* no browser: next */ }
  }
  throw new Error('Playwright with Chromium not found; set PLAYWRIGHT_DIR.');
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  try {
    const file = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(root)) throw new Error('outside');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const { browser, from } = await findPlaywright([
  '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist',
  '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
  `--use-file-for-fake-audio-capture=${wavPath}%noloop`,
  '--autoplay-policy=no-user-gesture-required',
]);
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const url = `http://127.0.0.1:${server.address().port}/engine.html?voice=1${SLOW !== 1 ? `&slow=${SLOW}` : ''}`;
await page.goto(url);
await page.waitForFunction(() => window.__cast && window.__cast.rig);
const before = await page.evaluate(() => document.getElementById('mic').textContent);
await page.evaluate(() => {
  window.__trace = [];
  window.__cast.onStep = (r) => window.__trace.push([r.time, (r.hand.a * 180) / Math.PI, r.x[r.n - 1], r.y[r.n - 1], window.__cast.mouse?.st.d ?? 0]);
});
if (START === 'click') await page.mouse.click(640, 300);
else await page.keyboard.press('ArrowDown');
const t0 = Date.now();
const wavSecs = audio.length / 2 / SR;
await page.waitForTimeout(((LEAD + 1.5 + PAUSE) * K + 4 * K) * 1000);
const out = await page.evaluate(() => {
  const c = window.__cast;
  return { mic: document.getElementById('mic').textContent, state: c.voice.state, log: c.voice.log, result: { ...c.result }, trace: window.__trace,
    phase: c.mouse?.st.phase ?? null, speed: c.speed };
});
await browser.close();
server.close();

const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : v);
console.log(`Playwright from ${from}; ${url}; start by ${START}; wav ${wavSecs.toFixed(2)} s; ran ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log(`indicator before: "${before}", after: "${out.mic}", mic state ${out.state}, playback ${out.speed}`);
console.log('events (audio t, sim t, stroke, rod angle at the event):');
for (const e of out.log) console.log(`  ${e.type.padEnd(5)} ${e.kind ?? ''}`.padEnd(14), `audio ${r2(e.t)} s  sim ${r2(e.sim)} s  ${e.stroke ?? ''}`.padEnd(30), `rod ${r2(e.a)}°`);
const onsets = out.log.filter((e) => e.type === 'onset');
const tr = out.trace;
if (tr.length) {
  const a = tr.map((p) => p[1]);
  const at = (t) => { let best = tr[0]; for (const p of tr) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p; return best[1]; };
  const fwd = onsets.find((e) => e.stroke === 'forward');
  const maxBack = Math.max(...a);
  const afterFwd = fwd ? tr.filter((p) => p[0] >= fwd.sim) : [];
  console.log(`rod: start ${r2(a[0])}°, highest ${r2(maxBack)}° (the back stop)` +
    (fwd ? `, at the forward onset ${r2(at(fwd.sim))}°, lowest after it ${r2(Math.min(...afterFwd.map((p) => p[1])))}°, end ${r2(a[a.length - 1])}°` : ''));
  const stopEv = out.log.filter((e) => e.type === 'stop').pop();
  if (stopEv) for (const dt of [0, 0.1, 0.2, 0.25, 0.3, 0.5, 1]) console.log(`  rod ${dt.toFixed(2)} s sim after the forward P: ${r2(at(stopEv.sim + dt))}°`);
  if (fwd) {
    const after = tr.filter((p) => p[0] >= fwd.sim);
    console.log(`hand travel on the forward stroke: ${r2(Math.max(...after.map((p) => p[4])))} m along the path`);
    if (args.includes('--fly')) for (let i = 0; i < after.length; i += 6) console.log(`  t ${r2(after[i][0] - fwd.sim)} rod ${r2(after[i][1])} fly x ${r2(after[i][2])} y ${r2(after[i][3])}`);
  }
}
console.log('result:', JSON.stringify({ tip: r2(out.result.tip), lands: r2(out.result.lands), from: r2(out.result.from) }), 'caster phase', out.phase);
if (errors.length) console.log('page errors:', errors);
