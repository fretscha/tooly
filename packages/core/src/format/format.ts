import { ToolError } from '../errors.ts';
import { stringifyCsv } from './csv.ts';
import { assertWritable } from './estimate.ts';
import { readJson, parseJson, stringifyJson } from './json.ts';
import { MAX_ERRORS, inspectTree, type Diagnostic } from './limits.ts';
import { parseToml, readToml, stringifyToml } from './toml.ts';
import { formatXml, parseXml, readXml, stringifyXml } from './xml.ts';
import { parseYaml, readYaml, stringifyYaml } from './yaml.ts';

export type FormatId = 'json' | 'yaml' | 'toml' | 'xml';
export type OutputFormatId = FormatId | 'csv';

/**
 * Number handling per path:
 * - JSON → JSON: numbers stay as original text (lossless-json), so no digit can change.
 * - JSON → YAML: integers beyond 2^53 become bigint and stay exact; other numbers become doubles, so a
 *   decimal a double cannot hold rounds to the nearest double. An overflowing exponent (1e999) is rejected.
 * - YAML → JSON / YAML → YAML: big integers are bigint (exact); floats are doubles.
 * - TOML: integers beyond 2^53 are bigint (exact); floats are doubles; date-times become strings. TOML integers are
 *   64-bit signed: longer ones are refused on reading and writing. TOML to TOML keeps floats and integers apart
 *   (`1.0` stays `1.0`; `-0.0` becomes `0.0`). TOML output ignores `indent`, cuts date-times to millisecond precision (`.000` is added when there is no fraction), has no
 *   null, and needs an object at the root.
 * - CSV (output only): needs a non-empty list of objects; the header is the union of keys in first-seen order, nested
 *   values are written as JSON text, null and missing cells are empty, and `indent` is ignored. With `escapeFormulas`,
 *   text cells (and header names) that start with = + - @ tab or carriage return get a leading apostrophe.
 * - XML: text and attribute values stay strings, whatever they look like; attributes are `@_name` keys and mixed text
 *   `#text`; `indent` 0 minifies. See xml.ts for what is dropped and refused.
 * Mappings are Maps, so key order is the input's order on every path except TOML input, whose library builds plain
 * objects: integer-like keys such as "10" come first there.
 * Every path estimates the written size first: indentation can turn a small, deep input into gigabytes, and
 * building that text before refusing it is what exhausts memory.
 */
export function convertFormat(input: {
  from: FormatId;
  to: OutputFormatId;
  text: string;
  indent: number;
  escapeFormulas?: boolean;
}): string {
  const { from, to, text, indent } = input;
  if (from === 'json' && to === 'json') {
    const value = parseJson(text, 'lossless');
    assertWritable(value, 'json', indent);
    return stringifyJson(value, indent);
  }
  if (from === 'xml' && to === 'xml') {
    return formatXml(text, indent);
  }
  let value: unknown;
  if (from === 'json') {
    value = parseJson(text, 'native');
    try {
      inspectTree(value, true, Number.POSITIVE_INFINITY);
    } catch (cause) {
      if (cause instanceof ToolError) {
        throw cause;
      }
      throw new ToolError('unrepresentable-value', 'The JSON contains a number that is too large to convert.', {
        cause,
      });
    }
  } else if (from === 'toml') {
    value = parseToml(text, to === 'json', to === 'toml');
  } else if (from === 'xml') {
    value = parseXml(text);
  } else {
    value = parseYaml(text, to === 'json');
  }
  assertWritable(value, to, indent);
  switch (to) {
    case 'json':
      return stringifyJson(value, indent);
    case 'toml':
      // Read from TOML, every integer is a bigint (parseToml with TOML output), so the numbers left are floats.
      return stringifyToml(value, from === 'toml');
    case 'yaml':
      return stringifyYaml(value, indent);
    case 'xml':
      return stringifyXml(value, indent);
    case 'csv':
      return stringifyCsv(value, { escapeFormulas: input.escapeFormulas ?? false });
  }
}

export function validateFormat(format: FormatId, text: string): { valid: boolean; errors: Diagnostic[] } {
  let errors: Diagnostic[];
  if (format === 'json') {
    const result = readJson(text, 'lossless');
    errors = 'error' in result ? [result.error] : [];
  } else if (format === 'toml') {
    const result = readToml(text);
    errors = 'error' in result ? [result.error] : [];
  } else if (format === 'xml') {
    const result = readXml(text);
    errors = 'error' in result ? [result.error] : [];
  } else {
    errors = readYaml(text, false).errors;
  }
  return { valid: errors.length === 0, errors: errors.slice(0, MAX_ERRORS) };
}
