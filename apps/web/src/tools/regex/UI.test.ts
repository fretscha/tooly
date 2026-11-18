import { readFileSync } from 'node:fs';
import { registry } from '@tooly/tools';
import { createFixedDeps } from '@tooly/tools/testing';
import * as v from 'valibot';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import RegexUI from './UI.svelte';

const sheetMode = registry.getTool('regex')?.modes.find((mode) => mode.id === 'cheat-sheet');
if (sheetMode === undefined) throw new Error('the regex tool has no cheat-sheet mode');
const { entries: REGEX_CHEAT_SHEET } = (await sheetMode.run(v.parse(sheetMode.input, {}), createFixedDeps())) as {
  entries: { id: string; meaning: string }[];
};

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/regex');
});

const marked = () => screen.getByTestId('regex-highlight');
const fill = async (pattern: string, text: string) => {
  await fireEvent.input(screen.getByLabelText('Pattern'), { target: { value: pattern } });
  await fireEvent.input(screen.getByLabelText('Text'), { target: { value: text } });
};

describe('Regex test view', () => {
  it('marks exactly the matched ranges and lists the matches', async () => {
    render(RegexUI, { props: uiProps('regex'), context: toolContextEntries() });
    await fill('a|b', 'xaybz');
    await waitFor(() => {
      expect([...marked().querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual(['a', 'b']);
    });
    expect(marked().textContent).toBe('xaybz');
    expect(screen.getByText('2 matches')).toBeTruthy();
    const rows = within(screen.getByRole('table', { name: 'Match list' })).getAllByRole('row');
    expect(rows.map((row) => row.textContent)).toEqual(['PositionMatchGroups', '1a', '3b']);
  });

  it('alternates two styles on adjacent matches and shows an empty match as a marker', async () => {
    render(RegexUI, { props: uiProps('regex'), context: toolContextEntries() });
    await fill('a|b|(?=c)', 'abc');
    await waitFor(() => {
      expect(marked().querySelectorAll('mark')).toHaveLength(3);
    });
    const marks = [...marked().querySelectorAll('mark')];
    expect(marks.map((mark) => mark.dataset['style'])).toEqual(['a', 'b', 'empty']);
    expect(marks[2]?.textContent).toBe('');
    expect(marked().textContent).toBe('abc');
  });

  it('renders text that looks like HTML as text', async () => {
    const { container } = render(RegexUI, { props: uiProps('regex'), context: toolContextEntries() });
    const html = '<img src=x onerror=alert(1)>';
    await fill('img', html);
    await waitFor(() => {
      expect(marked().querySelectorAll('mark')).toHaveLength(1);
    });
    expect(marked().textContent).toBe(html);
    expect(container.querySelector('img')).toBeNull();
  });

  it('applies the flags, and remembers them in the URL and in storage', async () => {
    render(RegexUI, { props: uiProps('regex'), context: toolContextEntries() });
    await fill('A', 'aA');
    await waitFor(() => {
      expect(screen.getByText('1 match')).toBeTruthy();
    });
    await fireEvent.click(screen.getByLabelText(/^i: ignore case/));
    await waitFor(() => {
      expect(screen.getByText('2 matches')).toBeTruthy();
    });
    expect(location.search).toBe('?flags=i');
    await waitFor(() => {
      expect(localStorage.getItem('tooly:tool:regex')).toBe('{"mode":"test","fields":{"test":{"flags":["i"]}}}');
    });
  });

  it('restores the flags from the URL', () => {
    render(RegexUI, { props: uiProps('regex', 'flags=i,m'), context: toolContextEntries() });
    expect(screen.getByLabelText<HTMLInputElement>(/^i: ignore case/).checked).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>(/^m: /).checked).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>(/^s: /).checked).toBe(false);
  });

  it('says so when the list is cut at 1,000 matches', async () => {
    render(RegexUI, { props: uiProps('regex'), context: toolContextEntries() });
    await fill('a', 'a'.repeat(1_200));
    expect(await screen.findByText('1,000 matches')).toBeTruthy();
    expect(screen.getByText('Only the first 1,000 matches are listed; the text has more.')).toBeTruthy();
  });

  it('reports an invalid pattern next to the field, with the fixed message', async () => {
    render(RegexUI, { props: uiProps('regex'), context: toolContextEntries() });
    await fill('(', 'abc');
    await waitFor(() => {
      expect(document.getElementById('regex-pattern-error')?.textContent).toBe(
        'The pattern is not a valid regular expression.',
      );
    });
    expect(screen.getByLabelText('Pattern').getAttribute('aria-invalid')).toBe('true');
  });

  it('reports flags that cannot be combined', async () => {
    render(RegexUI, { props: uiProps('regex', 'flags=u,v'), context: toolContextEntries() });
    await fill('a', 'a');
    expect(await screen.findByText('The flags cannot be combined.')).toBeTruthy();
  });

  it('shortens what the match table shows when its text is too long for the page, and says so', async () => {
    render(RegexUI, { props: uiProps('regex'), context: toolContextEntries() });
    // 1,000 matches whose group repeats the rest of the text: about 2.5 million characters in full.
    await fill('(?=(.*))', 'a'.repeat(3_000));
    const table = await screen.findByRole('table', { name: 'Match list' });
    expect(await screen.findByText(/too long to show in full/)).toBeTruthy();
    expect(table.textContent.length).toBeLessThan(250_000);
    expect(table.textContent).toContain('a…');
  });

  it('limits the group cells of the match table and says how many matches it leaves out', async () => {
    render(RegexUI, { props: uiProps('regex'), context: toolContextEntries() });
    await fill('()'.repeat(500), 'a'.repeat(1_000));
    const table = await screen.findByRole('table', { name: 'Match list' });
    expect(await screen.findByText(/more matches are not shown/)).toBeTruthy();
    // 500 groups per match: four matches fill the 2,000 cells, and 996 of the 1,000 are left out.
    expect(table.querySelectorAll('li')).toHaveLength(2_000);
    expect(screen.getByText('996 more matches are not shown in the list.')).toBeTruthy();
    expect(screen.queryByText(/too long to show in full/)).toBeNull();
  });

  it('shows the whole match table, without the note, when it is short', async () => {
    render(RegexUI, { props: uiProps('regex'), context: toolContextEntries() });
    await fill('(b+)', 'abbc');
    const table = await screen.findByRole('table', { name: 'Match list' });
    await waitFor(() => {
      expect(table.textContent).toContain('bb');
    });
    expect(screen.queryByText(/too long to show in full/)).toBeNull();
  });

  it('shows a groups column with named, numbered and absent groups', async () => {
    render(RegexUI, { props: uiProps('regex'), context: toolContextEntries() });
    await fill('(?<y>\\d+)-(x)?', '12-');
    const table = await screen.findByRole('table', { name: 'Match list' });
    await waitFor(() => {
      expect(table.textContent).toContain('y');
    });
    expect(table.textContent).toContain('12');
    expect(table.textContent).toContain('did not take part');
  });
});

describe('Regex cheat sheet view', () => {
  it('lists the entries by section, with syntax and meaning', async () => {
    render(RegexUI, { props: uiProps('regex', 'mode=cheat-sheet'), context: toolContextEntries() });
    expect(await screen.findByRole('heading', { name: 'Quantifiers' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Lookaround' })).toBeTruthy();
    expect(screen.getByText('Zero or more of the preceding item.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Copy / }).length).toBe(REGEX_CHEAT_SHEET.length);
  });

  it('shows German meanings on the German page', async () => {
    render(RegexUI, {
      props: uiProps('regex', 'mode=cheat-sheet', 'de'),
      context: toolContextEntries({ locale: 'de' }),
    });
    expect(await screen.findByText('Null oder mehr des vorangehenden Elements.')).toBeTruthy();
    expect(screen.queryByText('Zero or more of the preceding item.')).toBeNull();
  });
});

describe('cheat sheet messages', () => {
  const catalogue = (locale: string) =>
    JSON.parse(readFileSync(`${import.meta.dirname}/../../../messages/${locale}.json`, 'utf8')) as Record<
      string,
      string
    >;

  it.each(['en', 'de'])('has a meaning for every entry in %s.json', (locale) => {
    const messages = catalogue(locale);
    const missing = REGEX_CHEAT_SHEET.filter((entry) => !messages[`tool_regex_sheet_${entry.id}`]).map((e) => e.id);
    expect(missing).toEqual([]);
  });

  it('keeps the English message equal to the entry text, and the German one different', () => {
    const en = catalogue('en');
    const de = catalogue('de');
    for (const entry of REGEX_CHEAT_SHEET) {
      expect(en[`tool_regex_sheet_${entry.id}`], entry.id).toBe(entry.meaning);
      expect(de[`tool_regex_sheet_${entry.id}`], entry.id).not.toBe(entry.meaning);
    }
  });

  it('never holds a brace, which a message would read as a placeholder', () => {
    for (const entry of REGEX_CHEAT_SHEET) expect(entry.meaning, entry.id).not.toMatch(/[{}]/);
  });
});
