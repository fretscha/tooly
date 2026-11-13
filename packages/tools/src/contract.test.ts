import * as v from 'valibot';
import { describe, expect, test } from 'vitest';
import { coerceInput, defineModeSpec, defineToolSpec, implementTool, withRun } from './contract.ts';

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

  test('a mode keeps its form hints (ui) from the spec', () => {
    const hinted = defineModeSpec({ ...a, ui: { run: 'submit', fields: { key: { widget: 'secret' } } } });
    const tool = implementTool({ ...spec, modes: [hinted, b] }, [withRun(hinted, () => ({})), withRun(b, () => ({}))]);
    expect(tool.modes[0]?.ui).toEqual({ run: 'submit', fields: { key: { widget: 'secret' } } });
  });

  test('a missing, extra or reordered mode is rejected', () => {
    expect(() => implementTool(spec, [withRun(a, () => ({}))])).toThrow(/t: modes/);
    expect(() => implementTool(spec, [withRun(b, () => ({})), withRun(a, () => ({}))])).toThrow(/t: modes/);
  });

  test('a mode whose input or output schema differs from the specs is rejected', () => {
    expect(() =>
      implementTool(spec, [withRun({ ...a, input: v.object({}) }, () => ({})), withRun(b, () => ({}))]),
    ).toThrow(/t: modes.*\ba\b/);
    expect(() =>
      implementTool(spec, [withRun(a, () => ({})), withRun({ ...b, output: v.object({}) }, () => ({}))]),
    ).toThrow(/t: modes.*\bb\b/);
  });
});

describe('coerceInput numbers', () => {
  const mode = defineModeSpec({
    id: 'm',
    title: 'M',
    input: v.object({ n: v.number() }),
    output: v.object({}),
    example: { n: 1 },
    runsOn: 'browser',
  });
  test.each([
    ['12', 12],
    ['-3.5', -3.5],
    ['0', 0],
    ['0.25', 0.25],
  ])('%s becomes a number', (raw, expected) => {
    expect(coerceInput(mode, { n: raw })).toEqual({ n: expected });
  });
  test.each(['1e3', '0x2', '0b1', '007', ' 5', '5 ', '+5', '.5', '5.', 'Infinity', 'NaN', '', '-0'])(
    '%j stays a string',
    (raw) => {
      expect(coerceInput(mode, { n: raw })).toEqual({ n: raw });
    },
  );
});
