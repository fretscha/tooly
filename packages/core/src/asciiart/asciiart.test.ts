import { describe, expect, test } from 'vitest';
import { ASCII_FONTS, drawAscii } from './asciiart.ts';

const STANDARD_HI = ['  _   _ _ ', ' | | | (_)', ' | |_| | |', ' |  _  | |', ' |_| |_|_|', '          '].join('\n');

describe('drawAscii', () => {
  test('ascii art', async () => {
    expect(await drawAscii({ text: 'Hi', font: 'standard', width: 80 })).toBe(STANDARD_HI);
    for (const font of ASCII_FONTS) {
      const art = await drawAscii({ text: 'Ab 1', font, width: 200 });
      expect(art.split('\n').length).toBeGreaterThan(1);
      expect(art.trim().length).toBeGreaterThan(0);
    }
    const wrapped = await drawAscii({ text: 'several words that do not fit', font: 'standard', width: 40 });
    for (const line of wrapped.split('\n')) expect(line.length).toBeLessThanOrEqual(40);
    expect((await drawAscii({ text: 'a\nb', font: 'standard', width: 80 })).split('\n').length).toBeGreaterThan(8);
    expect(await drawAscii({ text: '', font: 'standard', width: 80 })).toBe('');
  });

  test.each(['Grüße', '日本', '👋', 'tab\there'])('%j has characters no font can draw', async (text) => {
    await expect(drawAscii({ text, font: 'standard', width: 80 })).rejects.toMatchObject({
      code: 'unsupported-characters',
      field: 'text',
    });
  });

  test('the error message contains neither the text nor the offending character', async () => {
    await expect(drawAscii({ text: 'Zq9é', font: 'standard', width: 80 })).rejects.toThrow(
      expect.objectContaining({
        code: 'unsupported-characters',
        message: expect.not.stringMatching(/Zq9|é/) as string,
      }),
    );
  });
});
