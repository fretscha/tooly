import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { micromark } from 'micromark';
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
 * Most uses of definitions the input may be able to make: `[` characters x the longest run of lines (between blank
 * lines) that holds `]:`. WHY: a definition cannot span a blank line, and every use writes the destination and the
 * title again, at up to 6 output characters per input unit (a percent-encoded `é`), so a 10,000-character destination
 * used 5,000 times wrote 150 million characters. An honest text (150 links, 40 definitions of 60 characters) is
 * about 400,000.
 */
export const MAX_REFERENCE_UNITS = 1_000_000;

const LINE_BREAK = /\r\n|\n|\r/;
const BLANK_LINE = /^\s*$/;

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

function checkReferenceBound(lines: string[]): void {
  let brackets = 0;
  let longestDefinitionBlock = 0;
  let block = 0;
  let holdsDefinition = false;
  const close = (): void => {
    if (holdsDefinition) longestDefinitionBlock = Math.max(longestDefinitionBlock, block);
    block = 0;
    holdsDefinition = false;
  };
  for (const line of lines) {
    if (BLANK_LINE.test(line)) {
      close();
      continue;
    }
    for (let i = line.indexOf('['); i !== -1; i = line.indexOf('[', i + 1)) brackets += 1;
    block = block === 0 ? line.length : block + 1 + line.length;
    if (line.includes(']:')) holdsDefinition = true;
  }
  close();
  if (brackets * longestDefinitionBlock > MAX_REFERENCE_UNITS) {
    throw new ToolError(
      'too-many-references',
      'The text uses links to long definitions too often. Use fewer links, or shorten the definitions.',
      { field: 'markdown' },
    );
  }
}

// The output is HTML source that the page shows as text, but people paste it into their own pages. So neither
// `allowDangerousHtml` nor `allowDangerousProtocol` is ever set: raw HTML is written as escaped text, and a link or
// image whose protocol is not http, https, irc, ircs, mailto or xmpp (and not a relative address) gets an empty URL.
// The GFM HTML extension is called without its options for the same reason.
export function markdownToHtml(markdown: string): string {
  // Both bounds are counted in input units and checked before the parser runs: what the parser would build cannot be
  // seen afterwards, as a worker may run out of memory while building it.
  const lines = markdown.split(LINE_BREAK);
  checkTableBound(lines);
  checkReferenceBound(lines);
  const html = micromark(markdown, { extensions: [gfm()], htmlExtensions: [gfmHtml()] });
  assertWithinLimit(html.length);
  return html;
}
