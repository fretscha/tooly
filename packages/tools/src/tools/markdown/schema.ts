import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const toHtmlModeSpec = defineModeSpec({
  id: 'to-html',
  title: 'To HTML',
  input: v.object({ markdown: v.pipe(v.string(), v.maxLength(20_000)) }),
  output: v.object({ text: v.string() }),
  runsOn: 'browser',
  // micromark is quadratic or worse in nested containers: the slowest accepted input found, `- ` repeated 9,999 times
  // and then one line of text, takes 7.5 to 9.8 s (scratchpad/2e/measure-slowest.ts). The time is bounded by the 5 s
  // limit of the server's pool and of the browser worker, as for math/evaluate (the command line has none), not by
  // the cap. The cap and two bounds (MAX_TABLE_CELLS, counted on the text, and MAX_REFERENCE_UNITS, every `[` times the
  // longest link reference definition the parser read, both in core) bound memory and output. The mode is far above
  // the 100 ms limit for inline modes, so the server runs it in the pool.
  heavy: true,
  // Markdown may hold private notes: no urlFields and no persistFields, so it reaches neither the URL nor storage.
  example: { markdown: '# Hello\n\nSome *emphasis*, `code` and a [link](https://example.org).' },
});

export const markdownSpec = defineToolSpec({
  slug: 'markdown',
  name: 'Markdown to HTML',
  description:
    'Convert Markdown (CommonMark with GitHub tables, task lists, strikethrough and autolinks) to HTML source, for a text of up to 20,000 characters. Raw HTML in the Markdown is written as escaped text, and a link or image with an unsafe protocol, such as javascript:, gets an empty address.',
  category: 'web',
  keywords: ['markdown', 'md', 'html', 'commonmark', 'gfm', 'convert', 'render'],
  aliases: [{ slug: 'markdown-to-html', mode: 'to-html' }],
  modes: [toHtmlModeSpec],
});
