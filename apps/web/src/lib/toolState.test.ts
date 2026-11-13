import { registry } from '@tooly/tools';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSettingsWriter, readToolSettings, resolveInitialState, toolSettingsKey } from './toolState.ts';

function tool(slug: string) {
  const found = registry.getTool(slug);
  if (!found) throw new Error(`registry has no tool ${slug}`);
  return found;
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('readToolSettings', () => {
  it('uses the tooly:tool:<slug> key', () => {
    expect(toolSettingsKey('file-base64')).toBe('tooly:tool:file-base64');
  });

  it('keeps only persistFields that pass the schema, per mode', () => {
    localStorage.setItem(
      'tooly:tool:format',
      JSON.stringify({
        mode: 'validate',
        fields: { convert: { indent: 4, text: 'leaked', from: 'yaml' }, validate: { text: 'x' }, nope: { a: 1 } },
      }),
    );
    expect(readToolSettings(tool('format'))).toEqual({ mode: 'validate', fields: { convert: { indent: 4 } } });
  });

  it('ignores values that fail the field schema and unknown modes', () => {
    localStorage.setItem(
      'tooly:tool:id',
      JSON.stringify({ mode: 'evil', fields: { generate: { kind: 'uuid-v9', count: 5 } } }),
    );
    expect(readToolSettings(tool('id'))).toEqual({ fields: { generate: { count: 5 } } });
  });

  it('ignores corrupted data', () => {
    localStorage.setItem('tooly:tool:codec', '{not json');
    expect(readToolSettings(tool('codec'))).toEqual({});
    localStorage.setItem('tooly:tool:codec', JSON.stringify(['array']));
    expect(readToolSettings(tool('codec'))).toEqual({});
  });

  it('never reads anything for a secret mode', () => {
    localStorage.setItem(
      'tooly:tool:jwt',
      JSON.stringify({ mode: 'sign', fields: { sign: { key: 'K', alg: 'HS256' } } }),
    );
    expect(readToolSettings(tool('jwt'))).toEqual({});
  });
});

describe('createSettingsWriter', () => {
  it('writes only persistFields, debounced by 300 ms', () => {
    vi.useFakeTimers();
    const write = createSettingsWriter(tool('format'));
    write('convert', { from: 'json', to: 'yaml', indent: 4, text: 'SECRET TEXT' });
    write('convert', { from: 'json', to: 'yaml', indent: 3, text: 'SECRET TEXT' });
    expect(localStorage.getItem('tooly:tool:format')).toBeNull();
    vi.advanceTimersByTime(300);
    expect(JSON.parse(localStorage.getItem('tooly:tool:format') ?? 'null')).toEqual({
      mode: 'convert',
      fields: { convert: { indent: 3 } },
    });
  });

  it('keeps the fields of other modes', () => {
    vi.useFakeTimers();
    const write = createSettingsWriter(tool('id'));
    write('generate', { kind: 'ulid', count: 7, name: 'n' });
    vi.advanceTimersByTime(300);
    write('inspect', { id: 'abc' });
    vi.advanceTimersByTime(300);
    expect(JSON.parse(localStorage.getItem('tooly:tool:id') ?? 'null')).toEqual({
      mode: 'inspect',
      fields: { generate: { kind: 'ulid', count: 7 } },
    });
  });

  it('persists nothing for a secret mode, not even the mode id', () => {
    vi.useFakeTimers();
    const write = createSettingsWriter(tool('jwt'));
    write('decode', { token: 'TOKEN' });
    vi.advanceTimersByTime(300);
    write('sign', { key: 'TOPSECRET', payload: { a: 1 }, alg: 'HS256' });
    vi.advanceTimersByTime(300);
    const stored = localStorage.getItem('tooly:tool:jwt') ?? '';
    expect(stored).not.toContain('TOPSECRET');
    expect(stored).not.toContain('TOKEN');
    expect(stored).not.toContain('sign');
  });
});

describe('resolveInitialState', () => {
  it('URL state wins over persisted state; failing URL values are ignored', () => {
    localStorage.setItem('tooly:tool:format', JSON.stringify({ mode: 'validate', fields: { convert: { indent: 4 } } }));
    const params = new URLSearchParams('mode=convert&from=yaml&to=nope&indent=8&text=x');
    expect(resolveInitialState(tool('format'), params)).toEqual({
      mode: 'convert',
      fields: { convert: { indent: 8, from: 'yaml' } },
    });
  });

  it('falls back to the persisted mode, then the first mode', () => {
    localStorage.setItem('tooly:tool:format', JSON.stringify({ mode: 'validate' }));
    expect(resolveInitialState(tool('format'), new URLSearchParams('')).mode).toBe('validate');
    expect(resolveInitialState(tool('format'), new URLSearchParams('mode=bogus')).mode).toBe('validate');
    localStorage.clear();
    expect(resolveInitialState(tool('format'), new URLSearchParams('')).mode).toBe('convert');
  });

  it('applies an alias URL (coerced strings, arrays)', () => {
    expect(resolveInitialState(tool('format'), new URLSearchParams('mode=convert&from=json&to=json&indent=0'))).toEqual(
      {
        mode: 'convert',
        fields: { convert: { from: 'json', to: 'json', indent: 0 } },
      },
    );
  });
});
