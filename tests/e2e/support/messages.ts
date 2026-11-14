import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './env.ts';

type Messages = Record<string, string>;

function load(locale: 'en' | 'de'): Messages {
  return JSON.parse(readFileSync(join(REPO_ROOT, 'apps', 'web', 'messages', `${locale}.json`), 'utf8')) as Messages;
}

/** The web app's translation files, read from disk so the i18n spec compares against the source of truth. */
export const messages = { en: load('en'), de: load('de') };

const key = (slug: string): string => slug.replaceAll('-', '_');
export const toolNameKey = (slug: string): string => `tool_${key(slug)}_name`;
export const modeTitleKey = (slug: string, mode: string): string => `tool_${key(slug)}_mode_${key(mode)}`;

/** A translation, or a thrown error when the key is missing, so a typo cannot turn into an always-passing check. */
export function message(locale: 'en' | 'de', messageKey: string): string {
  const value = messages[locale][messageKey];
  if (value === undefined) throw new Error(`no ${locale} message "${messageKey}"`);
  return value;
}
