import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import CodecUI from './UI.svelte';

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/codec');
});

const output = () => screen.getByLabelText<HTMLTextAreaElement>('Output');

describe('Codec UI', () => {
  it('typing "hi" shows "aGk="', async () => {
    render(CodecUI, { props: uiProps('codec'), context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('Text'), { target: { value: 'hi' } });
    await waitFor(() => {
      expect(output().value).toBe('aGk=');
    });
    expect(location.search).toBe('?codec=base64');
  });

  it('an invalid Base64 input shows the error text and marks the last good output as outdated', async () => {
    render(CodecUI, { props: uiProps('codec'), context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('Text'), { target: { value: 'hi' } });
    await waitFor(() => {
      expect(output().value).toBe('aGk=');
    });
    await fireEvent.click(screen.getByRole('tab', { name: 'Decode' }));
    await fireEvent.input(screen.getByLabelText('Encoded text'), { target: { value: 'a$b' } });
    expect(await screen.findByText(/The input is not valid base64\./)).toBeTruthy();
    expect(output().closest('[data-stale="true"]')).not.toBeNull();
    expect(screen.getByText('Outdated: this output belongs to an earlier input.')).toBeTruthy();
    expect(location.search).toBe('?mode=decode&codec=base64');
  });

  it('round-trips Unicode text through the swap button', async () => {
    render(CodecUI, { props: uiProps('codec'), context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('Text'), { target: { value: 'héllo 👋 日本語' } });
    await waitFor(() => {
      expect(output().value).toBe('aMOpbGxvIPCfkYsg5pel5pys6Kqe');
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Swap input and output' }));
    expect(screen.getByRole('tab', { name: 'Decode' }).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => {
      expect(output().value).toBe('héllo 👋 日本語');
    });
  });

  it('applies an alias URL and persists the codec', async () => {
    render(CodecUI, { props: uiProps('codec', 'mode=encode&codec=url&text=ignored'), context: toolContextEntries() });
    expect(screen.getByLabelText<HTMLSelectElement>('Encoding').value).toBe('url');
    expect(screen.getByLabelText<HTMLTextAreaElement>('Text').value).toBe('');
    await waitFor(() => {
      expect(localStorage.getItem('tooly:tool:codec')).toBe('{"mode":"encode","fields":{"encode":{"codec":"url"}}}');
    });
  });

  it('shows German labels', () => {
    render(CodecUI, { props: uiProps('codec', '', 'de'), context: toolContextEntries({ locale: 'de' }) });
    expect(screen.getByRole('tab', { name: 'Kodieren' })).toBeTruthy();
    expect(screen.getByLabelText('Kodierung')).toBeTruthy();
  });
});
