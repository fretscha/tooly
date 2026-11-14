import { isLosslessNumber } from 'lossless-json';
import { ToolError } from '../errors.ts';
import { readJson, stringifyJson } from '../format/json.ts';
import { MAX_WRITTEN_LENGTH } from '../format/limits.ts';

export interface JsonChange {
  path: string;
  kind: 'added' | 'removed' | 'changed';
  before?: string;
  after?: string;
}

export interface JsonDiffResult {
  equal: boolean;
  changes: JsonChange[];
  truncated: boolean;
}

/** More changes than a person reads; the rest is cut so the result stays small whatever the inputs. */
const MAX_CHANGES = 1000;
const MAX_VALUE_LENGTH = 200;

class Full extends Error {}

function read(text: string, field: 'before' | 'after'): unknown {
  const result = readJson(text, 'lossless');
  if ('error' in result) {
    throw new ToolError('invalid-json', `The ${field} text is not valid JSON: ${result.error.message}`, { field });
  }
  return result.value;
}

const NUMBER = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;

/** Numbers are compared as decimal text (digits and exponent), never through a double, so no digit is lost. */
function canonicalNumber(text: string): string {
  const match = NUMBER.exec(text);
  if (!match) {
    return text;
  }
  const [, sign = '', whole = '', fraction = '', exponent = '0'] = match;
  let digits = `${whole}${fraction}`.replace(/^0+/, '');
  if (digits === '') {
    return '0';
  }
  // A backwards scan, not /0+$/: that expression retries from every zero of an inner run, which is quadratic.
  let end = digits.length;
  while (digits.charCodeAt(end - 1) === 48) {
    end--;
  }
  const exp = BigInt(exponent) - BigInt(fraction.length) + BigInt(digits.length - end);
  digits = digits.slice(0, end);
  return `${sign}${digits}e${exp.toString()}`;
}

type Kind = 'null' | 'boolean' | 'string' | 'number' | 'array' | 'object';

function kindOf(value: unknown): Kind {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (value instanceof Map) return 'object';
  if (isLosslessNumber(value)) return 'number';
  return typeof value === 'boolean' ? 'boolean' : 'string';
}

function show(value: unknown): string {
  const text = stringifyJson(value, 0);
  if (text.length <= MAX_VALUE_LENGTH) {
    return text;
  }
  // Whole code points, so an emoji is never cut in half; the ellipsis shows that the value goes on.
  return `${Array.from(text.slice(0, MAX_VALUE_LENGTH * 2))
    .slice(0, MAX_VALUE_LENGTH - 1)
    .join('')}…`;
}

const escapeSegment = (segment: string): string => segment.replaceAll('~', '~0').replaceAll('/', '~1');

export function diffJson(input: { before: string; after: string }): JsonDiffResult {
  const before = read(input.before, 'before');
  const after = read(input.after, 'after');
  const changes: JsonChange[] = [];
  let truncated = false;
  // Every change repeats its full path, so a deep document with many changes can produce far more output than input.
  let written = 0;

  const push = (change: JsonChange): void => {
    written += change.path.length + (change.before?.length ?? 0) + (change.after?.length ?? 0);
    if (written > MAX_WRITTEN_LENGTH) {
      throw new ToolError('output-too-large', 'The list of changes is too large.');
    }
    if (changes.length >= MAX_CHANGES) {
      truncated = true;
      throw new Full();
    }
    changes.push(change);
  };

  const walk = (path: string, left: unknown, right: unknown): void => {
    const kind = kindOf(left);
    if (kind !== kindOf(right)) {
      push({ path, kind: 'changed', before: show(left), after: show(right) });
    } else if (kind === 'object') {
      const a = left as Map<string, unknown>;
      const b = right as Map<string, unknown>;
      // Default sort compares UTF-16 code units, the order the brief asks for.
      for (const key of [...new Set([...a.keys(), ...b.keys()])].sort()) {
        const at = `${path}/${escapeSegment(key)}`;
        if (!b.has(key)) push({ path: at, kind: 'removed', before: show(a.get(key)) });
        else if (!a.has(key)) push({ path: at, kind: 'added', after: show(b.get(key)) });
        else walk(at, a.get(key), b.get(key));
      }
    } else if (kind === 'array') {
      const a = left as unknown[];
      const b = right as unknown[];
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const at = `${path}/${String(i)}`;
        if (i >= b.length) push({ path: at, kind: 'removed', before: show(a[i]) });
        else if (i >= a.length) push({ path: at, kind: 'added', after: show(b[i]) });
        else walk(at, a[i], b[i]);
      }
    } else {
      const same =
        kind === 'number'
          ? canonicalNumber((left as { value: string }).value) === canonicalNumber((right as { value: string }).value)
          : left === right;
      if (!same) push({ path, kind: 'changed', before: show(left), after: show(right) });
    }
  };

  try {
    walk('', before, after);
  } catch (cause) {
    if (!(cause instanceof Full)) {
      throw cause;
    }
  }
  return { equal: changes.length === 0, changes, truncated };
}
