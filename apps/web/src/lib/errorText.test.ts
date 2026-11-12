import { describe, expect, it } from 'vitest';
import { errorText } from './errorText.ts';
import { formatSize } from './formatSize.ts';

describe('errorText', () => {
  it('localizes transport codes', () => {
    expect(errorText({ ok: false, code: 'timeout', message: 'x' }, 'de')).toBe(
      'Das hat zu lange gedauert und wurde abgebrochen. Versuchen Sie eine kleinere Eingabe.',
    );
    expect(errorText({ ok: false, code: 'rate-limited', message: 'x', retryAfter: 5 }, 'en')).toBe(
      'Too many requests. Try again in 5 seconds.',
    );
    expect(errorText({ ok: false, code: 'rate-limited', message: 'x' }, 'en')).toBe(
      'Too many requests. Try again shortly.',
    );
    expect(errorText({ ok: false, code: 'busy', message: 'server text' }, 'en')).not.toContain('server text');
  });

  it('shows the message of tool and validation errors', () => {
    expect(errorText({ ok: false, code: 'invalid-base64', message: 'Not valid Base64.' }, 'en')).toBe(
      'Not valid Base64.',
    );
    expect(errorText({ ok: false, code: 'invalid-input', message: 'expected string' }, 'en')).toBe(
      'Invalid value. expected string',
    );
  });
});

describe('formatSize', () => {
  it('formats bytes in binary units per locale', () => {
    expect(formatSize(512, 'en')).toBe('512 bytes');
    expect(formatSize(1_048_576, 'en')).toBe('1 MiB');
    expect(formatSize(1536, 'de')).toBe('1,5 KiB');
  });
});
