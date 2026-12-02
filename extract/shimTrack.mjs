/**
 * What `extract.mjs` needs to track the shims: the top-level type names a Java file declares, and what moved between
 * `extract/SHIMS.txt` and the tree as it stands.
 */

/**
 * `text` with every comment, string, text block and char literal replaced by a space, so what is left is code. A
 * text block ends at the first `"""` that is not escaped.
 */
export function blankLiterals(text) {
  return text.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"""(?:\\[\s\S]|[^\\])*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,
    ' ',
  );
}

/** The package `text` declares, or null for the default package. */
export function declaredPackage(text) {
  return /^\s*package\s+([\w.]+)\s*;/m.exec(blankLiterals(text))?.[1] ?? null;
}

/**
 * The top-level type names `text` declares. Top level is brace depth 0 once comments, strings, text blocks and char
 * literals are blanked, so indentation, an annotation or a comment on the same line, or any modifier order still
 * counts, and a nested type or a name inside a string does not.
 */
export function declaredTypeNames(text) {
  const code = blankLiterals(text);
  let depth = 0;
  let top = '';
  for (const ch of code) {
    if (ch === '}') depth--;
    top += depth === 0 ? ch : ' ';
    if (ch === '{') depth++;
  }
  return [...top.matchAll(/(?<![\w.$])(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
}

/**
 * Each shadowed class whose pair moved since `baseline` recorded it, with why. `baseline` maps a class path to
 * `{ upstream, shim }` hashes (`shim` null when SHIMS.txt has no third column); `current` maps each class a shim
 * shadows today to the same pair. A baseline entry with no shim today is listed too, so a shim can only leave
 * tracking where a reviewer sees it.
 */
export function shimChanges(baseline, current) {
  const out = [];
  for (const [rel, now] of current) {
    const was = baseline.get(rel);
    if (!was) {
      out.push({ rel, why: 'not in SHIMS.txt' });
      continue;
    }
    const why = [
      was.upstream !== now.upstream && 'upstream changed since this shim was reviewed',
      was.shim === null && 'no shim hash recorded',
      was.shim !== null && was.shim !== now.shim && 'our shim changed since it was reviewed',
    ].filter(Boolean);
    if (why.length) out.push({ rel, why: why.join(', ') });
  }
  for (const rel of baseline.keys()) {
    if (!current.has(rel)) out.push({ rel, why: 'baseline entry has no shim (or upstream dropped the class)' });
  }
  return out;
}
