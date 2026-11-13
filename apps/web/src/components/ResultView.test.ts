import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import ResultView from './ResultView.svelte';

const labels: Record<string, string> = { valid: 'Valid', length: 'Length', words: 'Words', rows: 'Rows', word: 'Word' };
const label = (key: string): string => labels[key] ?? key;

function show(value: unknown, stale = false) {
  return render(ResultView, { id: 'demo-result', value, label, stale });
}

describe('ResultView', () => {
  it('shows scalar fields as a definition list with their labels', () => {
    const { container } = show({ valid: true, length: 42, note: null });
    const list = container.querySelector('dl');
    expect(list).not.toBeNull();
    const terms = [...(list?.querySelectorAll('dt') ?? [])].map((dt) => dt.textContent);
    const values = [...(list?.querySelectorAll('dd') ?? [])].map((dd) => dd.textContent);
    expect(terms).toEqual(['Valid', 'Length', 'note']);
    expect(values).toEqual(['true', '42', 'null']);
  });

  it('leaves out fields whose value is undefined instead of failing', () => {
    const { container } = show({ valid: true, missing: undefined });
    expect([...container.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(['Valid']);
    expect(screen.queryByLabelText('missing')).toBeNull();
  });

  it('shows an array of strings as a labelled list', () => {
    show({ words: ['alpha', 'beta'] });
    const list = screen.getByRole('list', { name: 'Words' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['alpha', 'beta']);
  });

  it('shows an array of flat objects as a table with a header row', () => {
    show({
      rows: [
        { word: 'a', count: 1 },
        { word: 'b', count: 2, extra: true },
      ],
    });
    const table = screen.getByRole('table', { name: 'Rows' });
    const [header, ...body] = within(table).getAllByRole('row');
    expect(
      within(header as HTMLElement)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Word', 'count', 'extra']);
    expect(
      body.map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      ),
    ).toEqual([
      ['a', '1', ''],
      ['b', '2', 'true'],
    ]);
  });

  it('shows anything else as indented JSON in an output pane', () => {
    show({ nested: { a: { b: [1, 2] } }, mixed: [1, 'x'] });
    expect(screen.getByLabelText<HTMLTextAreaElement>('nested').value).toBe(
      JSON.stringify({ a: { b: [1, 2] } }, null, 2),
    );
    expect(screen.getByLabelText<HTMLTextAreaElement>('mixed').value).toBe(JSON.stringify([1, 'x'], null, 2));
  });

  it('shows a result that is not an object by the same rules', () => {
    show(['one', 'two']);
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['one', 'two']);
  });

  it('renders every value as text, never as HTML', () => {
    const markup = '<img src=x onerror="alert(1)"><b>bold</b>';
    const { container } = show({ valid: markup, words: [markup], rows: [{ word: markup }] });
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getAllByText(markup)).toHaveLength(3);
  });

  it('marks an outdated result', () => {
    const { container } = show({ valid: true }, true);
    expect(container.querySelector('[data-stale="true"]')).not.toBeNull();
    expect(screen.getByText('Outdated: this output belongs to an earlier input.')).toBeTruthy();
  });
});
