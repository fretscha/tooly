import { describe, expect, it } from 'vitest';
import { LOCALES, isLocale, localeCookie, localePath, localeFromParam } from './locale.ts';

describe('locales', () => {
  it('has English as the unprefixed base locale and German under /de', () => {
    expect(LOCALES).toEqual(['en', 'de']);
    expect(localePath('en', '/')).toBe('/');
    expect(localePath('en', '/codec')).toBe('/codec');
    expect(localePath('de', '/')).toBe('/de/');
    expect(localePath('de', '/codec')).toBe('/de/codec');
  });

  it('maps the optional route parameter to a locale', () => {
    expect(localeFromParam(undefined)).toBe('en');
    expect(localeFromParam('de')).toBe('de');
    expect(() => localeFromParam('fr')).toThrow(/unknown locale/);
    expect(isLocale('de')).toBe(true);
    expect(isLocale('xx')).toBe(false);
  });
});

describe('localeCookie', () => {
  it('scopes the cookie to the base path for a year', () => {
    expect(localeCookie('de', '/tools', false)).toBe('tooly_locale=de; Path=/tools/; Max-Age=31536000; SameSite=Lax');
  });

  it('uses Path=/ for an empty base and adds Secure on https', () => {
    expect(localeCookie('en', '', true)).toBe('tooly_locale=en; Path=/; Max-Age=31536000; SameSite=Lax; Secure');
  });
});
