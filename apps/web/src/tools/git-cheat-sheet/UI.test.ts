import { readFileSync } from 'node:fs';
import { registry } from '@tooly/tools';
import { createFixedDeps } from '@tooly/tools/testing';
import * as v from 'valibot';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import UI from './UI.svelte';

const mode = registry.getTool('git-cheat-sheet')?.modes[0];
if (mode === undefined) throw new Error('the git-cheat-sheet tool has no mode');
const { entries: GIT_CHEAT_SHEET } = (await mode.run(v.parse(mode.input, {}), createFixedDeps())) as {
  entries: { id: string; description: string }[];
};

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/git-cheat-sheet');
});

describe('Git cheat sheet UI', () => {
  it('lists the commands by section, each with a description and a copy button', async () => {
    render(UI, { props: uiProps('git-cheat-sheet'), context: toolContextEntries() });
    expect(await screen.findByRole('heading', { name: 'Branches' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Undoing' })).toBeTruthy();
    expect(screen.getByText('git switch -c <name>')).toBeTruthy();
    expect(screen.getByText('Switch to an existing branch.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Copy / })).toHaveLength(GIT_CHEAT_SHEET.length);
  });

  it('shows German descriptions on the German page', async () => {
    render(UI, { props: uiProps('git-cheat-sheet', '', 'de'), context: toolContextEntries({ locale: 'de' }) });
    expect(await screen.findByText('Wechselt zu einem vorhandenen Branch.')).toBeTruthy();
    expect(screen.queryByText('Switch to an existing branch.')).toBeNull();
  });

  it('narrows the commands by what is typed', async () => {
    render(UI, { props: uiProps('git-cheat-sheet'), context: toolContextEntries() });
    await screen.findByText('git init');
    await fireEvent.input(screen.getByLabelText('Filter'), { target: { value: 'stash pop' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    await fireEvent.input(screen.getByLabelText('Filter'), { target: { value: 'zzzz' } });
    expect(screen.getByText('Nothing matches the filter.')).toBeTruthy();
  });

  it('puts nothing in the URL', async () => {
    render(UI, { props: uiProps('git-cheat-sheet'), context: toolContextEntries() });
    await screen.findByText('git init');
    await fireEvent.input(screen.getByLabelText('Filter'), { target: { value: 'stash' } });
    expect(location.search).toBe('');
  });
});

describe('git cheat sheet messages', () => {
  const catalogue = (locale: string) =>
    JSON.parse(readFileSync(`${import.meta.dirname}/../../../messages/${locale}.json`, 'utf8')) as Record<
      string,
      string
    >;

  it.each(['en', 'de'])('has a description for every entry in %s.json', (locale) => {
    const messages = catalogue(locale);
    expect(
      GIT_CHEAT_SHEET.filter((entry) => !messages[`tool_git_cheat_sheet_sheet_${entry.id}`]).map((e) => e.id),
    ).toEqual([]);
  });

  it('keeps the English message equal to the entry text, and the German one different', () => {
    const en = catalogue('en');
    const de = catalogue('de');
    for (const entry of GIT_CHEAT_SHEET) {
      const key = `tool_git_cheat_sheet_sheet_${entry.id}`;
      expect(en[key], key).toBe(entry.description);
      expect(de[key], key).not.toBe(entry.description);
    }
  });
});
