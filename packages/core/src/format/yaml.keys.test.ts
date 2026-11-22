import fc from 'fast-check';
import { Composer, LineCounter, Parser, Scalar, type Document } from 'yaml';
import { describe, expect, it, vi } from 'vitest';
import { ToolError } from '../errors.ts';
import { convertFormat, validateFormat } from './format.ts';
import { MAX_ERRORS, depthDiagnostic, type Diagnostic } from './limits.ts';
import { composeYaml, DuplicateKeys, DuplicateKeysOutOfStep, readYaml, yamlErrorDiagnostic } from './yaml.ts';

const DUPLICATE = 'Duplicate key: mapping keys must be unique';
const UNRESOLVED = 'Unresolved alias: the anchor must be set before the alias';

describe('duplicate YAML keys in a large mapping', () => {
  const keys = (n: number): string[] => Array.from({ length: n }, (_, i) => `k${String(i)}: 1`);

  // About 0.3 s in linear time; the library's own quadratic check took about 14 s on the same laptop. The budget is
  // one only a quadratic algorithm misses, so a loaded or sleeping machine does not fail it.
  const BUDGET_MS = 10_000;

  it('validates 50,000 distinct keys in linear time', () => {
    const text = keys(50_000).join('\n');
    const started = performance.now();
    expect(validateFormat('yaml', text)).toEqual({ valid: true, errors: [] });
    expect(performance.now() - started).toBeLessThan(BUDGET_MS);
  }, 60_000);

  it('reports a repeated last key at the position of its second occurrence', () => {
    // 50,000 lines is the most the token limit allows, so the last line repeats the one before it.
    const lines = keys(50_000);
    lines[49_999] = 'k49998: 2';
    const started = performance.now();
    expect(validateFormat('yaml', lines.join('\n'))).toEqual({
      valid: false,
      errors: [{ message: `${DUPLICATE} at line 50000, column 1`, line: 50_000, column: 1 }],
    });
    expect(performance.now() - started).toBeLessThan(BUDGET_MS);
  }, 60_000);

  it('stops confirming after MAX_ERRORS duplicates of one key', () => {
    const text = 'a: 1\n'.repeat(50_000);
    // The composer's own error list, before readYaml cuts it: 49,999 without the stop.
    expect(composeYaml(text).docs[0]?.errors).toHaveLength(MAX_ERRORS);
    const result = validateFormat('yaml', text);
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
  // PARSE_OPTIONS's version, schema and intAsBigInt, with the library's own quadratic check switched on. It leaves out
  // maxAliasCount (a toJS option) and composeYaml's cut-off of stray error tokens, neither of which touches key errors.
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
        // Unconditional: a duplicate the library does not report (a false positive) must fail too. The documents have
        // no aliases, the only thing readYaml checks beyond the library's own errors.
        expect(actual, text).toEqual(expected);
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
        const actual = readYaml(mixed, false).errors;
        // The library reports an alias to a missing anchor only when the value is built, which readYaml does after
        // the library found nothing: then that error, and only that one, may come on top.
        if (expected.length === 0 && mixed.includes('*unknown') && actual.length > 0) {
          expect(actual, mixed).toEqual([{ message: UNRESOLVED }]);
          return;
        }
        expect(actual, mixed).toEqual(expected);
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
    ['<<: 1\n<<: 2\n'],
    ['a: 1\nb: [\na: 1\n'],
  ])('matches the library on a fixed document (%#)', (text) => {
    expect(readYaml(text, false).errors).toEqual(reference(text));
  });

  // Found by the property above (seed -1240316851): an alias to a missing anchor resolves to nothing, which the alias
  // check took for a null key and reported as a duplicate of a later `~`.
  it.each([['*x : 1\n~ : 2\n'], ['~ : 1\n*x : 2\n'], ['? *x\n: 1\n? ~\n: 2\n']])(
    'reports an alias key to a missing anchor as unresolved, not as a duplicate of a null key (%#)',
    (text) => {
      expect(reference(text)).toEqual([]);
      expect(readYaml(text, false).errors).toEqual([{ message: UNRESOLVED }]);
    },
  );

  // WHY apart: the library compares scalars only, so it accepts an alias key that repeats an anchored one; readYaml's
  // own alias check (inspectDocument) reports it. The two differ here on purpose.
  it('reports an alias key that repeats an anchored key, which the library accepts', () => {
    const text = '&k a: 1\n*k : 2\n';
    expect(reference(text)).toEqual([]);
    expect(readYaml(text, false).errors).toEqual([{ message: `${DUPLICATE} at line 2, column 1`, line: 2, column: 1 }]);
  });
});

describe('an unresolved alias next to keys JSON cannot hold', () => {
  it.each(['*y : 1\n&x [1]: 2\n', '? 1\n: *y\n? "1"\n: 1\n', '1: *y\n"1": 2\n'])(
    '%j has an unresolved alias',
    (text) => {
      const result = validateFormat('yaml', text);
      expect(result.valid).toBe(false);
      expect(result.errors[0]?.message).toMatch(/^Unresolved alias/);
    },
  );

  it('the same documents with the anchor defined stay as they were', () => {
    // A collection key or a 1/"1" collision is valid YAML that JSON cannot hold: valid, and refused only by convert.
    expect(validateFormat('yaml', '&y a: 0\n[1]: *y\n').valid).toBe(true);
  });

  // The anchored spelling of the three documents above: valid YAML, so only convert may refuse them, and for the
  // reason that was always true of them, not as an unresolved alias.
  it.each(['&y a: 0\n&x [1]: *y\n', '? 1\n: &y 0\n? "1"\n: *y\n', '1: &y 0\n"1": *y\n'])(
    'convert still reports %j as unrepresentable',
    (text) => {
      expect(validateFormat('yaml', text)).toEqual({ valid: true, errors: [] });
      for (const to of ['json', 'yaml'] as const) {
        expect(() => convertFormat({ from: 'yaml', to, text, indent: 0 })).toThrow(
          expect.objectContaining({ code: 'unrepresentable-value' }),
        );
      }
    },
  );
});

describe('duplicate-key bookkeeping', () => {
  const documentWith = (codes: string[]): Document =>
    ({ errors: codes.map((code) => ({ code })) }) as unknown as Document;
  const check = (tracker: DuplicateKeys, calls: number): void => {
    for (let i = 0; i < calls; i++) {
      tracker.isEqual(new Scalar('first') as never, new Scalar('second') as never);
    }
  };

  it('drops the duplicate errors that were not confirmed and keeps the others', () => {
    const tracker = new DuplicateKeys();
    check(tracker, 2);
    const doc = documentWith(['BAD_INDENT', 'DUPLICATE_KEY', 'DUPLICATE_KEY']);
    tracker.keepRealDuplicates([doc]);
    // The first call compared `second` with a mapping that had only `first`: not a duplicate; none was confirmed.
    expect(doc.errors.map((e) => e.code)).toEqual(['BAD_INDENT']);
  });

  it.each([[1], [3]])('fails loudly as an internal error when %i checks met two DUPLICATE_KEY errors', (calls) => {
    const tracker = new DuplicateKeys();
    check(tracker, calls);
    const doc = documentWith(['DUPLICATE_KEY', 'DUPLICATE_KEY']);
    let thrown: unknown;
    try {
      tracker.keepRealDuplicates([doc]);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(thrown).not.toBeInstanceOf(ToolError);
    expect((thrown as Error).message).toContain('duplicate-key');
    // Nothing was filtered on the way to the failure.
    expect(doc.errors).toHaveLength(2);
  });

  const thrownBy = (fn: () => void): unknown => {
    try {
      fn();
    } catch (error) {
      return error;
    }
    return undefined;
  };

  it('marks the failure as caused by an exhausted stack when a document carries that error', () => {
    const tracker = new DuplicateKeys();
    check(tracker, 2);
    const exhausted = thrownBy(() => {
      tracker.keepRealDuplicates([documentWith(['DUPLICATE_KEY']), documentWith(['RESOURCE_EXHAUSTION'])]);
    });
    expect(exhausted).toBeInstanceOf(DuplicateKeysOutOfStep);
    expect((exhausted as DuplicateKeysOutOfStep).exhausted).toBe(true);
    const plain = thrownBy(() => {
      tracker.keepRealDuplicates([documentWith(['DUPLICATE_KEY', 'BAD_INDENT'])]);
    });
    expect(plain).toBeInstanceOf(DuplicateKeysOutOfStep);
    expect((plain as DuplicateKeysOutOfStep).exhausted).toBe(false);
  });

  // No input is known to trip the guard (4,800 deep-nesting probes did not), so the composer's side is replaced here;
  // what is tested is readYaml's answer to each kind of failure.
  describe('as readYaml reports it', () => {
    const tripWith = (exhausted: boolean) =>
      vi.spyOn(DuplicateKeys.prototype, 'keepRealDuplicates').mockImplementation(() => {
        throw new DuplicateKeysOutOfStep(1, 0, exhausted);
      });

    it('answers with the depth diagnostic when the stack ran out while composing', () => {
      const spy = tripWith(true);
      try {
        expect(readYaml('a: 1\n', false)).toEqual({ errors: [depthDiagnostic()] });
      } finally {
        spy.mockRestore();
      }
    });

    it('still fails as an internal error otherwise', () => {
      const spy = tripWith(false);
      try {
        const thrown = thrownBy(() => readYaml('a: 1\n', false));
        expect(thrown).toBeInstanceOf(DuplicateKeysOutOfStep);
        expect(thrown).not.toBeInstanceOf(ToolError);
      } finally {
        spy.mockRestore();
      }
    });
  });
});
