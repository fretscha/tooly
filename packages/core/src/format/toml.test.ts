import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { estimateWrittenLength } from './estimate.ts';
import { convertFormat, validateFormat, type FormatId } from './format.ts';
import { readToml, stringifyToml } from './toml.ts';

const conv = (from: FormatId, to: FormatId, text: string, indent = 0) => convertFormat({ from, to, text, indent });

describe('TOML in convertFormat', () => {
  it('keeps integers beyond the safe range exact', () => {
    expect(conv('toml', 'json', 'big = 9223372036854775807\n')).toBe('{"big":9223372036854775807}');
    expect(conv('toml', 'json', conv('json', 'toml', '{"big":9223372036854775807}'))).toBe(
      '{"big":9223372036854775807}',
    );
    expect(conv('toml', 'yaml', 'big = -9223372036854775808\n')).toBe('big: -9223372036854775808\n');
  });

  it('turns dates into strings', () => {
    const out = JSON.parse(conv('toml', 'json', 'at = 1979-05-27T07:32:00Z\nday = 1979-05-27\nt = 07:32:00\n')) as {
      at: string;
      day: string;
      t: string;
    };
    expect(new Date(out.at).toISOString()).toBe('1979-05-27T07:32:00.000Z');
    expect(out.day).toBe('1979-05-27');
    // The library renders local times with milliseconds.
    expect(out.t).toBe('07:32:00.000');
  });

  it('keeps all four date kinds as native TOML dates on toml to toml', () => {
    const text =
      'offset = 1979-05-27T07:32:00.000Z\nlocal = 1979-05-27T07:32:00.000\nday = 1979-05-27\ntime = 07:32:00.000\n';
    expect(conv('toml', 'toml', text)).toBe(text);
    expect(conv('toml', 'toml', 'at = 1979-05-27T07:32:00+01:30\n')).toBe('at = 1979-05-27T07:32:00.000+01:30\n');
  });

  it('known library limit: date-times are cut to milliseconds and gain .000 (toml to json)', () => {
    const out = JSON.parse(
      conv('toml', 'json', 'a = 1979-05-27T07:32:00.123456\nb = 1979-05-27T07:32:00Z\nc = 07:32:00.123456\n'),
    ) as Record<string, string>;
    expect(out).toEqual({ a: '1979-05-27T07:32:00.123', b: '1979-05-27T07:32:00.000Z', c: '07:32:00.123' });
  });

  it('known library limit: date-times are cut to milliseconds and gain .000 (toml to toml)', () => {
    expect(conv('toml', 'toml', 'a = 1979-05-27T07:32:00.123456\nb = 1979-05-27T07:32:00Z\n')).toBe(
      'a = 1979-05-27T07:32:00.123\nb = 1979-05-27T07:32:00.000Z\n',
    );
  });

  it('known library limit: a finer fraction is cut, not rounded, and only a local date stays without .000', () => {
    const text = [
      'a = 1979-05-27T07:32:00.9996',
      'b = 1979-05-27',
      'c = 07:32:00',
      'd = 07:32:00.9996',
      'e = 1979-05-27T07:32:00',
      'f = 1979-05-27T07:32:00Z',
      '',
    ].join('\n');
    expect(conv('toml', 'toml', text)).toBe(
      [
        'a = 1979-05-27T07:32:00.999',
        'b = 1979-05-27',
        'c = 07:32:00.000',
        'd = 07:32:00.999',
        'e = 1979-05-27T07:32:00.000',
        'f = 1979-05-27T07:32:00.000Z',
        '',
      ].join('\n'),
    );
  });

  it('keeps inf and nan on toml to toml', () => {
    expect(conv('toml', 'toml', 'a = inf\nb = -inf\nc = nan\n')).toBe('a = inf\nb = -inf\nc = nan\n');
  });

  it('puts integer-like table keys first, because the library builds plain objects', () => {
    expect(conv('toml', 'json', 'b = 1\n10 = 2\na = 3\n')).toBe('{"10":2,"b":1,"a":3}');
  });

  it('round-trips tables and arrays of tables', () => {
    const json = '{"name":"tooly","db":{"port":5432},"users":[{"id":1},{"id":2}]}';
    expect(JSON.parse(conv('toml', 'json', conv('json', 'toml', json)))).toEqual(JSON.parse(json));
    expect(JSON.parse(conv('toml', 'json', conv('yaml', 'toml', conv('json', 'yaml', json, 2))))).toEqual(
      JSON.parse(json),
    );
  });

  it('normalises toml to toml', () => {
    expect(conv('toml', 'toml', 'a   =   1\n\n\n[t]\nb="x"')).toBe('a = 1\n\n[t]\nb = "x"\n');
  });

  it('keeps a __proto__ key as data', () => {
    expect(conv('toml', 'json', '"__proto__" = 1\n')).toBe('{"__proto__":1}');
    expect(conv('json', 'toml', '{"__proto__":{"a":1}}')).toBe('[__proto__]\na = 1\n');
  });

  it.each([
    ['null', '{"a":null}'],
    ['a null in a list', '{"a":[1,null]}'],
    ['a root list', '[1,2]'],
    ['a root string', '"x"'],
  ])('%s cannot be written as TOML', (_name, json) => {
    const failure = expect.objectContaining({ code: 'unrepresentable-value' }) as unknown;
    expect(() => conv('json', 'toml', json)).toThrow(failure);
  });

  it('does not echo the offending value', () => {
    expect(() => conv('json', 'toml', '{"secret-key":null}')).not.toThrow(/secret-key/);
    try {
      conv('json', 'toml', '{"secret-key":null}');
    } catch (error) {
      expect((error as Error).message).not.toContain('secret-key');
    }
  });

  it('writes non-finite numbers as TOML does and refuses them for JSON, like YAML', () => {
    expect(conv('yaml', 'toml', 'a: .inf\nb: -.inf\nc: .nan\n')).toBe('a = inf\nb = -inf\nc = nan\n');
    expect(conv('toml', 'yaml', 'a = inf\n')).toBe('a: .inf\n');
    const failure = expect.objectContaining({ code: 'unrepresentable-value' }) as unknown;
    expect(() => conv('toml', 'json', 'a = inf\n')).toThrow(failure);
    expect(() => conv('toml', 'json', 'a = nan\n')).toThrow(failure);
  });

  it('keeps mixed arrays of tables and scalars', () => {
    expect(JSON.parse(conv('toml', 'json', conv('json', 'toml', '{"a":[1,{"b":2}]}')))).toEqual({ a: [1, { b: 2 }] });
  });

  it('refuses repeated deep table headers before writing', () => {
    const deep = (leaf: string) => '{"k":'.repeat(200) + leaf + '}'.repeat(200);
    const json = deep('[' + Array.from({ length: 60_000 }, () => '{}').join(',') + ']');
    const failure = expect.objectContaining({ code: 'output-too-large' }) as unknown;
    expect(() => conv('json', 'toml', json)).toThrow(failure);
  });

  it('refuses TOML nested deeper than the maximum', () => {
    const header = `[${Array.from({ length: 300 }, () => 'k').join('.')}]\n`;
    const failure = expect.objectContaining({ code: 'invalid-toml' }) as unknown;
    expect(() => conv('toml', 'json', header)).toThrow(failure);
    expect(validateFormat('toml', header).valid).toBe(false);
  });

  it('refuses deeply nested inline arrays without crashing', () => {
    const failure = expect.objectContaining({ code: 'invalid-toml' }) as unknown;
    expect(() => conv('toml', 'json', `a = ${'['.repeat(5000)}${']'.repeat(5000)}`)).toThrow(failure);
  });
});

describe('TOML number types', () => {
  it('keeps floats as floats and integers as integers on toml to toml', () => {
    const text = [
      'timeout = 30.0',
      'ratio = 1.0',
      'count = 1',
      'big = 9223372036854775807',
      'small = -9223372036854775808',
      'hex = 0xff',
      'e = 1e3',
      'f = 1.5e300',
      'g = 6.02E-23',
      'n = -1',
      'arr = [1, 2.0, 3]',
      'inl = { a = 1.0, b = 2 }',
      '[[tbl]]',
      'x = 0.0',
      'y = 0',
      '[[tbl]]',
      'x = [[1.0], [2]]',
      '',
    ].join('\n');
    // Other bases and exponents are normalised by the writer; the type survives.
    expect(conv('toml', 'toml', text)).toBe(
      [
        'timeout = 30.0',
        'ratio = 1.0',
        'count = 1',
        'big = 9223372036854775807',
        'small = -9223372036854775808',
        'hex = 255',
        'e = 1000.0',
        'f = 1.5e+300',
        'g = 6.02e-23',
        'n = -1',
        'arr = [ 1, 2.0, 3 ]',
        '',
        '[inl]',
        'a = 1.0',
        'b = 2',
        '',
        '[[tbl]]',
        'x = 0.0',
        'y = 0',
        '',
        '[[tbl]]',
        'x = [ [ 1.0 ], [ 2 ] ]',
        '',
      ].join('\n'),
    );
  });

  it('writes -0.0 as 0.0 on toml to toml (the sign is lost; the type is kept)', () => {
    expect(conv('toml', 'toml', 'z = -0.0\n')).toBe('z = 0.0\n');
  });

  // The other paths have no float type of their own on one side, and keep what they did before.
  it.each([
    ['toml', 'json', 'a = 1.0\nb = 1\n', '{"a":1,"b":1}'],
    ['toml', 'yaml', 'a = 1.0\nb = 1\n', 'a: 1\nb: 1\n'],
    ['toml', 'xml', '[r]\na = 1.0\nb = 1\n', '<r><a>1</a><b>1</b></r>'],
    ['json', 'toml', '{"a":1.0,"b":1}', 'a = 1\nb = 1\n'],
    ['yaml', 'toml', 'a: 1.0\nb: 1\n', 'a = 1\nb = 1\n'],
    ['xml', 'toml', '<r><a>1.0</a></r>', '[r]\na = "1.0"\n'],
  ] as const)('%s to %s writes a float with a zero fraction as before', (from, to, text, expected) => {
    expect(conv(from, to, text)).toBe(expected);
  });
});

describe('TOML integer range (64-bit signed)', () => {
  const max = '9223372036854775807';
  const min = '-9223372036854775808';

  it('writes the boundaries and refuses one beyond each side', () => {
    expect(conv('json', 'toml', `{"a":${max},"b":${min}}`)).toBe(`a = ${max}\nb = ${min}\n`);
    for (const json of ['{"a":9223372036854775808}', '{"a":-9223372036854775809}']) {
      expect(() => conv('json', 'toml', json)).toThrow(
        expect.objectContaining({
          code: 'unrepresentable-value',
          message: expect.not.stringContaining('922337') as unknown,
        }),
      );
    }
    expect(() => conv('yaml', 'toml', 'a: 9223372036854775808\n')).toThrow(
      expect.objectContaining({ code: 'unrepresentable-value' }),
    );
  });

  it('reads the boundaries and refuses one beyond each side as invalid TOML', () => {
    expect(conv('toml', 'json', `a = ${max}\nb = ${min}\nc = 0x7fffffffffffffff\n`)).toBe(
      `{"a":${max},"b":${min},"c":${max}}`,
    );
    for (const text of ['a = 9223372036854775808\n', 'a = -9223372036854775809\n', 'a = 0x8000000000000000\n']) {
      for (const to of ['json', 'toml'] as const) {
        expect(() => conv('toml', to, text)).toThrow(
          expect.objectContaining({
            code: 'invalid-toml',
            message: expect.not.stringMatching(/922337|8000/) as unknown,
          }),
        );
      }
      const result = validateFormat('toml', text);
      expect(result.valid).toBe(false);
      expect(result.errors[0]?.message).toMatch(/out of range/i);
    }
  });
});

describe('validateFormat for TOML', () => {
  it('reports line and column', () => {
    expect(validateFormat('toml', 'a = 1\nb = \n')).toMatchObject({ valid: false, errors: [{ line: 2 }] });
    const result = validateFormat('toml', 'a = = 1');
    expect(result.errors[0]).toMatchObject({ line: 1, column: expect.any(Number) as unknown });
    expect(() => conv('toml', 'json', 'a = = 1')).toThrow(expect.objectContaining({ code: 'invalid-toml' }) as unknown);
  });

  it('accepts an empty document and valid input', () => {
    expect(validateFormat('toml', '')).toEqual({ valid: true, errors: [] });
    expect(validateFormat('toml', 'a = 1\n[t]\nb = [1, 2]\n')).toEqual({ valid: true, errors: [] });
  });

  it('rejects duplicate keys', () => {
    expect(validateFormat('toml', 'a = 1\na = 2\n').valid).toBe(false);
  });

  it('keeps messages short and free of the input', () => {
    const big = `a = "${'x'.repeat(5000)}\n`;
    const [first] = validateFormat('toml', big).errors;
    expect(first?.message.length).toBeLessThanOrEqual(200);
    expect(first?.message).not.toContain('xxxxxxxx');
  });
});

describe('readToml / stringifyToml', () => {
  it('reads to Maps in source order', () => {
    const result = readToml('b = 1\na = { c = 2 }\n');
    expect(result).toEqual({
      value: new Map<string, unknown>([
        ['b', 1],
        ['a', new Map([['c', 2]])],
      ]),
    });
  });

  it('writes Map trees', () => {
    expect(stringifyToml(new Map([['a', 1]]))).toBe('a = 1\n');
  });
});

const key = fc.stringMatching(/^[a-z][a-z0-9_]{0,5}$/);
const scalar = fc.oneof(
  fc.string({ maxLength: 10 }),
  fc.integer(),
  fc.boolean(),
  fc.double({ noNaN: true, noDefaultInfinity: true, noInteger: true }),
);
const tomlValue = fc.letrec<{ value: unknown; table: Record<string, unknown> }>((tie) => ({
  table: fc.dictionary(key, tie('value'), { maxKeys: 4 }),
  value: fc.oneof(
    { depthSize: 'small' },
    scalar,
    tie('table'),
    fc.array(scalar, { maxLength: 4 }),
    fc.array(tie('table'), { maxLength: 3 }),
  ),
})).table;

describe('TOML properties', () => {
  it('round-trips JSON objects through TOML', () => {
    fc.assert(
      fc.property(tomlValue, (value) => {
        const json = JSON.stringify(value);
        const back = JSON.parse(conv('toml', 'json', conv('json', 'toml', json))) as unknown;
        expect(back).toEqual(JSON.parse(json));
      }),
      { numRuns: 300 },
    );
  });

  it('never estimates less than the writer produces', () => {
    fc.assert(
      fc.property(tomlValue, fc.string({ maxLength: 8 }), (value, extra) => {
        const json = JSON.stringify({ ...value, [extra]: [{ x: extra }, { y: [extra, '\u007f\n"'] }] });
        const tree = readParsed(json);
        expect(estimateWrittenLength(tree, 'toml', 0)).toBeGreaterThanOrEqual(stringifyToml(tree).length);
      }),
      { numRuns: 300 },
    );
  });
});

describe('TOML estimate bound on built trees', () => {
  const leafValue = fc.oneof(
    fc.string({ maxLength: 8 }),
    fc.double(),
    fc.constant(-0),
    // TOML integers are 64-bit signed; the writer refuses anything longer.
    fc.bigInt({ min: -(2n ** 63n), max: 2n ** 63n - 1n }),
    fc.boolean(),
    fc.date({ noInvalidDate: true, min: new Date('0001-01-01'), max: new Date('9999-12-31') }),
  );
  const tree = fc.letrec<{ node: unknown; map: Map<string, unknown> }>((tie) => ({
    map: fc.array(fc.tuple(fc.string({ maxLength: 6 }), tie('node')), { maxLength: 4 }).map((e) => new Map(e)),
    node: fc.oneof(
      { depthSize: 'small' },
      leafValue,
      tie('map'),
      fc.array(leafValue, { maxLength: 3 }),
      fc.array(tie('map'), { maxLength: 3 }),
    ),
  })).map;

  it('never estimates less than the writer produces', () => {
    fc.assert(
      fc.property(tree, (value) => {
        const estimate = estimateWrittenLength(value, 'toml', 0);
        expect(estimate).toBeGreaterThanOrEqual(stringifyToml(value).length);
        // TOML to TOML writes every number as a float (`30.0`), which the estimate must cover as well.
        expect(estimate).toBeGreaterThanOrEqual(stringifyToml(value, true).length);
      }),
      { numRuns: 500 },
    );
  });
});

function readParsed(json: string): unknown {
  const toMap = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(toMap)
      : v !== null && typeof v === 'object'
        ? new Map(Object.entries(v).map(([k, x]) => [k, toMap(x)]))
        : v;
  return toMap(JSON.parse(json));
}

describe('TOML syntax errors that mention depth in the source', () => {
  it.each(['depth = ', 'x = "depth"\ny = ', '# depth\na = = 1'])('is not reported as a nesting error: %j', (text) => {
    const result = validateFormat('toml', text);
    expect(result.valid).toBe(false);
    expect(result.errors[0]?.message).not.toMatch(/nesting/i);
  });
});
