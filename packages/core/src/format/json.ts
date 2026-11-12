import { parse, parseNumberAndBigInt, stringify } from 'lossless-json';
import { ToolError } from '../errors.ts';
import { MAX_DEPTH, depthDiagnostic, diagnostic, lineAndColumn, toError, type Diagnostic } from './limits.ts';

/**
 * 'lossless' keeps every number as its original text (JSON → JSON never alters a value). 'native' returns
 * number/bigint so the YAML library can write them; non-integers then round to the nearest double.
 */
export type NumberMode = 'lossless' | 'native';

// lossless-json recurses per level, so a deep document would overflow the stack before we could report it.
function findDepthViolation(text: string): Diagnostic | undefined {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inString) {
      if (c === 92) {
        i++;
      } else if (c === 34) {
        inString = false;
      }
    } else if (c === 34) {
      inString = true;
    } else if (c === 91 || c === 123) {
      if (++depth > MAX_DEPTH) {
        const { line, column } = lineAndColumn(text, i);
        return depthDiagnostic(line, column);
      }
    } else if (c === 93 || c === 125) {
      depth--;
    }
  }
  return undefined;
}

function describeSyntaxError(text: string, error: SyntaxError): Diagnostic {
  const match = /^(.*?)\s+at position (\d+)$/s.exec(error.message);
  if (!match) {
    return diagnostic(error.message);
  }
  const { line, column } = lineAndColumn(text, Number(match[2]));
  return diagnostic(match[1] ?? error.message, line, column);
}

export function readJson(text: string, mode: NumberMode): { value: unknown } | { error: Diagnostic } {
  if (text.trim() === '') {
    return { error: diagnostic('The JSON input is empty') };
  }
  const tooDeep = findDepthViolation(text);
  if (tooDeep) {
    return { error: tooDeep };
  }
  try {
    // Duplicate keys throw by default and `__proto__` is stored as an own property, never as a prototype.
    return { value: parse(text, null, mode === 'native' ? parseNumberAndBigInt : undefined) };
  } catch (cause) {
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

export function stringifyJson(value: unknown, indent: number): string {
  const text = stringify(value, null, indent === 0 ? undefined : indent);
  if (text === undefined) {
    throw new ToolError('unrepresentable-value', 'The value cannot be written as JSON.');
  }
  return text;
}
