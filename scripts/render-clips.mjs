// Render the casting-fault comparison clips: drive faults/clip.html in a
// headless browser, read every frame off its canvas once, encode H.264 MP4
// and a poster JPEG into faults/media/, and record each clip in
// faults/media/clips.json.
//
//   node scripts/render-clips.mjs                 every fault
//   node scripts/render-clips.mjs <id> [<id> …]   named faults
//   node scripts/render-clips.mjs --list          print the fault ids
//   --verify       render each clip a second time on a fresh page and fail
//                  unless every frame hashes the same
//   --frames <dir> also write the PNG frames there (<dir>/<id>/0000.png …)
//
// The page takes a frame number and draws that frame; nothing in it reads a
// clock, so the frames do not depend on how fast this machine runs.
//
// Needs ffmpeg on PATH (or FFMPEG=/path/to/ffmpeg) and Playwright, which is
// not a dependency of this repo: it is looked up as an installed package,
// then in PLAYWRIGHT_DIR, then in node_modules of neighbouring checkouts.
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, stat, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = path.join(root, 'faults', 'media');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const MAX_BYTES = 300e3; // per clip: twenty-three clips and posters stay under 8 MB
const OUT = 720; // px square; the page draws frames at 960 and ffmpeg scales them down
const CRFS = [27, 29, 31, 33]; // first one that fits MAX_BYTES wins

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};
const option = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return null;
  const [, v] = args.splice(i, 2);
  return v ?? null;
};
const verify = flag('--verify');
const listOnly = flag('--list');
const framesDir = option('--frames');
const wanted = args;

// ---- Playwright, wherever it is installed --------------------------------------
async function findPlaywright() {
  const dirs = [root];
  if (process.env.PLAYWRIGHT_DIR) dirs.push(process.env.PLAYWRIGHT_DIR);
  for (const up of ['..', '../..']) {
    const base = path.resolve(root, up);
    try {
      for (const name of (await readdir(base)).sort()) dirs.push(path.join(base, name));
    } catch { /* not readable: skip */ }
  }
  for (const dir of dirs) {
    if (!existsSync(path.join(dir, 'node_modules', 'playwright'))) continue;
    try {
      const pw = createRequire(path.join(dir, 'package.json'))('playwright');
      const browser = await pw.chromium.launch(); // its default headless shell
      return { browser, from: dir };
    } catch { /* installed without its browser: try the next one */ }
  }
  throw new Error('Playwright with a Chromium headless shell was not found. Set PLAYWRIGHT_DIR to a directory whose node_modules has it.');
}

// ---- a static server for the repo ----------------------------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png' };
function serve() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const file = path.join(root, decodeURIComponent(url.pathname));
      if (!file.startsWith(root)) throw new Error('outside root');
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ---- ffmpeg ----------------------------------------------------------------------
function ffmpeg(ffArgs, feed) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...ffArgs], { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${err.trim()}`))));
    p.stdin.on('error', () => {}); // a failed ffmpeg reports through its exit code
    feed(p.stdin).then(() => p.stdin.end(), reject);
  });
}
const write = (stream, buf) => new Promise((resolve) => (stream.write(buf) ? resolve() : stream.once('drain', resolve)));

// ---- one clip --------------------------------------------------------------------
// Opens a fresh page, draws frames 0 … motionFrames (the last is the held
// frame) once each and returns them as PNG buffers with their hashes.
async function capture(browser, origin, id) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1 });
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto(`${origin}/faults/clip.html?id=${encodeURIComponent(id)}&play=0`);
  await page.waitForFunction(() => window.clipMeta || window.clipError, null, { timeout: 180000 });
  const error = await page.evaluate(() => window.clipError ?? null);
  if (error) throw new Error(error);
  const meta = await page.evaluate(() => window.clipMeta);
  const pngs = [];
  const hashes = [];
  // Frames motionFrames … frames-1 are all the final layout: draw it once.
  for (let i = 0; i <= meta.motionFrames; i++) {
    const url = await page.evaluate(async (n) => {
      await window.renderFrame(n);
      return document.getElementById('clip').toDataURL('image/png');
    }, i);
    const png = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    pngs.push(png);
    hashes.push(createHash('sha256').update(png).digest('hex'));
  }
  await page.close();
  if (problems.length) throw new Error(`page errors for ${id}: ${problems.join(' | ')}`);
  // The page measures its own camera over every frame: nothing drawn may leave the panel.
  if (!(meta.camera.flyMarginPx > 0 && meta.camera.drawnMarginPx >= 0 && meta.camera.strokeTipPathMarginPx >= 0)) throw new Error(`${id}: the camera crops the cast (${JSON.stringify(meta.camera)})`);
  return { meta, pngs, hashes };
}

async function renderClip(browser, origin, id) {
  const started = Date.now();
  const { meta, pngs, hashes } = await capture(browser, origin, id);
  const digest = createHash('sha256').update(hashes.join('\n')).digest('hex');
  let verified = false;
  if (verify) {
    const again = await capture(browser, origin, id);
    const diff = hashes.findIndex((h, i) => h !== again.hashes[i]);
    if (diff >= 0 || again.hashes.length !== hashes.length) throw new Error(`${id}: second render differs (first at frame ${diff})`);
    verified = true;
  }
  if (framesDir) {
    const dir = path.join(framesDir, id);
    await mkdir(dir, { recursive: true });
    await Promise.all(pngs.map((png, i) => writeFile(path.join(dir, `${String(i).padStart(4, '0')}.png`), png)));
  }

  const mp4 = path.join(outDir, `${id}.mp4`);
  const jpg = path.join(outDir, `${id}.jpg`);
  let bytes = 0;
  let crfUsed = null;
  for (const crf of CRFS) {
    await ffmpeg(
      ['-f', 'image2pipe', '-framerate', String(meta.fps), '-c:v', 'png', '-i', '-', '-an', '-vf', `scale=${OUT}:${OUT}:flags=lanczos`, '-c:v', 'libx264', '-preset', 'veryslow', '-crf', String(crf),
        '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-movflags', '+faststart', mp4],
      async (stdin) => {
        for (let i = 0; i < meta.frames; i++) await write(stdin, pngs[Math.min(i, meta.motionFrames)]);
      },
    );
    bytes = (await stat(mp4)).size;
    crfUsed = crf;
    if (bytes <= MAX_BYTES) break;
  }
  if (bytes > MAX_BYTES) console.warn(`  ${id}: ${bytes} bytes at crf ${crfUsed}, over the ${MAX_BYTES} target`);
  await ffmpeg(['-f', 'image2pipe', '-c:v', 'png', '-i', '-', '-vf', `scale=${OUT}:${OUT}:flags=lanczos`, '-frames:v', '1', '-q:v', '6', '-update', '1', jpg], (stdin) => write(stdin, pngs[meta.posterFrame]));

  const entry = {
    id, title: meta.title, file: `${id}.mp4`, poster: `${id}.jpg`, width: OUT, height: OUT, fps: meta.fps,
    frames: meta.frames, seconds: Number((meta.frames / meta.fps).toFixed(2)), speed: Number(meta.speed.toFixed(4)),
    posterSeconds: Number((meta.posterFrame / meta.fps).toFixed(2)),
    bytes, crf: crfUsed, framesSha256: digest, verifiedTwice: verified, camera: meta.camera,
  };
  console.log(`  ${id}: ${entry.seconds} s, ${(bytes / 1e6).toFixed(2)} MB, crf ${crfUsed}, camera ${JSON.stringify(meta.camera)}, frames ${digest.slice(0, 12)}${verified ? ' (two renders identical)' : ''}, ${((Date.now() - started) / 1000).toFixed(0)} s`);
  return entry;
}

// ---- main ------------------------------------------------------------------------
const server = await serve();
const origin = `http://127.0.0.1:${server.address().port}`;
const { browser, from } = await findPlaywright();
let failed = false;
try {
  const page = await browser.newPage();
  await page.goto(`${origin}/faults/clip.html?play=0`);
  await page.waitForFunction(() => window.clipFaults, null, { timeout: 180000 });
  const all = await page.evaluate(() => window.clipFaults.map((f) => f.id));
  await page.close();
  if (listOnly) {
    console.log(all.join('\n'));
  } else {
    const ids = wanted.length ? wanted : all;
    const unknown = ids.filter((id) => !all.includes(id));
    if (unknown.length) throw new Error(`unknown fault id: ${unknown.join(', ')} (have: ${all.join(', ')})`);
    await mkdir(outDir, { recursive: true });
    const manifestPath = path.join(outDir, 'clips.json');
    let clips = {};
    try {
      clips = JSON.parse(await readFile(manifestPath, 'utf8')).clips ?? {};
    } catch { /* first run */ }
    console.log(`Playwright from ${path.relative(root, from) || '.'}; rendering ${ids.length} clip(s)`);
    for (const id of ids) clips[id] = await renderClip(browser, origin, id);
    // Keep the manifest in the fault list's order and drop clips of faults that no longer exist.
    const ordered = Object.fromEntries(all.filter((id) => clips[id]).map((id) => [id, clips[id]]));
    await writeFile(manifestPath, `${JSON.stringify({ clips: ordered }, null, 2)}\n`);
  }
} catch (err) {
  failed = true;
  console.error(err.message || err);
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
