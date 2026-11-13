import { describe, expect, it } from 'vitest';
import { errorText, fieldErrorText } from './errorText.ts';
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

describe('fieldErrorText', () => {
  const base = { ok: false, code: 'invalid-input', message: 'expected value <=8', field: 'n' } as const;

  it('words a validation failure from its rule in the active locale', () => {
    expect(fieldErrorText({ ...base, rule: 'value', expected: '<=8' }, 'n', 'de')).toBe('Erwarteter Wert: <=8');
    expect(fieldErrorText({ ...base, rule: 'value', expected: '<=8' }, 'n', 'en')).toBe('Expected value: <=8');
    expect(fieldErrorText({ ...base, rule: 'required' }, 'n', 'de')).toBe('Dieses Feld ist erforderlich.');
  });

  it('falls back to the message without a rule, and shows a custom message as is', () => {
    expect(fieldErrorText(base, 'n', 'de')).toBe('Ungültiger Wert. expected value <=8');
    expect(fieldErrorText({ ...base, rule: 'custom', message: 'Too big.' }, 'n', 'de')).toBe(
      'Ungültiger Wert. Too big.',
    );
  });
});
