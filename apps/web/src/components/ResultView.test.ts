import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
    const values = [...(list?.querySelectorAll('dd') ?? [])].map((dd) => dd.querySelector('span')?.textContent);
    expect(terms).toEqual(['Valid', 'Length', 'note']);
    expect(values).toEqual(['true', '42', '—']);
  });

  it('shows a null table cell as a dash, and a missing one as empty', () => {
    show({
      rows: [
        { word: 'a', count: null },
        { word: 'b', count: 2 },
      ],
    });
    const body = within(screen.getByRole('table', { name: 'Rows' }))
      .getAllByRole('row')
      .slice(1);
    expect(
      body.map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      ),
    ).toEqual([
      ['a', '—'],
      ['b', '2'],
    ]);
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
        .map((item) => item.querySelector('span')?.textContent),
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
    expect(screen.getAllByRole('listitem').map((item) => item.querySelector('span')?.textContent)).toEqual([
      'one',
      'two',
    ]);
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

describe('ResultView copy buttons', () => {
  function stubClipboard() {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    return writeText;
  }
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('offers one copy button per string value, named after the field label', async () => {
    const writeText = stubClipboard();
    show({ words: 'abc', word: 'def' });
    expect(screen.getAllByRole('button')).toHaveLength(2);
    await fireEvent.click(screen.getByRole('button', { name: 'Copy Word' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('def');
    });
    expect(screen.getByRole('button', { name: 'Copy Words' })).toBeTruthy();
  });

  it('keeps line breaks of a multi-line value, wraps it and copies it unchanged', async () => {
    const writeText = stubClipboard();
    const pem = '-----BEGIN X-----\nAAAA\n-----END X-----';
    const { container } = show({ words: pem });
    const cell = container.querySelector('dd');
    expect(cell?.textContent).toContain(pem);
    expect(cell?.querySelector('.whitespace-pre-wrap')?.textContent).toBe(pem);
    await fireEvent.click(screen.getByRole('button', { name: 'Copy Words' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(pem);
    });
  });

  it('gives no button to booleans, numbers, null or an empty string', () => {
    show({ valid: true, length: 3, note: null, word: '' });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('gives each entry of a string list a button and table cells none', async () => {
    const writeText = stubClipboard();
    show({ words: ['alpha', 'beta'], rows: [{ word: 'a' }] });
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(2);
    await fireEvent.click(buttons[1] as HTMLElement);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('beta');
    });
    expect(within(screen.getByRole('table')).queryAllByRole('button')).toHaveLength(0);
  });

  describe('value labels', () => {
    const valueLabels: Record<string, string> = { 'errors:wrong-checksum': 'Checksum is wrong' };
    const valueLabel = (key: string, value: string): string => valueLabels[`${key}:${value}`] ?? value;
    const showWithValues = (value: unknown) =>
      render(ResultView, { id: 'demo-result', value, label, valueLabel, stale: false });

    it('shows the label of a string in a list when it has one, and the raw value when it has none', () => {
      showWithValues({ errors: ['wrong-checksum', 'wrong-length'] });
      const items = within(screen.getByRole('list')).getAllByRole('listitem');
      expect(items.map((item) => item.querySelector('span')?.textContent)).toEqual([
        'Checksum is wrong',
        'wrong-length',
      ]);
    });

    it('shows the label of a string field as well, and keeps numbers and booleans as they are', () => {
      const { container } = showWithValues({ errors: 'wrong-checksum', other: 'wrong-length', count: 3, valid: true });
      const values = [...container.querySelectorAll('dd')].map((dd) => dd.querySelector('span')?.textContent);
      expect(values).toEqual(['Checksum is wrong', 'wrong-length', '3', 'true']);
    });

    it('copies the raw value of a string field, not its label', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      showWithValues({ errors: 'wrong-checksum' });
      await fireEvent.click(screen.getByRole('button'));
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledWith('wrong-checksum');
      });
    });

    it('renders markup in a string field that has no label as text', () => {
      const { container } = showWithValues({ other: '<img src=x onerror=alert(1)>' });
      expect(container.querySelector('img')).toBeNull();
      expect(container.querySelector('dd span')?.textContent).toBe('<img src=x onerror=alert(1)>');
    });

    it('renders markup in a raw value as text', () => {
      const { container } = showWithValues({ errors: ['<img src=x onerror=alert(1)>'] });
      expect(container.querySelector('img')).toBeNull();
      expect(container.querySelector('li span')?.textContent).toBe('<img src=x onerror=alert(1)>');
    });

    it('copies the raw value, not the label', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      showWithValues({ errors: ['wrong-checksum'] });
      await fireEvent.click(within(screen.getByRole('list')).getByRole('button'));
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledWith('wrong-checksum');
      });
    });
  });
});
