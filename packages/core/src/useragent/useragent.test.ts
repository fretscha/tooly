import { describe, expect, it } from 'vitest';
import { parseUserAgent } from './useragent.ts';

const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1';

describe('parseUserAgent', () => {
  it('reads a desktop Chrome user agent', () => {
    expect(parseUserAgent(CHROME)).toEqual({
      browserName: 'Chrome',
      browserVersion: '120.0.0.0',
      engineName: 'Blink',
      engineVersion: '',
      osName: 'Windows',
      osVersion: 'NT 10.0',
      osVersionName: '10',
      platformType: 'desktop',
      platformVendor: '',
      platformModel: '',
    });
  });

  it('reads a mobile Safari user agent', () => {
    expect(parseUserAgent(IPHONE)).toMatchObject({
      browserName: 'Safari',
      browserVersion: '17.1',
      engineName: 'WebKit',
      engineVersion: '605.1.15',
      osName: 'iOS',
      platformType: 'mobile',
      platformVendor: 'Apple',
      platformModel: 'iPhone',
    });
  });

  it('reads a Firefox user agent', () => {
    expect(parseUserAgent('Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0')).toMatchObject({
      browserName: 'Firefox',
      osName: 'Linux',
      engineName: 'Gecko',
    });
  });

  it('answers empty strings for a user agent the library does not know', () => {
    const result = parseUserAgent('curl/8.4.0');
    expect(Object.keys(result)).toHaveLength(10);
    expect(Object.values(result).every((value) => value === '')).toBe(true);
  });

  it('rejects text that is empty after trimming', () => {
    expect(() => parseUserAgent('   ')).toThrow(
      expect.objectContaining({ code: 'invalid-user-agent', field: 'userAgent' }),
    );
  });

  it('turns a library failure into a fixed error that carries no cause', () => {
    // A non-string reaches the library's own type check, whose message is not ours to pass on.
    let caught: unknown;
    try {
      parseUserAgent(42 as unknown as string);
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ code: 'invalid-user-agent', field: 'userAgent' });
    expect((caught as Error).cause).toBeUndefined();
  });
});
