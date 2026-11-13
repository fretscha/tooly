import Builder, { type XmlBuilderOptions } from 'fast-xml-builder';
// The validator and the object form of `htmlEntities` are marked deprecated in fast-xml-parser 5.12 but have no
// drop-in replacement under the brief's rules: fast-xml-validator is a different code path (it pulls in another
// package and reports other messages and positions), and `entityDecoder` needs the EntityDecoder class of
// @nodable/entities, which would make that package a direct dependency or mean writing a decoder here. Both are
// pinned by tests (entity decoding, error line and column), so a change in the library shows up.
import { XMLParser, XMLValidator, type X2jOptions } from 'fast-xml-parser';
import { ToolError } from '../errors.ts';
import {
  DepthError,
  MAX_DEPTH,
  assertWithinLimit,
  depthDiagnostic,
  diagnostic,
  lineAndColumn,
  toError,
  type Diagnostic,
} from './limits.ts';

/**
 * XML is hostile input, so the rules are enforced here rather than trusted to library defaults:
 * - Any `<!ENTITY` is refused before parsing (entity bombs, external entities); the parser's entity processing
 *   therefore only ever sees the five predefined entities and character references. Nothing is fetched.
 * - Nesting beyond MAX_DEPTH is refused by the parser itself (`maxNestedTags`) before it builds the tree.
 * - Element names that name an Object.prototype member are refused in both directions instead of being renamed by
 *   the library; attribute names carry the `@_` prefix and so cannot collide.
 *
 * JSON mapping: attributes are `@_name`, mixed text is `#text`, repeated elements are lists, all text stays a
 * string. The declaration, comments and processing instructions have no JSON form and are dropped; CDATA becomes
 * plain text. XML to XML keeps them, and keeps entity references exactly as written.
 *
 * Known library limits, accepted: text is trimmed and whitespace-only text between elements is dropped; the DOCTYPE
 * is dropped and the data of a processing instruction that is not attribute-shaped (`<?pi data?>`) is lost when
 * formatting; an undefined entity (`&foo;`) and control characters pass validation and are kept as written.
 * Output is built by fast-xml-builder, the package fast-xml-parser's own builder moved to.
 */

const PREDEFINED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const NAME_PREFIX = '@_';
const TEXT_KEY = '#text';
const ATTRS_KEY = ':@';

// The members the library renames or refuses as element names; none of them may become a key of a plain object here.
const RESERVED_NAMES = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toString',
  'toLocaleString',
  'valueOf',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

const NAME_PATTERN = /^[\p{L}_][\p{L}\p{N}_.-]*(?::[\p{L}_][\p{L}\p{N}_.-]*)?$/u;

/** XML 1.0 Char: no control characters except tab, LF and CR, no U+FFFE or U+FFFF, no lone surrogates. */
function hasInvalidChars(text: string): boolean {
  if (!text.isWellFormed()) {
    return true;
  }
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if ((c < 0x20 && c !== 9 && c !== 10 && c !== 13) || c === 0xfffe || c === 0xffff) {
      return true;
    }
  }
  return false;
}

class ReservedNameError extends Error {}

/** One node of the library's order-preserving form: `{ tag: children, ':@': attributes }` or `{ '#text': text }`. */
export type XmlNode = Record<string, unknown>;

function parserOptions(ordered: boolean): X2jOptions {
  return {
    ignoreAttributes: false,
    attributeNamePrefix: NAME_PREFIX,
    textNodeName: TEXT_KEY,
    // Text is data, not numbers or booleans.
    parseTagValue: false,
    parseAttributeValue: false,
    maxNestedTags: MAX_DEPTH,
    // Only the predefined entities and numeric references decode; an HTML name such as &nbsp; stays literal. The
    // library offers this as an object form of its (deprecated) htmlEntities flag, which its typings omit.
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    htmlEntities: PREDEFINED_ENTITIES as unknown as boolean,
    onDangerousProperty: () => {
      throw new ReservedNameError();
    },
    ...(ordered
      ? { preserveOrder: true, commentPropName: '#comment', cdataPropName: '#cdata', processEntities: false }
      : { ignoreDeclaration: true, ignorePiTags: true }),
  };
}

function builderOptions(indent: number, escape: boolean): XmlBuilderOptions {
  return {
    ignoreAttributes: false,
    attributeNamePrefix: NAME_PREFIX,
    textNodeName: TEXT_KEY,
    preserveOrder: true,
    commentPropName: '#comment',
    cdataPropName: '#cdata',
    // Text read by the ordered parser still carries its entity references, so formatting must not escape it twice.
    processEntities: escape,
    suppressEmptyNode: true,
    format: indent > 0,
    indentBy: ' '.repeat(indent),
    maxNestedTags: MAX_DEPTH + 8,
  };
}

const SYNTAX_MESSAGES: Record<string, string> = {
  InvalidAttr: 'Invalid attribute',
  InvalidChar: 'Unexpected character',
  InvalidTag: 'Invalid or mismatched tag',
};

/** The validator's own messages quote tag and attribute names from the input, so only its code and position are used. */
function checkSyntax(text: string): Diagnostic | undefined {
  const declaration = /<!ENTITY/i.exec(text);
  if (declaration) {
    const { line, column } = lineAndColumn(text, declaration.index);
    return diagnostic('Entity declarations are not supported', line, column);
  }
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const result = XMLValidator.validate(text);
  if (result === true) {
    return undefined;
  }
  return diagnostic(SYNTAX_MESSAGES[result.err.code] ?? 'Invalid XML', result.err.line, result.err.col);
}

function fromParserFailure(cause: unknown): Diagnostic {
  if (cause instanceof DepthError || cause instanceof RangeError) {
    return depthDiagnostic();
  }
  if (cause instanceof ReservedNameError) {
    return diagnostic('This element name is not supported');
  }
  if (cause instanceof Error) {
    // Library messages are matched, never passed on: the security one quotes the element name.
    if (/nested tags/i.test(cause.message)) {
      return depthDiagnostic();
    }
    if (/SECURITY/.test(cause.message)) {
      return diagnostic('This element name is not supported');
    }
  }
  return diagnostic('Invalid XML');
}

function toTree(root: unknown): unknown {
  const walk = (value: unknown, depth: number): unknown => {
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

const ONE_ROOT = 'An XML document needs exactly one root element';

/** Never throws for bad input. The tree is Maps, lists and strings, as the other readers return it. */
export function readXml(text: string): { value: unknown } | { error: Diagnostic } {
  const problem = checkSyntax(text);
  if (problem) {
    return { error: problem };
  }
  try {
    const parsed = new XMLParser(parserOptions(false)).parse(text) as unknown;
    const roots = parsed !== null && typeof parsed === 'object' ? Object.entries(parsed) : [];
    // The validator accepts several roots, and the parser turns two roots of one name into a list.
    if (roots.length !== 1 || Array.isArray(roots[0]?.[1])) {
      return { error: diagnostic(ONE_ROOT) };
    }
    return { value: toTree(parsed) };
  } catch (cause) {
    return { error: fromParserFailure(cause) };
  }
}

export function parseXml(text: string): unknown {
  const result = readXml(text);
  if ('error' in result) {
    throw toError('invalid-xml', result.error);
  }
  return result.value;
}

/** The order-preserving form, for formatting. Never throws for bad input. */
export function readXmlOrdered(text: string): { nodes: XmlNode[] } | { error: Diagnostic } {
  const problem = checkSyntax(text);
  if (problem) {
    return { error: problem };
  }
  try {
    const nodes = new XMLParser(parserOptions(true)).parse(text) as XmlNode[];
    const roots = nodes.filter((node) => !/^[?#]/.test(tagOf(node)));
    if (roots.length !== 1) {
      return { error: diagnostic(ONE_ROOT) };
    }
    return { nodes };
  } catch (cause) {
    return { error: fromParserFailure(cause) };
  }
}

function tagOf(node: XmlNode): string {
  return Object.keys(node).find((key) => key !== ATTRS_KEY) ?? '';
}

function build(nodes: XmlNode[], indent: number, escape: boolean): string {
  try {
    const out = new Builder(builderOptions(indent, escape)).build(nodes);
    // In indented mode the builder starts and ends the document with a line break.
    return out.replace(/^\n/, '').replace(/\n$/, '');
  } catch (cause) {
    throw new ToolError('unrepresentable-value', 'The value cannot be written as XML.', { cause });
  }
}

/** Re-indents or minifies XML, keeping the declaration, comments, CDATA, attribute and element order. */
export function formatXml(text: string, indent: number): string {
  const result = readXmlOrdered(text);
  if ('error' in result) {
    throw toError('invalid-xml', result.error);
  }
  assertWithinLimit(estimateXmlLength(result.nodes, indent, false));
  return build(result.nodes, indent, false);
}

function unrepresentable(message: string): ToolError {
  return new ToolError('unrepresentable-value', message);
}

function checkName(name: string, element: boolean): string {
  if (!NAME_PATTERN.test(name) || (element && RESERVED_NAMES.has(name))) {
    throw unrepresentable('The value has a name that is not valid in XML.');
  }
  return name;
}

function scalarText(value: unknown): string | undefined {
  let text: string;
  if (typeof value === 'string') {
    text = value;
  } else if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    text = String(value);
  } else if (value === null || value === undefined) {
    return undefined;
  } else {
    throw unrepresentable('Only text, numbers, booleans and null can be XML text or attributes.');
  }
  if (hasInvalidChars(text)) {
    throw unrepresentable('The value has a character that XML cannot hold.');
  }
  return text;
}

/**
 * Turns the shared value shape into the builder's order-preserving form, the inverse of the JSON mapping above:
 * `@_` keys are attributes, `#text` is text, a list repeats its element. The tree has exactly one root. A Map that
 * is met again keeps its converted children, so a value full of aliases is converted once and expanded only by
 * the builder, after the size estimate has passed.
 */
export function toOrdered(root: unknown): XmlNode[] {
  if (!(root instanceof Map) || root.size !== 1) {
    throw unrepresentable(ONE_ROOT);
  }
  interface Body {
    children: XmlNode[];
    attributes?: Record<string, string>;
  }
  const done = new Map<Map<unknown, unknown>, Body>();
  const active = new Set<object>();

  const body = (value: Map<unknown, unknown>, depth: number): Body => {
    const known = done.get(value);
    if (known) {
      return known;
    }
    if (active.has(value)) {
      throw unrepresentable('A value that contains itself cannot be written as XML.');
    }
    active.add(value);
    const texts: XmlNode[] = [];
    const elements: XmlNode[] = [];
    const result: Body = { children: [] };
    for (const [rawKey, item] of value) {
      const key = String(rawKey);
      if (key.startsWith(NAME_PREFIX)) {
        const attribute = scalarText(item);
        result.attributes ??= {};
        // The prefix keeps the key away from Object.prototype members such as __proto__.
        result.attributes[`${NAME_PREFIX}${checkName(key.slice(NAME_PREFIX.length), false)}`] = attribute ?? '';
      } else if (key === TEXT_KEY) {
        const text = scalarText(item);
        if (text) {
          texts.push({ [TEXT_KEY]: text });
        }
      } else if (Array.isArray(item)) {
        for (const entry of item as unknown[]) {
          elements.push(element(key, entry, depth + 1));
        }
      } else {
        elements.push(element(key, item, depth + 1));
      }
    }
    active.delete(value);
    result.children = [...texts, ...elements];
    done.set(value, result);
    return result;
  };

  const element = (name: string, value: unknown, depth: number): XmlNode => {
    checkName(name, true);
    if (depth >= MAX_DEPTH) {
      throw unrepresentable(`Nesting depth exceeds the maximum of ${String(MAX_DEPTH)}.`);
    }
    if (Array.isArray(value)) {
      throw unrepresentable('A list inside a list cannot be written as XML.');
    }
    if (value instanceof Map) {
      const { children, attributes } = body(value as Map<unknown, unknown>, depth);
      return attributes ? { [name]: children, [ATTRS_KEY]: attributes } : { [name]: children };
    }
    const text = scalarText(value);
    return { [name]: text ? [{ [TEXT_KEY]: text }] : [] };
  };

  const [[name, value]] = [...root] as [[unknown, unknown]];
  if (Array.isArray(value)) {
    throw unrepresentable(ONE_ROOT);
  }
  return [element(String(name), value, 0)];
}

export function stringifyXml(value: unknown, indent: number): string {
  return build(toOrdered(value), indent, true);
}

/** Length of `text` once the builder has escaped it: & < > are entities, and " ' in attribute values and text. */
function escapedLength(text: string): number {
  let length = text.length;
  for (let i = 0; i < text.length; i++) {
    switch (text.charCodeAt(i)) {
      case 0x26: // &amp;
        length += 4;
        break;
      case 0x3c: // &lt;
      case 0x3e: // &gt;
        length += 3;
        break;
      case 0x22: // &quot;
      case 0x27: // &apos;
        length += 5;
        break;
    }
  }
  return length;
}

interface Cost {
  fixed: number;
  /** Lines of text in the subtree; each is indented by one more step per enclosing element. */
  lines: number;
}

/**
 * Upper bound of what the builder writes for `nodes`, without building it. Like the other estimates the cost of a
 * subtree is `fixed + step * lines`, so one measurement per distinct list of children serves every place an alias
 * puts it. Every element is counted on two lines (open and close) although a leaf takes one, and every string at
 * its escaped length when `escape` is set (text from the JSON side) or as written (text the reader kept raw).
 */
export function estimateXmlLength(nodes: XmlNode[], indent: number, escape: boolean): number {
  const measured = new Map<XmlNode[], Cost>();

  const text = (value: string): number => (escape ? escapedLength(value) : value.length);

  const sequence = (children: XmlNode[]): Cost => {
    const known = measured.get(children);
    if (known) {
      return known;
    }
    let fixed = 0;
    let lines = 0;
    for (const child of children) {
      const cost = node(child);
      // A line break before each child.
      fixed += 1 + cost.fixed;
      lines += cost.lines;
    }
    const cost = { fixed, lines };
    measured.set(children, cost);
    return cost;
  };

  const node = (item: XmlNode): Cost => {
    const tag = tagOf(item);
    const content = item[tag];
    if (tag === TEXT_KEY) {
      return { fixed: text(String(content)), lines: 1 };
    }
    const children = Array.isArray(content) ? (content as XmlNode[]) : [];
    if (tag === '#comment' || tag === '#cdata') {
      let inner = 0;
      for (const child of children) {
        const value = child[TEXT_KEY];
        inner += typeof value === 'string' ? text(value) : 0;
      }
      // `<!--` `-->` and `<![CDATA[` `]]>`
      return { fixed: inner + 12, lines: 1 };
    }
    let attributes = 0;
    const declared = item[ATTRS_KEY];
    if (declared !== null && typeof declared === 'object') {
      for (const [key, value] of Object.entries(declared as Record<string, unknown>)) {
        // ` name="value"` and, as an upper bound, the single-quoted form's entities.
        attributes += key.length - NAME_PREFIX.length + 4 + escapedLength(String(value));
      }
    }
    // `<name attrs></name>`; the declaration and processing instructions are shorter.
    const frame = 2 * tag.length + attributes + 5;
    if (children.length === 0) {
      return { fixed: frame, lines: 1 };
    }
    if (children.length === 1 && children[0] && tagOf(children[0]) === TEXT_KEY) {
      return { fixed: frame + text(String(children[0][TEXT_KEY])), lines: 1 };
    }
    const inner = sequence(children);
    const step = Math.max(indent, 0);
    return { fixed: frame + 1 + inner.fixed + step * inner.lines, lines: 2 + inner.lines };
  };

  const top = sequence(nodes);
  return top.fixed + 1;
}

/** Bound for the JSON-side writers: converts exactly as `stringifyXml` does, so what it refuses is refused here. */
export function estimateXmlValueLength(value: unknown, indent: number): number {
  return estimateXmlLength(toOrdered(value), indent, true);
}
