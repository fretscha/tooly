import cronstrue from 'cronstrue';
import { ToolError } from '../errors.ts';

const INVALID = 'The expression is not a valid cron expression.';

export interface CronInput {
  expression: string;
  verbose: boolean;
  use24h: boolean;
  daysStartAtZero: boolean;
}

export function explainCron({ expression, verbose, use24h, daysStartAtZero }: CronInput): string {
  try {
    // The library rejects a nickname such as @daily when whitespace surrounds it.
    return cronstrue.toString(expression.trim(), {
      verbose,
      use24HourTimeFormat: use24h,
      dayOfWeekStartIndexZero: daysStartAtZero,
      throwExceptionOnParseError: true,
      locale: 'en',
    });
  } catch (cause) {
    // The library's own messages quote the expression, so none of them is passed on; it stays as the cause, which no
    // surface sends.
    throw new ToolError('invalid-cron', INVALID, { field: 'expression', cause });
  }
}
