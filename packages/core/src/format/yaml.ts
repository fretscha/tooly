import {
  isCollection,
  isMap,
  isNode,
  isScalar,
  isSeq,
  parseAllDocuments,
  stringify,
  visit,
  type Document,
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
  toError,
  type Diagnostic,
} from './limits.ts';

const CORE_TAGS = new Set(['str', 'int', 'float', 'null', 'bool', 'map', 'seq'].map((t) => `tag:yaml.org,2002:${t}`));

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

/** Tags beyond the YAML 1.2 core schema and collection keys cannot round-trip through plain data. */
function findUnsupportedNode(doc: Document): Diagnostic | undefined {
  let found: Diagnostic | undefined;
  visit(doc, (_key, node) => {
    if (isScalar(node) || isCollection(node)) {
      const tag = node.tag;
      if (tag !== undefined && !CORE_TAGS.has(tag)) {
        found = diagnostic(`Unsupported tag ${tag}`);
        return visit.BREAK;
      }
    }
    if (isMap(node)) {
      for (const pair of node.items) {
        if (isNode(pair.key) && (isMap(pair.key) || isSeq(pair.key))) {
          // Not a syntax problem: the document is valid YAML that plain JSON/JS objects cannot express.
          throw new ToolError('unrepresentable-value', 'Collections cannot be used as mapping keys.');
        }
      }
    }
    return undefined;
  });
  return found;
}

export type YamlRead = { value: unknown; errors: [] } | { value?: undefined; errors: Diagnostic[] };

/** Never throws for bad input; stack overflows and unsupported values come back as diagnostics. */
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
    const unsupported = findUnsupportedNode(doc);
    if (unsupported) {
      return { errors: [unsupported] };
    }
    const value: unknown = doc.toJS({ maxAliasCount: PARSE_OPTIONS.maxAliasCount });
    inspectTree(value, rejectNonFinite);
    return { value, errors: [] };
  } catch (cause) {
    if (cause instanceof ToolError) {
      throw cause;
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
  return result.value;
}

// WHY: the yaml library refuses an indent below 2, so 0 and 1 fall back to 2. lineWidth 0 stops it folding
// long strings, which keeps the output a faithful, greppable copy of the data.
export function stringifyYaml(value: unknown, indent: number): string {
  const text = stringify(value, { indent: Math.max(indent, 2), lineWidth: 0 });
  return text.endsWith('\n') ? text : `${text}\n`;
}
