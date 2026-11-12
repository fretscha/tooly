import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import FileBase64UI from './UI.svelte';

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/file-base64');
});
afterEach(() => {
  vi.restoreAllMocks();
});

const fileInput = () => screen.getByLabelText(/^File/, { selector: 'input' });
const output = () => screen.getByLabelText<HTMLTextAreaElement>('Output');

describe('File ↔ Base64 UI', () => {
  it('encodes a picked file, as a data URI when the box is checked, and remembers the box', async () => {
    render(FileBase64UI, { props: uiProps('file-base64'), context: toolContextEntries() });
    const file = new File([new Uint8Array([104, 105])], 'hi.txt', { type: 'text/plain' });
    await fireEvent.change(fileInput(), { target: { files: [file] } });
    await waitFor(() => {
      expect(output().value).toBe('aGk=');
    });
    await fireEvent.click(screen.getByLabelText(/Output a data URI/));
    await waitFor(() => {
      expect(output().value).toBe('data:text/plain;base64,aGk=');
    });
    await waitFor(() => {
      expect(localStorage.getItem('tooly:tool:file-base64')).toBe(
        '{"mode":"encode","fields":{"encode":{"dataUri":true}}}',
      );
    });
  });

  it('refuses a file over 1 MiB before reading it', async () => {
    render(FileBase64UI, { props: uiProps('file-base64'), context: toolContextEntries() });
    const file = new File([new Uint8Array(1_048_577)], 'big.bin');
    await fireEvent.change(fileInput(), { target: { files: [file] } });
    await waitFor(() => {
      expect(document.getElementById('file-base64-file-error')?.textContent).toBe(
        'This file is larger than 1 MiB. Choose a smaller file.',
      );
    });
    expect(screen.getByRole('status').textContent).toBe('This file is larger than 1 MiB. Choose a smaller file.');
  });

  it('decodes to size and media type and offers a download, never rendering the file', async () => {
    const createObjectURL = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    const { container } = render(FileBase64UI, {
      props: uiProps('file-base64', 'mode=decode'),
      context: toolContextEntries(),
    });
    await fireEvent.input(screen.getByLabelText('Base64 or data URI'), {
      target: { value: 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==' },
    });
    expect(await screen.findByText('text/html')).toBeTruthy();
    expect(screen.getByText('25 bytes')).toBeTruthy();
    expect(container.querySelector('iframe, img, object, embed, script')).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Download file' }));
    expect(names).toEqual(['decoded.bin']);
    expect((createObjectURL.mock.calls[0] as unknown as [Blob])[0].type).toBe('application/octet-stream');
  });

  it('shows an error for invalid Base64', async () => {
    render(FileBase64UI, { props: uiProps('file-base64', 'mode=decode'), context: toolContextEntries() });
    await fireEvent.input(screen.getByLabelText('Base64 or data URI'), { target: { value: 'a$b' } });
    expect(await screen.findByText(/Error:/)).toBeTruthy();
  });
});
