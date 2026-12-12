import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { declaredPackage, declaredTypeNames, shimChanges } from '../../extract/shimTrack.mjs';

const names = declaredTypeNames;

describe('the top-level types a Java file declares', () => {
  it('finds a plain declaration at the start of a line', () => {
    assert.deepEqual(names('package a.b;\n\npublic final class Databases {\n}\n'), ['Databases']);
  });

  it('finds one behind an annotation or a comment on the same line', () => {
    assert.deepEqual(names('@SuppressWarnings("all") public final class Databases {\n}\n'), ['Databases']);
    assert.deepEqual(names('/* a shim */ public class Application {}\n'), ['Application']);
  });

  it('finds an indented one', () => {
    assert.deepEqual(names('  public class ExtendedISAModel {\n  }\n'), ['ExtendedISAModel']);
  });

  it('finds every kind of type declaration', () => {
    assert.deepEqual(names('interface A {}\nenum B { X }\nrecord C(int x) {}\n@interface D {}\nabstract class E {}\n'), [
      'A',
      'B',
      'C',
      'D',
      'E',
    ]);
  });

  it('leaves out nested types', () => {
    assert.deepEqual(names('public class Outer {\n  static class Inner {}\n  enum Kind { A }\n}\n'), ['Outer']);
  });

  it('leaves out names in comments, strings, text blocks and class literals', () => {
    const text = [
      '// class Commented {}',
      '/** class InJavadoc */',
      '@Anno(Foo.class) public class Real {',
      '  String s = "class InString {";',
      '  String t = """',
      '    class InTextBlock {',
      '    """;',
      "  char c = '{';",
      '}',
    ].join('\n');
    assert.deepEqual(names(text), ['Real']);
  });

  it('counts braces only in code, so an unbalanced brace in a literal does not hide the next type', () => {
    assert.deepEqual(names('class A { String s = "}"; }\nclass B {}\n'), ['A', 'B']);
    assert.deepEqual(names("class A { char c = '{'; }\nclass B {}\n"), ['A', 'B']);
    assert.deepEqual(names('class A { String t = """\n  {\n  """; }\nclass B {}\n'), ['A', 'B']);
  });

  it('reads a text block past an escaped triple quote', () => {
    assert.deepEqual(names('class A { String t = """\n  \\""" }\n  """; }\nclass B {}\n'), ['A', 'B']);
  });

  it('returns promptly on an unclosed text block full of escaped quotes', () => {
    const start = performance.now();
    names(`class A { String t = """${'\\"'.repeat(2000)}\n`);
    assert.ok(performance.now() - start < 1000);
  });
});

describe('the package a Java file declares', () => {
  it('is the package line in code, not one in a comment above it', () => {
    assert.equal(
      declaredPackage('/*\n   package old.place;\n*/\npackage info.openrocket.core;\n\nclass A {}\n'),
      'info.openrocket.core',
    );
  });

  it('is null for the default package', () => {
    assert.equal(declaredPackage('class A {}\n'), null);
  });
});

describe('which shimmed classes moved since SHIMS.txt recorded them', () => {
  const pair = (upstream, shim) => ({ upstream, shim });
  const rel = 'info/openrocket/core/startup/Application.java';

  it('is none when both sides match', () => {
    assert.deepEqual(shimChanges(new Map([[rel, pair('u1', 's1')]]), new Map([[rel, pair('u1', 's1')]])), []);
  });

  it('names an upstream class that moved', () => {
    assert.deepEqual(shimChanges(new Map([[rel, pair('u1', 's1')]]), new Map([[rel, pair('u2', 's1')]])), [
      { rel, why: 'upstream changed since this shim was reviewed' },
    ]);
  });

  it('names a shim that was edited', () => {
    assert.deepEqual(shimChanges(new Map([[rel, pair('u1', 's1')]]), new Map([[rel, pair('u1', 's2')]])), [
      { rel, why: 'our shim changed since it was reviewed' },
    ]);
  });

  it('names an entry recorded without the shim hash', () => {
    assert.deepEqual(shimChanges(new Map([[rel, pair('u1', null)]]), new Map([[rel, pair('u1', 's1')]])), [
      { rel, why: 'no shim hash recorded' },
    ]);
  });

  it('names a shim SHIMS.txt does not list', () => {
    assert.deepEqual(shimChanges(new Map(), new Map([[rel, pair('u1', 's1')]])), [{ rel, why: 'not in SHIMS.txt' }]);
  });

  it('names an entry whose shim no longer shadows anything', () => {
    assert.deepEqual(shimChanges(new Map([[rel, pair('u1', 's1')]]), new Map()), [
      { rel, why: 'baseline entry has no shim (or upstream dropped the class)' },
    ]);
  });
});
