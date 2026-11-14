import { isLosslessNumber, parse, parseNumberAndBigInt } from 'lossless-json';
import { ToolError } from '../errors.ts';
import { MAX_DEPTH, depthDiagnostic, diagnostic, lineAndColumn, toError, type Diagnostic } from './limits.ts';

/**
 * 'lossless' keeps every number as its original text (JSON → JSON never alters a value). 'native' returns
 * number/bigint so the YAML library can write them; non-integers then round to the nearest double.
 */
export type NumberMode = 'lossless' | 'native';

interface KeyToken {
  key: string;
  offset: number;
}

interface Scan {
  violation?: Diagnostic;
  /** Keys of every object in document (pre-)order, in source order. */
  objects: KeyToken[][];
}

class DuplicateKeyError extends Error {
  readonly detail: Diagnostic;

  constructor(detail: Diagnostic) {
    super(detail.message);
    this.detail = detail;
  }
}

/**
 * One pass over the raw text for two things lossless-json cannot give us. It recurses per level, so depth must
 * be checked before parsing. And it builds plain objects, which reorder integer-like keys ("10" before "b"),
 * so the source order of keys is recorded here. Only well-formed input reaches the key order; the scan itself
 * does not validate JSON, lossless-json does.
 */
function scan(text: string): Scan {
  const objects: KeyToken[][] = [];
  const stack: Array<KeyToken[] | null> = [];
  let expectKey = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 34) {
      const start = i;
      for (i++; i < text.length && text.charCodeAt(i) !== 34; i++) {
        if (text.charCodeAt(i) === 92) {
          i++;
        }
      }
      const top = stack[stack.length - 1];
      if (top && expectKey) {
        const raw = text.slice(start, i + 1);
        let key = raw;
        try {
          key = JSON.parse(raw) as string;
        } catch {
          // Malformed escape: lossless-json reports it; the placeholder is never used.
        }
        top.push({ key, offset: start });
        expectKey = false;
      }
    } else if (c === 91 || c === 123) {
      if (stack.length >= MAX_DEPTH) {
        const { line, column } = lineAndColumn(text, i);
        return { violation: depthDiagnostic(line, column), objects };
      }
      if (c === 123) {
        const keys: KeyToken[] = [];
        objects.push(keys);
        stack.push(keys);
        expectKey = true;
      } else {
        stack.push(null);
        expectKey = false;
      }
    } else if (c === 93 || c === 125) {
      stack.pop();
      expectKey = false;
    } else if (c === 44) {
      expectKey = stack[stack.length - 1] != null;
    }
  }
  return { objects };
}

/**
 * lossless-json quotes the duplicate key, the unexpected character, the escape or the number read so far; messages
 * must not echo input, so each known message start maps to a fixed text and anything else to a generic one.
 */
const JSON_MESSAGES: readonly (readonly [string, string])[] = [
  ['Duplicate key', 'Duplicate key'],
  ['Invalid number', 'Invalid number, expecting a digit'],
  ['Invalid character', 'Invalid character'],
  ['Invalid escape character', 'Invalid escape character'],
  ['Invalid unicode character', 'Invalid unicode escape'],
  ["Comma ',' expected after value", "Comma ',' expected after value"],
  ["Colon ':' expected after property name", "Colon ':' expected after property name"],
  ['JSON value expected', 'JSON value expected'],
  ['Array item expected', 'Array item expected'],
  ['Expected end of input', 'Expected end of input'],
  [`End of string '"' expected`, `End of string '"' expected`],
  ["Quoted object key or end of object '}' expected", "Quoted object key or end of object '}' expected"],
  ['Quoted object key expected', 'Quoted object key expected'],
  ["Array item or end of array ']' expected", "Array item or end of array ']' expected"],
  ["Object value expected after ':'", "Object value expected after ':'"],
];

function fixedMessage(message: string): string {
  const known = JSON_MESSAGES.find(([start]) => message.startsWith(start))?.[1] ?? 'Invalid JSON';
  // "but reached end of input" names no input, and says why the text ended too early.
  return message.includes('but reached end of input') ? `${known} but reached end of input` : known;
}

const POSITION_MARK = ' at position ';

function describeSyntaxError(text: string, error: SyntaxError): Diagnostic {
  // Not a regular expression: the library quotes the offending key in its message, and a pattern that skips
  // whitespace before the marker rescans a key made of spaces from every start (quadratic, minutes at the bound).
  const at = error.message.lastIndexOf(POSITION_MARK);
  const digits = at < 0 ? '' : error.message.slice(at + POSITION_MARK.length);
  if (!/^\d+$/.test(digits)) {
    return diagnostic(fixedMessage(error.message));
  }
  const { line, column } = lineAndColumn(text, Number(digits));
  return diagnostic(fixedMessage(error.message.slice(0, at)), line, column);
}

// "-0" is an integer to parseNumberAndBigInt, which would turn it into 0n and drop the sign.
function parseNativeNumber(value: string): number | bigint {
  const n = parseNumberAndBigInt(value);
  return n === 0n && value.startsWith('-') ? -0 : n;
}

/**
 * Rebuilds the parsed objects as Maps in source order. lossless-json lets `{"a":1,"a":1}` through (equal
 * values), so duplicates are rejected here as well.
 */
function toMaps(text: string, value: unknown, objects: KeyToken[][]): unknown {
  let next = 0;
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (node === null || typeof node !== 'object' || isLosslessNumber(node)) {
      return node;
    }
    // Objects are numbered in the order their '{' appears, which is the order this depth-first walk meets them.
    const tokens = objects[next++] ?? [];
    const record = node as Record<string, unknown>;
    const result = new Map<string, unknown>();
    for (const { key, offset } of tokens) {
      if (result.has(key)) {
        const { line, column } = lineAndColumn(text, offset);
        throw new DuplicateKeyError(diagnostic('Duplicate key', line, column));
      }
      result.set(key, walk(record[key]));
    }
    return result;
  };
  return walk(value);
}

export function readJson(text: string, mode: NumberMode): { value: unknown } | { error: Diagnostic } {
  if (text.trim() === '') {
    return { error: diagnostic('The JSON input is empty') };
  }
  const { violation, objects } = scan(text);
  if (violation) {
    return { error: violation };
  }
  try {
    // Duplicate keys with different values throw here; `__proto__` is stored as an own property.
    const parsed = parse(text, null, mode === 'native' ? parseNativeNumber : undefined);
    return { value: toMaps(text, parsed, objects) };
  } catch (cause) {
    if (cause instanceof DuplicateKeyError) {
      return { error: cause.detail };
    }
    if (cause instanceof SyntaxError) {
      return { error: describeSyntaxError(text, cause) };
    }
    throw cause;
  }
}

export function parseJson(text: string, mode: NumberMode): unknown {
  const result = readJson(text, mode);
  if ('error' in result) {
    throw toError('invalid-json', result.error);
  }
  return result.value;
}

function writeNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new ToolError('unrepresentable-value', 'NaN and infinite numbers cannot be written as JSON.');
  }
  return Object.is(value, -0) ? '-0' : String(value);
}

function write(value: unknown, indent: number, level: number): string {
  if (value === null) {
    return 'null';
  }
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'boolean':
      return String(value);
    case 'bigint':
      return value.toString();
    case 'number':
      return writeNumber(value);
    default:
  }
  if (isLosslessNumber(value)) {
    return value.value;
  }
  let entries: string[];
  let brackets: [string, string];
  if (value instanceof Map) {
    const colon = indent > 0 ? ': ' : ':';
    entries = [...value].map(([k, v]) => `${JSON.stringify(k)}${colon}${write(v, indent, level + 1)}`);
    brackets = ['{', '}'];
  } else if (Array.isArray(value)) {
    entries = value.map((v) => write(v, indent, level + 1));
    brackets = ['[', ']'];
  } else {
    throw new ToolError('unrepresentable-value', 'The value cannot be written as JSON.');
  }
  const [open, close] = brackets;
  if (entries.length === 0) {
    return `${open}${close}`;
  }
  if (indent === 0) {
    return `${open}${entries.join(',')}${close}`;
  }
  const inner = ' '.repeat(indent * (level + 1));
  return `${open}\n${inner}${entries.join(`,\n${inner}`)}\n${' '.repeat(indent * level)}${close}`;
}

/** Our own writer because lossless-json's stringify only knows plain objects, which cannot keep key order. */
export function stringifyJson(value: unknown, indent: number): string {
  try {
    return write(value, indent, 0);
  } catch (cause) {
    if (cause instanceof RangeError) {
      throw new ToolError('unrepresentable-value', 'The value is nested too deeply to be written as JSON.', { cause });
    }
    throw cause;
  }
}
