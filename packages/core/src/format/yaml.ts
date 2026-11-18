import {
  Composer,
  CST,
  isAlias,
  isCollection,
  isMap,
  isNode,
  isScalar,
  Lexer,
  LineCounter,
  Parser,
  stringify,
  visit,
  type Document,
  type ErrorCode,
  type ParsedNode,
  type Scalar,
  type YAMLError,
} from 'yaml';
import { ToolError } from '../errors.ts';
import {
  DepthError,
  MAX_ERRORS,
  MAX_YAML_NODES,
  MAX_YAML_TOKENS,
  UnsupportedValueError,
  countValues,
  depthDiagnostic,
  diagnostic,
  inspectTree,
  keyString,
  lineAndColumn,
  toError,
  type Diagnostic,
} from './limits.ts';

const CORE_TAGS = new Set(['str', 'int', 'float', 'null', 'bool', 'map', 'seq'].map((t) => `tag:yaml.org,2002:${t}`));

// Small documents may legitimately use aliases; below this size the 4x rule would be needlessly strict.
const MIN_EXPANDED_BUDGET = 65_536;

const PARSE_OPTIONS = {
  version: '1.2',
  schema: 'core',
  // Integers beyond 2^53 stay exact; the JSON writer prints bigint digits verbatim.
  intAsBigInt: true,
  maxAliasCount: 100,
} as const;

/**
 * The library's own messages quote anchors, tags, directives, escapes and characters from the input, so only its
 * error code is used: each code has a fixed text, and a code added by a later version gets the generic one.
 */
const YAML_MESSAGES: Record<ErrorCode, string> = {
  ALIAS_PROPS: 'An alias cannot have an anchor or a tag',
  BAD_ALIAS: 'Invalid anchor or alias',
  BAD_COLLECTION_TYPE: 'The tag does not fit this kind of collection',
  BAD_DIRECTIVE: 'Unknown or invalid directive',
  BAD_DQ_ESCAPE: 'Invalid escape sequence in a double-quoted string',
  BAD_INDENT: 'Bad indentation',
  BAD_PROP_ORDER: 'Anchors and tags must come after the indicator',
  BAD_SCALAR_START: 'A plain value cannot start with this character',
  BLOCK_AS_IMPLICIT_KEY: 'A block collection cannot be an implicit mapping key',
  BLOCK_IN_FLOW: 'Block collections are not allowed inside flow collections',
  DUPLICATE_KEY: 'Duplicate key: mapping keys must be unique',
  IMPOSSIBLE: 'Invalid YAML structure',
  KEY_OVER_1024_CHARS: 'An implicit key must end within 1024 characters',
  MISSING_CHAR: 'A character is missing, such as a closing quote, bracket or separator',
  MULTILINE_IMPLICIT_KEY: 'Implicit keys must be on a single line',
  MULTIPLE_ANCHORS: 'A node can have at most one anchor',
  MULTIPLE_DOCS: 'The input contains multiple documents; only one is supported',
  MULTIPLE_TAGS: 'A node can have at most one tag',
  NON_STRING_KEY: 'Mapping keys must be strings',
  RESOURCE_EXHAUSTION: 'The document is too complex to read',
  TAB_AS_INDENT: 'Tabs are not allowed as indentation',
  TAG_RESOLVE_FAILED: 'Unknown tag, or a value that does not fit its tag',
  UNEXPECTED_TOKEN: 'Unexpected token',
};

const INVALID_YAML = 'Invalid YAML';

/** Exported so the equivalence test can map the library's own errors the same way. */
export function yamlErrorDiagnostic(error: YAMLError, lines: LineCounter): Diagnostic {
  // The composer recurses per nesting level and reports a stack overflow under this code; that is a depth problem.
  if (error.code === 'RESOURCE_EXHAUSTION' && /call stack/i.test(error.message)) {
    return depthDiagnostic();
  }
  // An offset of -1 means the library knows no position.
  const first = error.pos[0] === -1 ? undefined : lines.linePos(error.pos[0]);
  return diagnostic(
    Object.hasOwn(YAML_MESSAGES, error.code) ? YAML_MESSAGES[error.code] : INVALID_YAML,
    first?.line,
    first?.col,
  );
}

/** Errors thrown while resolving aliases carry no code; their messages quote the alias, so only known ones map. */
function fromThrown(cause: unknown): Diagnostic {
  const message = cause instanceof Error ? cause.message : '';
  if (message.startsWith('Unresolved alias')) {
    return diagnostic('Unresolved alias: the anchor must be set before the alias');
  }
  if (message.startsWith('Excessive alias count')) {
    return diagnostic('Excessive alias count indicates a resource exhaustion attack');
  }
  return diagnostic(INVALID_YAML);
}

interface KeyInfo {
  identity: string;
  name: string;
  negativeZero: boolean;
}

// Turning a huge bigint into decimal text is slow, and an alias key reaches the same scalar node many times,
// so identity and name are computed once per node.
const keyInfoCache = new WeakMap<object, KeyInfo>();

function describeKey(key: Scalar | undefined): KeyInfo {
  const cached = key ? keyInfoCache.get(key) : undefined;
  if (cached) {
    return cached;
  }
  const value = key ? key.value : null;
  const negativeZero = Object.is(value, -0) || (value === 0n && !!key?.source?.startsWith('-'));
  const info: KeyInfo = {
    // Type-tagged so `1`, `1.0` and `"1"` stay distinct, as they are in YAML.
    identity: `${typeof value}:${String(value)}`,
    name: negativeZero ? '-0' : keyString(value),
    negativeZero,
  };
  if (key) {
    keyInfoCache.set(key, info);
  }
  return info;
}

/**
 * Checks that need the AST because toJS has already lost the information:
 * - tags beyond the YAML 1.2 core schema (binary, set, custom) have no plain-data meaning;
 * - the library's uniqueKeys compares scalars only, so `&k a: 1` followed by `*k : 2` slips through; an alias
 *   key that resolves to an existing key is a real YAML duplicate;
 * - keys that YAML keeps apart but that print the same (`1` and `"1"`) are valid YAML yet collide once keys
 *   become strings, so they are reported as unrepresentable (after the scan, so a real duplicate wins);
 * - an integer written `-0` is read as the bigint 0n, so the sign is restored on the node.
 *
 * An unrepresentable key is returned, not thrown: the caller still builds the value first, so an unresolved
 * alias elsewhere in the document is reported as the syntax error it is.
 */
function inspectDocument(doc: Document, text: string): Diagnostic | ToolError | undefined {
  let found: Diagnostic | undefined;
  let collision: ToolError | undefined;
  visit(doc, (_key, node) => {
    if (isScalar(node)) {
      if (typeof node.value === 'bigint' && node.value === 0n && node.source?.startsWith('-')) {
        node.value = -0;
      }
    }
    if (isScalar(node) || isCollection(node)) {
      const tag = node.tag;
      if (tag !== undefined && !CORE_TAGS.has(tag)) {
        found = diagnostic('Unsupported tag: only the YAML core schema tags are supported');
        return visit.BREAK;
      }
    }
    if (isMap(node)) {
      const identities = new Map<string, boolean>();
      const names = new Map<string, string>();
      for (const pair of node.items) {
        const viaAlias = isAlias(pair.key);
        const key = isAlias(pair.key) ? pair.key.resolve(doc) : pair.key;
        // An alias to a missing anchor resolves to nothing; building the value reports it as unresolved, so it must
        // not be taken for a null key here.
        if (viaAlias && key === undefined) {
          continue;
        }
        if (isCollection(key)) {
          // Not a syntax problem: the document is valid YAML that string-keyed JSON cannot express.
          collision = new ToolError('unrepresentable-value', 'Collections cannot be used as mapping keys.');
          return visit.BREAK;
        }
        if (isNode(key) && !isScalar(key)) {
          continue;
        }
        const { identity, name, negativeZero } = describeKey(isScalar(key) ? key : undefined);
        // A Map key of -0 is stored as 0, so the sign survives only as text. An anchored key may also be used
        // as a value through an alias, where text would be wrong, so that rare case keeps "0".
        if (negativeZero && isScalar(pair.key) && !pair.key.anchor) {
          pair.key.value = '-0';
        }
        const earlierViaAlias = identities.get(identity);
        // Two plain scalars with equal values were already rejected by the library's own uniqueKeys.
        if (earlierViaAlias !== undefined && (viaAlias || earlierViaAlias)) {
          const { line, column } = lineAndColumn(text, isNode(pair.key) ? (pair.key.range?.[0] ?? 0) : 0);
          found = diagnostic('Duplicate key: mapping keys must be unique', line, column);
          return visit.BREAK;
        }
        const clash = names.get(name);
        if (clash !== undefined && clash !== identity && !collision) {
          collision = new ToolError(
            'unrepresentable-value',
            'Distinct YAML keys (such as 1 and "1") both become the same key in the output.',
          );
        }
        identities.set(identity, viaAlias);
        names.set(name, identity);
      }
    }
    return undefined;
  });
  if (found) {
    return found;
  }
  return collision;
}

/** mapAsMap keeps source order; keys are then reduced to the strings JSON needs (null becomes ""). */
function withStringKeys(root: unknown): unknown {
  const done = new Map<object, unknown>();
  const walk = (value: unknown): unknown => {
    if (value === null || typeof value !== 'object') {
      return value;
    }
    const known = done.get(value);
    if (known !== undefined) {
      return known;
    }
    if (Array.isArray(value)) {
      const copy: unknown[] = [];
      done.set(value, copy);
      for (const item of value) {
        copy.push(walk(item));
      }
      return copy;
    }
    if (value instanceof Map) {
      const copy = new Map<string, unknown>();
      done.set(value, copy);
      for (const [key, item] of value as Map<unknown, unknown>) {
        copy.set(keyString(key), walk(item));
      }
      return copy;
    }
    return value;
  };
  return walk(root);
}

// Whitespace, line breaks, comments and the lexer's per-scalar marker carry no value of their own (the marker comes
// before each scalar's text, so only the text is counted).
const UNCOUNTED_TOKENS = new Set(['byte-order-mark', 'doc-mode', 'newline', 'space', 'comment', 'scalar']);

const MULTIPLE_DOCUMENTS = 'The input contains multiple documents; only one is supported';

/**
 * Runs on the lexer's token stream, a generator, so nothing is stored, and before anything is composed: the
 * composer needs several hundred bytes per node, and a Document with its schema about 1 KB per marker, which the
 * character limit alone does not bound. Refuses a second document as soon as it starts (only one is supported, and
 * `---\n` repeated is a quarter of a million of them), and a document with too many values and separators.
 */
function precheck(text: string): Diagnostic | undefined {
  let count = 0;
  let started = false;
  let hasContent = false;
  let ended = false;
  for (const token of new Lexer().lex(text)) {
    const type = CST.tokenType(token);
    if (type === 'doc-start') {
      if (started || hasContent || ended) {
        return diagnostic(MULTIPLE_DOCUMENTS);
      }
      started = true;
      continue;
    }
    if (type === 'doc-end') {
      if (ended) {
        return diagnostic(MULTIPLE_DOCUMENTS);
      }
      ended = true;
      continue;
    }
    if (type !== null && UNCOUNTED_TOKENS.has(type)) {
      continue;
    }
    // A directive may precede the start marker; anything after the end marker belongs to another document.
    if (ended) {
      return diagnostic(MULTIPLE_DOCUMENTS);
    }
    if (type !== 'directive-line') {
      hasContent = true;
    }
    count++;
    if (count > MAX_YAML_TOKENS) {
      return diagnostic(`The document has more than ${String(MAX_YAML_TOKENS)} values and separators; split it`);
    }
  }
  return undefined;
}

// Error.stackTraceLimit is a V8 setting (also honoured by JavaScriptCore) that the standard library types omit.
const ErrorClass: { stackTraceLimit?: unknown } = Error;

/**
 * The duplicate-key bookkeeping fell out of step with the library. `exhausted` says a document also carries the
 * library's stack-overflow error: an overflow between the comparator and the library's own error handling can shift
 * the count, and such a document is too deep to read anyway.
 */
export class DuplicateKeysOutOfStep extends Error {
  readonly exhausted: boolean;

  constructor(checks: number, found: number, exhausted: boolean) {
    super(
      `YAML duplicate-key bookkeeping out of step: ${String(checks)} checks, ${String(found)} duplicate-key errors`,
    );
    this.name = 'DuplicateKeysOutOfStep';
    this.exhausted = exhausted;
  }
}

/**
 * The library's `uniqueKeys` check calls `isEqual(key, candidate)` for every key already in a mapping, so a mapping
 * of 50,000 keys costs 1.25 billion calls (14 s). A function passed as `uniqueKeys` replaces that equality, and
 * `items.some` stops at the first `true`, which makes one call per candidate, always with the mapping's first key as
 * the first argument.
 * That lets one Set per mapping decide in constant time; but a `false` would make `some` go on to the next key, so
 * every call answers `true`, the library records a duplicate for each candidate, and keepRealDuplicates then removes
 * the ones this check did not confirm. The result is the library's own error list: same positions, same order.
 *
 * Equality is the library's own, `a === b || (both scalars and a.value === b.value)`: strictly equal values, so
 * `1` and `"1"` differ, `0` and `-0` are equal, `NaN` equals nothing, and a collection or alias key equals only
 * itself (a candidate is a new node, so never). A Set compares with SameValueZero, which differs for NaN alone.
 */
export class DuplicateKeys {
  /** Per mapping, the values of its scalar keys so far; the mapping is known by its first key node. */
  private readonly seen = new Map<ParsedNode, Set<unknown>>();
  /** Ordinals (counted over every DUPLICATE_KEY the library records) of the confirmed duplicates. */
  readonly confirmed = new Set<number>();
  private calls = 0;

  readonly isEqual = (first: ParsedNode, candidate: ParsedNode): boolean => {
    // Counted first: a throw further down (a stack overflow the composer catches) must not leave a confirmed
    // ordinal pointing at the next call.
    const ordinal = this.calls++;
    let values = this.seen.get(first);
    if (!values) {
      values = new Set<unknown>();
      if (isScalar(first)) {
        values.add(first.value);
      }
      this.seen.set(first, values);
    }
    if (isScalar(candidate)) {
      const value: unknown = candidate.value;
      // Past MAX_ERRORS confirmed duplicates no more can be reported, since every error before them counts too.
      if (values.has(value) && !Number.isNaN(value) && this.confirmed.size < MAX_ERRORS) {
        this.confirmed.add(ordinal);
      }
      values.add(value);
    }
    return true;
  };

  /**
   * Drops, in place, each document's unconfirmed duplicate errors. WHY the count check: this pairs the k-th DUPLICATE_KEY
   * error with the k-th call of isEqual, which holds only while the composer calls the comparator exactly once per
   * check and records one error per `true`. The option's documented contract is a comparator, not that calling
   * pattern, so a call that threw (stack overflow) or a yaml upgrade could shift the pairing. Filtering by a shifted
   * index would silently report wrong diagnostics, so a mismatch is an internal Error (never a ToolError, which reads
   * as the user's fault) with a message that carries no input.
   */
  keepRealDuplicates(docs: Document[]): void {
    const found = docs.reduce((n, doc) => n + doc.errors.filter((e) => e.code === 'DUPLICATE_KEY').length, 0);
    if (found !== this.calls) {
      const exhausted = docs.some((doc) => doc.errors.some((e) => e.code === 'RESOURCE_EXHAUSTION'));
      throw new DuplicateKeysOutOfStep(this.calls, found, exhausted);
    }
    let ordinal = 0;
    for (const doc of docs) {
      const errors = doc.errors;
      let kept = 0;
      for (const error of errors) {
        if (error.code === 'DUPLICATE_KEY' && !this.confirmed.has(ordinal++)) {
          continue;
        }
        errors[kept++] = error;
      }
      errors.length = kept;
    }
  }
}

export interface ComposedYaml {
  docs: Document[];
  lines: LineCounter;
}

/**
 * What parseAllDocuments does, driven through the library's Parser and Composer so that parse errors cost bounded
 * memory. The library builds every error it finds before returning, and an invalid document can hold one per token
 * or, in a double-quoted string, one per two characters: 500,000 errors in a 1 MB input. Two things bound that cost:
 * - A token the parser could not place at all reaches the composer as an error token of its own, and each becomes
 *   exactly one error, after every error from earlier tokens. Once MAX_ERRORS of them have been composed, later ones
 *   could only produce errors beyond the ones reported, so they are not handed to the composer.
 * - Errors raised while one document is composed cannot be counted or stopped through the public API, so they are
 *   made small instead: each is an Error, and its captured stack trace was about 700 of the 950 bytes it cost. Line
 *   and column come from a LineCounter, only for the errors reported, instead of the library's code frames.
 */
export function composeYaml(text: string): ComposedYaml {
  const lines = new LineCounter();
  const parser = new Parser(lines.addNewLine);
  const duplicates = new DuplicateKeys();
  const composer = new Composer({ ...PARSE_OPTIONS, uniqueKeys: duplicates.isEqual });
  const docs: Document[] = [];
  let strayErrors = 0;
  const savedLimit = ErrorClass.stackTraceLimit;
  // Nothing else runs while this synchronous block holds the limit at 0, and it is restored even if composing throws.
  const limitStacks = typeof savedLimit === 'number';
  if (limitStacks) {
    ErrorClass.stackTraceLimit = 0;
  }
  try {
    for (const token of parser.parse(text)) {
      if (token.type === 'error' && ++strayErrors > MAX_ERRORS) {
        continue;
      }
      docs.push(...composer.next(token));
    }
    docs.push(...composer.end());
    duplicates.keepRealDuplicates(docs);
  } finally {
    if (limitStacks) {
      ErrorClass.stackTraceLimit = savedLimit;
    }
  }
  return { docs, lines };
}

export type YamlRead =
  | { value: unknown; errors: []; unrepresentable?: ToolError }
  | { value?: undefined; errors: Diagnostic[]; unrepresentable?: undefined };

/**
 * Never throws for bad input. A document that is valid YAML but cannot be expressed as JSON (recursive aliases,
 * collection keys) comes back as `unrepresentable` so validation can still call it valid.
 */
export function readYaml(text: string, rejectNonFinite: boolean): YamlRead {
  const refused = precheck(text);
  if (refused) {
    return { errors: [refused] };
  }
  let composed: ComposedYaml;
  try {
    composed = composeYaml(text);
  } catch (cause) {
    // A document deep enough to overflow the stack is reported as too deep, whatever that did to the bookkeeping.
    if (cause instanceof DuplicateKeysOutOfStep && cause.exhausted) {
      return { errors: [depthDiagnostic()] };
    }
    throw cause;
  }
  const { docs, lines } = composed;
  const errors: Diagnostic[] = docs.length > 1 ? [diagnostic(MULTIPLE_DOCUMENTS)] : [];
  for (const doc of docs) {
    const room = MAX_ERRORS - errors.length;
    for (const error of [...doc.errors.slice(0, room), ...doc.warnings.slice(0, room)].slice(0, room)) {
      errors.push(yamlErrorDiagnostic(error, lines));
    }
  }
  if (errors.length > 0) {
    return { errors };
  }
  const doc = docs[0];
  if (!doc) {
    return { value: null, errors: [] };
  }
  try {
    const unsupported = inspectDocument(doc, text);
    if (unsupported && !(unsupported instanceof ToolError)) {
      return { errors: [unsupported] };
    }
    const raw: unknown = doc.toJS({ maxAliasCount: PARSE_OPTIONS.maxAliasCount, mapAsMap: true });
    if (unsupported) {
      throw unsupported;
    }
    // Four times the input is generous for any document without aliases, which can only shrink on parsing.
    inspectTree(raw, rejectNonFinite, Math.max(text.length * 4, MIN_EXPANDED_BUDGET), MAX_YAML_NODES);
    return { value: withStringKeys(raw), errors: [] };
  } catch (cause) {
    if (cause instanceof ToolError) {
      return cause.code === 'unrepresentable-value'
        ? { value: undefined, errors: [], unrepresentable: cause }
        : { errors: [diagnostic(cause.message)] };
    }
    if (cause instanceof DepthError || cause instanceof RangeError) {
      return { errors: [depthDiagnostic()] };
    }
    if (cause instanceof UnsupportedValueError) {
      return { errors: [diagnostic('The document uses a tag that has no JSON equivalent')] };
    }
    // Alias errors (unresolved anchor, excessive alias count) surface here rather than in doc.errors.
    return { errors: [fromThrown(cause)] };
  }
}

export function parseYaml(text: string, rejectNonFinite: boolean): unknown {
  const result = readYaml(text, rejectNonFinite);
  const [first] = result.errors;
  if (first) {
    throw toError('invalid-yaml', first);
  }
  if (result.unrepresentable) {
    throw result.unrepresentable;
  }
  return result.value;
}

// WHY: the yaml library refuses an indent below 2, so 0 and 1 fall back to 2. lineWidth 0 stops it folding
// long strings, which keeps the output a faithful, greppable copy of the data.
export function stringifyYaml(value: unknown, indent: number): string {
  const nodes = countValues(value);
  if (nodes > MAX_YAML_NODES) {
    throw new ToolError(
      'output-too-large',
      `The value has ${String(nodes)} values, more than the limit of ${String(MAX_YAML_NODES)} for YAML output. ` +
        'Split the document.',
    );
  }
  try {
    const text = stringify(value, { indent: Math.max(indent, 2), lineWidth: 0 });
    return text.endsWith('\n') ? text : `${text}\n`;
  } catch (cause) {
    if (cause instanceof RangeError) {
      throw new ToolError('unrepresentable-value', 'The value is nested too deeply to be written as YAML.', { cause });
    }
    throw cause;
  }
}
