import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const toHtmlModeSpec = defineModeSpec({
  id: 'to-html',
  title: 'To HTML',
  input: v.object({ markdown: v.pipe(v.string(), v.maxLength(20_000)) }),
  output: v.object({ text: v.string() }),
  runsOn: 'browser',
  // micromark is quadratic or worse on nested containers: 20,000 characters of `>->` took 1.5 s and 30,000 took 3.7 s,
  // and the same shape at 100,000 ran past 30 s (scratchpad/2e/measure-markdown.ts). The cap keeps the worst shape
  // measured under 2 s; the mode is far above the 100 ms limit for inline modes, so the server runs it in the pool.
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
