import { describe, expect, it } from 'vitest';
import { REGEX_CHEAT_SHEET } from './cheatSheet.ts';

describe('REGEX_CHEAT_SHEET', () => {
  it('has at least 45 entries with unique snake_case ids and short meanings', () => {
    expect(REGEX_CHEAT_SHEET.length).toBeGreaterThanOrEqual(45);
    expect(new Set(REGEX_CHEAT_SHEET.map((e) => e.id)).size).toBe(REGEX_CHEAT_SHEET.length);
    for (const e of REGEX_CHEAT_SHEET) {
      expect(e.id).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(e.meaning.length).toBeLessThanOrEqual(120);
      expect(e.meaning.length).toBeGreaterThan(0);
    }
  });

  it('covers every section', () => {
    for (const section of [
      'characters',
      'classes',
      'anchors',
      'quantifiers',
      'groups',
      'lookaround',
      'flags',
      'replacement',
    ]) {
      expect(REGEX_CHEAT_SHEET.some((e) => e.section === section)).toBe(true);
    }
  });

  it('writes every complete pattern so that JavaScript compiles it', () => {
    // An entry is a template, not a pattern, when it holds the ellipsis placeholder; flags and replacement
    // strings are not patterns at all.
    const patterns = REGEX_CHEAT_SHEET.filter(
      (e) => e.section !== 'flags' && e.section !== 'replacement' && !e.syntax.includes('…'),
    );
    expect(patterns.length).toBeGreaterThan(30);
    for (const e of patterns) {
      expect(() => new RegExp(e.syntax, 'u'), e.id).not.toThrow();
    }
  });

  it('shows the six flags the tester offers, as flag entries', () => {
    const flags = REGEX_CHEAT_SHEET.filter((e) => e.section === 'flags').map((e) => e.syntax);
    for (const flag of ['i', 'm', 's', 'u', 'v', 'y']) expect(flags).toContain(flag);
  });
});
