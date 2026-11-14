import { Worker } from 'node:worker_threads';
import fc from 'fast-check';
import Papa from 'papaparse';
import { describe, expect, it } from 'vitest';
import { estimateWrittenLength } from './estimate.ts';
import { convertFormat } from './format.ts';
import { stringifyCsv } from './csv.ts';
import { MAX_WRITTEN_LENGTH } from './limits.ts';

const csv = (json: string, escapeFormulas = false) =>
  convertFormat({ from: 'json', to: 'csv', text: json, indent: 2, escapeFormulas });

describe('CSV output', () => {
  it('header is the union of keys in first-seen order; quoting follows RFC 4180', () => {
    expect(csv('[{"a":1,"b":"x,y"},{"a":2,"c":"q\\"r"}]')).toBe('a,b,c\r\n1,"x,y",\r\n2,,"q""r"');
  });

  it('line breaks inside a value are quoted', () => {
    expect(csv('[{"a":"l1\\nl2"}]')).toBe('a\r\n"l1\nl2"');
  });

  it('nested values are written as JSON text; null and missing are empty', () => {
    expect(csv('[{"a":{"b":1},"c":null,"d":[1,2]}]')).toBe('a,c,d\r\n"{""b"":1}",,"[1,2]"');
  });

  it('big integers keep every digit', () => {
    expect(csv('[{"n":9223372036854775807}]')).toBe('n\r\n9223372036854775807');
  });

  it('formulas are untouched by default and neutralised on request; numbers never change', () => {
    expect(csv('[{"a":"=1+1","b":-5}]')).toBe('a,b\r\n=1+1,-5');
    expect(csv('[{"a":"=1+1","b":-5,"c":"@x","d":"+1","e":"-x"}]', true)).toBe("a,b,c,d,e\r\n'=1+1,-5,'@x,'+1,'-x");
  });

  it.each([
    ['=', '=cmd'],
    ['+', '+cmd'],
    ['-', '-cmd'],
    ['@', '@cmd'],
    ['tab', '\tcmd'],
    ['carriage return', '\rcmd'],
  ])('a text cell starting with %s gets a leading apostrophe on request', (_name, cell) => {
    const row = new Map([['a', cell]]);
    expect(stringifyCsv([row], { escapeFormulas: false })).toBe(`a\r\n${cell.includes('\r') ? `"${cell}"` : cell}`);
    const escaped = stringifyCsv([row], { escapeFormulas: true });
    expect(escaped).toBe(`a\r\n${cell.includes('\r') ? `"'${cell}"` : `'${cell}`}`);
  });

  it('leaves text that merely contains a trigger character alone', () => {
    expect(csv('[{"a":"x=1","b":"a-b","c":"mail@x"}]', true)).toBe('a,b,c\r\nx=1,a-b,mail@x');
  });

  it('neutralises header cells too, since they are text in the file', () => {
    expect(csv('[{"=a":1}]', true)).toBe("'=a\r\n1");
  });

  it('does not neutralise values of other types', () => {
    expect(csv('[{"a":-1.5,"b":true,"c":null,"d":[-1]}]', true)).toBe('a,b,c,d\r\n-1.5,true,,[-1]');
  });

  it.each([
    ['an object root', '{"a":1}'],
    ['a list of scalars', '[1,2]'],
    ['a list with a nested list', '[[1]]'],
    ['an empty list', '[]'],
    ['a list of empty objects', '[{}]'],
    ['a scalar root', '5'],
  ])('%s is not tabular', (_n, json) => {
    expect(() => csv(json)).toThrow(expect.objectContaining({ code: 'not-tabular' }));
  });

  it('YAML and TOML sources work', () => {
    expect(convertFormat({ from: 'yaml', to: 'csv', text: '- a: 1\n- a: 2\n', indent: 2, escapeFormulas: false })).toBe(
      'a\r\n1\r\n2',
    );
  });

  it('a TOML source is always an object at the root, so it is never tabular', () => {
    expect(() => convertFormat({ from: 'toml', to: 'csv', text: 'a = 1\n', indent: 2, escapeFormulas: false })).toThrow(
      expect.objectContaining({ code: 'not-tabular' }),
    );
  });

  it('escapeFormulas defaults to off', () => {
    expect(convertFormat({ from: 'json', to: 'csv', text: '[{"a":"=1"}]', indent: 2 })).toBe('a\r\n=1');
  });

  it('writes the same text as papaparse given the whole table at once', () => {
    // The writer quotes cell by cell to bound its memory; the result must not differ from one unparse call.
    const text = fc.oneof(
      fc.string({ maxLength: 8 }),
      fc.constantFrom('', ' ', ' x', 'x ', '"', ',', '\r', '\n', '\r\n', '\t', '=1', '-x', '@', '\ufeff', '😀'),
    );
    const cell = fc.oneof(text, fc.integer(), fc.boolean(), fc.constant(null));
    const table = fc.array(fc.array(fc.tuple(text, cell), { minLength: 1, maxLength: 4 }), {
      minLength: 1,
      maxLength: 5,
    });
    fc.assert(
      fc.property(table, (entries) => {
        const rows = entries.map((row) => new Map(row));
        const fields = [...new Set(rows.flatMap((row) => [...row.keys()]))];
        const data = rows.map((row) => fields.map((field) => String(row.get(field) ?? '')));
        const whole = Papa.unparse({ fields, data }, { newline: '\r\n', header: true, skipEmptyLines: false });
        expect(stringifyCsv(rows, { escapeFormulas: false })).toBe(whole);
      }),
      { numRuns: 300 },
    );
  });

  it('refuses output that would be too large before building it', () => {
    // 5000 rows with 5000 distinct keys: a ~100 KB input that would become 25M separators.
    const json = JSON.stringify(Array.from({ length: 5000 }, (_, i) => ({ [`k${String(i)}`]: 'x' })));
    expect(() => csv(json)).toThrow(expect.objectContaining({ code: 'output-too-large' }));
  });
});

/** The API's worker pool runs every conversion with this old-generation limit (apps/server/src/worker/pool.ts). */
const POOL_HEAP_MB = 256;

type Outcome = { text: string } | { code: string } | { crashed: string };

/** Converts JSON to CSV in a worker with the pool's heap limit, so running out of memory shows as `crashed`. */
function csvInPoolWorker(json: string, escapeFormulas: boolean): Promise<Outcome> {
  const source = `
    const { parentPort, workerData } = require('node:worker_threads');
    import(workerData.url).then(({ convertFormat }) => {
      try {
        const text = convertFormat({ from: 'json', to: 'csv', text: workerData.json, indent: 2, escapeFormulas: workerData.escapeFormulas });
        parentPort.postMessage({ text });
      } catch (error) {
        parentPort.postMessage({ code: error.code ?? error.name });
      }
    }, () => parentPort.postMessage({ crashed: 'import' }));`;
  const worker = new Worker(source, {
    eval: true,
    workerData: { url: new URL('./format.ts', import.meta.url).href, json, escapeFormulas },
    resourceLimits: { maxOldGenerationSizeMb: POOL_HEAP_MB },
  });
  return new Promise((resolve) => {
    worker.once('message', (outcome: Outcome) => {
      void worker.terminate();
      resolve(outcome);
    });
    worker.once('error', (error: Error & { code?: string }) => {
      resolve({ crashed: error.code ?? error.name });
    });
    // Resolving twice is a no-op, so this only matters when the worker ends without a word.
    worker.once('exit', () => {
      resolve({ crashed: 'exit' });
    });
  });
}

describe('CSV writer memory', () => {
  // 3,000 rows with one distinct key each: a 33 KB input whose table has 9 million cells, nearly all empty.
  const n = 3000;
  const sparse = JSON.stringify(Array.from({ length: n }, (_, i) => ({ [`k${String(i)}`]: 1 })));
  // No header or cell here starts with a formula character, so both settings give the same text.
  const lines = [Array.from({ length: n }, (_, i) => `k${String(i)}`).join(',')];
  for (let i = 0; i < n; i++) {
    lines.push(`${','.repeat(i)}1${','.repeat(n - 1 - i)}`);
  }
  const expected = lines.join('\r\n');

  it.each([false, true])(
    'writes a sparse 3,000 x 3,000 table within the worker heap limit (escapeFormulas %s)',
    async (escapeFormulas) => {
      const outcome = await csvInPoolWorker(sparse, escapeFormulas);
      expect(outcome).not.toHaveProperty('crashed');
      expect(outcome).toEqual({ text: expected });
    },
    60_000,
  );
});

describe('CSV size estimate', () => {
  it('is never below the real length', () => {
    const cell = fc.oneof(
      fc.string({ maxLength: 20 }),
      fc.constantFrom('=x', '"', ',', '\n', '\r', '\t', '@', ' ', '😀', '\ud800'),
      fc.integer(),
      fc.double({ noNaN: true }),
      fc.boolean(),
      fc.constant(null),
      fc.bigInt(),
      fc.array(fc.string({ maxLength: 5 }), { maxLength: 3 }),
    );
    const row = fc.array(fc.tuple(fc.constantFrom('a', 'b', '=c', 'd,e', '"f"', 'g\nh'), cell), {
      minLength: 1,
      maxLength: 5,
    });
    fc.assert(
      fc.property(fc.array(row, { minLength: 1, maxLength: 6 }), fc.boolean(), (rows, escapeFormulas) => {
        const value = rows.map((entries) => new Map(entries));
        const text = stringifyCsv(value, { escapeFormulas });
        expect(estimateWrittenLength(value, 'csv', 0)).toBeGreaterThanOrEqual(text.length);
      }),
      { numRuns: 300 },
    );
  });

  it('stays below the write limit for ordinary tables', () => {
    expect(estimateWrittenLength([new Map([['a', 1]])], 'csv', 0)).toBeLessThan(MAX_WRITTEN_LENGTH);
  });
});
