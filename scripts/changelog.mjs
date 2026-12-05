// Writes changelog/index.html from CHANGELOG.md, so the repo's change log and
// the page on the site are one text.
//   node scripts/changelog.mjs           write the page
//   node scripts/changelog.mjs --check   exit 1 if the page is out of date
//
// CHANGELOG.md uses a small subset of Markdown: "# " title, "## " a dated
// entry, "### " a heading inside it, "- " and "1. " lists, paragraphs, and
// inline [text](url), **bold** and `code`. Links there are relative to the
// repo root; the page sits one folder down, so they get "../" here.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const src = readFileSync(root + 'CHANGELOG.md', 'utf8');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const href = (u) => (/^(https?:|#)/.test(u) ? u : '../' + u.replace(/^\.\//, ''));
const inline = (s) => esc(s)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, t, u) => `<a href="${href(u)}">${t}</a>`);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

let title = "What's new";
const out = [];
let list = null; // 'ul' | 'ol' | null
let entry = '';
const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
const closeEntry = () => { closeList(); if (entry) { out.push('</section>'); entry = ''; } };

for (const raw of src.split('\n')) {
  const line = raw.trimEnd();
  let m;
  if ((m = line.match(/^# (.+)/))) { title = m[1]; continue; }
  if ((m = line.match(/^## (.+)/))) {
    closeEntry();
    entry = slug(m[1]);
    out.push(`<section id="${entry}">`, `<h2>${inline(m[1])}</h2>`);
    continue;
  }
  // Text before the first dated entry is a note for people reading the file.
  if (!entry) continue;
  if ((m = line.match(/^### (.+)/))) { closeList(); out.push(`<h3 id="${entry}-${slug(m[1])}">${inline(m[1])}</h3>`); continue; }
  if ((m = line.match(/^- (.+)/))) { if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
  if ((m = line.match(/^\d+\. (.+)/))) { if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
  if (!line) { closeList(); continue; }
  closeList();
  out.push(`<p>${inline(line)}</p>`);
}
closeEntry();

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)} · Fly casting sim</title>
<meta name="description" content="What has been added to the fly casting sim, its essay and its pages, newest first.">
<meta name="theme-color" content="#0a0a0f">
<link rel="canonical" href="https://andyed.github.io/fly-casting-sim/changelog/">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree:wght@500;600;700;800&display=swap">
<style>
/* The sim's own palette. Every text pair is at least 8:1 on --bg and on --raised. */
:root { color-scheme: dark; --bg: #0a0a0f; --raised: #171b22; --rule: #3a4450; --cream: #e6e4d2; --muted: #c2cbd0; --accent: #7fd3e3; }
* { box-sizing: border-box; }
html { background: var(--bg); }
body {
  margin: 0; background: var(--bg); color: var(--cream);
  font: 500 17px/1.55 "Figtree", "SF Pro Display", "Segoe UI", system-ui, sans-serif; -webkit-font-smoothing: antialiased;
  padding: max(28px, env(safe-area-inset-top)) max(18px, env(safe-area-inset-right)) max(56px, env(safe-area-inset-bottom)) max(18px, env(safe-area-inset-left));
}
main { max-width: 40rem; margin: 0 auto; }
h1 { font-size: 2.1rem; line-height: 1.1; font-weight: 800; margin: 0; text-wrap: balance; }
h2 { font-size: 1.45rem; line-height: 1.2; font-weight: 800; margin: 0 0 4px; padding-top: 22px; border-top: 1px solid var(--rule); }
h3 { font-size: 1.1rem; line-height: 1.25; font-weight: 700; margin: 26px 0 10px; color: var(--accent); }
section { margin-top: 40px; }
p { margin: 0 0 12px; }
ul, ol { margin: 0; padding-left: 1.3rem; display: flex; flex-direction: column; gap: 10px; }
li { min-width: 0; padding-left: 2px; }
li::marker { color: var(--muted); }
a { color: var(--accent); text-underline-offset: 3px; }
a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
nav { display: flex; flex-wrap: wrap; gap: 4px 20px; margin-top: 10px; }
nav a { display: inline-flex; align-items: center; min-height: 44px; font-weight: 700; }
code { font: 600 0.9em/1.4 ui-monospace, "SF Mono", Menlo, monospace; background: var(--raised); border: 1px solid var(--rule); border-radius: 5px; padding: 1px 6px; overflow-wrap: anywhere; }
</style>
</head>
<body>
<main>
  <header>
    <h1>${esc(title)}</h1>
    <nav aria-label="Site"><a href="../">The sim</a><a href="../essay/">Essay</a><a href="../faults/videos.html">Faults</a><a href="../casts/">Casts</a><a href="../reference/">Reference</a><a href="../controls/">Controls</a><a href="https://github.com/andyed/fly-casting-sim">Source on GitHub</a></nav>
  </header>
${out.join('\n')}
</main>
</body>
</html>
`;

const file = root + 'changelog/index.html';
if (process.argv.includes('--check')) {
  let now = '';
  try { now = readFileSync(file, 'utf8'); } catch { /* missing counts as stale */ }
  if (now !== page) { console.error('changelog/index.html is out of date: run node scripts/changelog.mjs'); process.exit(1); }
  console.log('changelog/index.html matches CHANGELOG.md');
} else {
  mkdirSync(root + 'changelog', { recursive: true });
  writeFileSync(file, page);
  console.log('wrote changelog/index.html');
}
