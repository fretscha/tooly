import type { DateFormat } from '@tooly/core';
import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Kept here rather than imported from core so the schema carries no runtime code of core. Keyed by core's DateFormat
// type, so the compiler flags a format missing here or unknown to core.
const FORMATS: Record<DateFormat, true> = {
  iso: true,
  'unix-s': true,
  'unix-ms': true,
  'unix-us': true,
  'unix-ns': true,
  rfc7231: true,
  objectid: true,
  excel: true,
};
const DATE_FORMATS = Object.keys(FORMATS) as DateFormat[];

export const convertModeSpec = defineModeSpec({
  id: 'convert',
  title: 'Convert',
  input: v.object({
    value: v.optional(v.pipe(v.string(), v.maxLength(64)), ''),
    from: v.optional(v.picklist(['auto', ...DATE_FORMATS]), 'auto'),
  }),
  output: v.object({
    detected: v.picklist([...DATE_FORMATS, 'now']),
    iso: v.string(),
    iso9075: v.string(),
    rfc7231: v.string(),
    unixSeconds: v.number(),
    unixMs: v.number(),
    objectId: v.string(),
    excel: v.nullable(v.number()),
  }),
  runsOn: 'browser',
  urlFields: ['value', 'from'],
  persistFields: ['from'],
  // An empty value means the current time, which no contract test can compare.
  example: { value: '2026-11-18T12:34:56.789Z', from: 'auto' },
});

export const dateTimeSpec = defineToolSpec({
  slug: 'date-time',
  name: 'Date and time converter',
  description:
    'Convert a date between ISO 8601, Unix timestamps, HTTP dates, MongoDB ObjectId timestamps and Excel serial dates.',
  category: 'time',
  keywords: ['date', 'time', 'timestamp', 'unix', 'epoch', 'iso 8601', 'rfc 7231', 'objectid', 'excel', 'utc'],
  aliases: [{ slug: 'date-converter', mode: 'convert' }],
  modes: [convertModeSpec],
});
