import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { coerceInput, type ModeDef } from '../../contract.ts';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { formatTool } from './tool.ts';

function modeOf(id: string): ModeDef {
  const mode = formatTool.modes.find((m) => m.id === id);
  if (!mode) {
    throw new Error(`format has no mode ${id}`);
  }
  return mode;
}

describe('format manifest', () => {
  it('passes registry validation', () => {
    expect(() => createRegistry([formatTool])).not.toThrow();
  });

  it.each(formatTool.modes.map((mode) => [mode.id, mode] as const))('%s example parses and runs', async (_id, mode) => {
    const parsed = v.parse(mode.input, mode.example);
    const result = await mode.run(parsed, createFixedDeps());
    expect(() => v.parse(mode.output, result)).not.toThrow();
  });

  it('marks validate as heavy because parsing a large document takes a noticeable time', () => {
    expect(modeOf('validate').heavy).toBe(true);
  });

  it('marks convert as heavy and exposes indent in URL and persistence', () => {
    const convert = modeOf('convert');
    expect(convert.heavy).toBe(true);
    expect(convert.urlFields).toEqual(['from', 'to', 'indent', 'escapeFormulas']);
    expect(convert.persistFields).toEqual(['indent']);
  });

  it('declares exactly the legacy aliases', () => {
    expect(formatTool.aliases).toEqual([
      { slug: 'json-to-yaml-converter', mode: 'convert', params: { from: 'json', to: 'yaml' } },
      { slug: 'yaml-to-json-converter', mode: 'convert', params: { from: 'yaml', to: 'json' } },
      { slug: 'json-to-toml', mode: 'convert', params: { from: 'json', to: 'toml' } },
      { slug: 'toml-to-json', mode: 'convert', params: { from: 'toml', to: 'json' } },
      { slug: 'toml-to-yaml', mode: 'convert', params: { from: 'toml', to: 'yaml' } },
      { slug: 'yaml-to-toml', mode: 'convert', params: { from: 'yaml', to: 'toml' } },
      { slug: 'json-to-csv', mode: 'convert', params: { from: 'json', to: 'csv' } },
      { slug: 'json-to-xml', mode: 'convert', params: { from: 'json', to: 'xml' } },
      { slug: 'xml-to-json', mode: 'convert', params: { from: 'xml', to: 'json' } },
      { slug: 'xml-formatter', mode: 'convert', params: { from: 'xml', to: 'xml' } },
      { slug: 'json-minify', mode: 'convert', params: { from: 'json', to: 'json', indent: '0' } },
      { slug: 'json-viewer', mode: 'convert', params: { from: 'json', to: 'json' } },
      { slug: 'json-prettify', mode: 'convert', params: { from: 'json', to: 'json' } },
      { slug: 'yaml-prettify', mode: 'convert', params: { from: 'yaml', to: 'yaml' } },
      { slug: 'yaml-viewer', mode: 'convert', params: { from: 'yaml', to: 'yaml' } },
    ]);
  });

  it('alias params, coerced and merged with text, parse against the convert schema', () => {
    const convert = modeOf('convert');
    for (const alias of formatTool.aliases) {
      const merged = { ...coerceInput(convert, alias.params ?? {}), text: '{"a":1}' };
      expect(v.safeParse(convert.input, merged).success, alias.slug).toBe(true);
    }
  });

  it('json-minify alias minifies', async () => {
    const convert = modeOf('convert');
    const alias = formatTool.aliases.find((a) => a.slug === 'json-minify');
    const input = v.parse(convert.input, { ...coerceInput(convert, alias?.params ?? {}), text: '{ "a" : 1 }' });
    expect(await convert.run(input, createFixedDeps())).toEqual({ text: '{"a":1}' });
  });

  it('documents the YAML indent fallback in the description', () => {
    expect(formatTool.description).toMatch(/indent 0 or 1.*2 for YAML/i);
  });

  it('says in the description that TOML output ignores indent', () => {
    expect(formatTool.description).toMatch(/TOML output ignores indent/i);
  });

  it('converts and validates TOML', async () => {
    const convert = modeOf('convert');
    const input = v.parse(convert.input, { from: 'toml', to: 'json', indent: 0, text: 'a = 1\n[t]\nb = "x"\n' });
    expect(await convert.run(input, createFixedDeps())).toEqual({ text: '{"a":1,"t":{"b":"x"}}' });
    const validate = modeOf('validate');
    const bad = v.parse(validate.input, { format: 'toml', text: 'a = = 1' });
    expect(await validate.run(bad, createFixedDeps())).toMatchObject({ valid: false, errors: [{ line: 1 }] });
  });

  it('converts to CSV, with formula escaping off unless asked', async () => {
    const convert = modeOf('convert');
    const base = { from: 'json', to: 'csv', text: '[{"a":"=1+1"}]' };
    const plain = v.parse(convert.input, base);
    expect(await convert.run(plain, createFixedDeps())).toEqual({ text: 'a\r\n=1+1' });
    const escaped = v.parse(convert.input, { ...base, escapeFormulas: true });
    expect(await convert.run(escaped, createFixedDeps())).toEqual({ text: "a\r\n'=1+1" });
    expect(() => v.parse(convert.input, { ...base, from: 'csv' })).toThrow();
    expect(() => v.parse(modeOf('validate').input, { format: 'csv', text: '' })).toThrow();
  });

  it('converts, formats and validates XML', async () => {
    const convert = modeOf('convert');
    const toJson = v.parse(convert.input, { from: 'xml', to: 'json', indent: 0, text: '<a x="1"><b>2</b></a>' });
    expect(await convert.run(toJson, createFixedDeps())).toEqual({ text: '{"a":{"b":"2","@_x":"1"}}' });
    const format = v.parse(convert.input, { from: 'xml', to: 'xml', indent: 2, text: '<a><b>2</b></a>' });
    expect(await convert.run(format, createFixedDeps())).toEqual({ text: '<a>\n  <b>2</b>\n</a>' });
    const validate = modeOf('validate');
    const bad = v.parse(validate.input, { format: 'xml', text: '<a><b></a>' });
    expect(await validate.run(bad, createFixedDeps())).toMatchObject({ valid: false, errors: [{ line: 1 }] });
  });

  it('enforces input bounds', () => {
    const convert = modeOf('convert');
    const base = { from: 'json', to: 'yaml', text: '{}' };
    expect(v.parse(convert.input, base)).toMatchObject({ indent: 2 });
    expect(v.safeParse(convert.input, { ...base, indent: 9 }).success).toBe(false);
    expect(v.safeParse(convert.input, { ...base, indent: -1 }).success).toBe(false);
    expect(v.safeParse(convert.input, { ...base, indent: 1.5 }).success).toBe(false);
    expect(v.safeParse(convert.input, { ...base, text: 'a'.repeat(1_000_001) }).success).toBe(false);
  });

  it('validate returns the verdict', async () => {
    const validate = modeOf('validate');
    const out = await validate.run(v.parse(validate.input, { format: 'json', text: '{' }), createFixedDeps());
    expect(v.parse(validate.output, out)).toMatchObject({ valid: false });
  });
});
