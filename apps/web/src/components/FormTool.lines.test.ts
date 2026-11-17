import { linesTool } from '@tooly/tools/tools/lines';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { formMessages } from '../lib/i18n.ts';
import { toolContextEntries } from '../lib/toolContext.ts';
import { toolUiMeta } from '../lib/toolMeta.ts';
import { SETTINGS_DELAY_MS } from '../lib/toolState.ts';
import FormTool from './FormTool.svelte';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/lines');
});

describe('the lines tool in the form', () => {
  it('keeps the default separator, with its trailing space, from the field to the result', async () => {
    const tool = { ...toolUiMeta(linesTool, 'en'), labels: formMessages('lines', 'en') };
    render(FormTool, {
      props: { tool, initialMode: undefined, initialParams: new URLSearchParams() },
      context: toolContextEntries({}),
    });

    const separator = await screen.findByLabelText<HTMLTextAreaElement>('Between items (up to 50 characters)');
    expect(separator.tagName).toBe('TEXTAREA');
    expect(separator.value).toBe(', ');

    await fireEvent.input(screen.getByLabelText('Lines'), { target: { value: 'a\nb\nc' } });
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLTextAreaElement>('Result').value).toBe('a, b, c');
    });
  });

  it('remembers a separator with leading and trailing spaces exactly', async () => {
    const tool = { ...toolUiMeta(linesTool, 'en'), labels: formMessages('lines', 'en') };
    const first = render(FormTool, {
      props: { tool, initialMode: undefined, initialParams: new URLSearchParams() },
      context: toolContextEntries({}),
    });
    const label = 'Between items (up to 50 characters)';
    await fireEvent.input(await screen.findByLabelText(label), { target: { value: ' | ' } });
    // The settings are written after a short delay; wait for the entry itself rather than a guessed time.
    await waitFor(
      () => {
        expect(localStorage.getItem('tooly:tool:lines')).toContain('" | "');
      },
      { timeout: SETTINGS_DELAY_MS + 2_000 },
    );
    first.unmount();

    render(FormTool, {
      props: { tool, initialMode: undefined, initialParams: new URLSearchParams() },
      context: toolContextEntries({}),
    });
    expect((await screen.findByLabelText<HTMLTextAreaElement>(label)).value).toBe(' | ');
  });
});
