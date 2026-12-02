/**
 * Whether patches/LEDGER.md explains a fingerprint where a reviewer reads it: as a code span (`1a2b3c4d5e6f`) in one
 * paragraph, list item or table row that also names what it fingerprints, inside a section whose `##` heading ends
 * in a real date no later than tomorrow.
 *
 * It fails closed rather than parsing Markdown. A dated section explains nothing when it holds anything that can keep
 * text off the rendered page: `<` (HTML, comments, `details`), `$` (math), `](` or `][` (links), a link reference
 * definition, a fence with an info string (`math`), or an underlined (setext) heading. The one thing set aside first
 * is an unambiguous code span: single backticks that open and close on one line, on a line with no doubled or
 * escaped backtick, which the page shows as code. Anything less certain is read as it stands.
 *
 * `name` is the patch's file name (`FinSet.java`, matched whole, so `FreeformFinSet.java` does not count), or
 * `@manifest`, `@upstream`, `@patches` or `@shims` for the tree fingerprints.
 */
export function ledgerExplains(ledger, fingerprint, name, today = new Date()) {
  const named = new RegExp(`(?<![A-Za-z0-9_])${escape(name)}(?![A-Za-z0-9_])`);
  const span = `\`${fingerprint}\``;
  return sections(ledger).some(
    (s) => datedHeading(s.heading, today) && clean(s.lines) && blocks(s.lines).some((b) => explains(b, span, named)),
  );
}

/** What an entry needs for `ledgerExplains`, in words, for `--check` to print when it refuses one. */
export const LEDGER_RULE =
  'its fingerprint as a code span and its file name in one paragraph or list item, under a ' +
  '`## <what changed> - YYYY-MM-DD` heading, with no placeholder left after WHY:. The whole section has to be ' +
  'plain: outside single-backtick code spans that open and close on one line, no `<` (write a tag, a generic ' +
  'or a comparison as code), no `$`, no `[` or `]` (write a URL bare), no fence with a language after it, no ' +
  'table, and no `===` or `---` line directly under text. A line with a doubled or escaped backtick, and a ' +
  'paragraph with an odd number of backticks on any line, set no span aside.';

/** The `##` sections, split at level-one and level-two headings outside fenced code. */
function sections(ledger) {
  const out = [];
  let current = null;
  let fence = null;
  // A lone CR is a line ending too.
  for (const raw of ledger.split(/\r\n|\r|\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
    } else if (mark) {
      fence = mark;
    } else {
      const atx = /^ {0,3}(#{1,2})(?:\s+(.*))?$/.exec(raw);
      if (atx) {
        current = { heading: atx[1].length === 2 ? (atx[2] ?? '') : null, lines: [] };
        out.push(current);
        continue;
      }
    }
    current?.lines.push({ raw, fenced: Boolean(fence) || Boolean(mark) });
  }
  return out;
}

function datedHeading(text, today) {
  if (text === null || text.includes('<what changed>') || hides(shown(text))) return false;
  const ymd = /\s-\s(\d{4}-\d{2}-\d{2})\s*#*\s*$/.exec(text)?.[1];
  if (!ymd) return false;
  const [y, m, d] = ymd.split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return false;
  // A day of slack for time zones.
  return at.getTime() <= today.getTime() + 86_400_000;
}

/** No construct in the section that can carry text the page does not show. */
function clean(lines) {
  // On the page a code span can pair backticks across the lines of a paragraph, so a paragraph with any line of
  // unpaired backticks sets nothing aside at all.
  const read = [];
  let paragraph = [];
  const flush = () => {
    const odd = paragraph.some((l) => (l.raw.match(/`/g) ?? []).length % 2 === 1);
    for (const l of paragraph) read.push(odd ? l.raw : shown(l.raw));
    paragraph = [];
  };
  for (const l of lines) {
    if (!l.raw.trim()) flush();
    else paragraph.push(l);
  }
  flush();
  if (read.some(hides)) return false;
  // A fence with an info string anywhere (`math` draws its text as typeset space), nested in a list or quote too.
  if (read.some((line) => /(`{3,}|~{3,})[ \t]*[^\s`~]/.test(line))) return false;
  // A table: the page drops cells past the header's count.
  if (lines.some((l) => isDelimiter(l.raw))) return false;
  // An underline turns the line above into a heading of its own (or is a rule): either way, refused.
  return !lines.some((l, i) => !l.fenced && i > 0 && lines[i - 1].raw.trim() && /^ {0,3}(=+|-+)\s*$/.test(l.raw));
}

// Any bracket: link and image labels, reference definitions and their shortcut uses can all span lines.
const hides = (line) => /[<$[\]]/.test(line);

/** One line with its unambiguous code spans set aside; a line with doubled or escaped backticks stays as it is. */
const shown = (line) => (/``|\\`/.test(line) ? line : line.replace(/`[^`]+`/g, ''));

/** Paragraphs, list items and table rows, outside fenced code. */
function blocks(lines) {
  const out = [];
  let block = [];
  let table = false;
  const end = () => {
    if (block.length) out.push(block.join('\n'));
    block = [];
  };
  lines.forEach(({ raw, fenced }, i) => {
    if (fenced || !raw.trim()) {
      end();
      table = false;
      return;
    }
    if (!table && isDelimiter(lines[i + 1]?.raw ?? '') && /\|/.test(shown(raw))) table = true;
    // In a table every line is a row of its own; a list marker starts an item.
    if (table || /^\s*(?:[-*+]|\d+\.)\s/.test(raw)) end();
    block.push(raw);
    if (table) end();
  });
  end();
  return out;
}

function explains(block, span, named) {
  if (!block.includes(span) || !named.test(block)) return false;
  // The unfilled template, or a placeholder for the reason: at the end of the entry, or anywhere for the named ones.
  // Case matters (`WHY: Reason: ...` is a reason), and a reason may wrap onto the next line.
  return !/WHY:\s*(?:n\/?a)?[\s.?!-]*$/.test(block) && !/WHY:\s*(?:<reason>|REASON\b|TODO\b|TBD\b)/.test(block);
}

/** A table's delimiter row, piped or not, one column or more: `| --- |`, `--- | :---:`. */
const isDelimiter = (line) => /\|/.test(line) && /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/.test(line);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
