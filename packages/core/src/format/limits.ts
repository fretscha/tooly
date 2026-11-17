import { ToolError } from '../errors.ts';

export const MAX_DEPTH = 256;
export const MAX_ERRORS = 20;
export const MAX_MESSAGE_LENGTH = 200;

/**
 * Largest converted text, in UTF-16 code units, that the writers may build. Indentation is written once per line,
 * so a deeply nested document of under 1 MB can expand to gigabytes at indent 8; the output size is therefore
 * estimated from the parsed tree and refused before any text exists (estimate.ts).
 *
 * WHY 16 Mi: the API refuses results above MAX_OUTPUT_BYTES (default 8 MiB = 8,388,608 bytes), and every code unit
 * is at least one UTF-8 byte, so any result the API would return has at most 8 Mi code units. The estimate is exact
 * for the JSON writer (bigints above 256 bits: at most 3 characters over each). For the YAML writer it over-counts
 * by at most 2 quote characters per string and 2 per mapping key the library writes unquoted, which for a flat
 * document of single-line scalars is never more than the real length (the smallest entry, `k: 1` plus newline, is
 * 5 characters; the estimate counts 9). Twice the cap therefore never refuses such a document the API would
 * return. Nested sequences, multi-line strings and anchors over-count more (see estimate.ts), as does an operator
 * who raises MAX_OUTPUT_BYTES above 8 MiB: this limit is fixed in core and also applies to the CLI and browser.
 */
export const MAX_WRITTEN_LENGTH = 16_777_216;

/**
 * Most values and separators (lexer tokens other than whitespace, line breaks, comments and document markers) a
 * YAML document may hold. WHY: the yaml library needs several hundred bytes per node, so the 1,000,000-character
 * input cap does not bound memory; the 256 MB worker heap does. Checked on the token stream, before anything is
 * composed. Measured as the smallest old-generation limit a worker with the registry and the zxcvbn dictionaries
 * loaded (about 45 to 55 MB of it) needs at this limit: the costliest shape found is a chain of empty mapping values
 * (`: : : : : : : :` on every line), invalid, about 216 MB, which leaves about 40 MB of headroom; then an unclosed
 * flow collection on every line (`[` and a line break, repeated), about 185 MB, refused for its depth; single `: `
 * lines, invalid, about 180 MB; and a nested block sequence (`- - - 1`), valid, about 164 MB. 30,000 `key: value`
 * lines (about 90,000 tokens) need about 100 MB, and 50,000 `key: 1` lines (150,000 tokens) about 107 MB: 83 MB in a
 * worker with the registry but without the zxcvbn dictionaries, which cost about 24 MB (the chain needs 192 MB the
 * same way). Finding duplicate keys costs one error object per key while composing, and a Set plus a map entry per
 * mapping of two or more keys, all kept until the composition ends (see DuplicateKeys in yaml.ts); the figures
 * include that, and the costliest key-driven shape, 75,000 `? :` lines, needs about 168 MB, below the shapes above.
 * Invalid input also costs one error object per bad token, or per bad escape in a double-quoted string (500,000 in one
 * 1 MB string): more than 256 MB before readYaml bounded that cost
 * (see composeYaml in yaml.ts). Raising this limit, or loading more into the worker, needs these measured again.
 */
export const MAX_YAML_TOKENS = 150_000;

/** Most values a YAML document may hold once aliases are expanded, and most the YAML writer may be handed. */
export const MAX_YAML_NODES = 200_000;

/** Longest TOML date text: `0000-01-01T00:00:00.000+00:00`. */
export const MAX_DATE_LENGTH = 29;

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

export function toError(
  code: 'invalid-json' | 'invalid-yaml' | 'invalid-toml' | 'invalid-xml',
  d: Diagnostic,
  cause?: unknown,
): ToolError {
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

export class UnsupportedValueError extends Error {}
export class DepthError extends Error {}

/** Mapping keys are always strings in the output; the yaml library turns a null key into "". */
export function keyString(key: unknown): string {
  if (key === null || key === undefined) {
    return '';
  }
  if (Object.is(key, -0)) {
    return '-0';
  }
  if (typeof key === 'string' || typeof key === 'number' || typeof key === 'boolean' || typeof key === 'bigint') {
    return String(key);
  }
  throw new ToolError('unrepresentable-value', 'Collections cannot be used as mapping keys.');
}

/** Written length of a bigint, estimated from its hex form: converting to decimal is quadratic for huge values. */
function bigintLength(value: bigint): number {
  const bits = value.toString(16).length * 4;
  return Math.ceil(bits * Math.LOG10E * Math.LN2) + 1;
}

/** Cheap written size of a key; never builds the decimal text of a huge bigint. */
function keySize(key: unknown): number {
  if (typeof key === 'string') {
    return key.length + 1;
  }
  if (typeof key === 'bigint') {
    return bigintLength(key) + 1;
  }
  return keyString(key).length + 1;
}

/**
 * Walks a parsed value once per distinct object. Memoising makes alias-heavy documents cheap to inspect and
 * lets the expanded size and height be measured without expanding. Mappings are Maps and sequences arrays;
 * anything else (a Buffer or Set from a tag, a Date) is unsupported. `budget` bounds the characters a fully
 * expanded copy would hold, so a small input cannot be amplified into a huge output by aliases. `maxNodes` bounds
 * the values of the expanded copy, each use of an alias counted again. Returns that count.
 */
export function inspectTree(
  root: unknown,
  rejectNonFinite: boolean,
  budget: number,
  maxNodes = Number.POSITIVE_INFINITY,
): { nodes: number } {
  interface Measure {
    size: number;
    /** Levels of nesting in the subtree, counting the node itself. */
    height: number;
    nodes: number;
  }
  const measured = new Map<object, Measure>();
  const active = new Set<object>();
  const leaf = (size: number): Measure => ({ size, height: 0, nodes: 1 });
  const visit = (value: unknown, depth: number): Measure => {
    if (typeof value === 'number') {
      if (rejectNonFinite && !Number.isFinite(value)) {
        throw new ToolError('unrepresentable-value', 'NaN and infinite numbers cannot be written as JSON.');
      }
      return leaf(1);
    }
    if (typeof value === 'string') {
      return leaf(value.length + 1);
    }
    if (typeof value === 'bigint') {
      return leaf(bigintLength(value));
    }
    if (value === null || typeof value !== 'object') {
      return leaf(1);
    }
    // TOML date values, kept only on the TOML-to-TOML path.
    if (value instanceof Date) {
      return leaf(MAX_DATE_LENGTH);
    }
    const known = measured.get(value);
    if (known !== undefined) {
      // An alias can place an already-measured subtree deeper than where it was first met.
      if (depth + known.height > MAX_DEPTH) {
        throw new DepthError();
      }
      return known;
    }
    // A node met again while still being walked is an alias pointing at its own ancestor.
    if (active.has(value)) {
      throw new ToolError('unrepresentable-value', 'Recursive aliases cannot be converted.');
    }
    if (depth >= MAX_DEPTH) {
      throw new DepthError();
    }
    if (!Array.isArray(value) && !(value instanceof Map)) {
      throw new UnsupportedValueError();
    }
    active.add(value);
    let size = 1;
    let height = 0;
    let nodes = 1;
    const tooLarge = (): ToolError =>
      new ToolError('invalid-yaml', 'Alias expansion makes the document too large to convert.');
    const add = (child: unknown): void => {
      const m = visit(child, depth + 1);
      size += m.size;
      nodes += m.nodes;
      height = Math.max(height, m.height);
      if (size > budget) {
        throw tooLarge();
      }
      if (nodes > maxNodes) {
        throw new ToolError('invalid-yaml', `The document has more than ${String(maxNodes)} values; split it`);
      }
    };
    if (Array.isArray(value)) {
      value.forEach(add);
    } else {
      for (const [key, child] of value) {
        size += keySize(key);
        if (size > budget) {
          throw tooLarge();
        }
        add(child);
      }
    }
    active.delete(value);
    const result = { size, height: height + 1, nodes };
    measured.set(value, result);
    return result;
  };
  return { nodes: visit(root, 0).nodes };
}

/**
 * Values in a tree of arrays, Maps and plain objects. Unlike inspectTree it accepts what the TOML and XML readers
 * build, and it does not memoise: the writers only see trees whose shared parts were bounded when they were read.
 */
export function countValues(root: unknown): number {
  let count = 0;
  const walk = (value: unknown): void => {
    count++;
    if (Array.isArray(value)) {
      value.forEach(walk);
    } else if (value instanceof Map) {
      (value as Map<unknown, unknown>).forEach(walk);
    } else if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      Object.values(value).forEach(walk);
    }
  };
  walk(root);
  return count;
}

/**
 * Refuses an output length above MAX_WRITTEN_LENGTH, in words that fit every tool: the length is an exact count, an
 * upper estimate or (for a writer that checks as it goes) what was counted so far.
 */
export function assertWithinLimit(length: number): void {
  if (length > MAX_WRITTEN_LENGTH) {
    throw new ToolError(
      'output-too-large',
      `The result would be longer than the limit of ${String(MAX_WRITTEN_LENGTH)} characters.`,
    );
  }
}

/** Format Studio's refusal: its estimate is an upper bound, and the indent and minified JSON are its own options. */
export function assertConversionWithinLimit(estimate: number): void {
  if (estimate > MAX_WRITTEN_LENGTH) {
    throw new ToolError(
      'output-too-large',
      `The converted text would be up to ${String(estimate)} characters long, more than the limit of ` +
        `${String(MAX_WRITTEN_LENGTH)}. Use a smaller indent or minified JSON, or split the document.`,
    );
  }
}
