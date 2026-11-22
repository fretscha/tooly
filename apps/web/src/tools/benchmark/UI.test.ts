import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import UI from './UI.svelte';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/benchmark');
});

const mount = (locale: 'en' | 'de' = 'en') =>
  render(UI, { props: uiProps('benchmark', '', locale), context: toolContextEntries({ locale }) });
const names = () => screen.getAllByLabelText<HTMLInputElement>('Suite name');
const valuesFields = () => screen.getAllByLabelText<HTMLTextAreaElement>('Measured values');
const type = (field: HTMLElement, value: string) => fireEvent.input(field, { target: { value } });
const add = () => screen.getByRole('button', { name: 'Add suite' });
const removeButtons = () => screen.getAllByRole('button', { name: /^Remove/ });
const tableRows = () =>
  within(screen.getByTestId('benchmark-table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => Array.from(row.children, (cell) => cell.textContent));
const pane = (label: string) => screen.getByLabelText<HTMLTextAreaElement>(label);

describe('Benchmark builder UI', () => {
  it('starts with two empty suites and no table', () => {
    mount();
    expect(names()).toHaveLength(2);
    expect(screen.queryByTestId('benchmark-table')).toBeNull();
    expect(screen.getByText('Enter values for at least one suite to see the comparison.')).toBeTruthy();
  });

  it('shows the comparison live as values are typed, sorted by mean', async () => {
    mount();
    await type(names()[0] as HTMLElement, 'slow');
    await type(valuesFields()[0] as HTMLElement, '20 20');
    await type(names()[1] as HTMLElement, 'fast');
    await type(valuesFields()[1] as HTMLElement, '10, 12;14');
    expect(tableRows()).toEqual([
      ['1', 'fast', '3', '12', '4', '1x'],
      ['2', 'slow', '2', '20', '0', '1.6667x'],
    ]);
    await type(valuesFields()[1] as HTMLElement, '40');
    expect(tableRows().map((row) => row[1])).toEqual(['slow', 'fast']);
  });

  it('has a header row with a column header for each column, and the unit shows in the mean', async () => {
    mount();
    await type(valuesFields()[0] as HTMLElement, '5');
    await type(screen.getByLabelText('Unit (optional)'), 'ms');
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Position',
      'Suite',
      'Samples',
      'Mean',
      'Variance',
      'Ratio',
    ]);
    expect(tableRows()).toEqual([['1', 'Suite 1', '1', '5 ms', '0', '1x']]);
  });

  it('names an unnamed suite by its number', async () => {
    mount();
    await type(valuesFields()[1] as HTMLElement, '3');
    expect(tableRows()[0]?.[1]).toBe('Suite 2');
  });

  it('marks a field with how many tokens were ignored, tied to the field', async () => {
    mount();
    const field = valuesFields()[0] as HTMLElement;
    await type(field, '1 2 x 1e3 4');
    const note = screen.getByText('2 values ignored');
    expect(field.getAttribute('aria-describedby')?.split(' ')).toContain(note.id);
    expect(valuesFields()[1]?.getAttribute('aria-describedby') ?? '').not.toContain(note.id);
    await type(field, '1 x');
    expect(screen.getByText('1 value ignored')).toBeTruthy();
    await type(field, '1 2');
    expect(screen.queryByText(/ignored/)).toBeNull();
  });

  it('limits a name to 60 characters, the unit to 20 and a values field to 10,000', () => {
    mount();
    expect(names()[0]?.maxLength).toBe(60);
    expect(screen.getByLabelText<HTMLInputElement>('Unit (optional)').maxLength).toBe(20);
    expect(valuesFields()[0]?.maxLength).toBe(10_000);
  });

  it('ignores what exceeds the limits even if a field was filled past them', async () => {
    mount();
    await type(names()[0] as HTMLElement, 'n'.repeat(80));
    await type(valuesFields()[0] as HTMLElement, `1 ${' '.repeat(10_000)}2`);
    await type(screen.getByLabelText('Unit (optional)'), 'u'.repeat(30));
    expect(tableRows()[0]?.[1]).toBe('n'.repeat(60));
    expect(tableRows()[0]?.[2]).toBe('1');
    expect(tableRows()[0]?.[3]).toBe(`1 ${'u'.repeat(20)}`);
  });

  it('adds suites up to 20, then disables Add, and moves focus to the new name field', async () => {
    mount();
    for (let count = 2; count < 20; count += 1) {
      await fireEvent.click(add());
      await waitFor(() => {
        expect(document.activeElement).toBe(names().at(-1));
      });
    }
    expect(names()).toHaveLength(20);
    expect((add() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('At most 20 suites.')).toBeTruthy();
    expect(screen.getAllByRole('group')).toHaveLength(20);
  });

  it('removes suites down to one, then disables Remove', async () => {
    mount();
    await fireEvent.click(removeButtons()[0] as HTMLElement);
    expect(names()).toHaveLength(1);
    expect((removeButtons()[0] as HTMLButtonElement).disabled).toBe(true);
  });

  it('names the suite in the accessible name of its Remove button', async () => {
    mount();
    await type(names()[0] as HTMLElement, 'alpha');
    expect(removeButtons().map((button) => button.getAttribute('aria-label'))).toEqual([
      'Remove alpha',
      'Remove Suite 2',
    ]);
  });

  it("removes the right suite and keeps the others' text", async () => {
    mount();
    await fireEvent.click(add());
    await type(names()[0] as HTMLElement, 'a');
    await type(names()[1] as HTMLElement, 'b');
    await type(names()[2] as HTMLElement, 'c');
    await fireEvent.click(screen.getByRole('button', { name: 'Remove b' }));
    expect(names().map((field) => field.value)).toEqual(['a', 'c']);
  });

  it('moves focus to the suite that took the place of a removed one, or the one before when it was the last', async () => {
    mount();
    await fireEvent.click(add());
    await type(names()[0] as HTMLElement, 'a');
    await type(names()[1] as HTMLElement, 'b');
    await type(names()[2] as HTMLElement, 'c');
    await fireEvent.click(screen.getByRole('button', { name: 'Remove b' }));
    await waitFor(() => {
      expect(document.activeElement).toBe(names()[1]);
    });
    expect((document.activeElement as HTMLInputElement).value).toBe('c');
    await fireEvent.click(screen.getByRole('button', { name: 'Remove c' }));
    await waitFor(() => {
      expect(document.activeElement).toBe(names()[0]);
    });
    expect((document.activeElement as HTMLInputElement).value).toBe('a');
    expect(document.activeElement).not.toBe(document.body);
  });

  it('shows the two exports as text, each with a copy button that copies it', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    mount();
    await type(names()[0] as HTMLElement, 'A');
    await type(valuesFields()[0] as HTMLElement, '10 12 14');
    await type(screen.getByLabelText('Unit (optional)'), 'ms');
    const markdown = pane('Markdown table');
    const list = pane('Bullet list');
    expect(markdown.readOnly).toBe(true);
    expect(markdown.value).toBe(
      '| Position | Suite | Samples | Mean | Variance | Ratio |\n| --- | --- | --- | --- | --- | --- |\n| 1 | A | 3 | 12 ms | 4 | 1x |',
    );
    expect(list.value).toBe('- 1. A: mean 12 ms, variance 4, 3 samples, 1x');
    for (const [field, expected] of [
      [markdown, markdown.value],
      [list, list.value],
    ] as const) {
      writeText.mockClear();
      const container = field.closest<HTMLElement>('[data-stale]') as HTMLElement;
      await fireEvent.click(within(container).getByRole('button', { name: 'Copy' }));
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledWith(expected);
      });
    }
  });

  it('leaves the Markdown export empty and the Copy button off while there is nothing to copy', () => {
    mount();
    expect(pane('Markdown table').value).toBe('');
    const container = pane('Markdown table').closest<HTMLElement>('[data-stale]');
    expect(container?.querySelector<HTMLButtonElement>('button')?.disabled).toBe(true);
  });

  it('shows a name with markup as text, in the table and in the exports', async () => {
    const { container } = mount();
    await type(names()[0] as HTMLElement, '<b>bold</b>');
    await type(valuesFields()[0] as HTMLElement, '1');
    expect(tableRows()[0]?.[1]).toBe('<b>bold</b>');
    expect(container.querySelector('b')).toBeNull();
    expect(pane('Bullet list').value).toBe('- 1. <b>bold</b>: mean 1, variance 0, 1 samples, 1x');
  });

  it('never shows Infinity or NaN, however large the values', async () => {
    mount();
    await type(valuesFields()[0] as HTMLElement, '10000000000000000 -10000000000000000 1'.padEnd(300, '0'));
    await type(valuesFields()[1] as HTMLElement, '10000000000000000 -10000000000000000 10000000000000000');
    expect(document.body.textContent).not.toMatch(/Infinity|NaN/);
    expect(pane('Markdown table').value).not.toMatch(/Infinity|NaN/);
  });

  it('stores nothing and puts nothing in the URL or the hash', async () => {
    mount();
    await type(names()[0] as HTMLElement, 'secret name');
    await type(valuesFields()[0] as HTMLElement, '1 2 3');
    await fireEvent.click(add());
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
    expect(location.search).toBe('');
    expect(location.hash).toBe('');
  });

  it('says on the German page that the export headings stay English, and not on the English page', () => {
    const english = mount();
    expect(screen.queryByText(/headings of the exports/)).toBeNull();
    english.unmount();
    mount('de');
    expect(
      screen.getByText('Die Überschriften der Exporte bleiben englisch, weil sie in READMEs eingefügt werden.'),
    ).toBeTruthy();
    expect(screen.getAllByLabelText('Name der Messreihe')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Messreihe hinzufügen' })).toBeTruthy();
  });

  it('keeps the exports English on the German page: a nameless suite is "Suite 1" there', async () => {
    mount('de');
    await type(screen.getAllByLabelText('Messwerte')[0] as HTMLElement, '5');
    expect(tableRows()[0]?.[1]).toBe('Messreihe 1');
    expect(pane('Markdown-Tabelle').value).toContain('| 1 | Suite 1 | 1 | 5 | 0 | 1x |');
    expect(pane('Aufzählung').value).toBe('- 1. Suite 1: mean 5, variance 0, 1 samples, 1x');
  });

  it("names each export pane's toolbar after the pane, so the two Copy buttons can be told apart", () => {
    mount();
    for (const label of ['Markdown table', 'Bullet list']) {
      const toolbar = screen.getByRole('toolbar', { name: `Output actions: ${label}` });
      expect(within(toolbar).getByRole('button', { name: 'Copy' })).toBeTruthy();
    }
  });
});
