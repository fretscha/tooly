import {
  isAlias,
  isCollection,
  isMap,
  isNode,
  isScalar,
  parseAllDocuments,
  stringify,
  visit,
  type Document,
  type Scalar,
  type YAMLError,
} from 'yaml';
import { ToolError } from '../errors.ts';
import {
  DepthError,
  MAX_ERRORS,
  UnsupportedValueError,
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
  uniqueKeys: true,
} as const;

function fromYamlError(error: YAMLError): Diagnostic {
  const [first] = error.linePos ?? [];
  // The library appends a source excerpt after the first line; only the first line is a stable message.
  const summary = (error.message.split('\n')[0] ?? error.message).replace(/ at line \d+, column \d+:?$/, '');
  // The composer recurses per nesting level; a stack overflow there is a depth problem, not a syntax one.
  if (/call stack/i.test(summary)) {
    return depthDiagnostic();
  }
  const base = error.code === 'DUPLICATE_KEY' ? 'Duplicate key: mapping keys must be unique' : summary;
  return diagnostic(base, first?.line, first?.col);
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
 */
function inspectDocument(doc: Document, text: string): Diagnostic | undefined {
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
        found = diagnostic(`Unsupported tag ${tag}`);
        return visit.BREAK;
      }
    }
    if (isMap(node)) {
      const identities = new Map<string, boolean>();
      const names = new Map<string, string>();
      for (const pair of node.items) {
        const viaAlias = isAlias(pair.key);
        const key = isAlias(pair.key) ? pair.key.resolve(doc) : pair.key;
        if (isCollection(key)) {
          // Not a syntax problem: the document is valid YAML that string-keyed JSON cannot express.
          throw new ToolError('unrepresentable-value', 'Collections cannot be used as mapping keys.');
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
          found = diagnostic(`Duplicate key: mapping keys must be unique ('${name}')`, line, column);
          return visit.BREAK;
        }
        const clash = names.get(name);
        if (clash !== undefined && clash !== identity && !collision) {
          collision = new ToolError(
            'unrepresentable-value',
            `Distinct YAML keys both become the key '${name.slice(0, 50)}' in the output.`,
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
  if (collision) {
    throw collision;
  }
  return undefined;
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

export type YamlRead =
  | { value: unknown; errors: []; unrepresentable?: ToolError }
  | { value?: undefined; errors: Diagnostic[]; unrepresentable?: undefined };

/**
 * Never throws for bad input. A document that is valid YAML but cannot be expressed as JSON (recursive aliases,
 * collection keys) comes back as `unrepresentable` so validation can still call it valid.
 */
export function readYaml(text: string, rejectNonFinite: boolean): YamlRead {
  const documents = parseAllDocuments(text, PARSE_OPTIONS) as Document[] | Document;
  const docs = Array.isArray(documents) ? documents : [documents];
  const errors: Diagnostic[] = [];
  for (const doc of docs) {
    for (const error of [...doc.errors, ...doc.warnings]) {
      errors.push(fromYamlError(error));
    }
  }
  if (docs.length > 1) {
    errors.unshift(diagnostic('The input contains multiple documents; only one is supported'));
  }
  if (errors.length > 0) {
    return { errors: errors.slice(0, MAX_ERRORS) };
  }
  const doc = docs[0];
  if (!doc) {
    return { value: null, errors: [] };
  }
  try {
    const unsupported = inspectDocument(doc, text);
    if (unsupported) {
      return { errors: [unsupported] };
    }
    const raw: unknown = doc.toJS({ maxAliasCount: PARSE_OPTIONS.maxAliasCount, mapAsMap: true });
    // Four times the input is generous for any document without aliases, which can only shrink on parsing.
    inspectTree(raw, rejectNonFinite, Math.max(text.length * 4, MIN_EXPANDED_BUDGET));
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
    return {
      errors: [diagnostic(cause instanceof Error ? (cause.message.split('\n')[0] ?? 'Invalid YAML') : 'Invalid YAML')],
    };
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
