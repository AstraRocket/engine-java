import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// This file names the character only as an escape, so it does not match itself.
const EM_DASH = '\u2014';
const EM_DASH_ENTITY = /&(?:mdash|#0*8212|#x0*2014);/i;

const searchable = (path, line) => (/\.mdx?$/.test(path) ? line.replace(/`[^`\n]*`/g, '') : line);

const repo = fileURLToPath(new URL('../..', import.meta.url)).replace(/\\/g, '/').replace(/\/?$/, '/');

const skipped = [
  '/.git',
  '/dist',
  '/src/java',
  // Patched copies of upstream OpenRocket sources: their comments are upstream's text, kept as written.
  '/patches/info',
  '/.openrocket-src',
  '/.openrocket-build',
  '/build',
  '/reference/build',
  '/.gradle',
  '/bin',
];

const walk = (dir, keep, out = []) => {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules') continue;
    const full = `${dir}/${entry}`;
    if (skipped.some((tail) => full.endsWith(tail))) continue;
    if (statSync(full).isDirectory()) walk(full, keep, out);
    else if (keep(full)) out.push(full);
  }
  return out;
};

const anyFile = () => true;

const roots = [];
const tree = (dir, keep) => {
  roots.push(dir);
  return existsSync(dir) ? walk(dir, keep) : [];
};

const files = [...tree(repo.slice(0, -1), anyFile)];

const hits = (paths) => {
  const found = [];
  for (const path of paths) {
    const bytes = readFileSync(path);
    if (bytes.includes(0)) continue;
    const lines = bytes.toString('utf8').split('\n');
    lines.forEach((line, i) => {
      if (line.includes(EM_DASH) || EM_DASH_ENTITY.test(searchable(path, line))) {
        found.push(`${path.slice(repo.length)}:${i + 1}`);
      }
    });
  }
  return found;
};

describe('the em dash', () => {
  it('starts only from folders the repository tracks', () => {
    const untracked = roots.filter(
      (dir) => !existsSync(dir) || execFileSync('git', ['ls-files', '--', dir], { cwd: repo }).length === 0,
    );
    assert.deepEqual(untracked, []);
  });

  it('scans the trees it claims to', () => {
    assert.equal(files.some((f) => f.endsWith('/src/api/java/api/OpenRocketEngine.java')), true);
    assert.equal(files.some((f) => f.includes('/src/java/')), false);
    assert.equal(files.some((f) => f.endsWith('/build.gradle')), true);
    assert.equal(files.some((f) => f.endsWith('/extract/manifest.txt')), true);
    assert.equal(files.some((f) => f.includes('/.openrocket-src/')), false);
    assert.equal(files.some((f) => f.includes('/.github/workflows/')), true);
    assert.equal(files.some((f) => f.endsWith('/.gitattributes')), true);
    assert.equal(files.some((f) => f.endsWith('/CODE_OF_CONDUCT.md')), true);
  });

  it('is caught written as an entity, outside a Markdown code span', () => {
    const amp = '&';
    for (const e of [`${amp}mdash;`, `${amp}#8212;`, `${amp}#x2014;`, `${amp}#X2014;`]) {
      assert.equal(EM_DASH_ENTITY.test(searchable('/a.tsx', `<td>${e}</td>`)), true);
      assert.equal(EM_DASH_ENTITY.test(searchable('/a.md', `a ${e} b`)), true);
      assert.equal(EM_DASH_ENTITY.test(searchable('/a.md', `a \`${e}\` b`)), false);
    }
    assert.equal(EM_DASH_ENTITY.test(`${amp}ndash;`), false);
  });

  it('appears nowhere in scope', () => {
    assert.deepEqual(hits(files), []);
  });
});
