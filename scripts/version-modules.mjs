// Stamp content hashes on module URLs, so a browser holding a cached copy of
// an old module (mindbendingpixels.com caches JS for 4 hours) fetches the new
// one instead of mixing it with a new page or new figures.json.
//
//   node scripts/version-modules.mjs     run before syncing to the site
//
// Leaves first (src/*.js), then the files that import them, then the pages.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('..', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const hash = (p) => createHash('sha256').update(read(p)).digest('hex').slice(0, 10);

// [file to edit, the module path it references (relative to the repo), how it's written there]
const STEPS = [
  // standard.js (the standard cast) is imported by both pages and imports the
  // caster and the old stroke itself, so it is stamped before its importers.
  ['src/standard.js', 'src/caster.js', './caster.js'],
  ['src/standard.js', 'src/stroke.js', './stroke.js'],
  // casts.js (the registry) imports the caster and standard.js, and is
  // imported by the sim page.
  ['src/casts.js', 'src/caster.js', './caster.js'],
  ['src/casts.js', 'src/standard.js', './standard.js'],
  // The film strip: moments.js reads the loop finder, filmstrip.js draws with
  // scene.js; both, and the panel, are imported by the sim page.
  ['src/moments.js', 'src/rodline.js', './rodline.js'],
  ['src/filmstrip.js', 'src/rodline.js', './rodline.js'],
  ['src/filmstrip.js', 'src/scene.js', './scene.js'],
  ['src/filmstrip.js', 'src/moments.js', './moments.js'],
  ['src/mouse.js', 'src/stroke.js', './stroke.js'],
  ['src/mouse.js', 'src/design.js', './design.js'],
  ['src/main.js', 'src/mouse.js', './mouse.js'],
  // ?voice=1: voice.js (the WUMP detector) and mic.js import nothing.
  ['src/main.js', 'src/voice.js', './voice.js'],
  ['src/main.js', 'src/mic.js', './mic.js'],
  ['src/main.js', 'src/panel.js', './panel.js'],
  ['src/main.js', 'src/filmstrip.js', './filmstrip.js'],
  ['src/main.js', 'src/casts.js', './casts.js'],
  ['src/main.js', 'src/rodline.js', './rodline.js'],
  ['src/main.js', 'src/stroke.js', './stroke.js'],
  ['src/main.js', 'src/standard.js', './standard.js'],
  ['src/main.js', 'src/design.js', './design.js'],
  ['essay/essay.js', 'src/rodline.js', '../src/rodline.js'],
  ['essay/essay.js', 'src/standard.js', '../src/standard.js'],
  ['essay/essay.js', 'src/scene.js', '../src/scene.js'],
  ['engine.html', 'src/main.js', './src/main.js'],
  ['ui/casting.js', 'ui/header.js', './header.js'],
  ['ui/casting.js', 'ui/motion-glyphs.js', './motion-glyphs.js'],
  ['ui/casting.js', 'ui/voice-diag.js', './voice-diag.js'],
  ['ui/study.js', 'ui/header.js', './header.js'],
  ['index.html', 'ui/casting.js', './ui/casting.js'],
  ['index.html', 'ui/views.css', 'ui/views.css'],
  ['index.html', 'ui/casting.css', 'ui/casting.css'],
  ['ui/design.js', 'ui/header.js', './header.js'],
  ['ui/design.js', 'src/design.js', '../src/design.js'],
  ['design.html', 'ui/views.css', 'ui/views.css'],
  ['design.html', 'ui/design.css', 'ui/design.css'],
  ['design.html', 'ui/design.js', './ui/design.js'],
  ['study.html', 'ui/views.css', 'ui/views.css'],
  ['study.html', 'ui/study.js', './ui/study.js'],
  ['essay/index.html', 'essay/essay.js', './essay.js'],
];

for (const [file, dep, spec] of STEPS) {
  const s = read(file);
  const re = new RegExp(`(['"])${spec.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(\\?v=[0-9a-f]+)?\\1`, 'g');
  const next = s.replace(re, (_, q) => `${q}${spec}?v=${hash(dep)}${q}`);
  if (next === s && !re.test(s)) throw new Error(`${file}: no reference to ${spec}`);
  writeFileSync(new URL(file, root), next);
}
console.log('stamped:', STEPS.map(([f, d]) => `${f} → ${d}?v=${hash(d)}`).join('\n        '));
