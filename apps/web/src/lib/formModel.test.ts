import { bytes, defineModeSpec, type ModeSpec } from '@tooly/tools/contract';
import { analyseModeSpec } from '@tooly/tools/specs/password-strength';
import * as v from 'valibot';
import { describe, expect, test } from 'vitest';
import { formInputSchema, formLabels, formMessageKeys, formModel } from './formModel.ts';

const mode = defineModeSpec({
  id: 'run',
  title: 'Run',
  runsOn: 'browser',
  example: { text: 'a' },
  input: v.object({
    text: v.pipe(v.string(), v.maxLength(1_000_000)),
    name: v.optional(v.pipe(v.string(), v.maxLength(80)), ''),
    kind: v.optional(v.picklist(['a', 'b']), 'a'),
    kinds: v.optional(v.array(v.picklist(['a', 'b'])), []),
    count: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(9)), 2),
    strict: v.optional(v.boolean(), false),
    key: v.pipe(v.string(), v.maxLength(100)),
  }),
  output: v.object({ text: v.string() }),
  ui: { fields: { key: { widget: 'secret' } } },
});

/** A mode with the given input (and optionally other settings), for one rule at a time. */
function modeWith(input: v.GenericSchema, extra: Partial<ModeSpec> = {}): ModeSpec {
  return { ...(mode as ModeSpec), ui: {}, input, ...extra };
}

describe('formModel', () => {
  test('field kinds follow the schema', () => {
    const model = formModel('demo', mode);
    expect(model.fields.map((f) => [f.name, f.kind])).toEqual([
      ['text', 'textarea'],
      ['name', 'text'],
      ['kind', 'select'],
      ['kinds', 'multi-select'],
      ['count', 'number'],
      ['strict', 'boolean'],
      ['key', 'secret'],
    ]);
    expect(model.fields[4]).toMatchObject({ min: 1, max: 9, default: 2, required: false, integer: true });
    expect(model).toMatchObject({ modeId: 'run', run: 'live', output: 'text' });
  });

  test('strings longer than 200 characters are textareas; an object field is rejected', () => {
    const kinds = formModel(
      'demo',
      modeWith(
        v.object({
          short: v.pipe(v.string(), v.maxLength(200)),
          long: v.pipe(v.string(), v.maxLength(201)),
          unbounded: v.string(),
        }),
      ),
    ).fields.map((f) => [f.name, f.kind, f.maxLength]);
    expect(kinds).toEqual([
      ['short', 'text', 200],
      ['long', 'textarea', 201],
      ['unbounded', 'textarea', undefined],
    ]);
    expect(() => formModel('demo', { ...(mode as ModeSpec), input: v.object({ o: v.object({}) }) })).toThrow(
      /demo\/run: field "o"/,
    );
  });

  test('secret modes submit; binary fields are files', () => {
    const upload = modeWith(
      v.object({ data: v.pipe(bytes(), v.maxLength(1024)), label: v.optional(v.pipe(v.string(), v.maxLength(9))) }),
      { secret: true, binary: { input: 'data', output: { field: 'out', mimeField: 'mime' } } },
    );
    const model = formModel('demo', upload);
    expect(model.run).toBe('submit');
    expect(model.output).toBe('file');
    expect(model.fields[0]).toEqual({ name: 'data', kind: 'file', required: true, maxLength: 1024 });
    // The bytes and their media type are named by the spec, not guessed from the value types.
    expect(model.file).toEqual({ field: 'out', mimeField: 'mime' });
    expect(model.fields[1]).toMatchObject({ name: 'label', kind: 'text', required: false });
  });

  test('a number field records whether it is an integer', () => {
    const model = formModel(
      'demo',
      modeWith(v.object({ whole: v.pipe(v.number(), v.integer()), ratio: v.pipe(v.number(), v.maxValue(1)) })),
    );
    expect(model.fields).toEqual([
      { name: 'whole', kind: 'number', required: true, integer: true },
      { name: 'ratio', kind: 'number', required: true, integer: false, max: 1 },
    ]);
    expect(model.file).toBeUndefined();
  });

  test('server modes submit; ui.run overrides the default either way', () => {
    expect(formModel('demo', modeWith(mode.input, { runsOn: 'server' })).run).toBe('submit');
    expect(formModel('demo', modeWith(mode.input, { runsOn: 'server', ui: { run: 'live' } })).run).toBe('live');
    expect(formModel('demo', modeWith(mode.input, { ui: { run: 'submit' } })).run).toBe('submit');
  });

  test('the output pane wraps lines unless ui.outputWrap is false', () => {
    expect(formModel('demo', modeWith(mode.input, {})).wrapOutput).toBe(true);
    expect(formModel('demo', modeWith(mode.input, { ui: { outputWrap: true } })).wrapOutput).toBe(true);
    expect(formModel('demo', modeWith(mode.input, { ui: { outputWrap: false } })).wrapOutput).toBe(false);
  });

  test('imageField is passed on when it names a string output field, and absent otherwise', () => {
    const output = v.object({ svg: v.string(), size: v.number() });
    expect(formModel('demo', modeWith(mode.input, { output })).imageField).toBeUndefined();
    expect('imageField' in formModel('demo', modeWith(mode.input, { output }))).toBe(false);
    const shown = formModel('demo', modeWith(mode.input, { output, ui: { imageField: 'svg' } }));
    expect(shown.imageField).toBe('svg');
    expect(shown.output).toBe('result');
  });

  test('an imageField that is no string output field is an error naming tool, mode and field', () => {
    const output = v.object({ svg: v.string(), size: v.number() });
    for (const imageField of ['size', 'missing']) {
      expect(() => formModel('demo', modeWith(mode.input, { output, ui: { imageField } }))).toThrow(
        `demo/run: ui.imageField names "${imageField}", which is no string output field`,
      );
    }
  });

  test('an imageField on a mode whose output is shown as text or as a file is an error: it would show no image', () => {
    const asText = modeWith(mode.input, { output: v.object({ text: v.string() }), ui: { imageField: 'text' } });
    expect(() => formModel('demo', asText)).toThrow(
      "demo/run: ui.imageField is set, but this mode's output is shown as text, where no image appears",
    );
    const asFile = modeWith(mode.input, {
      output: v.object({ out: v.string(), mime: v.string() }),
      binary: { output: { field: 'out', mimeField: 'mime' } },
      ui: { imageField: 'mime' },
    });
    expect(() => formModel('demo', asFile)).toThrow(
      "demo/run: ui.imageField is set, but this mode's output is shown as a file, where no image appears",
    );
  });

  test('output is "text" only for an object with the single string field text, else "result"', () => {
    const output = (schema: v.GenericSchema) => formModel('demo', modeWith(mode.input, { output: schema })).output;
    expect(output(v.object({ text: v.string() }))).toBe('text');
    expect(output(v.object({ text: v.string(), valid: v.boolean() }))).toBe('result');
    expect(output(v.object({ text: v.number() }))).toBe('result');
    expect(output(v.object({ lines: v.array(v.string()) }))).toBe('result');
    expect(output(v.array(v.string()))).toBe('result');
  });

  test('a required select without a default has its options and no default; widget textarea is honoured', () => {
    const model = formModel(
      'demo',
      modeWith(v.object({ alg: v.picklist(['x', 'y']), note: v.pipe(v.string(), v.maxLength(20)) }), {
        ui: { fields: { note: { widget: 'textarea' } } },
      }),
    );
    expect(model.fields).toEqual([
      { name: 'alg', kind: 'select', required: true, options: ['x', 'y'] },
      { name: 'note', kind: 'textarea', required: true, maxLength: 20 },
    ]);
  });

  test.each([
    ['an input that is not an object', v.string(), {}, /demo\/run: the input is not an object/],
    ['an array of strings', v.object({ list: v.array(v.string()) }), {}, /demo\/run: field "list"/],
    ['a union', v.object({ u: v.union([v.string(), v.number()]) }), {}, /demo\/run: field "u"/],
    [
      'a file without maxLength',
      v.object({ f: bytes() }),
      { binary: { input: 'f' } },
      /demo\/run: field "f".*maxLength/,
    ],
    ['a widget for an unknown field', v.object({ a: v.string() }), { ui: { fields: { b: {} } } }, /field "b"/],
    [
      'a secret widget on a number',
      v.object({ n: v.number() }),
      { ui: { fields: { n: { widget: 'secret' } } } },
      /demo\/run: field "n".*widget/,
    ],
  ] as const)('rejects %s, naming tool, mode and field', (_label, input, extra, error) => {
    expect(() => formModel('demo', modeWith(input, extra as Partial<ModeSpec>))).toThrow(error);
  });
});

describe('formLabels', () => {
  const labels = formLabels('my-tool', {
    tool_my_tool_field_text: 'Your text',
    tool_my_tool_out_lines: 'Lines',
    tool_my_tool_option_hash_sha_256: 'SHA-256',
    tool_my_tool_value_errors_wrong_checksum: 'Checksum is wrong',
  });

  test('reads tool_<slug>_field|out|option_… messages, hyphens as underscores', () => {
    expect(labels.field('text')).toBe('Your text');
    expect(labels.output('lines')).toBe('Lines');
    expect(labels.option('hash', 'sha-256')).toBe('SHA-256');
    expect(labels.value('errors', 'wrong-checksum')).toBe('Checksum is wrong');
  });

  test('falls back to the field name or the raw value when a message is missing', () => {
    expect(labels.field('count')).toBe('count');
    expect(labels.output('text')).toBe('text');
    expect(labels.option('hash', 'md5')).toBe('md5');
    expect(labels.value('errors', 'wrong-length')).toBe('wrong-length');
    expect(labels.value('errors', '<b>')).toBe('<b>');
    // Not an identifier, so it can never be a message key.
    expect(labels.option('mime', 'image/png')).toBe('image/png');
  });

  test('never reads inherited properties', () => {
    expect(labels.field('constructor')).toBe('constructor');
    expect(formLabels('x', {}).field('__proto__')).toBe('__proto__');
  });
});

describe('formMessageKeys', () => {
  test('includes the column labels of an output table', () => {
    const table = modeWith(v.object({ text: v.pipe(v.string(), v.maxLength(9)) }), {
      output: v.object({
        total: v.number(),
        rows: v.array(v.object({ word: v.string(), size: v.number() })),
        words: v.array(v.string()),
      }),
    });
    expect(formMessageKeys('my-tool', table)).toEqual([
      'tool_my_tool_field_text',
      'tool_my_tool_out_total',
      'tool_my_tool_out_rows',
      'tool_my_tool_out_words',
      'tool_my_tool_out_word',
      'tool_my_tool_out_size',
    ]);
  });

  test('lists the field and output keys a form tool must provide', () => {
    expect(formMessageKeys('my-tool', mode as ModeSpec)).toEqual([
      'tool_my_tool_field_text',
      'tool_my_tool_field_name',
      'tool_my_tool_field_kind',
      'tool_my_tool_field_kinds',
      'tool_my_tool_field_count',
      'tool_my_tool_field_strict',
      'tool_my_tool_field_key',
      'tool_my_tool_out_text',
    ]);
  });
});

describe('formInputSchema', () => {
  // Server modes have no spec in the browser; their URL and stored values are checked against the form model.
  const schema = formInputSchema(formModel('demo', mode));
  const field = (name: string, value: unknown): boolean => {
    const entries = (schema as v.ObjectSchema<v.ObjectEntries, undefined>).entries;
    const entry = entries[name];
    return entry !== undefined && v.safeParse(entry, value).success;
  };

  test('accepts values within the bounds of each field', () => {
    expect(field('name', 'x'.repeat(80))).toBe(true);
    expect(field('kind', 'b')).toBe(true);
    expect(field('kinds', ['a', 'b'])).toBe(true);
    expect(field('count', 9)).toBe(true);
    expect(field('strict', true)).toBe(true);
  });

  test('accepts a fraction in a number field that is not an integer one', () => {
    const decimal = formInputSchema(
      formModel('demo', modeWith(v.object({ ratio: v.pipe(v.number(), v.maxValue(1)) }))),
    );
    const entry = (decimal as v.ObjectSchema<v.ObjectEntries, undefined>).entries['ratio'];
    expect(entry && v.safeParse(entry, 0.5).success).toBe(true);
  });

  test('keeps the defaults of the fields', () => {
    const entries = (schema as v.ObjectSchema<v.ObjectEntries, undefined>).entries;
    expect(v.getDefault(entries['count'] as v.OptionalSchema<v.GenericSchema, unknown>)).toBe(2);
  });

  test('rejects values outside them', () => {
    expect(field('name', 'x'.repeat(81))).toBe(false);
    expect(field('kind', 'c')).toBe(false);
    expect(field('kinds', ['a', 'c'])).toBe(false);
    expect(field('count', 10)).toBe(false);
    expect(field('count', 2.5)).toBe(false);
    expect(field('strict', 'true')).toBe(false);
  });
});

describe('formModel of a secret mode that runs live', () => {
  test('an explicit ui.run wins over the secret default, and the password field is a secret widget', () => {
    const model = formModel('password-strength', analyseModeSpec);
    expect(model.run).toBe('live');
    expect(model.fields.map((f) => [f.name, f.kind])).toEqual([['password', 'secret']]);
  });
});
