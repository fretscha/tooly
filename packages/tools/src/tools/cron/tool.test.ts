import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { cronTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('cron manifest', () => {
  it('passes registry validation', () => {
    expect(() => createRegistry([tool])).not.toThrow();
  });

  it.each(cases)('%s example parses and runs', async (_id, mode) => {
    const parsed = v.parse(mode.input, mode.example);
    const result = await mode.run(parsed, createFixedDeps());
    expect(() => v.parse(mode.output, result)).not.toThrow();
  });

  it.each(cases)('%s rejects input that is not an object', (_id, mode) => {
    expect(v.safeParse(mode.input, 'not an object').success).toBe(false);
  });

  describe('the expression', () => {
    const explain = tool.modes[0];
    if (!explain) throw new Error('the cron tool has no mode');
    const describeExpression = async (expression: string): Promise<string> => {
      const parsed = v.parse(explain.input, { expression });
      return (v.parse(explain.output, await explain.run(parsed, createFixedDeps())) as { description: string })
        .description;
    };

    it('is accepted at 200 characters and refused at 201', () => {
      expect(v.safeParse(explain.input, { expression: '*'.repeat(200) }).success).toBe(true);
      expect(v.safeParse(explain.input, { expression: '*'.repeat(201) }).success).toBe(false);
    });

    it('is explained when 200 characters long, most of them padding', async () => {
      expect(await describeExpression(`*/5 * * * *${' '.repeat(189)}`)).toBe('Every 5 minutes');
    });

    it.each([
      ['\t*/5 * * * *\n', 'Every 5 minutes'],
      ['\n\n*/5 * * * *\t\t', 'Every 5 minutes'],
      ['\r\n@daily \t', 'At 00:00'],
    ])('is trimmed of tabs and newlines around it (%j)', async (expression, description) => {
      expect(await describeExpression(expression)).toBe(description);
    });
  });
});
