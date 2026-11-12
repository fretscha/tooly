import * as v from 'valibot';
import { readStored, removeStored, writeStored } from './storage.ts';

/**
 * Keep in sync with public/theme.js, which applies the stored choice before first paint. "system" is stored as
 * an absent key, and leaves data-theme unset so daisyUI's prefers-color-scheme rule decides (and follows OS changes).
 */
export const THEME_KEY = 'tooly:theme';
export const THEME_CHOICES = ['system', 'light', 'dark'] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

const StoredTheme = v.picklist(['light', 'dark']);

export function readThemeChoice(): ThemeChoice {
  return readStored<ThemeChoice>(THEME_KEY, StoredTheme, 'system');
}

export function nextTheme(choice: ThemeChoice): ThemeChoice {
  const index = THEME_CHOICES.indexOf(choice);
  return THEME_CHOICES[(index + 1) % THEME_CHOICES.length] ?? 'system';
}

export function applyTheme(choice: ThemeChoice, root: HTMLElement = document.documentElement): void {
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.dataset['theme'] = choice;
}

export function setThemeChoice(choice: ThemeChoice): void {
  if (choice === 'system') removeStored(THEME_KEY);
  else writeStored(THEME_KEY, choice);
  applyTheme(choice);
}
