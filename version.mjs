#!/usr/bin/env node
// Raises the version in package.json, the one a release is tagged with (see "Release" in the README).
//   node version.mjs          patch, 0.4.2 to 0.4.3
//   node version.mjs minor    0.4.2 to 0.5.0
//   node version.mjs major    0.4.2 to 1.0.0
// Prints what it did as library-cli --updateversion does in the simulator. Makes no git commit or tag.
// version.bat and version.sh run it.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const path = join(dirname(fileURLToPath(import.meta.url)), 'package.json');

const part = process.argv[2] ?? 'patch';
if (!['patch', 'minor', 'major'].includes(part)) {
  console.log(`Unknown part '${part}': use patch, minor or major.`);
  process.exit(1);
}

const text = readFileSync(path, 'utf8');
const line = /^(\s*"version":\s*")(\d+)\.(\d+)\.(\d+)(")/m;
const match = text.match(line);
if (!match) {
  console.log(`No version found in ${path}.`);
  process.exit(1);
}
const [major, minor, patch] = match.slice(2, 5).map(Number);
const to =
  part === 'major' ? `${major + 1}.0.0` : part === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;

writeFileSync(path, text.replace(line, `$1${to}$5`));

const now = new Date();
const date = [now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('/') + `/${now.getFullYear()}`;
console.log(`Updated version with '${to}', '${date}'.`);
