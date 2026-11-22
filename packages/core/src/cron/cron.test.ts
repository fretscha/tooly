import { describe, expect, test } from 'vitest';
import { explainCron } from './cron.ts';

const base = { verbose: false, use24h: true, daysStartAtZero: true };
const MESSAGE = 'The expression is not a valid cron expression.';

describe('explainCron', () => {
  test.each([
    ['*/5 * * * *', base, 'Every 5 minutes'],
    ['0 9 * * 1-5', base, 'At 09:00, Monday through Friday'],
    ['0 9 * * 1-5', { ...base, use24h: false }, 'At 09:00 AM, Monday through Friday'],
    ['30 4 1 * *', { ...base, verbose: true }, 'At 04:30, on day 1 of the month'],
    ['0 0 * * 1', base, 'At 00:00, only on Monday'],
    ['0 0 * * 1', { ...base, daysStartAtZero: false }, 'At 00:00, only on Sunday'],
    ['*/10 * * * * *', base, 'Every 10 seconds'],
    ['  @daily ', base, 'At 00:00'],
  ])('%j', (expression, options, description) => {
    expect(explainCron({ expression, ...options })).toBe(description);
  });

  test.each(['', 'not a cron', '* * * *', 'a b c d e', '99 * * * *', '* * * * * 2026 9', '<b>x</b> * * * *'])(
    '%j is invalid, and the message does not quote it',
    (expression) => {
      expect(() => explainCron({ expression, ...base })).toThrow(
        expect.objectContaining({
          code: 'invalid-cron',
          field: 'expression',
          message: MESSAGE,
        }),
      );
    },
  );

  // The cause stays on the error for the logs (a cronstrue bug would otherwise look like the user's fault); the message
  // is the fixed one, and the cause is what the server and the CLI never send on.
  test('keeps the library failure as the cause of the refusal', () => {
    let thrown: unknown;
    try {
      explainCron({ expression: 'not a cron', ...base });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code: 'invalid-cron', message: MESSAGE });
    expect((thrown as { cause?: unknown }).cause).toBeDefined();
  });
});
