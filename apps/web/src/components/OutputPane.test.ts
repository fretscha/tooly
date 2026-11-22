import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { toolContextEntries } from '../lib/toolContext.ts';
import OutputPane from './OutputPane.svelte';

describe('OutputPane toolbar', () => {
  it('is named after the pane, so two panes on a page have different Copy buttons', () => {
    render(OutputPane, {
      props: { id: 'one', label: 'Markdown table', text: 'a', filename: 'a.md' },
      context: toolContextEntries(),
    });
    render(OutputPane, {
      props: { id: 'two', label: 'Bullet list', text: 'b', filename: 'b.txt' },
      context: toolContextEntries(),
    });
    const toolbars = screen.getAllByRole('toolbar').map((toolbar) => toolbar.getAttribute('aria-label'));
    expect(toolbars).toEqual(['Output actions: Markdown table', 'Output actions: Bullet list']);
    const first = screen.getByRole('toolbar', { name: 'Output actions: Markdown table' });
    expect(within(first).getByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(within(first).getByRole('button', { name: 'Wrap lines' })).toBeTruthy();
  });

  it('still matches the old name by substring, as the layout spec looks it up', () => {
    render(OutputPane, {
      props: { id: 'one', label: 'Output', text: 'a', filename: 'a.txt' },
      context: toolContextEntries(),
    });
    expect(screen.getByRole('toolbar', { name: /Output actions/ })).toBeTruthy();
  });

  it('is named with the bare translated name, without a trailing colon, when the label is empty', () => {
    render(OutputPane, {
      props: { id: 'one', label: '', text: 'a', filename: 'a.txt' },
      context: toolContextEntries(),
    });
    expect(screen.getByRole('toolbar').getAttribute('aria-label')).toBe('Output actions');
  });
});
