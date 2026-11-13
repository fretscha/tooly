import {
  bytes,
  defineMode,
  defineModeSpec,
  defineTool,
  defineToolSpec,
  implementTool,
  withRun,
} from '@tooly/tools/contract';
import * as v from 'valibot';

/**
 * Test-only tools for the generic form UI (FormTool.test.ts): one mode per output kind and run style. No real tool
 * renders through the form yet, and none should have to change to keep these tests meaningful.
 */

/** Inputs the fixture modes ran with, newest last. */
export const runs: Array<{ mode: string; input: unknown }> = [];

function toolError(message: string, field?: string): Error {
  // executeMode recognises a ToolError by shape; importing the class would pull core into the web tests' graph.
  return Object.assign(new Error(message), { name: 'ToolError', code: 'fixture-error', field });
}

const liveSpec = defineModeSpec({
  id: 'live',
  title: 'Live',
  runsOn: 'browser',
  input: v.object({
    text: v.pipe(v.string(), v.maxLength(1000)),
    name: v.optional(v.pipe(v.string(), v.maxLength(80)), ''),
    kind: v.optional(v.picklist(['a', 'b']), 'a'),
    kinds: v.optional(v.array(v.picklist(['a', 'b'])), []),
    count: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(9)), 2),
    strict: v.optional(v.boolean(), false),
    // Named like the output pane, to prove control ids cannot collide with it.
    output: v.optional(v.pipe(v.string(), v.maxLength(10))),
    ratio: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(1))),
  }),
  output: v.object({ text: v.string() }),
  urlFields: ['kind', 'count'],
  persistFields: ['strict'],
  example: { text: 'hello' },
});

const statsSpec = defineModeSpec({
  id: 'stats',
  title: 'Stats',
  runsOn: 'browser',
  input: v.object({ text: v.pipe(v.string(), v.maxLength(1000)) }),
  output: v.object({
    length: v.number(),
    words: v.array(v.string()),
    rows: v.array(v.object({ word: v.string(), size: v.number() })),
  }),
  example: { text: 'a b' },
});

const signSpec = defineModeSpec({
  id: 'sign',
  title: 'Sign',
  runsOn: 'browser',
  secret: true,
  input: v.object({ text: v.pipe(v.string(), v.maxLength(1000)), key: v.pipe(v.string(), v.maxLength(100)) }),
  output: v.object({ text: v.string() }),
  ui: { fields: { key: { widget: 'secret' } } },
  example: { text: 'hello', key: 'k' },
});

const binSpec = defineModeSpec({
  id: 'bin',
  title: 'Bin',
  runsOn: 'browser',
  input: v.object({ data: v.pipe(bytes(), v.maxLength(16)) }),
  // A second string field before the media type: the form must follow binary.output, not guess by type.
  output: v.object({ note: v.string(), data: bytes(), mime: v.string() }),
  binary: { input: 'data', output: { field: 'data', mimeField: 'mime' } },
  example: { data: new Uint8Array([1, 2]) },
});

export const formFixtureSpec = defineToolSpec({
  slug: 'zz-form',
  name: 'Form fixture',
  description: 'Exercises the generic form UI.',
  category: 'text',
  keywords: [],
  aliases: [],
  modes: [liveSpec, statsSpec, signSpec, binSpec],
});

export const formFixtureTool = implementTool(formFixtureSpec, [
  withRun(liveSpec, (input) => {
    runs.push({ mode: 'live', input });
    if (input.text === 'bad') throw toolError('The text is bad.', 'text');
    if (input.text === 'boom') throw toolError('Something else went wrong.');
    return { text: [input.text, input.name, input.kind, input.kinds.join('+'), input.count, input.strict].join('|') };
  }),
  withRun(statsSpec, ({ text }) => {
    runs.push({ mode: 'stats', input: { text } });
    const words = text.split(' ');
    return { length: text.length, words, rows: words.map((word) => ({ word, size: word.length })) };
  }),
  withRun(signSpec, ({ text, key }) => {
    runs.push({ mode: 'sign', input: { text } });
    return { text: `signed:${text}:${String(key.length)}` };
  }),
  withRun(binSpec, ({ data }) => {
    runs.push({ mode: 'bin', input: { size: data.length } });
    return { note: 'reversed', data: data.slice().reverse(), mime: 'application/octet-stream' };
  }),
]);

/** English labels as the page build would pass them (some deliberately missing, to show the fallback). */
export const formFixtureLabels: Record<string, string> = {
  tool_zz_form_field_text: 'Your text',
  tool_zz_form_field_name: 'Name',
  tool_zz_form_field_kind: 'Kind',
  tool_zz_form_option_kind_a: 'Option A',
  tool_zz_form_field_kinds: 'Kinds',
  tool_zz_form_field_count: 'Count',
  tool_zz_form_field_strict: 'Strict',
  tool_zz_form_field_output: 'Output name',
  tool_zz_form_field_key: 'Key',
  tool_zz_form_field_data: 'File',
  tool_zz_form_out_text: 'Result text',
  tool_zz_form_out_length: 'Length',
  tool_zz_form_out_words: 'Words',
  tool_zz_form_out_rows: 'Rows',
  tool_zz_form_out_word: 'Word',
  tool_zz_form_out_size: 'Size',
  tool_zz_form_out_note: 'Note',
  tool_zz_form_field_ratio: 'Ratio',
  tool_zz_form_out_data: 'Bytes',
  tool_zz_form_out_mime: 'Media type',
};

/** A server-only tool: the form UI must work from build-time metadata alone. */
export const formServerFixture = defineTool({
  slug: 'zz-form-server',
  name: 'Server form fixture',
  description: 'Exercises the generic form UI for a server mode.',
  category: 'network',
  keywords: [],
  aliases: [],
  modes: [
    defineMode({
      id: 'run',
      title: 'Run',
      runsOn: 'server',
      input: v.object({
        host: v.pipe(v.string(), v.maxLength(100)),
        port: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(65535)), 443),
      }),
      output: v.object({ text: v.string() }),
      urlFields: ['host', 'port'],
      run: () => ({ text: '' }),
      example: { host: 'example.com' },
    }),
  ],
});
