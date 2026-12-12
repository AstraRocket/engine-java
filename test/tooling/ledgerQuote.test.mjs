import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ledgerExplains as explains } from '../../extract/ledgerQuote.mjs';

const engine = (rel) => fileURLToPath(new URL(`../../${rel}`, import.meta.url));

const FP = '1a2b3c4d5e6f';
const dated = (body) => `# Ledger\n\n## Fin lift - 2026-11-29\n\n${body}\n`;

describe('the LEDGER explanation a patch fingerprint needs', () => {
  it('is an entry under a dated heading that names the file', () => {
    assert.equal(
      explains(dated(`- \`aerodynamics/barrowman/FinSetCalc.java\` \`${FP}\`: WHY: a reason.`), FP, 'FinSetCalc.java'),
      true,
    );
  });

  it('may wrap, as long as the file and the fingerprint are in one list item', () => {
    const ledger = dated(
      `- **Fingerprints:** \`CustomExpression.java\` \`aaaaaaaaaaaa\`, \`IndexExpression.java\`\n  \`${FP}\` (25).`,
    );
    assert.equal(explains(ledger, FP, 'IndexExpression.java'), true);
  });

  it('is not the fingerprint pasted into an HTML comment, which the rendered page hides', () => {
    const ledger = dated(`Some unrelated line about FinSetCalc.java. <!-- \`${FP}\` -->`);
    // A plain substring test of the file accepts it.
    assert.equal(ledger.includes(FP), true);
    assert.equal(explains(ledger, FP, 'FinSetCalc.java'), false);
  });

  for (const [what, body] of [
    ['a link reference definition', `[x]: <> "\`FinSetCalc.java\` \`${FP}\`"`],
    ['a link target', `- \`FinSetCalc.java\` [see](https://example.test/\`${FP}\`)`],
    ['a link title', `- \`FinSetCalc.java\` [see](https://example.test "\`${FP}\`")`],
    ['a collapsed details block', `<details>\n\n- \`FinSetCalc.java\` \`${FP}\`\n\n</details>`],
    ['a fenced code block', `\`\`\`\n- \`FinSetCalc.java\` \`${FP}\`\n\`\`\``],
    ['a longer token', `- \`FinSetCalc.java\` \`99${FP}00\``],
    [
      'the unfilled bless template',
      `- \`FinSetCalc.java\` \`${FP}\`: 644 -> 645 lines (patch content changed). WHY: <reason>`,
    ],
  ]) {
    it(`is not the fingerprint in ${what}, which the page does not show as an explanation`, () => {
      assert.equal(explains(dated(body), FP, 'FinSetCalc.java'), false);
    });
  }

  for (const [what, heading] of [
    ['an impossible date', '## Fin lift - 2099-99-99'],
    ['a date still to come', '## Fin lift - 2999-01-01'],
    ['the template heading', '## <what changed> - 2026-11-29'],
  ]) {
    it(`is not an entry under ${what}`, () => {
      assert.equal(explains(`# Ledger\n\n${heading}\n\n- \`FinSetCalc.java\` \`${FP}\`\n`, FP, 'FinSetCalc.java'), false);
    });
  }

  it('ends a dated section at an undated heading, and counts nothing in a section with an underlined heading', () => {
    const entry = `- \`FinSetCalc.java\` \`${FP}\``;
    assert.equal(explains(dated(`   ## Notes\n\n${entry}`), FP, 'FinSetCalc.java'), false);
    assert.equal(explains(dated(`Notes\n-----\n\n${entry}`), FP, 'FinSetCalc.java'), false);
    // Setext headings are refused outright, dated or not: one fewer way to read a heading differently from the page.
    assert.equal(explains(`# Ledger\n\nFin lift - 2026-11-29\n-----\n\n${entry}\n`, FP, 'FinSetCalc.java'), false);
  });

  it('does not take a dated heading inside a fenced code block', () => {
    const ledger = `# Ledger\n\n## Notes\n\n\`\`\`\n## fake - 2026-11-29\n\`\`\`\n\n- \`FinSetCalc.java\` \`${FP}\`\n`;
    assert.equal(explains(ledger, FP, 'FinSetCalc.java'), false);
  });

  it('takes the template heading as printed, indented two spaces, once filled in', () => {
    const ledger = `# Ledger\n\n## Notes\n\n  ## Fin lift - 2026-11-29\n  - \`FinSetCalc.java\` \`${FP}\`: a reason.\n`;
    assert.equal(explains(ledger, FP, 'FinSetCalc.java'), true);
  });

  it('counts nothing in a section with a table, whose page drops cells past the header', () => {
    const table = `| File | Fingerprint |\n| --- | --- |\n| \`FinSet.java\` | \`${FP}\` |`;
    assert.equal(explains(dated(table), FP, 'FinSet.java'), false);
    assert.equal(
      explains(dated(`| Note |\n| --- |\n| see below | \`FinSet.java\` \`${FP}\`: a reason. |`), FP, 'FinSet.java'),
      false,
    );
  });

  for (const [what, body] of [
    [
      'a link reference definition whose label spans lines',
      `[\`FinSetCalc.java\`\n\`${FP}\`: WHY: a reason.]: https://example.test`,
    ],
    ['a link reference definition in a quote', `> [r]: https://example.test "\`FinSetCalc.java\` \`${FP}\`"`],
    ['a shortcut reference image', `- ![\`FinSetCalc.java\` \`${FP}\`: WHY: a reason.]`],
    [
      'a code span the page pairs across the lines of a paragraph',
      `The grave key (\`) now ends a token,\n\` and so does this. <!-- \`FinSetCalc.java\` \`${FP}\`: WHY: a reason. -->`,
    ],
  ]) {
    it(`counts nothing in a section holding ${what}`, () => {
      assert.equal(explains(dated(body), FP, 'FinSetCalc.java'), false);
    });
  }

  it('reads a lone carriage return as a line end', () => {
    assert.equal(
      explains(dated(`Text.\r[r]: https://example.test "\`FinSetCalc.java\` \`${FP}\`"`), FP, 'FinSetCalc.java'),
      false,
    );
  });

  it('reads a fence written as code as code', () => {
    assert.equal(
      explains(dated(`- \`FinSetCalc.java\` \`${FP}\`: the \`~~~java\` fences moved.`), FP, 'FinSetCalc.java'),
      true,
    );
  });

  it('is not hidden by a comment left open to the end of the page', () => {
    assert.equal(explains(dated(`<!-- \`FinSetCalc.java\` \`${FP}\``), FP, 'FinSetCalc.java'), false);
    assert.equal(explains(dated(`<details>\n- \`FinSetCalc.java\` \`${FP}\``), FP, 'FinSetCalc.java'), false);
  });

  it('is not an entry outside a dated section', () => {
    const ledger = `# Ledger\n\n## Notes\n\n- \`FinSetCalc.java\` \`${FP}\`\n`;
    assert.equal(explains(ledger, FP, 'FinSetCalc.java'), false);
  });

  it('is not an entry for another file, even one whose name contains this one', () => {
    assert.equal(explains(dated(`- \`rocketcomponent/FreeformFinSet.java\` \`${FP}\``), FP, 'FinSet.java'), false);
    assert.equal(
      explains(dated(`- \`FinSetCalc.java\` explained.\n- \`${FP}\` alone.`), FP, 'FinSetCalc.java'),
      false,
    );
  });

  it('keeps a deeper heading inside its dated section', () => {
    assert.equal(explains(dated(`### Detail\n\n- \`FinSetCalc.java\` \`${FP}\``), FP, 'FinSetCalc.java'), true);
  });

  it('takes the --bless template, filled in, appended to the LEDGER as it stands', () => {
    const ledger = readFileSync(engine('patches/LEDGER.md'), 'utf8');
    const entry = [
      '',
      '  ## Fin lift cut - 2026-11-29',
      `  - \`info/openrocket/core/aerodynamics/barrowman/FinSetCalc.java\` \`${FP}\`: 644 -> 645 lines (patch content changed). WHY: a reason a reviewer reads.`,
      '  - `@manifest` (the manifest file list) `bbbbbbbbbbbb`. WHY: the list gained a file.',
      '',
    ].join('\n');
    assert.equal(explains(ledger + entry, FP, 'FinSetCalc.java'), true);
    assert.equal(explains(ledger + entry, 'bbbbbbbbbbbb', '@manifest'), true);
    assert.equal(explains(ledger.replace(/\n/g, '\r\n') + entry, FP, 'FinSetCalc.java'), true);
  });

  it('is not hidden by a code span that shows an HTML tag', () => {
    assert.equal(
      explains(
        dated(`Write \`<details>\` or \`<!--\` as code.\n\n- \`FinSetCalc.java\` \`${FP}\`: a reason.`),
        FP,
        'FinSetCalc.java',
      ),
      true,
    );
  });

  for (const [what, body] of [
    ['a link reference definition whose title wraps', `[r]: https://example.test\n  "\`FinSetCalc.java\` \`${FP}\`"`],
    ['a link reference definition whose target wraps', `[r]:\n  https://example.test "\`FinSetCalc.java\` \`${FP}\`"`],
    ['a link target holding a parenthesis', `- \`FinSetCalc.java\` [see](https://example.test/(b)\`${FP}\`)`],
    ['a link title on the next line', `- \`FinSetCalc.java\` [see](https://example.test\n  "\`${FP}\`")`],
    ['CDATA', `<![CDATA[ \`FinSetCalc.java\` \`${FP}\` ]]>`],
    ['a processing instruction', `<?x \`FinSetCalc.java\` \`${FP}\` ?>`],
    ['a tag whose attributes wrap', `<a\n  title="\`FinSetCalc.java\` \`${FP}\`">x</a>`],
    [
      'a details block with no blank line',
      `<details><summary>notes</summary>\n- \`FinSetCalc.java\` \`${FP}\`\n</details>`,
    ],
  ]) {
    it(`is not the fingerprint in ${what}`, () => {
      assert.equal(explains(dated(body), FP, 'FinSetCalc.java'), false);
    });
  }

  it('does not read a list item over a rule, or a heading in an HTML block, as a dated heading', () => {
    const entry = `- \`FinSetCalc.java\` \`${FP}\`: a reason.`;
    const undated = (body) => `# Ledger\n\n## Notes\n\n${body}\n\n${entry}\n`;
    assert.equal(explains(undated('- Fin lift - 2026-11-29\n---'), FP, 'FinSetCalc.java'), false);
    assert.equal(explains(undated('<div>\n## Fin lift - 2026-11-29\n</div>'), FP, 'FinSetCalc.java'), false);
    // A rule set off by a blank line leaves the dated section as it was; one right under a line refuses it.
    assert.equal(explains(dated(`- x\n\n---\n\n${entry}`), FP, 'FinSetCalc.java'), true);
    assert.equal(explains(dated(`- x\n---\n\n${entry}`), FP, 'FinSetCalc.java'), false);
  });

  for (const [what, body] of [
    ['a comment spread over several lines', `<!--\n\n${'`FinSetCalc.java`'} \`${FP}\`: WHY: a reason.\n\n-->`],
    [
      'a details element closed inside a comment',
      `<details>\n\n<!-- </details> -->\n\n- \`FinSetCalc.java\` \`${FP}\`: a reason.`,
    ],
    [
      'a details element closed in indented code',
      `<details>\n\n    </details>\n\n- \`FinSetCalc.java\` \`${FP}\`: a reason.`,
    ],
    ['a script block', `<script>\n\n- \`FinSetCalc.java\` \`${FP}\`: a reason.\n\n</script>`],
    ['math', `$$\n\\phantom{\`FinSetCalc.java\` \`${FP}\`}\n$$`],
    ['inline math', `- \`FinSetCalc.java\` \`${FP}\`: a reason $\\phantom{x}$.`],
  ]) {
    it(`counts nothing in a section holding ${what}`, () => {
      assert.equal(explains(dated(body), FP, 'FinSetCalc.java'), false);
    });
  }

  for (const [what, opener] of [
    ['a lone backtick pairing with one in a later paragraph', 'The grave key (`) now ends a token.'],
    ['an escaped backtick pairing with one in a later paragraph', 'The grave key (\\`) now ends a token.'],
  ]) {
    it(`is not fooled by ${what} around a comment`, () => {
      const body = `${opener}\n\n<!--\n\n- \`FinSetCalc.java\` \`${FP}\`: WHY: a reason.\n\n-->`;
      assert.equal(explains(dated(body), FP, 'FinSetCalc.java'), false);
    });
  }

  for (const [what, fence] of [
    ['in a block quote', '> ```math\n> \\phantom{x}\n> ```'],
    ['in a list item', '- note\n\n  ```math\n  \\phantom{x}\n  ```'],
  ]) {
    it(`counts nothing in a section with a math fence ${what}`, () => {
      assert.equal(
        explains(dated(`${fence}\n\n- \`FinSetCalc.java\` \`${FP}\`: a reason.`), FP, 'FinSetCalc.java'),
        false,
      );
    });
  }

  it('takes a reason that wraps onto the next line after WHY:', () => {
    assert.equal(
      explains(
        dated(`- \`FinSetCalc.java\` \`${FP}\`: 644 -> 645 lines. WHY:\n  the kernel moved it.`),
        FP,
        'FinSetCalc.java',
      ),
      true,
    );
  });

  it('reads a one-column table, and a table row without pipes, row by row', () => {
    assert.equal(
      explains(dated(`| File |\n| --- |\n| \`FinSetCalc.java\` |\n| \`${FP}\` |`), FP, 'FinSetCalc.java'),
      false,
    );
    assert.equal(explains(dated(`A | B\n--- | ---\n\`FinSetCalc.java\`\n\`${FP}\``), FP, 'FinSetCalc.java'), false);
  });

  it('takes a dated heading that names a generic as code', () => {
    assert.equal(
      explains(
        `# L\n\n## \`List<Foo>\` cache - 2026-11-29\n\n- \`FinSetCalc.java\` \`${FP}\`: a reason.\n`,
        FP,
        'FinSetCalc.java',
      ),
      true,
    );
  });

  it('reads a table without outer pipes row by row', () => {
    const table = `File | Fingerprint\n--- | ---\n\`FinSetCalc.java\` | \`aaaaaaaaaaaa\`\n\`FinSet.java\` | \`${FP}\``;
    assert.equal(explains(dated(table), FP, 'FinSetCalc.java'), false);
  });

  for (const why of ['WHY: TODO', 'WHY: .', 'WHY: TBD', 'WHY: REASON']) {
    it(`is not an entry whose reason reads ${why}`, () => {
      assert.equal(
        explains(dated(`- \`FinSetCalc.java\` \`${FP}\`: 644 -> 645 lines. ${why}`), FP, 'FinSetCalc.java'),
        false,
      );
    });
  }

  for (const [what, reason, counts] of [
    ['a generic written as code', 'keeps a `List<Foo>` in order.', true],
    ['a comparison with spaces, also refused outside code', 'holds when a < b.', false],
    ['a bare URL', 'see https://github.com/openrocket/openrocket/pull/1.', true],
    ['a bare generic, which the page renders as a tag and hides', 'keeps a List<Foo> in order.', false],
    ['a comparison written as code', 'holds when `a < b`.', true],
    ['a comparison in prose, which the rule asks to write as code', 'holds when a<b.', false],
    ['a reason that names itself', 'WHY: Reason: the kernel moved it.', true],
    ['an index in prose, which the rule asks to write as code', 'reads x[0] (the first) first.', false],
    ['an index written as code', 'reads `x[0]` first.', true],
    ['a placeholder for the reason', 'WHY: n/a', false],
    ['a Markdown link', 'see [the pull request](https://github.com/openrocket/openrocket/pull/1).', false],
  ]) {
    it(`reads ${what} in the reason as the page shows it`, () => {
      assert.equal(explains(dated(`- \`FinSetCalc.java\` \`${FP}\`: ${reason}`), FP, 'FinSetCalc.java'), counts);
    });
  }

  it('reads a pipe in prose as text, not a table, even where the entry wraps', () => {
    assert.equal(
      explains(dated(`- \`FinSetCalc.java\` reads a|b pairs, so\n  \`${FP}\` changed.`), FP, 'FinSetCalc.java'),
      true,
    );
  });

  it('is there for every fingerprint the current baseline records', () => {
    const ledger = readFileSync(engine('patches/LEDGER.md'), 'utf8');
    const missing = [];
    for (const line of readFileSync(engine('extract/DIVERGENCE.txt'), 'utf8').split(/\r?\n/)) {
      if (!line || line.startsWith('#')) continue;
      const parts = line.split(' ');
      const rel = parts[0];
      const sha = (rel.startsWith('@') ? parts[1] : parts[2]).slice(0, 12);
      const name = rel.startsWith('@') ? rel : basename(rel);
      if (!explains(ledger, sha, name)) missing.push(`${name} ${sha}`);
    }
    assert.deepEqual(missing, []);
  });
});
