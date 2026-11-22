import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { micromark } from 'micromark';

// The output is HTML source that the page shows as text, but people paste it into their own pages. So neither
// `allowDangerousHtml` nor `allowDangerousProtocol` is ever set: raw HTML is written as escaped text, and a link or
// image whose protocol is not http, https, irc, ircs, mailto or xmpp (and not a relative address) gets an empty URL.
// The GFM HTML extension is called without its options for the same reason.
export function markdownToHtml(markdown: string): string {
  return micromark(markdown, { extensions: [gfm()], htmlExtensions: [gfmHtml()] });
}
