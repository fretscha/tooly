import type { EtaUnit } from '@tooly/core';
import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Keyed by core's EtaUnit, so the compiler flags a unit missing here or unknown to core.
const UNITS: Record<EtaUnit, true> = { seconds: true, minutes: true, hours: true, days: true };

export const calculateModeSpec = defineModeSpec({
  id: 'calculate',
  title: 'Calculate',
  input: v.object({
    total: v.pipe(v.number(), v.gtValue(0), v.maxValue(1e12)),
    amount: v.pipe(v.number(), v.gtValue(0), v.maxValue(1e12)),
    span: v.optional(v.pipe(v.number(), v.gtValue(0), v.maxValue(1e6)), 1),
    unit: v.optional(v.picklist(Object.keys(UNITS) as EtaUnit[]), 'minutes'),
    start: v.optional(v.pipe(v.string(), v.maxLength(64)), ''),
  }),
  output: v.object({
    durationMs: v.number(),
    duration: v.string(),
    end: v.string(),
  }),
  runsOn: 'browser',
  urlFields: ['total', 'amount', 'span', 'unit', 'start'],
  persistFields: ['unit'],
  // An empty start means now, which no contract test can compare, so the example names one.
  example: { total: 186, amount: 3, span: 5, unit: 'minutes', start: '2026-11-18T08:00:00Z' },
});

export const etaSpec = defineToolSpec({
  slug: 'eta',
  name: 'ETA calculator',
  description: 'Work out when a number of items is done, given how many are finished in a span of time.',
  category: 'time',
  keywords: ['eta', 'estimate', 'duration', 'remaining', 'progress', 'finish', 'rate', 'time left'],
  aliases: [{ slug: 'eta-calculator', mode: 'calculate' }],
  modes: [calculateModeSpec],
});
