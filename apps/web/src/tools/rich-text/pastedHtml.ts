/**
 * Noise suppression for pasted and dropped HTML, nothing more.
 *
 * The browser checks every style attribute, style element and base element it parses against the page's CSP
 * (`style-src 'self'` and `base-uri 'self'` allow none), and reports a violation even in a detached document. A paste
 * from a web page or an office program is full of them, and the editor's schema would drop them anyway. This removes
 * them from the string first, so an ordinary paste leaves the console and the CSP report empty without loosening the
 * policy.
 *
 * It is not a security boundary and nothing relies on it. What keeps hostile markup out is the editor's schema (only
 * its nodes and marks survive) and the inert parse that every paste goes through (scripts do not run and nothing
 * loads in it). A tag this scanner reads differently from the browser costs one logged CSP violation and nothing
 * else.
 *
 * Every cut is replaced by one space, so the text on both sides of it can never join into a new tag name, attribute
 * name or element end, and the scan reads the string once.
 */

const WHITESPACE = /\s/;
const TAG_START = /[a-z]/i;
// The end of a style element: `</style` followed by whitespace, a slash or `>`, as the browser reads it.
const STYLE_END = /<\/style(?=[\s/>])/gi;
// The end of a comment that is not one of the short forms `<!-->` and `<!--->`.
const COMMENT_END = /--!?>/g;

/**
 * Reads the tag that starts at `start` (just after the `<`): where it ends, its lowercase name, and the ranges of its
 * style attributes. A range runs from the end of the token before the attribute.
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

/** Where the comment that starts at `open` (`<!--`) ends, the way the browser reads it. */
function commentEnd(html: string, open: number): number {
  const body = open + 4;
  if (html[body] === '>') return body + 1;
  if (html.startsWith('->', body)) return body + 2;
  COMMENT_END.lastIndex = body;
  const match = COMMENT_END.exec(html);
  return match ? match.index + match[0].length : html.length;
}

/** The end of the style element whose start tag ends at `from`: after its end tag, or the end of the string. */
function styleElementEnd(html: string, from: number): number {
  STYLE_END.lastIndex = from;
  const match = STYLE_END.exec(html);
  if (!match) return html.length;
  const close = html.indexOf('>', match.index);
  return close === -1 ? html.length : close + 1;
}

/** `html` without style attributes, style elements and base elements; each removal leaves one space. */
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
      const end = commentEnd(html, open);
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
    if (!closing && (name === 'style' || name === 'base')) {
      out.push(' ');
      i = name === 'style' ? styleElementEnd(html, end) : end;
      continue;
    }
    let from = open;
    for (const [cutStart, cutEnd] of cuts) {
      out.push(html.slice(from, cutStart), ' ');
      from = cutEnd;
    }
    out.push(html.slice(from, end));
    i = end;
  }
  return out.join('');
}
