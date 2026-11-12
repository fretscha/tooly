import type { Locale } from './locale.ts';

const UNITS = ['KiB', 'MiB', 'GiB'] as const;

/** Human-readable byte count, e.g. "512 bytes", "1,5 KiB" (de). */
export function formatSize(bytes: number, locale: Locale): string {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  if (bytes < 1024) return `${number.format(bytes)} ${locale === 'de' ? 'Bytes' : 'bytes'}`;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${number.format(value)} ${UNITS[unit] ?? 'GiB'}`;
}
