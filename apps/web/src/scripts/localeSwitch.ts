import { BASE } from '../lib/config.ts';
import { isLocale, localeCookie } from '../lib/locale.ts';

/**
 * Remembers the language a visitor picks with the switcher link, so the server's "/" → "/de/" redirect for
 * DEFAULT_LOCALE=de respects it. The link itself navigates; this only sets the cookie on the way out.
 */
document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target.closest('a[data-locale-switch]') : null;
  if (!(target instanceof HTMLAnchorElement)) return;
  const locale = target.dataset['localeSwitch'] ?? '';
  if (!isLocale(locale)) return;
  // The only cookie the web app writes (ESLint allows document.cookie in this file alone).
  document.cookie = localeCookie(locale, BASE, window.location.protocol === 'https:');
});
