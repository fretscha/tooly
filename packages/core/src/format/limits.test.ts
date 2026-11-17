import { describe, expect, it } from 'vitest';
import { MAX_WRITTEN_LENGTH, assertConversionWithinLimit, assertWithinLimit } from './limits.ts';

const messageOf = (fn: () => void): string => {
  try {
    fn();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected a refusal');
};

describe('the shared output limit', () => {
  it('accepts a length at the limit and refuses one above it', () => {
    expect(() => {
      assertWithinLimit(MAX_WRITTEN_LENGTH);
    }).not.toThrow();
    expect(() => {
      assertWithinLimit(MAX_WRITTEN_LENGTH + 1);
    }).toThrow(expect.objectContaining({ code: 'output-too-large' }));
  });

  it('words the refusal for any tool, without advice that only fits Format Studio', () => {
    expect(
      messageOf(() => {
        assertWithinLimit(MAX_WRITTEN_LENGTH + 1);
      }),
    ).toBe(`The result would be longer than the limit of ${String(MAX_WRITTEN_LENGTH)} characters.`);
  });

  it('keeps the Format Studio wording, with its estimate and its advice', () => {
    expect(
      messageOf(() => {
        assertConversionWithinLimit(20_000_000);
      }),
    ).toBe(
      `The converted text would be up to 20000000 characters long, more than the limit of ${String(MAX_WRITTEN_LENGTH)}. ` +
        'Use a smaller indent or minified JSON, or split the document.',
    );
  });
});
