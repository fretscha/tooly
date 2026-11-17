import { describe, expect, it } from 'vitest';
import { MAX_WRITTEN_LENGTH } from '../format/limits.ts';
import { convertLines, type LinesOptions } from './lines.ts';

// The shared wording of assertWithinLimit: no tool carries its own output-too-large text.
const SHARED_TOO_LARGE = `The result would be longer than the limit of ${String(MAX_WRITTEN_LENGTH)} characters.`;

const off: LinesOptions = {
  trim: false,
  removeEmpty: false,
  lowercase: false,
  dedupe: false,
  sort: 'none',
  reverse: false,
  itemPrefix: '',
  itemSuffix: '',
  separator: ', ',
  listPrefix: '',
  listSuffix: '',
};

describe('convertLines', () => {
  it('a pasted column becomes a quoted list', () => {
    expect(
      convertLines({
        ...off,
        text: 'b\n a \n\nb\nc',
        trim: true,
        removeEmpty: true,
        dedupe: true,
        sort: 'asc',
        itemPrefix: '"',
        itemSuffix: '"',
        listPrefix: '[',
        listSuffix: ']',
      }),
    ).toBe('["a", "b", "c"]');
  });

  it('line endings and the trailing newline', () => {
    expect(convertLines({ ...off, text: 'a\r\nb\rc\n' })).toBe('a, b, c');
    // One real empty line, kept when removeEmpty is off.
    expect(convertLines({ ...off, text: 'a\n\n' })).toBe('a, ');
    expect(convertLines({ ...off, text: '' })).toBe('');
  });

  it('order of the steps', () => {
    expect(convertLines({ ...off, text: 'B\nb\nA', lowercase: true, dedupe: true })).toBe('b, a');
    expect(convertLines({ ...off, text: 'item10\nitem2\nItem1', sort: 'asc' })).toBe('Item1, item2, item10');
    expect(convertLines({ ...off, text: 'a\nb\nc', sort: 'desc', reverse: true })).toBe('a, b, c');
    expect(convertLines({ ...off, text: 'a\nb', separator: '\n', itemPrefix: '- ' })).toBe('- a\n- b');
  });

  it('trims before it removes empty lines, and trimming alone keeps them', () => {
    expect(convertLines({ ...off, text: 'a\n  \nb', trim: true, removeEmpty: true })).toBe('a, b');
    expect(convertLines({ ...off, text: 'a\n  \nb', trim: true })).toBe('a, , b');
  });

  it('dedupe keeps the first occurrence and compares after trimming', () => {
    expect(convertLines({ ...off, text: 'b\na\nb\nc\na', dedupe: true })).toBe('b, a, c');
    expect(convertLines({ ...off, text: 'a\n a', dedupe: true })).toBe('a,  a');
    expect(convertLines({ ...off, text: 'a\n a', dedupe: true, trim: true })).toBe('a');
  });

  it('wraps an empty list in the list prefix and suffix', () => {
    expect(convertLines({ ...off, text: '', listPrefix: '[', listSuffix: ']' })).toBe('[]');
  });

  it('the output size is checked before anything is built', () => {
    const text = 'x\n'.repeat(500_000);
    expect(() => convertLines({ ...off, text, itemPrefix: 'p'.repeat(50) })).toThrow(
      expect.objectContaining({ code: 'output-too-large', message: SHARED_TOO_LARGE }),
    );
  });
});
