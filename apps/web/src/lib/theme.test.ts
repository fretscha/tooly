import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_KEY, applyTheme, nextTheme, readThemeChoice, setThemeChoice } from './theme.ts';

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('theme', () => {
  it('cycles system → light → dark → system', () => {
    expect(nextTheme('system')).toBe('light');
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('system');
  });

  it('reads the stored choice and defaults to system', () => {
    expect(readThemeChoice()).toBe('system');
    localStorage.setItem(THEME_KEY, '"dark"');
    expect(readThemeChoice()).toBe('dark');
    localStorage.setItem(THEME_KEY, '"purple"');
    expect(readThemeChoice()).toBe('system');
  });

  it('sets data-theme for explicit choices and removes it for system', () => {
    const root = document.documentElement;
    applyTheme('dark', root);
    expect(root.dataset['theme']).toBe('dark');
    applyTheme('system', root);
    expect(root.hasAttribute('data-theme')).toBe(false);
  });

  it('persists explicit choices and forgets the key for system', () => {
    setThemeChoice('light');
    expect(localStorage.getItem(THEME_KEY)).toBe('"light"');
    expect(document.documentElement.dataset['theme']).toBe('light');
    setThemeChoice('system');
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });
});
