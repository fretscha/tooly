/**
 * Pasted and dropped HTML is parsed by the browser before the editor's schema sees it, and the browser checks every
 * style attribute and style element it parses against the page's CSP (`style-src 'self'` allows neither), reporting a
 * violation even in a detached document. The schema would drop them anyway; this removes them from the string first so
 * the page stays free of violations without loosening the policy.
 *
 * It is not a sanitiser and nothing relies on it for safety: whatever it misses (an odd tag the browser reads
 * differently) still goes through the schema, which keeps only the nodes and marks the editor knows. A miss costs a
 * reported violation, nothing else.
 */

const WHITESPACE = /\s/;
const TAG_START = /[a-z]/i;

/**
 * Reads the tag that starts at `start` (just after the `<`): where it ends, its lowercase name, and the ranges of its
 * style attributes. The ranges run from the end of the token before the attribute, so cutting them leaves the rest of
 * the tag exactly as it was written.
 */
function readTag(
  html: string,
  start: number,
): { end: number; name: string; closing: boolean; cuts: Array<[number, number]> } {
  let i = start;
  const closing = html[i] === '/';
  if (closing) i += 1;
  const nameStart = i;
  while (i < html.length && !WHITESPACE.test(html[i] ?? '') && html[i] !== '/' && html[i] !== '>') i += 1;
  const name = html.slice(nameStart, i).toLowerCase();
  const cuts: Array<[number, number]> = [];
  let tokenEnd = i;
  for (;;) {
    while (i < html.length && (WHITESPACE.test(html[i] ?? '') || html[i] === '/')) i += 1;
    if (i >= html.length || html[i] === '>') break;
    const attributeStart = i;
    while (i < html.length && !WHITESPACE.test(html[i] ?? '') && !'/>='.includes(html[i] ?? '')) i += 1;
    // A leading "=" is part of the name in HTML; consuming it here keeps the loop moving.
    if (i === attributeStart) i += 1;
    const attributeName = html.slice(attributeStart, i).toLowerCase();
    let j = i;
    while (j < html.length && WHITESPACE.test(html[j] ?? '')) j += 1;
    if (html[j] === '=') {
      j += 1;
      while (j < html.length && WHITESPACE.test(html[j] ?? '')) j += 1;
      const quote = html[j];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, j + 1);
        j = close === -1 ? html.length : close + 1;
      } else {
        while (j < html.length && !WHITESPACE.test(html[j] ?? '') && html[j] !== '>') j += 1;
      }
      i = j;
    }
    if (attributeName === 'style') cuts.push([tokenEnd, i]);
    else tokenEnd = i;
  }
  return { end: Math.min(i + 1, html.length), name, closing, cuts };
}

/** `html` without style attributes and style elements (with their content). */
export function withoutInlineStyles(html: string): string {
  const out: string[] = [];
  let i = 0;
  while (i < html.length) {
    const open = html.indexOf('<', i);
    if (open === -1) {
      out.push(html.slice(i));
      break;
    }
    out.push(html.slice(i, open));
    if (html.startsWith('<!--', open)) {
      const close = html.indexOf('-->', open + 4);
      const end = close === -1 ? html.length : close + 3;
      out.push(html.slice(open, end));
      i = end;
      continue;
    }
    const next = html[open + 1] ?? '';
    if (!(TAG_START.test(next) || (next === '/' && TAG_START.test(html[open + 2] ?? '')))) {
      out.push('<');
      i = open + 1;
      continue;
    }
    const { end, name, closing, cuts } = readTag(html, open + 1);
    if (name === 'style' && !closing) {
      const close = html.toLowerCase().indexOf('</style', end);
      if (close === -1) {
        i = html.length;
      } else {
        const after = html.indexOf('>', close);
        i = after === -1 ? html.length : after + 1;
      }
      continue;
    }
    let from = open;
    for (const [cutStart, cutEnd] of cuts) {
      out.push(html.slice(from, cutStart));
      from = cutEnd;
    }
    out.push(html.slice(from, end));
    i = end;
  }
  return out.join('');
}

// Elements that have no end tag, and elements whose end tag HTML lets a document leave out: neither is counted, so a
// long run of unclosed list items is not mistaken for a deep nesting.
const NOT_NESTING = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
  'p',
  'li',
  'dt',
  'dd',
  'tr',
  'td',
  'th',
  'thead',
  'tbody',
  'tfoot',
  'caption',
  'colgroup',
  'option',
  'optgroup',
  'rb',
  'rt',
  'rtc',
  'rp',
]);

/**
 * How deeply the elements of `html` nest. ProseMirror's parsing time grows with the square of it (a measured 5.7 s at
 * 20,000 levels, 2.6 s at 10,000 for nested lists), which a paste must not be allowed to trigger.
 */
export function nestingDepth(html: string): number {
  let depth = 0;
  let deepest = 0;
  let i = 0;
  while (i < html.length) {
    const open = html.indexOf('<', i);
    if (open === -1) break;
    if (html.startsWith('<!--', open)) {
      const close = html.indexOf('-->', open + 4);
      i = close === -1 ? html.length : close + 3;
      continue;
    }
    const next = html[open + 1] ?? '';
    if (!(TAG_START.test(next) || (next === '/' && TAG_START.test(html[open + 2] ?? '')))) {
      i = open + 1;
      continue;
    }
    const { end, name, closing } = readTag(html, open + 1);
    i = end;
    if (NOT_NESTING.has(name) || (html[end - 1] === '>' && html[end - 2] === '/')) continue;
    if (closing) {
      depth = Math.max(0, depth - 1);
    } else {
      depth += 1;
      deepest = Math.max(deepest, depth);
    }
  }
  return deepest;
}
