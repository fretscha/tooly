export const FORMATS = ['json', 'yaml'] as const;
export type Format = (typeof FORMATS)[number];

export function isFormat(value: unknown): value is Format {
  return value === 'json' || value === 'yaml';
}

export const FORMAT_OPTIONS = FORMATS.map((value) => ({ value, label: value.toUpperCase() }));

export interface ConvertFields {
  from: Format;
  to: Format;
  indent: number | undefined;
  text: string;
}
