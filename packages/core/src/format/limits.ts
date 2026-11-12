import { ToolError } from '../errors.ts';

export const MAX_DEPTH = 256;
// A 1 MB document with 100 aliases can still expand to billions of values on output, so the expanded size is capped.
export const MAX_EXPANDED_NODES = 2_000_000;
export const MAX_ERRORS = 20;
export const MAX_MESSAGE_LENGTH = 200;

export interface Diagnostic {
  message: string;
  line?: number;
  column?: number;
}

export function clip(message: string): string {
  return message.length <= MAX_MESSAGE_LENGTH ? message : `${message.slice(0, MAX_MESSAGE_LENGTH - 1)}…`;
}

/** Builds a diagnostic whose message carries the position, clipped as a whole. */
export function diagnostic(base: string, line?: number, column?: number): Diagnostic {
  const where = line === undefined || column === undefined ? '' : ` at line ${String(line)}, column ${String(column)}`;
  const room = MAX_MESSAGE_LENGTH - where.length;
  const head = base.length <= room ? base : `${base.slice(0, room - 1)}…`;
  const result: Diagnostic = { message: `${head}${where}` };
  if (line !== undefined && column !== undefined) {
    result.line = line;
    result.column = column;
  }
  return result;
}

export function depthDiagnostic(line?: number, column?: number): Diagnostic {
  return diagnostic(`Nesting depth exceeds the maximum of ${String(MAX_DEPTH)}`, line, column);
}

export function toError(code: 'invalid-json' | 'invalid-yaml', d: Diagnostic, cause?: unknown): ToolError {
  return new ToolError(code, d.message, cause === undefined ? {} : { cause });
}

export function lineAndColumn(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  const end = Math.min(offset, text.length);
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: offset - lineStart + 1 };
}

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

export class UnsupportedValueError extends Error {}
export class DepthError extends Error {}

/**
 * Walks a parsed YAML value once per distinct object. Memoising makes alias-heavy documents cheap to inspect
 * and lets the expanded size be computed without expanding. Throws DepthError, UnsupportedValueError (a type
 * JSON/plain YAML cannot hold, e.g. from a !!binary tag) or ToolError for oversize expansion.
 */
export function inspectTree(root: unknown, rejectNonFinite: boolean): void {
  const sizes = new Map<object, number>();
  const visit = (value: unknown, depth: number): number => {
    if (typeof value === 'number') {
      if (rejectNonFinite && !Number.isFinite(value)) {
        throw new ToolError('unrepresentable-value', 'NaN and infinite numbers cannot be written as JSON.');
      }
      return 1;
    }
    if (value === null || typeof value !== 'object') {
      return 1;
    }
    const known = sizes.get(value);
    if (known !== undefined) {
      return known;
    }
    if (depth >= MAX_DEPTH) {
      throw new DepthError();
    }
    const children = Array.isArray(value) ? value : isPlainObject(value) ? Object.values(value) : undefined;
    if (children === undefined) {
      throw new UnsupportedValueError();
    }
    // Registered before descending so a self-referencing alias hits the depth limit instead of looping forever.
    sizes.set(value, 1);
    let size = 1;
    for (const child of children) {
      size += visit(child, depth + 1);
      if (size > MAX_EXPANDED_NODES) {
        throw new ToolError('invalid-yaml', 'Aliases expand the document beyond the supported size.');
      }
    }
    sizes.set(value, size);
    return size;
  };
  visit(root, 0);
}
