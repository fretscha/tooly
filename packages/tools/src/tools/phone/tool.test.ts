import { PHONE_TYPES as CORE_PHONE_TYPES } from '@tooly/core';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { PHONE_TYPES } from './schema.ts';
import { phoneTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('phone manifest', () => {
  it('passes registry validation', () => {
    expect(() => createRegistry([tool])).not.toThrow();
  });

  it.each(cases)('%s example parses and runs', async (_id, mode) => {
    const parsed = v.parse(mode.input, mode.example);
    const result = await mode.run(parsed, createFixedDeps());
    expect(() => v.parse(mode.output, result)).not.toThrow();
  });

  it.each(cases)('%s rejects input that is not an object', (_id, mode) => {
    expect(v.safeParse(mode.input, 'not an object').success).toBe(false);
  });
});

describe('phone parse mode', () => {
  const [parse] = tool.modes as [(typeof tool.modes)[number]];

  it('reads the example as a Swiss fixed-line number', async () => {
    const parsed = v.parse(parse.input, parse.example);
    expect(await parse.run(parsed, createFixedDeps())).toMatchObject({
      valid: true,
      country: 'CH',
      type: 'fixed-line',
      e164: '+41446681800',
    });
  });

  it('returns a number that is not valid as a result that the output schema accepts', async () => {
    const result = await parse.run({ number: '12', defaultCountry: 'CH' }, createFixedDeps());
    expect(result).toMatchObject({ valid: false, type: '' });
    expect(v.safeParse(parse.output, result).success).toBe(true);
  });

  it('lists in its output schema exactly the types that the core can report', () => {
    expect([...PHONE_TYPES]).toEqual([...CORE_PHONE_TYPES]);
  });

  it('takes the default country as optional and empty by default', () => {
    expect(v.parse(parse.input, { number: '+41 44 668 18 00' })).toEqual({
      number: '+41 44 668 18 00',
      defaultCountry: '',
    });
  });

  it.each([
    ['an empty number', { number: '' }],
    ['a number above 64 characters', { number: '1'.repeat(65) }],
    ['a default country above 2 characters', { number: '1', defaultCountry: 'CHE' }],
  ])('refuses %s in the schema', (_name, input) => {
    expect(v.safeParse(parse.input, input).success).toBe(false);
  });

  it('accepts 64 characters', () => {
    expect(v.safeParse(parse.input, { number: '1'.repeat(64) }).success).toBe(true);
  });

  it('keeps the number out of the URL and out of browser storage, and remembers only the default country', () => {
    expect(parse.urlFields ?? []).toEqual([]);
    expect(parse.persistFields).toEqual(['defaultCountry']);
    expect(tool.aliases).toEqual([{ slug: 'phone-parser-and-formatter', mode: 'parse' }]);
  });
});
