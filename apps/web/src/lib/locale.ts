export const LOCALES = ['en', 'de'] as const;
export type Locale = (typeof LOCALES)[number];
/** Served without a prefix; every other locale lives under /<locale>/. */
export const BASE_LOCALE: Locale = 'en';

/** Same name the server reads to decide whether to redirect "/" to "/de/". */
export const LOCALE_COOKIE = 'tooly_locale';
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

/** Maps the optional `[...locale]` route parameter; an unexpected value is a build bug, so it throws. */
export function localeFromParam(param: string | undefined): Locale {
  if (param === undefined) return BASE_LOCALE;
  if (isLocale(param) && param !== BASE_LOCALE) return param;
  throw new Error(`unknown locale route parameter "${param}"`);
}

/** Path (without the base) of `path` in `locale`; `path` is the unprefixed page path and starts with "/". */
export function localePath(locale: Locale, path: string): string {
  return locale === BASE_LOCALE ? path : `/${locale}${path}`;
}

export function localeCookie(locale: Locale, base: string, secure: boolean): string {
  const parts = [`${LOCALE_COOKIE}=${locale}`, `Path=${base}/`, `Max-Age=${String(ONE_YEAR_SECONDS)}`, 'SameSite=Lax'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}
