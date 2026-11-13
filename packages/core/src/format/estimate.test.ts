import fc from 'fast-check';
import { LosslessNumber } from 'lossless-json';
import { describe, expect, it } from 'vitest';
import { assertWritable, estimateWrittenLength } from './estimate.ts';
import { stringifyJson } from './json.ts';
import { MAX_WRITTEN_LENGTH } from './limits.ts';
import { stringifyYaml } from './yaml.ts';

// Characters each writer treats specially: escapes, quote styles, block scalars, document markers, comments,
// lone surrogates and the C1 range that forces double quotes in YAML.
const tricky = fc.constantFrom(
  '\n',
  ' ',
  '\t',
  '\r',
  'a',
  '"',
  "'",
  '\\',
  '\u0000',
  '\u0007',
  '\u001b',
  '\u0085',
  ' ',
  ' ',
  '\ud800',
  '\udc00',
  '😀',
  'é',
  '#',
  ':',
  '-',
  '?',
  '|',
  '>',
  '%',
  '[',
  '{',
  ',',
  '&',
  '*',
  '---',
  '...',
  '1',
  '0x1',
  'true',
  'null',
);
const text = fc.oneof(
  fc.string({ unit: tricky, maxLength: 12 }),
  fc.string({ unit: 'binary', maxLength: 12 }),
  fc.string({ maxLength: 12 }),
);
const finiteNumber = fc.oneof(fc.double({ noNaN: true, noDefaultInfinity: true }), fc.integer(), fc.constant(-0));
const scalar = fc.oneof(text, finiteNumber, fc.bigInt(), fc.boolean(), fc.constant(null));

const tree = fc.letrec<{ node: unknown }>((tie) => ({
  node: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    scalar,
    fc.array(tie('node'), { maxLength: 4 }),
    fc
      .uniqueArray(fc.tuple(text, tie('node')), { maxLength: 4, selector: ([key]) => key })
      .map((entries) => new Map(entries)),
  ),
})).node;

const indent = fc.integer({ min: 0, max: 8 });

const nest = (depth: number, leaf: unknown): unknown => {
  let value = leaf;
  for (let i = 0; i < depth; i++) value = [value];
  return value;
};
const nestMaps = (depth: number, leaf: unknown): unknown => {
  let value = leaf;
  for (let i = 0; i < depth; i++) value = new Map([[`k${String(i)}`, value]]);
  return value;
};

describe('estimateWrittenLength', () => {
  it('is exact for the JSON writer on ordinary values', () => {
    const value = new Map<string, unknown>([
      ['a', [1, -0, 2.5, 'x"y\n', true, null, new LosslessNumber('1.000')]],
      ['b', new Map([['c', []]])],
      ['d', new Map()],
      ['e', 12345678901234567890n],
    ]);
    for (const n of [0, 1, 2, 4, 8]) {
      expect(estimateWrittenLength(value, 'json', n)).toBe(stringifyJson(value, n).length);
    }
  });

  it('is never below the real JSON output length', () => {
    const jsonTree = fc.letrec<{ node: unknown }>((tie) => ({
      node: fc.oneof(
        { depthSize: 'small', withCrossShrink: true },
        text,
        finiteNumber,
        fc.bigInt(),
        fc.boolean(),
        fc.constant(null),
        fc
          .stringMatching(/^-?(0|[1-9]\d{0,30})(\.\d{1,30})?([eE][+-]?\d{1,3})?$/)
          .map((digits) => new LosslessNumber(digits)),
        fc.array(tie('node'), { maxLength: 4 }),
        fc
          .uniqueArray(fc.tuple(text, tie('node')), { maxLength: 4, selector: ([key]) => key })
          .map((entries) => new Map(entries)),
      ),
    })).node;
    fc.assert(
      fc.property(jsonTree, indent, (value, n) => {
        expect(estimateWrittenLength(value, 'json', n)).toBeGreaterThanOrEqual(stringifyJson(value, n).length);
      }),
      { numRuns: 500 },
    );
  });

  it('is never below the real YAML output length', () => {
    fc.assert(
      fc.property(tree, indent, (value, n) => {
        expect(estimateWrittenLength(value, 'yaml', n)).toBeGreaterThanOrEqual(stringifyYaml(value, n).length);
      }),
      { numRuns: 500 },
    );
  });

  it('is never below the real length when objects are shared (YAML writes anchors and aliases)', () => {
    fc.assert(
      fc.property(tree, tree, indent, (shared, other, n) => {
        const value = [shared, new Map([['x', shared]]), [other, shared], shared];
        expect(estimateWrittenLength(value, 'yaml', n)).toBeGreaterThanOrEqual(stringifyYaml(value, n).length);
        expect(estimateWrittenLength(value, 'json', n)).toBeGreaterThanOrEqual(stringifyJson(value, n).length);
      }),
      { numRuns: 300 },
    );
  });

  it('is never below the real length for deep nesting with multi-line strings and long keys', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 200 }),
        fc.boolean(),
        fc.string({ unit: tricky, maxLength: 40 }),
        indent,
        (depth, maps, leafText, n) => {
          const leaf = [leafText, new Map([[leafText, leafText]]), new Map([['k'.repeat(1030), leafText]])];
          const value = maps ? nestMaps(depth, leaf) : nest(depth, leaf);
          expect(estimateWrittenLength(value, 'yaml', n)).toBeGreaterThanOrEqual(stringifyYaml(value, n).length);
          expect(estimateWrittenLength(value, 'json', n)).toBeGreaterThanOrEqual(stringifyJson(value, n).length);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('counts indentation per line, so a deep document is far larger than its input', () => {
    const items = Array.from({ length: 50_000 }, () => 1);
    const value = nest(254, items);
    // Every leaf line sits 254 levels deep: at indent 8 that is about 2 kB of spaces per line.
    expect(estimateWrittenLength(value, 'yaml', 8)).toBeGreaterThan(50_000 * 254 * 8);
    expect(estimateWrittenLength(value, 'json', 8)).toBeGreaterThan(50_000 * 254 * 8);
  });

  it('stays modest for a flat document: at most twice the real YAML length', () => {
    const value = new Map(Array.from({ length: 1000 }, (_, i) => [`k${String(i)}`, i % 2 === 0 ? 'v' : i]));
    for (const n of [2, 8]) {
      const real = stringifyYaml(value, n).length;
      expect(estimateWrittenLength(value, 'yaml', n)).toBeLessThanOrEqual(real * 2);
    }
    const list = Array.from({ length: 1000 }, () => 'v');
    expect(estimateWrittenLength(list, 'yaml', 8)).toBeLessThanOrEqual(stringifyYaml(list, 8).length * 2);
  });
});

describe('assertWritable', () => {
  it('accepts an estimate exactly at the limit and refuses one character more', () => {
    // The JSON estimate is exact, so a string sized to the limit lands on it precisely: 2 quotes + 2 brackets.
    const atLimit = ['x'.repeat(MAX_WRITTEN_LENGTH - 4)];
    expect(estimateWrittenLength(atLimit, 'json', 0)).toBe(MAX_WRITTEN_LENGTH);
    expect(() => {
      assertWritable(atLimit, 'json', 0);
    }).not.toThrow();
    const overLimit = ['x'.repeat(MAX_WRITTEN_LENGTH - 3)];
    expect(() => {
      assertWritable(overLimit, 'json', 0);
    }).toThrow(expect.objectContaining({ code: 'output-too-large' }));
  });

  it('refuses the 255-deep indent-8 amplification for both writers', () => {
    const value = nest(
      254,
      Array.from({ length: 50_000 }, () => 1),
    );
    for (const writer of ['json', 'yaml'] as const) {
      expect(() => {
        assertWritable(value, writer, 8);
      }).toThrow(expect.objectContaining({ code: 'output-too-large' }));
    }
  });

  it('rejects a cyclic value instead of recursing forever', () => {
    const cyclic: unknown[] = [];
    cyclic.push(cyclic);
    expect(() => estimateWrittenLength(cyclic, 'json', 2)).toThrow(
      expect.objectContaining({ code: 'unrepresentable-value' }),
    );
  });
});
