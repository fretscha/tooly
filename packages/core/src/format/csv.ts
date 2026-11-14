import Papa from 'papaparse';
import { ToolError } from '../errors.ts';
import { stringifyJson } from './json.ts';
import { keyString } from './limits.ts';

export interface CsvOptions {
  escapeFormulas: boolean;
}

export interface Table {
  fields: string[];
  rows: Map<unknown, unknown>[];
}

const NOT_TABULAR = 'CSV needs a non-empty list of objects.';

/** Spreadsheets run a cell as a formula when it starts with one of these. */
const FORMULA_START = /^[=+\-@\t\r]/;

/** The tabular reading of a tree: a non-empty list of objects. The header is the union of keys, first seen first. */
export function toTable(root: unknown): Table {
  if (!Array.isArray(root) || root.length === 0) {
    throw new ToolError('not-tabular', NOT_TABULAR);
  }
  const fields = new Set<string>();
  const rows: Map<unknown, unknown>[] = [];
  for (const row of root as unknown[]) {
    if (!(row instanceof Map)) {
      throw new ToolError('not-tabular', NOT_TABULAR);
    }
    for (const key of row.keys()) {
      fields.add(keyString(key));
    }
    rows.push(row);
  }
  if (fields.size === 0) {
    throw new ToolError('not-tabular', 'CSV needs objects with at least one key.');
  }
  return { fields: [...fields], rows };
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  switch (typeof value) {
    case 'string':
      return value;
    case 'number':
      return Object.is(value, -0) ? '-0' : String(value);
    case 'bigint':
    case 'boolean':
      return String(value);
    default:
      // Lists and objects have no cell form; JSON text keeps them readable and lossless.
      return stringifyJson(value, 0);
  }
}

/**
 * Only text is touched: a number such as -5 is data, not a formula, and must stay as it is. The apostrophe is the
 * marker spreadsheets read as "this is text".
 */
function neutralise(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

const UNPARSE_CONFIG = { newline: '\r\n', skipEmptyLines: false } as const;

/** papaparse decides the quoting; an empty cell never needs any, and most cells of a sparse table are empty. */
function quoted(cell: string): string {
  return cell === '' ? '' : Papa.unparse([[cell]], UNPARSE_CONFIG);
}

/**
 * Written line by line, each line joined into one flat string. A sparse table (many rows, each with its own key) has
 * rows x fields cells, nearly all empty: 3,000 such rows are a 33 KB input but 9 million cells. Handing papaparse the
 * whole matrix built it cell by cell into a chain of millions of string pieces, which took the API worker past its
 * 256 MB heap; this way memory follows the output length.
 */
export function stringifyCsv(value: unknown, options: CsvOptions): string {
  const { fields, rows } = toTable(value);
  const text = (cell: string, isText: boolean): string => (options.escapeFormulas && isText ? neutralise(cell) : cell);
  const lines = [fields.map((field) => quoted(text(field, true))).join(',')];
  for (const row of rows) {
    const byKey = new Map<string, unknown>();
    for (const [key, cell] of row) {
      byKey.set(keyString(key), cell);
    }
    lines.push(
      fields
        .map((field) => {
          const cell = byKey.get(field);
          return quoted(text(cellText(cell), typeof cell === 'string'));
        })
        .join(','),
    );
  }
  return lines.join('\r\n');
}
