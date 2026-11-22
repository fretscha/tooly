import { describe, expect, test } from 'vitest';
import { GIT_CHEAT_SHEET } from './gitSheet.ts';

const SECTIONS = ['setup', 'start', 'changes', 'branches', 'merge', 'remote', 'inspect', 'undo', 'stash', 'tags'];

describe('GIT_CHEAT_SHEET', () => {
  test('has 40 to 60 entries with unique ids', () => {
    expect(GIT_CHEAT_SHEET.length).toBeGreaterThanOrEqual(40);
    expect(GIT_CHEAT_SHEET.length).toBeLessThanOrEqual(60);
    expect(new Set(GIT_CHEAT_SHEET.map((entry) => entry.id)).size).toBe(GIT_CHEAT_SHEET.length);
  });

  test('every entry is a git command with a snake_case id and a short description', () => {
    for (const entry of GIT_CHEAT_SHEET) {
      expect(entry.command, entry.id).toMatch(/^git /);
      expect(entry.id).toMatch(/^[a-z0-9_]+$/);
      expect(entry.description.length, entry.id).toBeLessThanOrEqual(120);
      expect(entry.description.length, entry.id).toBeGreaterThan(10);
      expect(entry.description, entry.id).not.toMatch(/[{}]/);
    }
  });

  test('uses every section, in the order of the sheet', () => {
    const used = GIT_CHEAT_SHEET.map((entry) => entry.section);
    expect(new Set(used)).toEqual(new Set(SECTIONS));
    expect(SECTIONS.map((section) => used.indexOf(section as never))).toEqual(
      [...SECTIONS.map((section) => used.indexOf(section as never))].sort((a, b) => a - b),
    );
  });

  test('does not use the deprecated checkout forms', () => {
    for (const entry of GIT_CHEAT_SHEET) expect(entry.command, entry.id).not.toMatch(/^git checkout /);
  });
});
