import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { bytes, coerceInput, defineMode, defineTool, type ModeDef, type ToolDef } from './contract.ts';
import { createFixedDeps } from './testing.ts';
import { createRegistry } from './registry.ts';

const input = v.object({ n: v.number(), on: v.boolean(), tags: v.array(v.string()), s: v.string() });
const example = { n: 1, on: true, tags: ['a'], s: 'x' };

function mode(id: string, extra: Partial<ModeDef> = {}): ModeDef {
  return defineMode<unknown, unknown>({
    id,
    title: id,
    input,
    output: v.string(),
    run: () => 'ok',
    example,
    runsOn: 'browser',
    ...extra,
  });
}

function tool(slug: string, extra: Partial<ToolDef> = {}): ToolDef {
  return defineTool({
    slug,
    name: slug,
    description: 'd',
    category: 'text',
    keywords: [],
    aliases: [],
    modes: [mode('m1')],
    ...extra,
  });
}

const toolA = tool('a', {
  aliases: [{ slug: 'old-a', mode: 'm1', params: { x: '1' } }],
  modes: [mode('m1'), mode('no-api', { api: false })],
});

describe('createRegistry', () => {
  const reg = createRegistry([toolA, tool('b')]);

  it('looks things up', () => {
    expect(reg.getTool('a')?.slug).toBe('a');
    expect(reg.getTool('zzz')).toBeUndefined();
    expect(reg.getMode('a', 'm1')?.mode.id).toBe('m1');
    expect(reg.getMode('a', 'nope')).toBeUndefined();
    expect(reg.resolveAlias('old-a')).toMatchObject({ tool: { slug: 'a' }, mode: { id: 'm1' }, params: { x: '1' } });
    expect(reg.resolveAlias('nope')).toBeUndefined();
  });

  it('defaults alias params to empty', () => {
    const r = createRegistry([tool('a', { aliases: [{ slug: 'x', mode: 'm1' }] })]);
    expect(r.resolveAlias('x')?.params).toEqual({});
  });

  it('lists api modes only', () => {
    const ids = reg.apiModes().map((m) => m.mode.id);
    expect(ids).toContain('m1');
    expect(ids).not.toContain('no-api');
  });

  it('rejects invalid manifests', () => {
    expect(() => createRegistry([toolA, toolA])).toThrow(/duplicate tool slug "a"/);
    expect(() => createRegistry([tool('a'), tool('b', { aliases: [{ slug: 'a', mode: 'm1' }] })])).toThrow(
      /alias "a" collides/,
    );
    expect(() => createRegistry([tool('a', { aliases: [{ slug: 'o', mode: 'zz' }] })])).toThrow(/unknown mode/);
    expect(() => createRegistry([tool('Bad_Slug')])).toThrow(/kebab-case/);
    expect(() => createRegistry([tool('a', { modes: [mode('Bad Mode')] })])).toThrow(/kebab-case/);
    expect(() => createRegistry([tool('a', { modes: [mode('m'), mode('m')] })])).toThrow(/duplicate mode id "m"/);
    expect(() =>
      createRegistry([
        tool('a', { aliases: [{ slug: 'o', mode: 'm1' }] }),
        tool('b', { aliases: [{ slug: 'o', mode: 'm1' }] }),
      ]),
    ).toThrow(/duplicate alias slug "o"/);
    expect(() => createRegistry([tool('a', { modes: [mode('m', { example: { n: 'x' } })] })])).toThrow(
      /example .* does not match input schema/,
    );
    expect(() => createRegistry([tool('a', { modes: [mode('m', { secret: true, urlFields: ['s'] })] })])).toThrow(
      /secret mode .* must not declare urlFields/,
    );
  });
});

describe('coerceInput', () => {
  const m = mode('m');

  it('converts by schema type', () => {
    expect(coerceInput(m, { n: '2', on: 'true', tags: 'a,b', s: '7' })).toEqual({
      n: 2,
      on: true,
      tags: ['a', 'b'],
      s: '7',
    });
    expect(coerceInput(m, { on: 'false' })).toEqual({ on: false });
  });

  it('leaves unconvertible values and unknown keys for the schema to judge', () => {
    expect(coerceInput(m, { n: 'x' })).toEqual({ n: 'x' });
    expect(coerceInput(m, { n: '' })).toEqual({ n: '' });
    expect(coerceInput(m, { on: 'maybe', extra: '1' })).toEqual({ on: 'maybe', extra: '1' });
  });

  it('sees through optional, defaults and pipes; leaves bytes alone', () => {
    const wrapped = mode('w', {
      input: v.object({
        n: v.optional(v.number()),
        d: v.optional(v.pipe(v.number(), v.minValue(1)), 3),
        t: v.pipe(v.array(v.string()), v.minLength(1)),
        data: bytes(),
      }),
    });
    expect(coerceInput(wrapped, { n: '4', d: '5', t: 'x', data: 'raw' })).toEqual({
      n: 4,
      d: 5,
      t: ['x'],
      data: 'raw',
    });
  });

  it('passes everything through for non-object schemas', () => {
    expect(coerceInput(mode('s', { input: v.string() }), { n: '1' })).toEqual({ n: '1' });
  });
});

describe('bytes', () => {
  it('accepts only Uint8Array', () => {
    expect(v.is(bytes(), new Uint8Array(2))).toBe(true);
    expect(v.is(bytes(), 'abc')).toBe(false);
    expect(v.is(bytes(), [1, 2])).toBe(false);
  });
});

describe('defineMode run', () => {
  it('is callable with deps', async () => {
    const m = defineMode({
      id: 'x',
      title: 'x',
      input: v.number(),
      output: v.number(),
      run: (n: number) => n + 1,
      example: 1,
      runsOn: 'browser',
    });
    expect(await m.run(1, createFixedDeps())).toBe(2);
  });
});
