// Erasable TypeScript without imports: used by scripts/vendor-scalar.ts and by the server tests.

export interface Banner {
  /** Offsets of the whole comment in the scanned string. */
  start: number;
  end: number;
  /** The comment's text with the comment markers and line decoration removed. */
  text: string;
}

const MAX_BANNER_LENGTH = 2000;
const LICENCE_WORD = /licen[sc]e/i;

/**
 * Licence banners that a bundler preserved in minified code. Every `/*` is examined on its own with a bounded
 * look-ahead, so a stray `/*` inside a string cannot swallow the banners that come after it. A real comment never
 * contains another `/*`, which is why a candidate that does is skipped: its inner start is examined separately.
 */
export function scanBanners(source: string): Banner[] {
  const banners: Banner[] = [];
  const seen = new Set<string>();
  for (let start = source.indexOf('/*'); start !== -1; start = source.indexOf('/*', start + 1)) {
    const close = source.indexOf('*/', start + 2);
    if (close === -1 || close - start > MAX_BANNER_LENGTH) continue;
    const body = source.slice(start + 2, close);
    if (body.includes('/*') || !LICENCE_WORD.test(body)) continue;
    const text = body
      .replace(/^[!*]/, '')
      .split('\n')
      .map((line) => line.replace(/^\s*\*\s?/, '').trim())
      .filter((line) => line !== '')
      .join('\n');
    if (seen.has(text)) continue;
    seen.add(text);
    banners.push({ start, end: close + 2, text });
  }
  return banners;
}

/** Offsets of `@license` markers that lie outside every banner, i.e. that the scan would silently have missed. */
export function uncoveredLicenseMarkers(source: string, banners: Banner[]): number[] {
  const missing: number[] = [];
  for (let at = source.indexOf('@license'); at !== -1; at = source.indexOf('@license', at + 1)) {
    if (!banners.some((banner) => at >= banner.start && at < banner.end)) missing.push(at);
  }
  return missing;
}
