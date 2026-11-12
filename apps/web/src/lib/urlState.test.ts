import { registry } from '@tooly/tools';
import { beforeEach, describe, expect, it } from 'vitest';
import { readUrlState, writeUrlState } from './urlState.ts';

function mode(tool: string, id: string) {
  const found = registry.getMode(tool, id);
  if (!found) throw new Error(`registry has no mode ${tool}/${id}`);
  return found.mode;
}

const conv = mode('format', 'convert');
const jwtSign = mode('jwt', 'sign');
const generate = mode('id', 'generate');

beforeEach(() => {
  history.replaceState(null, '', '/format#keep');
});

describe('writeUrlState', () => {
  it('writes only urlFields that differ from their schema defaults; text is not a urlField', () => {
    writeUrlState(conv, { from: 'json', to: 'yaml', indent: 4, text: 'BIG' });
    expect(location.search).toBe('?from=json&to=yaml&indent=4');
    // indent 2 is the schema default and is left out
    writeUrlState(conv, { from: 'json', to: 'yaml', indent: 2, text: 'BIG' });
    expect(location.search).toBe('?from=json&to=yaml');
  });

  it('never writes anything for a secret mode (Review Focus 4)', () => {
    history.replaceState(null, '', '/jwt?mode=sign&key=old');
    writeUrlState(jwtSign, { key: 'TOPSECRET', payload: { a: 1 }, alg: 'HS256' });
    expect(location.search).not.toContain('TOPSECRET');
    expect(location.search).toBe('');
  });

  it('removes every other query parameter and keeps the hash', () => {
    history.replaceState(null, '', '/format?evil=1&text=secret#keep');
    writeUrlState(conv, { from: 'yaml', to: 'json', text: 'x' });
    expect(location.search).toBe('?from=yaml&to=json');
    expect(location.hash).toBe('#keep');
  });

  it('replaces the history entry instead of adding one', () => {
    const before = history.length;
    writeUrlState(conv, { from: 'json', to: 'yaml' });
    writeUrlState(conv, { from: 'yaml', to: 'json' });
    expect(history.length).toBe(before);
  });

  it('writes mode=<id> only when the mode is not the tool first mode', () => {
    writeUrlState(mode('format', 'validate'), { format: 'yaml', text: 'a: 1' }, { firstModeId: 'convert' });
    expect(location.search).toBe('?mode=validate');
    writeUrlState(conv, { from: 'json', to: 'json' }, { firstModeId: 'convert' });
    expect(location.search).toBe('?from=json&to=json');
  });

  it('serialises arrays comma-separated and skips values longer than 200 characters', () => {
    const lookup = { id: 'lookup', urlFields: ['name', 'types'], defaults: { types: ['A', 'AAAA'] } };
    writeUrlState(lookup, { name: 'example.com', types: ['A', 'MX'] });
    expect(location.search).toBe('?name=example.com&types=A%2CMX');
    writeUrlState(lookup, { name: 'x'.repeat(201), types: ['A', 'AAAA'] });
    expect(location.search).toBe('');
    writeUrlState(lookup, { name: 'x'.repeat(200) });
    expect(location.search).toBe(`?name=${'x'.repeat(200)}`);
  });

  it('omits empty values', () => {
    const lookup = { id: 'lookup', urlFields: ['name', 'types'], defaults: { types: ['A', 'AAAA'] } };
    writeUrlState(lookup, { name: '', types: [] });
    expect(location.search).toBe('');
  });

  it('round-trips through readUrlState', () => {
    writeUrlState(generate, { kind: 'ulid', count: 5, name: 'not-a-url-field' });
    expect(readUrlState(generate, new URLSearchParams(location.search))).toEqual({ kind: 'ulid', count: '5' });
  });
});

describe('readUrlState', () => {
  it('returns only urlFields, as strings', () => {
    expect(readUrlState(conv, new URLSearchParams('from=yaml&evil=1'))).toEqual({ from: 'yaml' });
    expect(readUrlState(conv, new URLSearchParams('text=abc&mode=convert&indent=4'))).toEqual({ indent: '4' });
  });

  it('returns nothing for a secret mode or a mode without urlFields', () => {
    expect(readUrlState(jwtSign, new URLSearchParams('key=x&payload=y&alg=HS256'))).toEqual({});
    expect(readUrlState(mode('jwt', 'decode'), new URLSearchParams('token=abc'))).toEqual({});
  });

  it('every secret mode in the registry declares no urlFields (Review Focus 4)', () => {
    for (const { mode: m } of registry.apiModes()) if (m.secret) expect(m.urlFields ?? []).toEqual([]);
  });
});
