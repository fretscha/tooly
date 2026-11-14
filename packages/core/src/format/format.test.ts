import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { convertFormat, validateFormat } from './format.ts';

// Classic nested-alias bomb: 10 levels of 9-fold fan-out would expand to 9^10 scalars if resolved naively.
const BILLION_LAUGHS = [
  'a: &a ["lol","lol","lol","lol","lol","lol","lol","lol","lol"]',
  'b: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]',
  'c: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]',
  'd: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]',
  'e: &e [*d,*d,*d,*d,*d,*d,*d,*d,*d]',
  'f: &f [*e,*e,*e,*e,*e,*e,*e,*e,*e]',
  'g: &g [*f,*f,*f,*f,*f,*f,*f,*f,*f]',
  'h: &h [*g,*g,*g,*g,*g,*g,*g,*g,*g]',
  'i: &i [*h,*h,*h,*h,*h,*h,*h,*h,*h]',
  'j: [*i,*i,*i,*i,*i,*i,*i,*i,*i]',
].join('\n');

const convert = (from: 'json' | 'yaml', to: 'json' | 'yaml', text: string, indent = 2) =>
  convertFormat({ from, to, text, indent });

describe('convertFormat', () => {
  it('keeps integers beyond the safe range exact on all four paths', () => {
    expect(convertFormat({ from: 'json', to: 'yaml', text: '{"id":9223372036854775808}', indent: 2 })).toBe(
      'id: 9223372036854775808\n',
    );
    expect(convertFormat({ from: 'yaml', to: 'json', text: 'id: 9223372036854775808', indent: 0 })).toBe(
      '{"id":9223372036854775808}',
    );
    expect(convert('json', 'json', '{"id": -9223372036854775809}', 0)).toBe('{"id":-9223372036854775809}');
    expect(convert('yaml', 'yaml', 'id: 9223372036854775808')).toBe('id: 9223372036854775808\n');
  });

  it('treats safe integers and ordinary floats normally', () => {
    expect(convert('json', 'yaml', '{"a":1,"b":1.5,"c":-0.25,"d":1e3}')).toBe('a: 1\nb: 1.5\nc: -0.25\nd: 1000\n');
    expect(convert('yaml', 'json', 'a: 1\nb: 1.5', 0)).toBe('{"a":1,"b":1.5}');
  });

  // WHY: JSON→JSON never converts numbers to doubles, so formatting cannot change a value; paths through YAML
  // round to the nearest double because YAML tooling has no arbitrary-precision decimal type.
  it('preserves non-integer digits a double cannot hold on JSON to JSON, rounds through YAML, never NaN/Infinity', () => {
    const digits = '0.1234567890123456789012345';
    expect(convert('json', 'json', `{"a": ${digits}}`, 0)).toBe(`{"a":${digits}}`);
    expect(convert('json', 'json', '[1E+2, 1.0e-2]', 0)).toBe('[1E+2,1.0e-2]');
    const viaYaml = convert('json', 'yaml', `{"a":${digits}}`);
    expect(viaYaml).toBe('a: 0.12345678901234568\n');
    expect(viaYaml).not.toMatch(/NaN|Infinity/);
  });

  it('never produces NaN or Infinity for an overflowing exponent', () => {
    expect(convert('json', 'json', '[1e999]', 0)).toBe('[1e999]');
    expect(() => convert('json', 'yaml', '[1e999]')).toThrow(
      expect.objectContaining({ code: 'unrepresentable-value' }),
    );
  });

  it('formats, minifies and indents JSON', () => {
    expect(convert('json', 'json', '{ "a" : [1, 2] }', 0)).toBe('{"a":[1,2]}');
    expect(convert('json', 'json', '{"a":[1,2]}', 2)).toBe('{\n  "a": [\n    1,\n    2\n  ]\n}');
    expect(convert('json', 'json', '{"a":1}', 4)).toBe('{\n    "a": 1\n}');
  });

  // WHY: the yaml library rejects indent < 2, so 0 and 1 fall back to 2 rather than failing.
  it('maps indent 0 and 1 to 2 for YAML output and ends with exactly one newline', () => {
    const text = '{"a":{"b":1}}';
    expect(convert('json', 'yaml', text, 0)).toBe('a:\n  b: 1\n');
    expect(convert('json', 'yaml', text, 1)).toBe('a:\n  b: 1\n');
    expect(convert('json', 'yaml', text, 4)).toBe('a:\n    b: 1\n');
    expect(convert('json', 'json', text, 2).endsWith('\n')).toBe(false);
  });

  it('resolves anchors and uses YAML 1.2 scalars', () => {
    expect(convert('yaml', 'json', 'a: &x 1\nb: *x', 0)).toBe('{"a":1,"b":1}');
    expect(convert('yaml', 'json', 'a: no', 0)).toBe('{"a":"no"}');
    expect(convert('yaml', 'json', 'a: yes\nb: 0o17\nc: 010', 0)).toBe('{"a":"yes","b":15,"c":10}');
  });

  it('does not enable merge keys', () => {
    expect(convert('yaml', 'json', 'a: &x {k: 1}\nb:\n  <<: *x', 0)).toBe('{"a":{"k":1},"b":{"<<":{"k":1}}}');
  });

  it('keeps timestamps as strings and rejects binary, set, omap and custom tags', () => {
    expect(convert('yaml', 'json', 'd: 2001-12-14', 0)).toBe('{"d":"2001-12-14"}');
    for (const text of ['a: !!binary aGVsbG8=', 'a: !!set {x}', 'a: !!omap [x: 1]', 'a: !custom 1']) {
      expect(() => convert('yaml', 'json', text, 0)).toThrow(expect.objectContaining({ code: 'invalid-yaml' }));
    }
  });

  it('rejects JSON-unrepresentable YAML values', () => {
    for (const text of ['a: .nan', 'a: .inf', 'a: -.inf']) {
      expect(() => convert('yaml', 'json', text, 0)).toThrow(
        expect.objectContaining({ code: 'unrepresentable-value' }),
      );
    }
  });

  it('stringifies scalar YAML keys as the yaml library does and rejects complex keys', () => {
    // The library turns a null key into the empty string; we keep its behaviour rather than inventing our own.
    expect(convert('yaml', 'json', '1: a\ntrue: b\nnull: c', 0)).toBe('{"1":"a","true":"b","":"c"}');
    expect(() => convert('yaml', 'json', '? [a, b]\n: c', 0)).toThrow(
      expect.objectContaining({ code: 'unrepresentable-value' }),
    );
    expect(() => convert('yaml', 'json', '? {a: 1}\n: c', 0)).toThrow(
      expect.objectContaining({ code: 'unrepresentable-value' }),
    );
  });

  it('converts empty YAML to null but rejects empty JSON', () => {
    expect(convert('yaml', 'json', '', 0)).toBe('null');
    expect(convert('yaml', 'json', '  \n \n', 0)).toBe('null');
    expect(() => convert('json', 'yaml', '')).toThrow(expect.objectContaining({ code: 'invalid-json' }));
    expect(() => convert('json', 'yaml', ' \n ')).toThrow(expect.objectContaining({ code: 'invalid-json' }));
  });

  it('preserves key order', () => {
    expect(convert('json', 'yaml', '{"z":1,"a":2,"m":3}')).toBe('z: 1\na: 2\nm: 3\n');
    expect(convert('yaml', 'json', 'z: 1\na: 2\nm: 3', 0)).toBe('{"z":1,"a":2,"m":3}');
  });
});

describe('invalid input', () => {
  it('rejects non-strict JSON', () => {
    expect(() => convert('json', 'yaml', '{a:1}')).toThrow(expect.objectContaining({ code: 'invalid-json' }));
    for (const text of ["{'a':1}", '{"a":1,}', '[1,2,]', '{"a":1} // c', '/* c */ {}', '{"a":01}', 'NaN']) {
      expect(() => convert('json', 'json', text)).toThrow(expect.objectContaining({ code: 'invalid-json' }));
    }
  });

  it('rejects duplicate JSON keys', () => {
    expect(() => convert('json', 'yaml', '{"a":1,"a":2}')).toThrow(expect.objectContaining({ code: 'invalid-json' }));
    expect(() => convert('json', 'yaml', '{"a":1,"a":2}')).toThrow(/duplicate/i);
  });

  it('rejects alias bombs, duplicate keys and multiple documents in YAML', () => {
    expect(() => convert('yaml', 'json', BILLION_LAUGHS, 0)).toThrow(expect.objectContaining({ code: 'invalid-yaml' }));
    expect(() => convert('yaml', 'json', 'a: 1\na: 2', 0)).toThrow(/duplicate/i);
    expect(() => convert('yaml', 'json', 'a: 1\n---\nb: 2', 0)).toThrow(/multiple documents/i);
    expect(() => convert('yaml', 'json', 'a: 1\n---\nb: 2', 0)).toThrow(
      expect.objectContaining({ code: 'invalid-yaml' }),
    );
  });

  it('includes line and column in the message', () => {
    expect(() => convert('json', 'yaml', '{\n  "a": \n}')).toThrow(/at line 3, column 1/);
    expect(() => convert('yaml', 'json', 'a: [1,\nb: }', 0)).toThrow(/at line \d+, column \d+/);
  });
});

describe('key order', () => {
  const json = '{"b":1,"10":2,"9":3,"a":{"2":1,"1":2}}';
  const yaml = 'b: 1\n"10": 2\n"9": 3\na:\n  "2": 1\n  "1": 2\n';

  it('keeps integer-like keys in input position on all four paths', () => {
    expect(convert('json', 'json', json, 0)).toBe(json);
    expect(convert('json', 'json', json, 2)).toBe(
      '{\n  "b": 1,\n  "10": 2,\n  "9": 3,\n  "a": {\n    "2": 1,\n    "1": 2\n  }\n}',
    );
    expect(convert('json', 'yaml', json)).toBe(yaml);
    expect(convert('yaml', 'json', yaml, 0)).toBe(json);
    expect(convert('yaml', 'yaml', yaml)).toBe(yaml);
  });
});

describe('recursive aliases', () => {
  const cyclic = ['&a [*a]', 'a: &a [*a]', '&a {x: *a}'];

  it.each(cyclic)('rejects %s for both output formats with a ToolError', (text) => {
    for (const to of ['json', 'yaml'] as const) {
      expect(() => convert('yaml', to, text, 0)).toThrow(
        expect.objectContaining({
          name: 'ToolError',
          code: 'unrepresentable-value',
          message: expect.stringMatching(/recursive/i) as string,
        }),
      );
    }
  });

  it('still counts a recursive document as syntactically valid YAML', () => {
    for (const text of cyclic) {
      expect(validateFormat('yaml', text)).toEqual({ valid: true, errors: [] });
    }
  });
});

describe('keys that collide through aliases or types', () => {
  it('rejects a duplicate that arrives through an alias key', () => {
    const text = '&k a: 1\n*k : 2';
    expect(() => convert('yaml', 'json', text, 0)).toThrow(expect.objectContaining({ code: 'invalid-yaml' }));
    expect(() => convert('yaml', 'json', text, 0)).toThrow(/duplicate/i);
    expect(validateFormat('yaml', text).valid).toBe(false);
  });

  it.each(['1: a\n"1": b', '1: a\n1.0: b', 'true: a\n"true": b', 'null: a\n"": b'])(
    'treats %j as valid YAML that cannot be written with string keys',
    (text) => {
      expect(validateFormat('yaml', text)).toEqual({ valid: true, errors: [] });
      for (const to of ['json', 'yaml'] as const) {
        expect(() => convert('yaml', to, text, 0)).toThrow(
          expect.objectContaining({
            code: 'unrepresentable-value',
            message: expect.stringMatching(/both become/i) as string,
          }),
        );
      }
    },
  );

  it('still reports a real alias-key duplicate as invalid-yaml, even after a type collision', () => {
    expect(() => convert('yaml', 'json', '1: x\n"1": y\n&k a: 1\n*k : 2', 0)).toThrow(
      expect.objectContaining({ code: 'invalid-yaml' }),
    );
  });

  it('writes a -0 key as "-0"', () => {
    expect(convert('yaml', 'json', '-0: a', 0)).toBe('{"-0":"a"}');
  });

  it('rejects JSON duplicates even when the values are equal', () => {
    expect(() => convert('json', 'json', '{"a":1,"a":1}', 0)).toThrow(/duplicate/i);
  });
});

describe('depth through shared aliases', () => {
  const nest = (n: number, inner: string) => '['.repeat(n) + inner + ']'.repeat(n);
  const cases = {
    'a 200-deep anchor reused inside 200 more levels': `a: &a ${nest(200, '1')}\nb: ${nest(200, '*a')}`,
    'a chain of 5 anchors each 250 deep': [
      `a0: &a0 ${nest(250, '1')}`,
      ...[1, 2, 3, 4].map((i) => `a${String(i)}: &a${String(i)} ${nest(250, `*a${String(i - 1)}`)}`),
    ].join('\n'),
  };

  it.each(Object.entries(cases))('rejects %s', (_name, text) => {
    expect(() => convert('yaml', 'json', text, 0)).toThrow(
      expect.objectContaining({ code: 'invalid-yaml', message: expect.stringMatching(/nesting depth/i) as string }),
    );
    expect(() => convert('yaml', 'yaml', text)).toThrow(/nesting depth/i);
    const result = validateFormat('yaml', text);
    expect(result.valid).toBe(false);
    expect(result.errors[0]?.message).toMatch(/nesting depth/i);
  });

  it('accepts an alias that stays within 256 levels', () => {
    const text = `a: &a ${nest(100, '1')}\nb: ${nest(100, '*a')}`;
    expect(validateFormat('yaml', text).valid).toBe(true);
  });
});

describe('negative zero', () => {
  it('keeps the sign on every path', () => {
    expect(convert('json', 'json', '[-0, -0.0]', 0)).toBe('[-0,-0.0]');
    expect(convert('json', 'yaml', '[-0]')).toBe('- -0\n');
    expect(convert('yaml', 'json', 'a: -0', 0)).toBe('{"a":-0}');
    expect(convert('yaml', 'yaml', 'a: -0')).toBe('a: -0\n');
    expect(convert('yaml', 'json', 'a: 0', 0)).toBe('{"a":0}');
  });
});

// Loose on purpose: a wall-clock bound only has to tell "rejected before expanding" (milliseconds) from "expanded
// ~100 MB of digits" (tens of seconds or an out-of-memory crash). A tight bound failed under a parallel `pnpm test`.
const WORK_BOUND_MS = 15_000;
// Vitest's own 5 s limit would otherwise cut the three expansions short under load.
const TEST_TIMEOUT_MS = 60_000;

describe('alias expansion size', () => {
  it('rejects 99 aliases of one large string', () => {
    const lines = [`a: &a ${'x'.repeat(10_000)}`, ...Array.from({ length: 99 }, (_, i) => `b${String(i)}: *a`)];
    const text = lines.join('\n');
    expect(() => convert('yaml', 'json', text, 0)).toThrow(
      expect.objectContaining({ code: 'invalid-yaml', message: expect.stringMatching(/alias expansion/i) as string }),
    );
    expect(validateFormat('yaml', text).valid).toBe(false);
  });

  it(
    'rejects a big integer aliased 99 times quickly',
    () => {
      const lines = [`a: &a ${'9'.repeat(990_000)}`, ...Array.from({ length: 99 }, (_, i) => `b${String(i)}: *a`)];
      const text = lines.join('\n');
      for (const to of ['json', 'yaml'] as const) {
        const started = performance.now();
        expect(() => convert('yaml', to, text, 0)).toThrow(
          expect.objectContaining({
            code: 'invalid-yaml',
            message: expect.stringMatching(/alias expansion/i) as string,
          }),
        );
        expect(performance.now() - started).toBeLessThan(WORK_BOUND_MS);
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'rejects a big-integer mapping key aliased 99 times quickly',
    () => {
      const lines = [
        `? &k ${'9'.repeat(990_000)}`,
        ': x',
        ...Array.from({ length: 99 }, (_, i) => `m${String(i)}:\n  *k : x`),
      ];
      const text = lines.join('\n');
      for (const to of ['json', 'yaml'] as const) {
        const started = performance.now();
        expect(() => convert('yaml', to, text, 0)).toThrow(
          expect.objectContaining({
            code: 'invalid-yaml',
            message: expect.stringMatching(/alias expansion/i) as string,
          }),
        );
        expect(performance.now() - started).toBeLessThan(WORK_BOUND_MS);
      }
      const started = performance.now();
      expect(validateFormat('yaml', text).valid).toBe(false);
      expect(performance.now() - started).toBeLessThan(WORK_BOUND_MS);
    },
    TEST_TIMEOUT_MS,
  );

  it('still converts one 100,000-digit integer key without aliases, keeping every digit', () => {
    const digits = '9'.repeat(100_000);
    expect(convert('yaml', 'json', `? ${digits}\n: a`, 0)).toBe(`{"${digits}":"a"}`);
    expect(convert('yaml', 'yaml', `? ${digits}\n: a`)).toContain(digits);
  });

  it('allows a few small aliases', () => {
    expect(convert('yaml', 'json', 'a: &a hello\nb: [*a, *a, *a]', 0)).toBe(
      '{"a":"hello","b":["hello","hello","hello"]}',
    );
  });
});

describe('prototype safety', () => {
  it('round-trips __proto__ as ordinary data', () => {
    const json = '{"__proto__":{"x":1}}';
    const yaml = convert('json', 'yaml', json);
    expect(yaml).toBe('__proto__:\n  x: 1\n');
    expect(convert('yaml', 'json', yaml, 0)).toBe(json);
    expect(convert('json', 'json', json, 0)).toBe(json);
    expect(convert('yaml', 'yaml', yaml)).toBe(yaml);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty('x');
  });
});

describe('nesting depth', () => {
  const deepJson = (n: number) => '['.repeat(n) + ']'.repeat(n);

  it('accepts 256 levels and rejects 257', () => {
    expect(convert('json', 'json', deepJson(256), 0)).toBe(deepJson(256));
    expect(() => convert('json', 'json', deepJson(257), 0)).toThrow(/nesting depth/i);
    expect(convert('yaml', 'json', deepJson(256), 0)).toBe(deepJson(256));
    expect(() => convert('yaml', 'json', deepJson(257), 0)).toThrow(/nesting depth/i);
  });

  it('turns 10,000 nested arrays into a ToolError, not a RangeError', () => {
    expect(() => convert('json', 'yaml', deepJson(10_000))).toThrow(
      expect.objectContaining({
        name: 'ToolError',
        code: 'invalid-json',
        message: expect.stringMatching(/nesting depth/i) as string,
      }),
    );
    expect(() => convert('yaml', 'json', deepJson(10_000), 0)).toThrow(
      expect.objectContaining({
        name: 'ToolError',
        code: 'invalid-yaml',
        message: expect.stringMatching(/nesting depth/i) as string,
      }),
    );
    expect(() => convert('yaml', 'json', '['.repeat(10_000), 0)).toThrow(
      expect.objectContaining({ name: 'ToolError' }),
    );
  });

  it('does not count brackets inside JSON strings', () => {
    expect(convert('json', 'json', JSON.stringify(['['.repeat(1000)]), 0)).toBe(JSON.stringify(['['.repeat(1000)]));
  });

  it('rejects deep block-style YAML', () => {
    const text = Array.from({ length: 300 }, (_, i) => `${' '.repeat(i)}- `).join('\n') + ' x';
    expect(() => convert('yaml', 'json', text, 0)).toThrow(expect.objectContaining({ name: 'ToolError' }));
  });
});

describe('validateFormat', () => {
  it('reports valid input', () => {
    expect(validateFormat('yaml', 'a: 1')).toEqual({ valid: true, errors: [] });
    expect(validateFormat('json', '{"a":1}')).toEqual({ valid: true, errors: [] });
  });

  it('reports a 1-based line number for invalid JSON', () => {
    expect(validateFormat('json', '{\n  "a": \n}')).toMatchObject({ valid: false, errors: [{ line: 3 }] });
    const { errors } = validateFormat('json', '{\n  "a": \n}');
    expect(errors[0]?.column).toBe(1);
  });

  it('reports every YAML error with numeric positions and never throws', () => {
    const result = validateFormat('yaml', 'a: 1\na: 2\nb: [1\nc: *missing');
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(1);
    for (const e of result.errors) {
      expect(typeof e.line).toBe('number');
      expect(typeof e.column).toBe('number');
      expect(e.line).toBeGreaterThanOrEqual(1);
    }
  });

  it('flags multiple documents, empty JSON, depth, and tags', () => {
    expect(validateFormat('yaml', 'a: 1\n---\nb: 2').errors[0]?.message).toMatch(/multiple documents/i);
    expect(validateFormat('json', '').valid).toBe(false);
    expect(validateFormat('json', '['.repeat(10_000)).errors[0]?.message).toMatch(/nesting depth/i);
    expect(validateFormat('yaml', 'a: !custom 1').valid).toBe(false);
    expect(validateFormat('yaml', BILLION_LAUGHS).valid).toBe(false);
    expect(validateFormat('yaml', '').valid).toBe(true);
  });

  it('caps the error count at 20 and each message at 200 characters', () => {
    const text = Array.from({ length: 60 }, () => 'a: 1').join('\n');
    const { errors } = validateFormat('yaml', text);
    expect(errors).toHaveLength(20);
    for (const e of errors) {
      expect(e.message.length).toBeLessThanOrEqual(200);
    }
    const long = validateFormat('json', `{"${'k'.repeat(500)}": x}`);
    expect(long.errors[0]?.message.length).toBeLessThanOrEqual(200);
  });
});

describe('properties', () => {
  // WHY compare after minifying: both sides then share formatting, so only value differences show. The generated
  // text comes from JSON.stringify, which writes -0 as 0 and so never feeds a sign-losing "-0" into the test.
  // Integer-like object keys ("1") are reordered by JavaScript itself; the same reordering happens when
  // generating and when comparing, so no filter is needed and the order rule is covered by its own test.
  it('JSON → YAML → JSON preserves any JSON value (compared after minifying)', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (v) => {
        const json = JSON.stringify(v);
        const yaml = convert('json', 'yaml', json);
        expect(convert('yaml', 'json', yaml, 0)).toBe(convert('json', 'json', json, 0));
      }),
      { numRuns: 300 },
    );
  });
});

describe('JSON duplicate key made of whitespace', () => {
  // The library quotes the key in its message; a regular expression that skips whitespace before "at position"
  // rescans the run from every start, so this input used to take minutes instead of milliseconds.
  // The library points one character into the repeated key, after its opening quote.
  it('reports the position of the duplicate without rescanning the key', () => {
    const key = ' '.repeat(200_000);
    const result = validateFormat('json', `{"${key}":1,"${key}":2}`);
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatchObject({ line: 1, column: 200_008 });
    expect(result.errors[0]?.message.length).toBeLessThan(100);
  });

  it('takes the position from the end of the message, not from text inside the key', () => {
    const result = validateFormat('json', '{"k at position 1":1,\n"k at position 1":2}');
    expect(result.errors[0]).toMatchObject({ line: 2, column: 2 });
  });
});
