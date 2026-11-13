import { isLosslessNumber } from 'lossless-json';
import { ToolError } from '../errors.ts';
import { toTable } from './csv.ts';
import { MAX_DATE_LENGTH, MAX_DEPTH, MAX_WRITTEN_LENGTH } from './limits.ts';

export type Writer = 'json' | 'yaml' | 'toml' | 'csv';

/**
 * Cost of a subtree placed `d` levels deep: `fixed + step * d * lines`. Indentation is the only part that grows
 * with depth and it is linear in it, so one measurement per distinct object serves every place an alias puts it.
 */
interface Cost {
  fixed: number;
  lines: number;
}

// Anchor names are `a1`, `a2`, …: never more than 16 digits for any countable number of nodes.
const ANCHOR_TEXT = 2 + 16;
// The YAML document may carry a trailing newline we add and a marker the library adds for some root scalars.
const YAML_ROOT_SLACK = 8;
// Below this size a bigint's decimal text is cheap to build; above it the length is estimated from the hex form.
const EXACT_BIGINT_HEX_DIGITS = 64;

function bigintLength(value: bigint): number {
  const hex = value.toString(16);
  if (hex.length <= EXACT_BIGINT_HEX_DIGITS) {
    return value.toString().length;
  }
  // Converting a huge bigint to decimal is quadratic; its digit count follows from its bit count (+1 for rounding
  // and the sign, which the hex form already counts as one digit).
  return Math.ceil(hex.length * 4 * Math.LOG10E * Math.LN2) + 1;
}

function numberLength(value: number): number {
  // NaN and infinities are rejected by the JSON writer; YAML writes them as `.nan` or `-.inf`.
  if (!Number.isFinite(value)) {
    return 5;
  }
  return Object.is(value, -0) ? 2 : String(value).length;
}

interface StringMeasure {
  /** Length of the JSON.stringify form without quotes. */
  escaped: number;
  newlines: number;
  /** Spaces next to a newline: YAML escapes them in double quotes so folding cannot eat them. */
  spacesAtNewlines: number;
}

function measureString(value: string, yaml: boolean): StringMeasure {
  let escaped = 0;
  let newlines = 0;
  let spacesAtNewlines = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c === 0x22 || c === 0x5c) {
      escaped += 2;
    } else if (c < 0x20) {
      // \b \t \n \f \r have two-character escapes; every other control character becomes \u00XX.
      escaped += c === 8 || c === 9 || c === 10 || c === 12 || c === 13 ? 2 : 6;
      if (c === 10) {
        newlines++;
        if (value.charCodeAt(i - 1) === 0x20) spacesAtNewlines++;
        if (value.charCodeAt(i + 1) === 0x20) spacesAtNewlines++;
      }
    } else if (c >= 0xd800 && c <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        escaped += 2;
        i++;
      } else {
        escaped += 6;
      }
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      escaped += 6;
    } else if (yaml && c === 0x27) {
      // A single-quoted YAML string doubles its quotes.
      escaped += 2;
    } else {
      escaped += 1;
    }
  }
  return { escaped, newlines, spacesAtNewlines };
}

/**
 * A YAML string value, wherever the library puts it. Its quoted or plain forms never exceed the JSON escape
 * length plus two quotes. A newline is two characters there; written as a line break (double-quoted, plain or
 * literal block) it costs at most one extra break, the line's indentation and one escaped space on each side.
 * A block scalar adds its header (`|2+`), a line break and the indentation of its first line. The indentation of a
 * scalar `d` levels deep is at most `step * d`, and at least two spaces when it guards a document marker.
 */
function yamlString(value: string): Cost {
  const { escaped, newlines, spacesAtNewlines } = measureString(value, true);
  if (newlines === 0) {
    return { fixed: 2 + escaped + spacesAtNewlines, lines: 0 };
  }
  // Per newline: 1 extra break + 2 guard spaces of indentation + `step * d`; per block: header 3 + break 1 + 2.
  return { fixed: 2 + escaped + spacesAtNewlines + newlines * 3 + 6, lines: newlines + 1 };
}

/** A mapping key is always written as an implicit key: on one line, with any newline kept as `\n`. */
function yamlKey(key: string): number {
  const { escaped, spacesAtNewlines } = measureString(key, true);
  return 2 + escaped + spacesAtNewlines;
}

function jsonString(value: string): number {
  return 2 + measureString(value, false).escaped;
}

/**
 * Upper bound of the length, in UTF-16 code units, of what `stringifyJson` or `stringifyYaml` would return for
 * `value` at `indent`, computed without building any text. Exact for the JSON writer apart from bigints beyond
 * 256 bits. For YAML it assumes every string is quoted, every level indents by max(indent, 2), every collection
 * item starts its own line, and every revisited object costs its full expansion plus an anchor and an alias.
 */
export function estimateWrittenLength(value: unknown, writer: Writer, indent: number): number {
  if (writer === 'toml') {
    return estimateTomlLength(value);
  }
  if (writer === 'csv') {
    return estimateCsvLength(value);
  }
  const yaml = writer === 'yaml';
  // The yaml library refuses an indent below 2 (stringifyYaml raises it); sequences nest by 2, mappings by step.
  const step = yaml ? Math.max(indent, 2) : indent;
  const aliasSlack = 2 * ANCHOR_TEXT + 2 + step * (MAX_DEPTH + 1);
  const measured = new Map<object, Cost>();
  const active = new Set<object>();

  const leaf = (fixed: number): Cost => ({ fixed, lines: 0 });
  const shifted = (child: Cost): number => child.fixed + step * child.lines;

  const visit = (node: unknown): Cost => {
    if (node === null) return leaf(4);
    switch (typeof node) {
      case 'string':
        return yaml ? yamlString(node) : leaf(jsonString(node));
      case 'boolean':
        return leaf(node ? 4 : 5);
      case 'number':
        return leaf(numberLength(node));
      case 'bigint':
        return leaf(bigintLength(node));
      case 'object':
        break;
      default:
        throw new ToolError('unrepresentable-value', 'The value cannot be written as text.');
    }
    if (isLosslessNumber(node)) {
      return leaf(node.value.length + (yaml ? 2 : 0));
    }
    const known = measured.get(node);
    if (known) {
      // The YAML writer turns a repeated object into an alias and gives its first occurrence an anchor, possibly on
      // a line of its own; the expansion counted here already covers the subtree the alias replaces.
      return yaml ? { fixed: known.fixed + aliasSlack, lines: known.lines } : known;
    }
    if (active.has(node)) {
      throw new ToolError('unrepresentable-value', 'A value that contains itself cannot be written as text.');
    }
    active.add(node);
    let cost: Cost;
    if (node instanceof Map) {
      cost = yaml ? yamlMap(node as Map<unknown, unknown>) : jsonCollection([...node.entries()], true);
    } else if (Array.isArray(node)) {
      cost = yaml
        ? yamlSequence(node)
        : jsonCollection(
            node.map((item: unknown) => [undefined, item]),
            false,
          );
    } else {
      throw new ToolError('unrepresentable-value', 'The value cannot be written as text.');
    }
    active.delete(node);
    measured.set(node, cost);
    return cost;
  };

  // Each item: a line break, the collection's indentation (`step * d`, one line) and `- `.
  const yamlSequence = (items: unknown[]): Cost => {
    if (items.length === 0) return leaf(2);
    let fixed = 0;
    let lines = 0;
    for (const item of items) {
      const child = visit(item);
      fixed += 1 + 2 + shifted(child);
      lines += 1 + child.lines;
    }
    return { fixed, lines };
  };

  // Each entry: a line break, indentation, the key, `: `. A key over 1024 characters becomes explicit:
  // `? key`, a line break, indentation and `:` (one more line).
  const yamlMap = (entries: Map<unknown, unknown>): Cost => {
    if (entries.size === 0) return leaf(2);
    let fixed = 0;
    let lines = 0;
    for (const [key, item] of entries) {
      const child = visit(item);
      const keyLength = yamlKey(typeof key === 'string' ? key : String(key));
      fixed += 1 + keyLength + 2 + shifted(child);
      lines += 1 + child.lines;
      if (keyLength > 1024) {
        fixed += 4;
        lines += 1;
      }
    }
    return { fixed, lines };
  };

  // Mirrors stringifyJson: `{`, then per entry a line break and indentation, `"key": `, the value and `,`, then a
  // line break, the closing indentation and `}`. Minified output has no breaks, no indentation and `:` alone.
  const jsonCollection = (entries: Array<[unknown, unknown]>, keyed: boolean): Cost => {
    const count = entries.length;
    if (count === 0) return leaf(2);
    let fixed = 2 + (count - 1);
    let lines = 0;
    for (const [key, item] of entries) {
      const child = visit(item);
      if (keyed) {
        fixed += jsonString(typeof key === 'string' ? key : String(key)) + (indent > 0 ? 2 : 1);
      }
      fixed += shifted(child);
      lines += child.lines;
    }
    if (indent > 0) {
      fixed += count * (1 + step) + 1;
      lines += count + 1;
    }
    return { fixed, lines };
  };

  const root = visit(value);
  return root.fixed + (yaml ? YAML_ROOT_SLACK : 0);
}

/** A TOML key or string: always counted in its quoted form, and the library also writes DEL as `\u007f`. */
function tomlString(value: string): number {
  let dels = 0;
  for (let at = value.indexOf('\x7f'); at !== -1; at = value.indexOf('\x7f', at + 1)) {
    dels++;
  }
  return 2 + measureString(value, false).escaped + dels * 5;
}

/**
 * Cost of a TOML subtree whose table path is `p` characters long: `fixed + headers * p`. Every `[path]` and
 * `[[path]]` header repeats the full dotted path, so a deep tree with many tables grows with depth times count;
 * like indentation in YAML, that is linear in the path length, so one measurement serves every place a shared
 * object is used.
 */
interface TomlCost {
  fixed: number;
  headers: number;
}

/**
 * Upper bound of what `stringifyToml` returns. The writer puts a table under a `[path]` header (an array of
 * tables under `[[path]]`, once per element) unless it sits inside an array that is not purely tables, where
 * everything is written inline. Each header is counted with a blank line and the longest key form.
 */
function estimateTomlLength(value: unknown): number {
  const tableMemo = new Map<object, TomlCost>();
  const inlineMemo = new Map<object, number>();
  const active = new Set<object>();

  const enter = (node: object): void => {
    if (active.has(node)) {
      throw new ToolError('unrepresentable-value', 'A value that contains itself cannot be written as text.');
    }
    active.add(node);
  };

  const scalar = (node: unknown): number => {
    switch (typeof node) {
      case 'string':
        return tomlString(node);
      case 'boolean':
        return node ? 4 : 5;
      case 'number':
        // Integers above 2^53 are written with `.0`; `inf`, `-inf` and `nan` are shorter than this.
        return Number.isFinite(node) ? String(node).length + 2 : 5;
      case 'bigint':
        return bigintLength(node);
      default:
        throw new ToolError('unrepresentable-value', 'The value cannot be written as text.');
    }
  };

  const inline = (node: unknown): number => {
    if (node === null || typeof node !== 'object') {
      return scalar(node);
    }
    if (node instanceof Date) {
      return MAX_DATE_LENGTH;
    }
    const known = inlineMemo.get(node);
    if (known !== undefined) {
      return known;
    }
    enter(node);
    let size = 6;
    if (node instanceof Map) {
      for (const [key, item] of node as Map<unknown, unknown>) {
        size += tomlString(String(key)) + 3 + 2 + inline(item);
      }
    } else if (Array.isArray(node)) {
      for (const item of node) {
        size += 2 + inline(item);
      }
    } else {
      throw new ToolError('unrepresentable-value', 'The value cannot be written as text.');
    }
    active.delete(node);
    inlineMemo.set(node, size);
    return size;
  };

  const isTable = (node: unknown): node is Map<unknown, unknown> => node instanceof Map;

  // `table` is the body of a table (or of one array-of-tables element); its own header is added by the caller.
  const table = (node: Map<unknown, unknown>): TomlCost => {
    const known = tableMemo.get(node);
    if (known) {
      return known;
    }
    enter(node);
    let fixed = 0;
    let headers = 0;
    for (const [rawKey, item] of node) {
      const key = tomlString(String(rawKey));
      if (isTable(item)) {
        const child = table(item);
        // `[path]`, its line break and the blank line before the next table: 4 characters around the path.
        fixed += 4 + child.fixed + child.headers * (key + 1) + key + 1;
        headers += child.headers + 1;
      } else if (Array.isArray(item) && item.length > 0 && item.every(isTable)) {
        for (const element of item) {
          const child = table(element);
          // `[[path]]`, its line break and the blank line: 6 characters around the path.
          fixed += 6 + child.fixed + child.headers * (key + 1) + key + 1;
          headers += child.headers + 1;
        }
      } else {
        fixed += key + 3 + inline(item) + 1;
      }
    }
    active.delete(node);
    const cost = { fixed, headers };
    tableMemo.set(node, cost);
    return cost;
  };

  if (!isTable(value)) {
    throw new ToolError('unrepresentable-value', 'TOML needs an object at the top level.');
  }
  return table(value).fixed + 1;
}

/**
 * Upper bound of what `stringifyCsv` returns: every cell is counted as quoted with each character doubled and an
 * apostrophe in front, nested values at twice their minified JSON length, plus a separator for every cell the table
 * has (missing ones too: a few wide rows against many narrow ones multiply into the output).
 */
function estimateCsvLength(value: unknown): number {
  const { fields, rows } = toTable(value);
  const nested = new Map<object, number>();
  const cell = (item: unknown): number => {
    if (item === undefined) return 0;
    if (typeof item === 'string') return 2 * item.length + 3;
    if (typeof item === 'object' && item !== null) {
      const known = nested.get(item);
      if (known !== undefined) return known;
      const size = 2 * estimateWrittenLength(item, 'json', 0) + 2;
      nested.set(item, size);
      return size;
    }
    return 2 * estimateWrittenLength(item, 'json', 0) + 2;
  };
  let total = 0;
  for (const field of fields) {
    total += cell(field);
  }
  for (const row of rows) {
    for (const item of row.values()) {
      total += cell(item);
    }
  }
  // Per line: one separator per cell and a line break (the last line has none; counting it keeps the bound simple).
  return total + (rows.length + 1) * (fields.length + 2);
}

/** Refuses a conversion whose output could exceed MAX_WRITTEN_LENGTH, before the writer builds any of it. */
export function assertWritable(value: unknown, writer: Writer, indent: number): void {
  const estimate = estimateWrittenLength(value, writer, indent);
  if (estimate > MAX_WRITTEN_LENGTH) {
    throw new ToolError(
      'output-too-large',
      `The converted text would be up to ${String(estimate)} characters long, more than the limit of ` +
        `${String(MAX_WRITTEN_LENGTH)}. Use a smaller indent or minified JSON, or split the document.`,
    );
  }
}
