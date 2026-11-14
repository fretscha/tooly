import { TomlDate, TomlError, parse, stringify } from 'smol-toml';
import { ToolError } from '../errors.ts';
import { DepthError, MAX_DEPTH, depthDiagnostic, diagnostic, inspectTree, toError, type Diagnostic } from './limits.ts';

/** TOML integers are 64-bit signed; the library reads longer ones as bigint without complaint. */
const MIN_INTEGER = -(2n ** 63n);
const MAX_INTEGER = 2n ** 63n - 1n;

const OUT_OF_RANGE = 'Integer out of range: TOML integers are 64-bit signed';

class IntegerRangeError extends Error {}

/**
 * Parsed TOML as the other readers return it: tables are Maps, integers beyond 2^53 are bigint, and date-times are
 * strings (offset date-times in RFC 3339, local dates and times in their TOML form), since JSON and YAML have no
 * such type, unless `keepTypes` is set (TOML output), where changing a date into a string would change its type.
 * Integer-like keys ("10") come first in a table because the library builds plain objects.
 * Known library limit: smol-toml keeps date-times as a JS Date, so fractions are cut to milliseconds (not rounded:
 * `.9996` reads as `.999`) and a time or date-time without a fraction gains `.000`; a local date is unchanged.
 * Accepted, not a goal.
 */
function toTree(root: unknown, keepTypes: boolean): unknown {
  const walk = (value: unknown, depth: number): unknown => {
    if (value instanceof TomlDate) {
      return keepTypes ? value : value.toISOString();
    }
    if (typeof value === 'bigint' && (value < MIN_INTEGER || value > MAX_INTEGER)) {
      throw new IntegerRangeError();
    }
    if (value === null || typeof value !== 'object') {
      return value;
    }
    if (depth >= MAX_DEPTH) {
      throw new DepthError();
    }
    if (Array.isArray(value)) {
      return value.map((item) => walk(item, depth + 1));
    }
    return new Map(Object.entries(value).map(([key, item]) => [key, walk(item, depth + 1)]));
  };
  return walk(root, 0);
}

function fromTomlError(error: TomlError): Diagnostic {
  // The library puts a source excerpt in `codeblock`; the message itself is a short fixed phrase.
  return diagnostic(error.message.split('\n')[0] ?? 'Invalid TOML', error.line, error.column);
}

/**
 * Never throws for bad input. With `keepTypes` (TOML output) every integer is a bigint, so the numbers left are
 * exactly the floats: the writer can then keep `1.0` a float and `1` an integer.
 */
export function readToml(text: string, keepTypes = false): { value: unknown } | { error: Diagnostic } {
  try {
    const parsed: unknown = parse(text, {
      integersAsBigInt: keepTypes ? true : 'asNeeded',
      useLegacyDate: true,
      maxDepth: MAX_DEPTH,
    });
    return { value: toTree(parsed, keepTypes) };
  } catch (cause) {
    if (cause instanceof TomlError) {
      // The inline-depth limit is a depth problem, not a syntax one. Only the first line is the library's own text;
      // the rest is an excerpt of the source, which may contain the word itself.
      const summary = cause.message.split('\n', 1)[0] ?? '';
      return { error: /depth/i.test(summary) ? depthDiagnostic(cause.line, cause.column) : fromTomlError(cause) };
    }
    if (cause instanceof IntegerRangeError) {
      // The library keeps no position for values, so this error has no line or column.
      return { error: diagnostic(OUT_OF_RANGE) };
    }
    if (cause instanceof DepthError || cause instanceof RangeError) {
      return { error: depthDiagnostic() };
    }
    throw cause;
  }
}

export function parseToml(text: string, rejectNonFinite: boolean, keepTypes: boolean): unknown {
  const result = readToml(text, keepTypes);
  if ('error' in result) {
    throw toError('invalid-toml', result.error);
  }
  inspectTree(result.value, rejectNonFinite, Number.POSITIVE_INFINITY);
  return result.value;
}

const UNREPRESENTABLE = 'The value cannot be written as TOML.';

/**
 * TOML has no null and its root is a table. The library skips a null table entry silently, so every value is
 * checked here instead of trusting it to refuse.
 */
function toPlain(root: unknown): Record<string, unknown> {
  if (!(root instanceof Map)) {
    throw new ToolError('unrepresentable-value', 'TOML needs an object at the top level.');
  }
  const done = new Map<object, unknown>();
  const walk = (value: unknown, depth: number): unknown => {
    if (value === null || value === undefined) {
      throw new ToolError('unrepresentable-value', 'TOML has no null value.');
    }
    if (typeof value !== 'object') {
      if (typeof value === 'function' || typeof value === 'symbol') {
        throw new ToolError('unrepresentable-value', UNREPRESENTABLE);
      }
      if (typeof value === 'bigint' && (value < MIN_INTEGER || value > MAX_INTEGER)) {
        throw new ToolError('unrepresentable-value', 'TOML integers must fit in 64 bits (signed).');
      }
      return value;
    }
    if (value instanceof Date) {
      return value;
    }
    if (depth >= MAX_DEPTH) {
      throw new DepthError();
    }
    const known = done.get(value);
    if (known !== undefined) {
      return known;
    }
    if (Array.isArray(value)) {
      const copy: unknown[] = [];
      done.set(value, copy);
      for (const item of value) {
        copy.push(walk(item, depth + 1));
      }
      return copy;
    }
    if (value instanceof Map) {
      const copy: Record<string, unknown> = {};
      done.set(value, copy);
      for (const [key, item] of value as Map<unknown, unknown>) {
        // defineProperty keeps a `__proto__` key as data instead of changing the prototype.
        Object.defineProperty(copy, String(key), {
          value: walk(item, depth + 1),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return copy;
    }
    throw new ToolError('unrepresentable-value', UNREPRESENTABLE);
  };
  return walk(root, 0) as Record<string, unknown>;
}

/**
 * `numbersAsFloat` is for a tree read with `readToml(text, true)`, where every integer is a bigint: the library then
 * writes each remaining number as a float, `30.0` included. Other sources have no such split (JSON `1.0` is read as
 * the number 1), so their whole numbers stay integers.
 */
export function stringifyToml(value: unknown, numbersAsFloat = false): string {
  const plain = toPlain(value);
  try {
    return stringify(plain, { maxDepth: MAX_DEPTH + 1, numbersAsFloat });
  } catch (cause) {
    if (cause instanceof ToolError) {
      throw cause;
    }
    // e.g. a key with a lone surrogate. The library's text may quote the key, so it is not passed on.
    throw new ToolError('unrepresentable-value', UNREPRESENTABLE, { cause });
  }
}
