import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { compile, parse, postprocess, preprocess } from 'micromark';
import { ToolError } from '../errors.ts';
import { assertWithinLimit } from '../format/limits.ts';

/**
 * Most table cells the input may be able to produce: lines x (the most pipes in one line + 1). WHY: GFM pads every
 * row of a table to the width of its header, so a header of 2,500 columns followed by thousands of one-character rows
 * writes millions of cells from 20,000 characters (125 million output characters, and a worker out of memory).
 * A table is never wider than the pipes of its header line plus one, nor taller than the lines of the input, however
 * deeply it is nested, so the product bounds the cells whatever the syntax. An honest table (12 columns, 300 rows) is
 * 4,000; this leaves 12 times that.
 */
export const MAX_TABLE_CELLS = 50_000;

/**
 * Most uses of definitions the input may be able to make: `[` characters x the longest link reference definition, as
 * micromark itself parsed it. WHY: every use writes the definition's destination and title again, at up to 9 output
 * characters per input unit (an ideographic space is percent-encoded to 9), so a 10,000-character destination used
 * 2,500 times wrote 225 million characters. The parser is asked where a definition ends because a scan for it cannot be
 * trusted: JavaScript counts a no-break space or U+3000 as a blank line, micromark reads them as the destination.
 * Every use needs a `[`, so the brackets bound the uses. An honest text is far below: a README of 390 lines with 60
 * definitions of about 100 characters has about 450 brackets, 45,000 in all; a changelog of 80 versions about 15,000.
 * The limit lets 1,000,000 x 9 reach the output limit's order, and anything that does is refused after at most about
 * 10 million characters were written, by assertWithinLimit.
 */
export const MAX_REFERENCE_UNITS = 1_000_000;

const LINE_BREAK = /\r\n|\n|\r/;

function checkTableBound(lines: string[]): void {
  let widest = 0;
  for (const line of lines) {
    let pipes = 0;
    for (let i = line.indexOf('|'); i !== -1; i = line.indexOf('|', i + 1)) pipes += 1;
    widest = Math.max(widest, pipes);
  }
  if (lines.length * (widest + 1) > MAX_TABLE_CELLS) {
    throw new ToolError(
      'table-too-large',
      'The text could make a table with too many cells. Narrow the table, or split the text.',
      { field: 'markdown' },
    );
  }
}

type Events = ReturnType<typeof postprocess>;

// micromark(value, options) is compile(options)(postprocess(parse(options).document().write(preprocess()(value,
// undefined, true)))) in micromark 4.0.3 (lib/index.js): the same options object serves both steps, here a fresh one
// per call.
const options = () => ({ extensions: [gfm()], htmlExtensions: [gfmHtml()] });

function parseEvents(markdown: string, settings = options()): Events {
  return postprocess(
    parse(settings)
      .document()
      .write(preprocess()(markdown, undefined, true)),
  );
}

/**
 * The span, in input units, of the longest link reference definition among the events; 0 without one. A footnote
 * definition is another token (`gfmFootnoteDefinition`) and is not counted: its content is written once, in the
 * footnote section, however often it is referenced.
 */
function longestDefinition(events: Events): number {
  let longest = 0;
  for (const [kind, token] of events) {
    if (kind === 'enter' && token.type === 'definition') {
      longest = Math.max(longest, token.end.offset - token.start.offset);
    }
  }
  return longest;
}

/** The number the reference bound uses, for a text; for tests of the token name and span. */
export function longestDefinitionOf(markdown: string): number {
  return longestDefinition(parseEvents(markdown));
}

function countBrackets(lines: string[]): number {
  let brackets = 0;
  for (const line of lines) {
    for (let i = line.indexOf('['); i !== -1; i = line.indexOf('[', i + 1)) brackets += 1;
  }
  return brackets;
}

// The output is HTML source that the page shows as text, but people paste it into their own pages. So neither
// `allowDangerousHtml` nor `allowDangerousProtocol` is ever set: raw HTML is written as escaped text, and a link or
// image whose protocol is not http, https, irc, ircs, mailto or xmpp (and not a relative address) gets an empty URL.
// The GFM HTML extension is called without its options for the same reason.
export function markdownToHtml(markdown: string): string {
  // The table bound is counted in input units and checked before the parser runs. The reference bound needs the
  // parsed definitions, so it is checked between parsing and writing: parsing alone is linear in time and memory
  // (measured, see markdownVersion.test.ts for what an upgrade must repeat), while the writing is what multiplies.
  const lines = markdown.split(LINE_BREAK);
  checkTableBound(lines);
  const settings = options();
  const events = parseEvents(markdown, settings);
  if (countBrackets(lines) * longestDefinition(events) > MAX_REFERENCE_UNITS) {
    throw new ToolError(
      'too-many-references',
      'The text uses links to long definitions too often. Use fewer links, or shorten the definitions.',
      { field: 'markdown' },
    );
  }
  const html = compile(settings)(events);
  assertWithinLimit(html.length);
  return html;
}
