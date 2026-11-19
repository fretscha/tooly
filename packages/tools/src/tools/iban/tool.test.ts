import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { IBAN_ERRORS } from '@tooly/core';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { IBAN_ERRORS as schemaErrors } from './schema.ts';
import { ibanTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('iban manifest', () => {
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

  const [validate] = tool.modes as [(typeof tool.modes)[number]];

  it('validates the example as a German IBAN', async () => {
    const parsed = v.parse(validate.input, validate.example);
    expect(await validate.run(parsed, createFixedDeps())).toMatchObject({
      valid: true,
      errors: [],
      iban: 'DE89370400440532013000',
    });
  });

  it('returns an invalid IBAN as a result that the output schema accepts', async () => {
    const result = await validate.run({ iban: 'DE89' }, createFixedDeps());
    expect(result).toMatchObject({ valid: false });
    expect(v.safeParse(validate.output, result).success).toBe(true);
  });

  it('lists in its output schema exactly the error codes that the core can report', () => {
    expect([...schemaErrors]).toEqual([...IBAN_ERRORS]);
  });

  it.each([
    ['empty', ''],
    ['above 64 characters', 'A'.repeat(65)],
  ])('refuses text that is %s in the schema', (_name, iban) => {
    expect(v.safeParse(validate.input, { iban }).success).toBe(false);
  });

  it('accepts 64 characters', () => {
    expect(v.safeParse(validate.input, { iban: 'A'.repeat(64) }).success).toBe(true);
  });

  it('keeps an IBAN out of the URL and out of browser storage', () => {
    expect(validate.urlFields ?? []).toEqual([]);
    expect(validate.persistFields ?? []).toEqual([]);
    expect(tool.aliases).toEqual([{ slug: 'iban-validator-and-parser', mode: 'validate' }]);
  });
});
