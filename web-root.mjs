// The simulator's web app, which the engine is vendored into and which the checks read the vendored engine from.
// SIMULATOR_WEB when set; else ../web, with engine-java inside a simulator checkout; else ../simulator/web, with
// engine-java beside one.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE_ROOT = fileURLToPath(new URL('.', import.meta.url));

const isWeb = (dir) => {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name === 'astrarocket-web';
  } catch {
    return false;
  }
};

let found;

export function webRoot() {
  if (found) return found;
  const set = process.env.SIMULATOR_WEB;
  if (set) {
    if (!isWeb(resolve(set))) throw new Error(`SIMULATOR_WEB=${set} is not the simulator's web folder`);
    return (found = resolve(set));
  }
  for (const dir of [join(ENGINE_ROOT, '..', 'web'), join(ENGINE_ROOT, '..', 'simulator', 'web')]) {
    if (existsSync(dir) && isWeb(dir)) return (found = resolve(dir));
  }
  throw new Error(
    "No simulator web folder at ../web or ../simulator/web. Set SIMULATOR_WEB to the one to use, e.g. ../simulator-dev/web.",
  );
}
