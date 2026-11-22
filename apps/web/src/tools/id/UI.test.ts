import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import IdUI from './UI.svelte';

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/id');
});

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const listItems = () => within(screen.getByRole('list', { name: 'Generated IDs' })).queryAllByRole('listitem');

describe('ID UI', () => {
  it('generates on first load and on click, not while typing the count', async () => {
    render(IdUI, { props: uiProps('id', 'mode=generate&kind=uuid-v4'), context: toolContextEntries() });
    await waitFor(() => {
      expect(listItems()).toHaveLength(1);
    });
    expect(listItems()[0]?.textContent).toMatch(UUID_V4);
    await fireEvent.input(screen.getByLabelText('Count'), { target: { value: '3' } });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(listItems()).toHaveLength(1);
    await fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    await waitFor(() => {
      expect(listItems()).toHaveLength(3);
    });
    expect(location.search).toBe('?kind=uuid-v4&count=3');
  });

  it('shows namespace and name only for uuid-v5, and reports an invalid namespace next to the field', async () => {
    render(IdUI, { props: uiProps('id'), context: toolContextEntries() });
    expect(screen.queryByLabelText('Namespace (a UUID)')).toBeNull();
    await fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'uuid-v5' } });
    const namespace = screen.getByLabelText('Namespace (a UUID)');
    await fireEvent.input(namespace, { target: { value: 'not-a-uuid' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    await waitFor(() => {
      expect(namespace.getAttribute('aria-invalid')).toBe('true');
    });
    expect(document.getElementById('id-namespace-error')?.textContent).toMatch(/^Invalid value\./);
  });

  it('inspects an id', async () => {
    render(IdUI, { props: uiProps('id', 'mode=inspect'), context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('ID'), { target: { value: '019b7e7c-4d3e-7a5b-9c1f-2e8d6a4b0c13' } });
    expect(await screen.findByText('uuid')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
  });

  // The tool frame provides its announcer to its children only, so the UI announces through a region of its own. No
  // announcer is injected here: the test finds the text where assistive technology would.
  it('announces the count in a polite live region of its own, again when the same count is generated twice', async () => {
    render(IdUI, { props: uiProps('id', 'mode=generate&kind=uuid-v4'), context: toolContextEntries() });
    const region = screen.getByTestId('id-status');
    expect(region.getAttribute('role')).toBe('status');
    expect(region.getAttribute('aria-live')).toBe('polite');
    await waitFor(() => {
      expect(region.textContent).toBe('Generated 1 IDs.');
    });
    const first = region.firstElementChild;
    await fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    await waitFor(() => {
      expect(region.firstElementChild).not.toBe(first);
    });
    expect(region.textContent).toBe('Generated 1 IDs.');
  });

  it('names the list toolbar after the list, as the output panes do', async () => {
    render(IdUI, { props: uiProps('id', 'mode=generate&kind=uuid-v4'), context: toolContextEntries() });
    expect(screen.getByRole('toolbar', { name: 'Output actions: Generated IDs' })).toBeTruthy();
  });
});
