import { describe, expect, it } from 'vitest';
import { analysePassword } from './strength.ts';

describe('analysePassword', () => {
  it('weak, strong and empty passwords', async () => {
    const weak = await analysePassword({ password: 'password' });
    expect(weak.score).toBe(0);
    expect(weak.warning).not.toBe('');
    expect(weak.suggestions.length).toBeGreaterThan(0);
    const strong = await analysePassword({ password: 'vK9#mQ2$xL7!pR4@zT6^' });
    expect(strong.score).toBe(4);
    expect(strong.guessesLog10).toBeGreaterThan(weak.guessesLog10);
    expect(strong.crackTimeSeconds).toBeGreaterThan(weak.crackTimeSeconds);
    expect(strong).toMatchObject({ warning: '', length: 20 });
    expect(await analysePassword({ password: '' })).toMatchObject({ score: 0, length: 0 });
    expect((await analysePassword({ password: '👋👋' })).length).toBe(2);
  });

  it('nothing in the result repeats the password', async () => {
    const result = await analysePassword({ password: 'Tr0ub4dour&3-unique' });
    expect(JSON.stringify(result)).not.toContain('Tr0ub4dour');
  });

  it('returns finite numbers and string arrays only', async () => {
    const result = await analysePassword({ password: 'x'.repeat(256) });
    expect(Number.isFinite(result.crackTimeSeconds)).toBe(true);
    expect(Number.isFinite(result.guessesLog10)).toBe(true);
    expect(Array.isArray(result.suggestions)).toBe(true);
    expect(typeof result.warning).toBe('string');
  });

  // The repeated digits and the leet-speak word are the slowest shapes known (about 0.9 s each alone), which is why the
  // mode is heavy on the server; the bound catches a library change that makes them far slower.
  it.each([
    ['abcabcabc123'.repeat(21).slice(0, 256)],
    ['qwertyuiop'.repeat(26).slice(0, 256)],
    ['1'.repeat(256)],
    ['19'.repeat(128)],
    ['2020'.repeat(64)],
    ['p4$$w0rd'.repeat(32)],
  ])('the longest allowed password finishes in bounded time (%#)', { timeout: 10_000 }, async (password) => {
    const started = performance.now();
    await analysePassword({ password });
    expect(performance.now() - started).toBeLessThan(3_000);
  });
});
