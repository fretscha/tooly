import { ToolError } from '../errors.ts';
import { readJson, parseJson, stringifyJson } from './json.ts';
import { MAX_ERRORS, inspectTree, type Diagnostic } from './limits.ts';
import { parseYaml, readYaml, stringifyYaml } from './yaml.ts';

export type FormatId = 'json' | 'yaml';

/**
 * Number handling per path:
 * - JSON → JSON: numbers stay as original text (lossless-json), so no digit can change.
 * - JSON → YAML: integers beyond 2^53 become bigint and stay exact; other numbers become doubles, so a
 *   decimal a double cannot hold rounds to the nearest double. An overflowing exponent (1e999) is rejected.
 * - YAML → JSON / YAML → YAML: big integers are bigint (exact); floats are doubles.
 * Mappings are Maps throughout (plain objects would reorder integer-like keys such as "10"), so key order is the
 * input's order on every path.
 */
export function convertFormat(input: { from: FormatId; to: FormatId; text: string; indent: number }): string {
  const { from, to, text, indent } = input;
  if (from === 'json' && to === 'json') {
    return stringifyJson(parseJson(text, 'lossless'), indent);
  }
  if (from === 'json') {
    const value = parseJson(text, 'native');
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
    return stringifyYaml(value, indent);
  }
  const value = parseYaml(text, to === 'json');
  return to === 'json' ? stringifyJson(value, indent) : stringifyYaml(value, indent);
}

export function validateFormat(format: FormatId, text: string): { valid: boolean; errors: Diagnostic[] } {
  let errors: Diagnostic[];
  if (format === 'json') {
    const result = readJson(text, 'lossless');
    errors = 'error' in result ? [result.error] : [];
  } else {
    errors = readYaml(text, false).errors;
  }
  return { valid: errors.length === 0, errors: errors.slice(0, MAX_ERRORS) };
}
