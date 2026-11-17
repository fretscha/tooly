import fc from 'fast-check';
import { Composer, LineCounter, Parser } from 'yaml';
import { describe, expect, it } from 'vitest';
import { validateFormat } from './format.ts';
import { MAX_ERRORS, type Diagnostic } from './limits.ts';
import { readYaml, yamlErrorDiagnostic } from './yaml.ts';

const DUPLICATE = 'Duplicate key: mapping keys must be unique';

describe('duplicate YAML keys in a large mapping', () => {
  const keys = (n: number): string[] => Array.from({ length: n }, (_, i) => `k${String(i)}: 1`);

  it('validates 50,000 distinct keys in under 2 seconds', () => {
    const text = keys(50_000).join('\n');
    const started = performance.now();
    expect(validateFormat('yaml', text)).toEqual({ valid: true, errors: [] });
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it('reports a repeated last key at the position of its second occurrence', () => {
    // 50,000 lines is the most the token limit allows, so the last line repeats the one before it.
    const lines = keys(50_000);
    lines[49_999] = 'k49998: 2';
    const started = performance.now();
    expect(validateFormat('yaml', lines.join('\n'))).toEqual({
      valid: false,
      errors: [{ message: `${DUPLICATE} at line 50000, column 1`, line: 50_000, column: 1 }],
    });
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it('stops after MAX_ERRORS duplicates of one key', () => {
    const result = validateFormat('yaml', 'a: 1\n'.repeat(50_000));
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(MAX_ERRORS);
    expect(result.errors[0]).toEqual({ message: `${DUPLICATE} at line 2, column 1`, line: 2, column: 1 });
  });

  it('does not overflow the stack on the deepest nesting the limits allow', () => {
    // One `- ` per level is the cheapest nesting per token; 70,000 levels stay under the token limit.
    const text = `${'- '.repeat(70_000)}1\n`;
    expect(() => readYaml(text, false)).not.toThrow();
    const maps = `${'{a: '.repeat(40_000)}1${'}'.repeat(40_000)}`;
    expect(() => readYaml(maps, false)).not.toThrow();
  });
});

describe('duplicate YAML keys match the library check', () => {
  // The same options as PARSE_OPTIONS, but with the library's own quadratic check switched on.
  const reference = (text: string): Diagnostic[] => {
    const lines = new LineCounter();
    const composer = new Composer({
      version: '1.2',
      schema: 'core',
      intAsBigInt: true,
      uniqueKeys: true,
    });
    const docs = [...composer.compose(new Parser(lines.addNewLine).parse(text))];
    const errors: Diagnostic[] = [];
    for (const doc of docs) {
      for (const error of [...doc.errors.slice(0, MAX_ERRORS), ...doc.warnings.slice(0, MAX_ERRORS)].slice(
        0,
        MAX_ERRORS - errors.length,
      )) {
        errors.push(yamlErrorDiagnostic(error, lines));
      }
    }
    return errors;
  };

  const keyPool = fc.constantFrom(
    'a',
    '"a"',
    '1',
    '1.0',
    "'1'",
    'true',
    'null',
    '~',
    '',
    '-0',
    '0',
    '0.0',
    '-0.0',
    '.nan',
    '.inf',
    '9007199254740993',
    '9007199254740992',
    '9007199254740992.0',
    '!!str 1',
    '!!int "1"',
    '&x a',
  );

  type Node =
    | { kind: 'scalar' }
    | { kind: 'map'; keys: string[]; children: Node[]; style: Style }
    | { kind: 'seq'; children: Node[]; flow: boolean };
  type Style = 'block' | 'flow' | 'explicit';

  const node = fc.letrec<{ node: Node }>((tie) => ({
    node: fc.oneof(
      { depthSize: 'small', maxDepth: 3, withCrossShrink: true },
      fc.constant<Node>({ kind: 'scalar' }),
      fc.array(fc.record({ key: keyPool, child: tie('node') }), { minLength: 1, maxLength: 5 }).chain((pairs) =>
        fc.constantFrom<Style>('block', 'flow', 'explicit').map((style): Node => ({
          kind: 'map',
          keys: pairs.map((p) => p.key),
          children: pairs.map((p) => p.child),
          style,
        })),
      ),
      fc
        .tuple(fc.array(tie('node'), { minLength: 1, maxLength: 3 }), fc.boolean())
        .map(([children, flow]): Node => ({ kind: 'seq', children, flow })),
    ),
  })).node;

  const flowText = (n: Node): string => {
    if (n.kind === 'scalar') {
      return '1';
    }
    if (n.kind === 'seq') {
      return `[${n.children.map(flowText).join(', ')}]`;
    }
    return `{${n.keys.map((key, i) => `${key}: ${flowText(n.children[i] ?? n)}`).join(', ')}}`;
  };

  const isFlow = (n: Node): boolean => (n.kind === 'map' && n.style === 'flow') || (n.kind === 'seq' && n.flow);

  const blockText = (n: Node, indent: number): string => {
    const pad = ' '.repeat(indent);
    if (n.kind === 'scalar') {
      return `${pad}1\n`;
    }
    if (n.kind === 'seq') {
      return n.children
        .map((child) =>
          child.kind === 'scalar' || isFlow(child)
            ? `${pad}- ${flowText(child)}\n`
            : `${pad}-\n${blockText(child, indent + 2)}`,
        )
        .join('');
    }
    return n.keys
      .map((key, i) => {
        const child = n.children[i] ?? n;
        const head = n.style === 'explicit' ? `${pad}? ${key}\n${pad}:` : `${pad}${key}:`;
        return child.kind === 'scalar' || isFlow(child)
          ? `${head} ${flowText(child)}\n`
          : `${head}\n${blockText(child, indent + 2)}`;
      })
      .join('');
  };

  const document = node.map((n) => (isFlow(n) ? `${flowText(n)}\n` : blockText(n, 0)));

  it('reports the same diagnostics, in the same order, as the library check on generated documents', () => {
    fc.assert(
      fc.property(document, (text) => {
        const expected = reference(text);
        const actual = readYaml(text, false).errors;
        // Without library errors the document is valid or only fails the checks readYaml adds afterwards.
        if (expected.length > 0 || actual.length === 0) {
          expect(actual, text).toEqual(expected);
        }
      }),
      { numRuns: 3_000 },
    );
  });

  // Lines the library reports its own errors for, mixed into documents with duplicates to pin the order of the two.
  const noise = fc.constantFrom(
    '  bad: [',
    '\t- x',
    ']',
    '}',
    'key',
    ': : :',
    '"unterminated',
    ' - x',
    '*unknown',
    '&a &b c: 1',
    '!!int x: 1',
    '? [a',
    '  a: 1',
    'a: {b: 1, b: [}',
    '!!set {a, a}',
    '- a: 1\n  a: 2\n x: 1',
  );

  it('reports the same diagnostics, in the same order, when the library reports errors too', () => {
    fc.assert(
      fc.property(document, fc.array(fc.tuple(fc.nat(12), noise), { maxLength: 3 }), (text, inserts) => {
        const lines = text.split('\n');
        for (const [at, line] of inserts) {
          lines.splice(Math.min(at, lines.length), 0, line);
        }
        const mixed = lines.join('\n');
        const expected = reference(mixed);
        if (expected.length > 0) {
          expect(readYaml(mixed, false).errors, mixed).toEqual(expected);
        }
      }),
      { numRuns: 5_000 },
    );
  });

  it.each([
    ['a: 1\na: 2\n'],
    ['{a: 1, a: 2, a: 3}\n'],
    ['? a\n: 1\n? "a"\n: 2\n'],
    ['1: x\n"1": y\n'],
    ['0: x\n-0: y\n'],
    ['.nan: x\n.nan: y\n'],
    ['? [a]\n: 1\n? [a]\n: 2\n'],
    ['x:\n  a: 1\n  a: 2\ny:\n  b: 1\n  b: 2\n'],
    ['- {a: 1, a: 2}\n- a: 1\n  a: 2\n'],
    ['[a: 1, a: 2]\n'],
    ['? a\n? a\n'],
    ['&k a: 1\n*k : 2\n'],
    ['<<: 1\n<<: 2\n'],
    ['a: 1\nb: [\na: 1\n'],
  ])('matches the library on a fixed document (%#)', (text) => {
    const expected = reference(text);
    if (expected.length > 0) {
      expect(readYaml(text, false).errors).toEqual(expected);
    }
  });
});
