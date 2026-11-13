import * as v from 'valibot';
import { describe, expect, test } from 'vitest';
import { defineModeSpec, defineToolSpec, implementTool, withRun } from './contract.ts';

const a = defineModeSpec({
  id: 'a',
  title: 'A',
  input: v.object({}),
  output: v.object({}),
  example: {},
  runsOn: 'browser',
});
const b = defineModeSpec({ ...a, id: 'b' });
const spec = defineToolSpec({
  slug: 't',
  name: 'T',
  description: '',
  category: 'text',
  keywords: [],
  aliases: [],
  modes: [a, b],
});

describe('implementTool', () => {
  test('implementTool keeps metadata and attaches run', () => {
    const tool = implementTool(spec, [withRun(a, () => ({})), withRun(b, () => ({}))]);
    expect(tool.modes.map((m) => m.id)).toEqual(['a', 'b']);
    expect(typeof tool.modes[0]?.run).toBe('function');
  });

  test('a missing, extra or reordered mode is rejected', () => {
    expect(() => implementTool(spec, [withRun(a, () => ({}))])).toThrow(/t: modes/);
    expect(() => implementTool(spec, [withRun(b, () => ({})), withRun(a, () => ({}))])).toThrow(/t: modes/);
  });
});
