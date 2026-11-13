export const FORMATS = ['json', 'yaml', 'toml', 'xml'] as const;
export type Format = (typeof FORMATS)[number];

export function isFormat(value: unknown): value is Format {
  return value === 'json' || value === 'yaml' || value === 'toml' || value === 'xml';
}

export const FORMAT_OPTIONS = FORMATS.map((value) => ({ value, label: value.toUpperCase() }));

// CSV is an output only: it has no meaning as a source or in Validate.
export const OUTPUT_FORMATS = [...FORMATS, 'csv'] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export function isOutputFormat(value: unknown): value is OutputFormat {
  return value === 'csv' || isFormat(value);
}

export const OUTPUT_FORMAT_OPTIONS = OUTPUT_FORMATS.map((value) => ({ value, label: value.toUpperCase() }));

export interface ConvertFields {
  from: Format;
  to: OutputFormat;
  indent: number | undefined;
  escapeFormulas: boolean;
  text: string;
}
