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

  describe('words without a space or line break', () => {
    // The costliest shape found for runs of 50 (font lean, '/', width 20, runs separated by line breaks): about
    // 520 ms. An unbounded run of 500 took about 29 s, so this budget (more than ten times the measured time) only
    // fails if the bound stops working.
    const worst = `${'/'.repeat(50)}\n`.repeat(10).slice(0, 500);

    test('draws the costliest text of 50-character words', async () => {
      const started = performance.now();
      const art = await drawAscii({ text: worst, font: 'lean', width: 20 });
      expect(performance.now() - started).toBeLessThan(6_000);
      expect(art.split('\n').length).toBeGreaterThan(10);
    });

    test('counts a word from the last space or line break', async () => {
      const text = `${'W'.repeat(50)} ${'W'.repeat(50)}\n${'W'.repeat(50)}`;
      await expect(drawAscii({ text, font: 'standard', width: 80 })).resolves.toContain('\n');
    });

    test.each([
      ['alone', 'Zq'.repeat(25) + 'Z'],
      ['after other words', `ab cd\n${'Zq'.repeat(25)}Z`],
      ['before other words', `${'Zq'.repeat(25)}Z ab`],
    ])('refuses a word of 51 characters %s, without echoing it', async (_where, text) => {
      await expect(drawAscii({ text, font: 'standard', width: 80 })).rejects.toThrow(
        expect.objectContaining({
          code: 'word-too-long',
          field: 'text',
          message: expect.stringContaining('50') as string,
        }),
      );
      await expect(drawAscii({ text, font: 'standard', width: 80 })).rejects.toThrow(
        expect.objectContaining({ message: expect.not.stringMatching(/Zq|ab/) as string }),
      );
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
