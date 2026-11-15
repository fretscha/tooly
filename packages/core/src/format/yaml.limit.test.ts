import { describe, expect, it, test } from 'vitest';
import { convertFormat, validateFormat } from './format.ts';
import { MAX_ERRORS } from './limits.ts';
import { composeYaml } from './yaml.ts';

const list = (n: number): string => '- 1\n'.repeat(n);

describe('YAML value limits', () => {
  test('a document with too many values is refused before it is composed', () => {
    expect(() => convertFormat({ from: 'yaml', to: 'json', text: list(400_000), indent: 0 })).toThrow(
      expect.objectContaining({ code: 'invalid-yaml', message: expect.stringContaining('150000') as unknown }),
    );
    expect(validateFormat('yaml', list(400_000))).toMatchObject({ valid: false });
  });

  // Each `- ` opens a sequence, the costliest node per token: at 300,000 tokens this exhausted a 256 MB worker heap.
  test('a nested block sequence is refused before it is composed', () => {
    const text = ('- '.repeat(50) + '1\n').repeat(5_882);
    const tooMany: unknown = expect.objectContaining({
      code: 'invalid-yaml',
      message: 'The document has more than 150000 values and separators; split it',
    });
    expect(() => convertFormat({ from: 'yaml', to: 'json', text, indent: 0 })).toThrow(tooMany);
    expect(validateFormat('yaml', text)).toEqual({
      valid: false,
      errors: [{ message: 'The document has more than 150000 values and separators; split it' }],
    });
  });

  test('a nested block sequence just under the limit still converts', () => {
    const text = ('- '.repeat(50) + '1\n').repeat(2_900);
    expect(() => convertFormat({ from: 'yaml', to: 'json', text, indent: 0 })).not.toThrow();
  }, 30_000);

  // A long comment raises the character budget (four times the input) and nulls are the smallest values, so only the
  // value count can refuse this.
  test('too many values after alias expansion are refused with the value limit, not as alias amplification', () => {
    const text =
      `# ${'x'.repeat(60_000)}\na: &a [${'~,'.repeat(2_299)}~]\n` +
      Array.from({ length: 90 }, (_, i) => `k${String(i)}: *a`).join('\n');
    expect(() => convertFormat({ from: 'yaml', to: 'json', text, indent: 0 })).toThrow(
      expect.objectContaining({
        code: 'invalid-yaml',
        message: 'The document has more than 200000 values; split it',
      }),
    );
  });

  test('a large ordinary document still converts', () => {
    const text = Array.from({ length: 30_000 }, (_, i) => `key${String(i)}: some longer value ${String(i)}`).join('\n');
    expect(text.length).toBeGreaterThan(900_000);
    expect(() => convertFormat({ from: 'yaml', to: 'json', text, indent: 0 })).not.toThrow();
    // The library's duplicate-key check is quadratic in the number of keys, so 30,000 keys are slow under load.
  }, 30_000);

  // Refused today by the character budget; pinned so the node count never loosens it.
  test('aliases cannot multiply values past the limit', () => {
    const text =
      `a: &a [${'x,'.repeat(2_500)}x]\n` + Array.from({ length: 90 }, (_, i) => `k${String(i)}: *a`).join('\n');
    expect(() => convertFormat({ from: 'yaml', to: 'json', text, indent: 0 })).toThrow(
      expect.objectContaining({
        code: 'invalid-yaml',
        message: 'Alias expansion makes the document too large to convert.',
      }),
    );
  });

  test('too many values cannot be written as YAML either', () => {
    const json = '[' + '0,'.repeat(399_999) + '0]';
    expect(() => convertFormat({ from: 'json', to: 'yaml', text: json, indent: 2 })).toThrow(
      expect.objectContaining({ code: 'output-too-large' }),
    );
  });

  test('comments and blank lines do not count', () => {
    expect(() =>
      convertFormat({ from: 'yaml', to: 'json', text: '# c\n\n'.repeat(160_000) + 'a: 1\n', indent: 0 }),
    ).not.toThrow();
  });

  describe('document markers', () => {
    const MULTIPLE = 'multiple documents';
    // The old code needs seconds and about 1 KB per marker; the pre-check stops at the second marker.
    it.each([
      ['---\n'.repeat(250_000)],
      ['...\n'.repeat(250_000)],
      ['--- a\n'.repeat(166_666)],
      ['a\n---\nb\n'],
      ['a: 1\n---\nb: 2\n'],
      ['---\na: 1\n---\nb: 2\n'],
      ['---\na: 1\n...\n---\nb: 2\n'],
    ])('refuses a second document before composing it (%#)', (text) => {
      const started = performance.now();
      expect(() => convertFormat({ from: 'yaml', to: 'json', text, indent: 0 })).toThrow(
        expect.objectContaining({ code: 'invalid-yaml', message: expect.stringContaining(MULTIPLE) as unknown }),
      );
      expect(validateFormat('yaml', text)).toMatchObject({ valid: false });
      expect(performance.now() - started).toBeLessThan(1_000);
    });

    it.each([['---\na: 1\n...\n'], ['%YAML 1.2\n---\na: 1\n'], ['# c\n---\na: 1\n'], ['---\n...\n']])(
      'still reads one document with its markers (%#)',
      (text) => {
        expect(() => convertFormat({ from: 'yaml', to: 'json', text, indent: 0 })).not.toThrow();
        expect(validateFormat('yaml', text)).toMatchObject({ valid: true });
      },
    );
  });
});

describe('YAML parse errors', () => {
  const unexpected = (line: number, column: number) => ({
    message: `Unexpected token at line ${String(line)}, column ${String(column)}`,
    line,
    column,
  });
  const lines = (n: number, column: number) => Array.from({ length: n }, (_, i) => unexpected(i + 1, column));

  // Small versions of inputs that make the library raise one error per token; at the token limit they exhausted the
  // worker heap.
  it.each([[']\n'], ['}\n']])('reports the first MAX_ERRORS stray closing brackets in document order (%#)', (unit) => {
    expect(validateFormat('yaml', unit.repeat(1_000))).toEqual({ valid: false, errors: lines(MAX_ERRORS, 1) });
    expect(() => convertFormat({ from: 'yaml', to: 'json', text: unit.repeat(1_000), indent: 0 })).toThrow(
      expect.objectContaining({ code: 'invalid-yaml', message: 'Unexpected token at line 1, column 1' }),
    );
  });

  it('reports the first MAX_ERRORS errors of repeated anchored sequences in document order', () => {
    const result = validateFormat('yaml', '- &x - &y - &z 1\n'.repeat(1_000));
    expect(result.valid).toBe(false);
    expect(result.errors.slice(0, 7)).toEqual([
      {
        message: 'A character is missing, such as a closing quote, bracket or separator at line 1, column 3',
        line: 1,
        column: 3,
      },
      unexpected(1, 8),
      unexpected(1, 11),
      unexpected(1, 13),
      unexpected(1, 16),
      unexpected(2, 1),
      unexpected(2, 3),
    ]);
    expect(result.errors).toHaveLength(MAX_ERRORS);
  });

  it('reports the first MAX_ERRORS bad escapes of one double-quoted string', () => {
    const text = `"${'\\q'.repeat(1_000)}"`;
    expect(validateFormat('yaml', text)).toEqual({
      valid: false,
      errors: Array.from({ length: MAX_ERRORS }, (_, i) => ({
        message: `Invalid escape sequence in a double-quoted string at line 1, column ${String(2 * i + 2)}`,
        line: 1,
        column: 2 * i + 2,
      })),
    });
  });

  it('keeps errors before warnings and the position of each', () => {
    expect(validateFormat('yaml', 'a: 1\nb: ]\n"\\q"\n]\n')).toEqual({
      valid: false,
      errors: [unexpected(2, 4), unexpected(3, 1), unexpected(4, 1)],
    });
  });

  describe('cost bound', () => {
    const allErrors = (text: string) => composeYaml(text).docs.flatMap((doc) => [...doc.errors, ...doc.warnings]);

    it('lets the library build at most MAX_ERRORS errors for stray tokens, however many there are', () => {
      expect(allErrors(']\n'.repeat(1_000))).toHaveLength(MAX_ERRORS);
      expect(allErrors(']\n'.repeat(10_000))).toHaveLength(MAX_ERRORS);
    });

    it.each([['- &x - &y - &z 1\n'], ['"\n'], ['&a *a\n']])(
      'builds as many errors for 10,000 repetitions as for 1,000 when most tokens are stray (%#)',
      (unit) => {
        const few = allErrors(unit.repeat(1_000)).length;
        expect(few).toBeGreaterThanOrEqual(MAX_ERRORS);
        expect(allErrors(unit.repeat(10_000))).toHaveLength(few);
      },
    );

    // Errors the composer raises inside one document cannot be stopped through the library's public API, so each
    // must stay small: a captured stack trace was about 700 of the 950 bytes every error cost.
    it('builds the errors it cannot avoid without stack traces, and restores the stack trace limit', () => {
      const before = Error.stackTraceLimit;
      const errors = allErrors(`"${'\\q'.repeat(1_000)}"`);
      expect(errors).toHaveLength(1_000);
      for (const error of errors) {
        expect(error.stack ?? '').not.toMatch(/\n\s+at /);
      }
      expect(Error.stackTraceLimit).toBe(before);
      expect(new Error('probe').stack).toMatch(/\n\s+at /);
    });
  });
});
