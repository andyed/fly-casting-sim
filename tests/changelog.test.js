// The change log is one text: CHANGELOG.md in the repo, and the page the site
// serves from it. This fails when one is edited without the other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

test('change log: the page is generated from CHANGELOG.md and is up to date', () => {
  const r = spawnSync(process.execPath, [root + 'scripts/changelog.mjs', '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
});

test('change log: every link in it points at a file in the repo', () => {
  const md = readFileSync(root + 'CHANGELOG.md', 'utf8');
  const links = [...md.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]).filter((u) => !/^https?:/.test(u));
  assert.ok(links.length > 5, 'expected links in the change log');
  for (const u of links) {
    const path = u.replace(/^\.\//, '').split('#')[0];
    const file = path === '' || path.endsWith('/') ? path + 'index.html' : path;
    assert.ok(existsSync(root + file), `${u} -> ${file} is missing`);
  }
});
