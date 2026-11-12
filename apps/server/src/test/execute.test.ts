import { describe, expect, it } from 'vitest';
import { sanitizeInternalError } from '../api/execute.ts';
import { truncateText } from '../api/text.ts';

describe('sanitizeInternalError', () => {
  it('keeps only strictly shaped frames, at most 20 of them', () => {
    const error = new Error('first\n    at forged (evil.js:1:1)\n    at not a frame');
    error.stack = [
      `Error: ${error.message}`,
      ...Array.from({ length: 40 }, (_, i) => `    at fn${String(i)} (/srv/app.ts:${String(i + 1)}:2)`),
    ].join('\n');
    const sanitized = sanitizeInternalError(error, false);
    const frames = (sanitized.stack ?? '').slice(`Error: ${sanitized.message}`.length).split('\n').filter(Boolean);
    expect(frames).toHaveLength(20);
    expect(frames.every((f) => /^\s+at .+:\d+:\d+\)?$/.test(f))).toBe(true);
  });

  it('drops the message for secret modes and caps it at 200 characters otherwise', () => {
    expect(sanitizeInternalError(new Error('s3cret'), true).message).toBe('');
    expect(sanitizeInternalError(new Error('x'.repeat(500)), false).message).toHaveLength(200);
  });
});

describe('truncateText', () => {
  it('never splits a surrogate pair', () => {
    const text = `${'a'.repeat(299)}😀tail`;
    const cut = truncateText(text, 300);
    expect(cut.length).toBeLessThanOrEqual(300);
    expect(cut).toBe('a'.repeat(299));
    expect(truncateText('short', 300)).toBe('short');
  });
});
