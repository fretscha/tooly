import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import UI from './UI.svelte';

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/diff');
});

const type = (label: string, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });

describe('Diff UI', () => {
  it('text mode lists added and removed lines with markers and offers the patch', async () => {
    render(UI, { props: uiProps('diff', 'mode=text'), context: toolContextEntries() });
    await type('Before', 'a\nb\nc\n');
    await type('After', 'a\nx\nc\n');
    const list = await screen.findByTestId('change-list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.getAttribute('data-kind'))).toEqual(['equal', 'removed', 'added', 'equal']);
    expect(rows[1]?.textContent).toContain('-');
    expect(rows[2]?.textContent).toContain('+');
    expect(screen.getByTestId('diff-summary').textContent).toBe('1 added, 1 removed');
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Unified patch').value).toMatch(/^-b$/m);
    });
  });

  it('text mode shows "No differences" for equal texts and keeps the granularity in the URL', async () => {
    render(UI, { props: uiProps('diff', 'mode=text&granularity=word'), context: toolContextEntries() });
    expect(screen.getByLabelText<HTMLSelectElement>('Compare by').value).toBe('word');
    await type('Before', 'same');
    await type('After', 'same');
    expect(await screen.findByText('No differences')).toBeTruthy();
    expect(location.search).toBe('?granularity=word');
  });

  it('text mode reports texts that differ too much', async () => {
    render(UI, { props: uiProps('diff', 'mode=text&granularity=char'), context: toolContextEntries() });
    await type('Before', 'a'.repeat(2500));
    await type('After', 'b'.repeat(2500));
    expect(await screen.findByText(/Error:/)).toBeTruthy();
    expect(screen.getByTestId('tool-error').textContent).toMatch(/differ too much/);
  });

  it('json mode shows a table of changes that keeps big integers', async () => {
    render(UI, { props: uiProps('diff', 'mode=json'), context: toolContextEntries() });
    await type('Before', '{"a":1,"c":9223372036854775807}');
    await type('After', '{"a":1,"c":9223372036854775808,"d":null}');
    const table = await screen.findByTestId('json-changes');
    const cells = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent.trim()),
      );
    expect(cells).toEqual([
      ['/c', '~ Changed', '9223372036854775807', '9223372036854775808'],
      ['/d', '+ Added', '', 'null'],
    ]);
  });

  it('json mode says "No differences" for equal documents and names the invalid side', async () => {
    render(UI, { props: uiProps('diff', 'mode=json'), context: toolContextEntries() });
    await type('Before', '{"a":1,"b":2}');
    await type('After', '{"b":2.0,"a":1}');
    expect(await screen.findByText('No differences')).toBeTruthy();
    await type('Before', '{');
    await waitFor(() => {
      expect(screen.getByLabelText('Before').getAttribute('aria-invalid')).toBe('true');
    });
    expect(screen.getByLabelText('After').getAttribute('aria-invalid')).toBeNull();
  });
});
