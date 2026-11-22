import { ToolError } from '../errors.ts';
import { escapeMarkup } from '../svg/escape.ts';

export interface MetaTagsInput {
  title: string;
  description: string;
  url: string;
  image: string;
  imageAlt: string;
  siteName: string;
  locale: string;
  type: 'website' | 'article';
  twitterCard: 'summary' | 'summary_large_image';
  twitterSite: string;
  twitterCreator: string;
}

// A tag is one line, so a line break inside a value becomes a space (escapeMarkup would keep it, and the tag would
// span lines). U+2028 and U+2029 end a line in JavaScript and in some editors, so they count too.
const LINE_BREAKS = /\r\n|[\r\n\u2028\u2029]/g;

function escapeValue(value: string): string {
  return escapeMarkup(value.replace(LINE_BREAKS, ' '));
}

// The URL class reads `https:e.org`, `https:/e.org`, `https:\\e.org`, `https:///e.org` and `https://\e.org` as
// http://e.org/ and drops whitespace around and inside a value, so what it accepts is not always what is written.
// The value is written as typed (after escapeValue, which turns line breaks into spaces and drops control
// characters), so it must itself be an absolute URL with exactly two slashes and a host, and carry nothing the class
// would silently remove or escapeValue would change: any Unicode white space, any C0 or C1 control character, U+2028,
// U+2029 and U+FEFF.
const ABSOLUTE_HTTP = /^https?:\/\/[^/\\]/i;
// eslint-disable-next-line no-control-regex -- the control characters are what the pattern is for
const NOT_WRITTEN_AS_TYPED = /[\s\u0000-\u001f\u007f-\u009f\u2028\u2029\ufeff]/u;

function checkUrl(field: 'url' | 'image', value: string): void {
  if (value === '') return;
  const invalid = new ToolError('invalid-url', 'The address must be an absolute http or https URL.', { field });
  let protocol: string;
  try {
    protocol = new URL(value).protocol;
  } catch {
    // Not chained as `cause`: the error of the URL class carries the input.
    throw invalid;
  }
  if (protocol !== 'http:' && protocol !== 'https:') throw invalid;
  if (!ABSOLUTE_HTTP.test(value) || NOT_WRITTEN_AS_TYPED.test(value)) throw invalid;
}

/** Open Graph and Twitter meta tags, one per line; a tag is left out when its value is empty. */
export function generateMetaTags(input: MetaTagsInput): string {
  checkUrl('url', input.url);
  checkUrl('image', input.image);
  const lines: string[] = [];
  const meta = (attribute: 'name' | 'property', key: string, value: string): void => {
    if (value !== '') lines.push(`<meta ${attribute}="${key}" content="${escapeValue(value)}">`);
  };
  if (input.title !== '') lines.push(`<title>${escapeValue(input.title)}</title>`);
  meta('name', 'description', input.description);
  meta('property', 'og:title', input.title);
  meta('property', 'og:description', input.description);
  meta('property', 'og:type', input.type);
  meta('property', 'og:url', input.url);
  meta('property', 'og:image', input.image);
  meta('property', 'og:image:alt', input.imageAlt);
  meta('property', 'og:site_name', input.siteName);
  meta('property', 'og:locale', input.locale);
  meta('name', 'twitter:card', input.twitterCard);
  meta('name', 'twitter:title', input.title);
  meta('name', 'twitter:description', input.description);
  meta('name', 'twitter:image', input.image);
  meta('name', 'twitter:image:alt', input.imageAlt);
  meta('name', 'twitter:site', input.twitterSite);
  meta('name', 'twitter:creator', input.twitterCreator);
  return lines.join('\n');
}
