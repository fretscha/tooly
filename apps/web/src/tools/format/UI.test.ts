import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import FormatUI from './UI.svelte';

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/format');
});

const output = () => screen.getByLabelText<HTMLTextAreaElement>('Output');
const select = (label: string) => screen.getByLabelText<HTMLSelectElement>(label);

describe('Format UI', () => {
  it('an alias URL preselects from=json and to=yaml, and big integers survive the conversion', async () => {
    render(FormatUI, { props: uiProps('format', 'mode=convert&from=json&to=yaml'), context: toolContextEntries() });
    expect(select('From').value).toBe('json');
    expect(select('To').value).toBe('yaml');
    await fireEvent.input(screen.getByLabelText('Input'), { target: { value: '{"id":9223372036854775808}' } });
    await waitFor(() => {
      expect(output().value).toBe('id: 9223372036854775808\n');
    });
    expect(location.search).toBe('?from=json&to=yaml');
  });

  it('swaps input/output and the formats', async () => {
    render(FormatUI, { props: uiProps('format', 'from=json&to=yaml'), context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('Input'), { target: { value: '{"a":1}' } });
    await waitFor(() => {
      expect(output().value).toBe('a: 1\n');
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Swap input and output' }));
    expect(select('From').value).toBe('yaml');
    expect(select('To').value).toBe('json');
    expect(screen.getByLabelText<HTMLTextAreaElement>('Input').value).toBe('a: 1\n');
    await waitFor(() => {
      expect(output().value).toBe('{\n  "a": 1\n}');
    });
  });

  it('shows a conversion error for invalid input', async () => {
    render(FormatUI, { props: uiProps('format', 'from=json&to=yaml'), context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('Input'), { target: { value: '{"a":' } });
    expect(await screen.findByText(/Error:/)).toBeTruthy();
  });

  it('validates with line and column messages', async () => {
    render(FormatUI, { props: uiProps('format', 'mode=validate'), context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('Input'), { target: { value: '{\n  "a": 1,\n}' } });
    expect(await screen.findByText('Not valid JSON')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Problems' }).textContent).toMatch(/Line 3, column \d+: /);
    await fireEvent.input(screen.getByLabelText('Input'), { target: { value: '{"a":1}' } });
    expect(await screen.findByText('Valid JSON')).toBeTruthy();
  });
});
