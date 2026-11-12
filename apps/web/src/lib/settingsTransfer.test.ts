import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_KEYS,
  exportSettings,
  importSettings,
  parseSettingsFile,
} from './settingsTransfer.ts';

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('exportSettings', () => {
  it('exports every tooly:* key as parsed JSON and nothing else', () => {
    localStorage.setItem('tooly:favorites', '["codec"]');
    localStorage.setItem('tooly:theme', '"dark"');
    localStorage.setItem('tooly:broken', '{not json');
    localStorage.setItem('elsewhere', '1');
    expect(exportSettings()).toEqual({ 'tooly:favorites': ['codec'], 'tooly:theme': 'dark' });
  });
});

describe('parseSettingsFile', () => {
  it('accepts an object of tooly:* keys', () => {
    expect(parseSettingsFile('{"tooly:theme":"dark","tooly:favorites":["jwt"]}')).toEqual({
      ok: true,
      settings: { 'tooly:theme': 'dark', 'tooly:favorites': ['jwt'] },
    });
  });

  it.each([
    ['not JSON', '{oops', 'invalid-json'],
    ['an array', '[1]', 'invalid-shape'],
    ['a foreign key', '{"tooly:theme":"dark","evil":1}', 'invalid-shape'],
    ['a prototype key', '{"__proto__":{"x":1}}', 'invalid-shape'],
    ['null', 'null', 'invalid-shape'],
  ])('rejects %s', (_label, text, reason) => {
    expect(parseSettingsFile(text)).toEqual({ ok: false, reason });
  });

  it('rejects files over the size limit', () => {
    const text = JSON.stringify({ 'tooly:x': 'a'.repeat(MAX_IMPORT_BYTES) });
    expect(parseSettingsFile(text)).toEqual({ ok: false, reason: 'too-large' });
  });

  it('rejects more keys than allowed', () => {
    const many = Object.fromEntries(Array.from({ length: MAX_IMPORT_KEYS + 1 }, (_, i) => [`tooly:k${String(i)}`, i]));
    expect(parseSettingsFile(JSON.stringify(many))).toEqual({ ok: false, reason: 'invalid-shape' });
  });
});

describe('importSettings', () => {
  it('replaces tooly:* keys and leaves other keys alone', () => {
    localStorage.setItem('tooly:old', '1');
    localStorage.setItem('tooly:theme', '"light"');
    localStorage.setItem('elsewhere', 'keep');
    expect(importSettings({ 'tooly:theme': 'dark', 'tooly:favorites': ['jwt'] })).toBe(true);
    expect(localStorage.getItem('tooly:old')).toBeNull();
    expect(localStorage.getItem('tooly:theme')).toBe('"dark"');
    expect(localStorage.getItem('tooly:favorites')).toBe('["jwt"]');
    expect(localStorage.getItem('elsewhere')).toBe('keep');
  });

  it('restores the previous settings when a write fails', () => {
    localStorage.setItem('tooly:theme', '"light"');
    const realSetItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === 'tooly:favorites') throw new DOMException('full', 'QuotaExceededError');
      realSetItem(key, value);
    });
    expect(importSettings({ 'tooly:theme': 'dark', 'tooly:favorites': ['jwt'] })).toBe(false);
    expect(localStorage.getItem('tooly:theme')).toBe('"light"');
    expect(localStorage.getItem('tooly:favorites')).toBeNull();
  });
});
