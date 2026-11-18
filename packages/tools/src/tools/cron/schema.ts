import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const explainModeSpec = defineModeSpec({
  id: 'explain',
  title: 'Explain',
  input: v.object({
    expression: v.pipe(v.string(), v.maxLength(200)),
    verbose: v.optional(v.boolean(), false),
    use24h: v.optional(v.boolean(), true),
    daysStartAtZero: v.optional(v.boolean(), true),
  }),
  output: v.object({ description: v.string() }),
  runsOn: 'browser',
  urlFields: ['expression', 'verbose', 'use24h', 'daysStartAtZero'],
  persistFields: ['verbose', 'use24h', 'daysStartAtZero'],
  example: { expression: '*/5 * * * *', verbose: false, use24h: true, daysStartAtZero: true },
});

export const cronSpec = defineToolSpec({
  slug: 'cron',
  name: 'Cron expression explainer',
  description: 'Explain a cron expression in plain English.',
  category: 'time',
  keywords: ['cron', 'crontab', 'schedule', 'expression', 'job'],
  aliases: [{ slug: 'crontab-generator', mode: 'explain' }],
  modes: [explainModeSpec],
});
