// Check the technical reference page's links against the code they cite.
//
//   node scripts/check-reference.mjs                 check reference/index.html
//   node scripts/check-reference.mjs --repin <sha>   move every source link to another commit
//   node scripts/check-reference.mjs --essay <file>  check essay links against another copy of the essay
//
// Every source link on the page is a GitHub permalink pinned to a commit,
//   https://github.com/andyed/fly-casting-sim/blob/<40-hex sha>/<path>#L<a>-L<b>
// and carries data-anchor="<token>": a short string that must appear in those
// lines. For each link this checks, with `git show <sha>:<path>`, that the file
// exists at that commit, the range is inside it and the token is in the range.
// It also checks that the pinned commit is on a remote branch (so GitHub serves
// it), that every ../essay/#id link names an id in essay/index.html, and that
// every in-page #id link has a target. Exits non-zero listing what failed.
//
// --repin finds each link's lines in the new commit: the old range's text if it
// occurs exactly once in the new file, else the anchor token if that occurs
// exactly once (the range keeps its length and the token's offset in it).
// Anything else is reported and nothing is written.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PAGE = fileURLToPath(new URL('../reference/index.html', import.meta.url));
const REPO = 'https://github.com/andyed/fly-casting-sim/blob/';
const argv = process.argv.slice(2);
const opt = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null);

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
const cache = new Map();
// Lines of a file at a commit, or null when it is not there.
function linesAt(sha, path) {
  const key = `${sha}:${path}`;
  if (!cache.has(key)) {
    let text = null;
    try { text = git('show', key); } catch { text = null; }
    cache.set(key, text == null ? null : text.split('\n'));
  }
  return cache.get(key);
}
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? unescape(m[1]) : null; };

const html = readFileSync(PAGE, 'utf8');
const tags = html.match(/<a\s[^>]*>/g) || [];
const fails = [];
const links = [];
for (const tag of tags) {
  const href = attr(tag, 'href');
  if (!href || !href.startsWith(REPO)) continue;
  const m = href.slice(REPO.length).match(/^([^/]+)\/([^#]+)#L(\d+)(?:-L(\d+))?$/);
  if (!m) { fails.push(`${href}: not of the form <sha>/<path>#L<a>-L<b>`); continue; }
  const [, sha, path, a, b] = m;
  links.push({ tag, href, sha, path, from: Number(a), to: Number(b ?? a), anchor: attr(tag, 'data-anchor') });
}

function check(l) {
  if (!/^[0-9a-f]{40}$/.test(l.sha)) return 'the commit is not a full 40-character SHA';
  if (!l.anchor) return 'no data-anchor';
  const lines = linesAt(l.sha, l.path);
  if (!lines) return 'no such file at that commit';
  if (l.from < 1 || l.to < l.from || l.to > lines.length) return `lines ${l.from}-${l.to} are outside the file (${lines.length} lines)`;
  if (!lines.slice(l.from - 1, l.to).join('\n').includes(l.anchor)) return `anchor "${l.anchor}" is not in lines ${l.from}-${l.to}`;
  return null;
}

// ---- --repin ---------------------------------------------------------------------
const repin = opt('--repin');
if (repin) {
  if (!/^[0-9a-f]{40}$/.test(repin)) { console.error('--repin needs a full 40-character SHA'); process.exit(2); }
  const indexOfBlock = (hay, block) => {
    const at = [];
    for (let i = 0; i + block.length <= hay.length; i++) {
      let same = true;
      for (let j = 0; j < block.length && same; j++) same = hay[i + j] === block[j];
      if (same) at.push(i);
    }
    return at;
  };
  let out = html;
  const moved = [];
  for (const l of links) {
    const bad = check(l);
    if (bad) { fails.push(`${l.path}#L${l.from}-L${l.to}: ${bad} (fix the page before repinning)`); continue; }
    const old = linesAt(l.sha, l.path);
    const now = linesAt(repin, l.path);
    if (!now) { fails.push(`${l.path}: no such file at ${repin}`); continue; }
    const block = old.slice(l.from - 1, l.to);
    let from = null;
    const whole = indexOfBlock(now, block);
    if (whole.length === 1) from = whole[0] + 1;
    else {
      const hits = now.map((s, i) => (s.includes(l.anchor) ? i : -1)).filter((i) => i >= 0);
      const offset = block.findIndex((s) => s.includes(l.anchor)); // -1 when the token spans lines
      if (hits.length === 1 && offset >= 0) from = hits[0] + 1 - offset;
      else if (hits.length === 0) { fails.push(`${l.path}#L${l.from}-L${l.to}: anchor "${l.anchor}" is missing at ${repin.slice(0, 9)}`); continue; }
      else { fails.push(`${l.path}#L${l.from}-L${l.to}: anchor "${l.anchor}" is ambiguous at ${repin.slice(0, 9)} (${hits.length} lines, and the old lines do not occur once)`); continue; }
    }
    const to = from + (l.to - l.from);
    if (from < 1 || to > now.length) { fails.push(`${l.path}#L${l.from}-L${l.to}: moved range ${from}-${to} is outside the file`); continue; }
    const href = `${REPO}${repin}/${l.path}#L${from}${l.to === l.from && !/-L\d+$/.test(l.href) ? '' : `-L${to}`}`;
    moved.push({ l, href, from, to });
  }
  if (fails.length) {
    console.error(`repin FAILED, nothing written: ${fails.length} of ${links.length} links\n  ` + fails.join('\n  '));
    process.exit(1);
  }
  let shifted = 0;
  for (const { l, href, from } of moved) {
    if (from !== l.from) shifted++;
    out = out.split(`href="${l.href}"`).join(`href="${href}"`);
  }
  // Visible labels and prose that name the commit follow the hrefs.
  const olds = new Set(links.map((l) => l.sha));
  for (const o of olds) out = out.split(o).join(repin).split(`>${o.slice(0, 7)}<`).join(`>${repin.slice(0, 7)}<`);
  writeFileSync(PAGE, out);
  console.log(`repinned ${links.length} links to ${repin}; ${shifted} ranges moved. Link text that shows line numbers is not rewritten: read the page, then run the check.`);
  process.exit(0);
}

// ---- check -----------------------------------------------------------------------
for (const l of links) {
  const bad = check(l);
  if (bad) fails.push(`${l.path}#L${l.from}-L${l.to}: ${bad}`);
}
const shas = [...new Set(links.map((l) => l.sha))];
if (shas.length > 1) fails.push(`links are pinned to ${shas.length} commits: ${shas.join(', ')}`);
for (const sha of shas) {
  let remote = '';
  try { remote = git('branch', '-r', '--contains', sha).trim(); } catch { remote = ''; }
  if (!remote) fails.push(`commit ${sha} is on no remote branch: GitHub may not serve it`);
}

// Essay links: ../essay/#id must name an id in the essay.
const essayPath = opt('--essay') || fileURLToPath(new URL('../essay/index.html', import.meta.url));
const idsOf = (text) => new Set([...text.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const essayIds = idsOf(readFileSync(essayPath, 'utf8'));
const pageIds = idsOf(html);
let essayLinks = 0;
let inPage = 0;
for (const tag of tags) {
  const href = attr(tag, 'href');
  if (!href) continue;
  const e = href.match(/^\.\.\/essay\/(?:index\.html)?#(.+)$/);
  if (e) {
    essayLinks++;
    if (!essayIds.has(e[1])) fails.push(`${href}: no id="${e[1]}" in ${essayPath}`);
  } else if (href.startsWith('#')) {
    inPage++;
    if (!pageIds.has(href.slice(1))) fails.push(`${href}: no such id on the page`);
  }
}

if (fails.length) {
  console.error(`FAIL: ${fails.length} problems (${links.length} source links, ${essayLinks} essay links, ${inPage} in-page links)\n  ` + fails.join('\n  '));
  process.exit(1);
}
console.log(`OK: ${links.length} source links at ${shas[0]}, ${essayLinks} essay links, ${inPage} in-page links`);
