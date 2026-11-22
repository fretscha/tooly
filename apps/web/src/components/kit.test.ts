import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { registry } from '@tooly/tools';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toolContextEntries } from '../lib/toolContext.ts';
import ApiExample from './ApiExample.svelte';
import CheckboxField from './CheckboxField.svelte';
import CopyButton from './CopyButton.svelte';
import DownloadButton from './DownloadButton.svelte';
import FileDrop from './FileDrop.svelte';
import ModeTabs from './ModeTabs.svelte';
import OutputPane from './OutputPane.svelte';
import SecretInput from './SecretInput.svelte';
import TextInput from './TextInput.svelte';

afterEach(() => {
  vi.restoreAllMocks();
});

function mode(tool: string, id: string) {
  const found = registry.getMode(tool, id);
  if (!found) throw new Error(`no mode ${tool}/${id}`);
  return found.mode;
}

describe('TextInput', () => {
  it('is labelled, turns off text assistance, counts characters and links its error', () => {
    render(TextInput, { id: 't', label: 'Text', value: 'héllo', showCount: true, error: 'Bad value' });
    const box = screen.getByLabelText('Text');
    expect(box.tagName).toBe('TEXTAREA');
    expect(box.getAttribute('spellcheck')).toBe('false');
    expect(box.getAttribute('autocomplete')).toBe('off');
    expect(box.getAttribute('autocapitalize')).toBe('off');
    expect(box.getAttribute('aria-invalid')).toBe('true');
    const describedBy = box.getAttribute('aria-describedby') ?? '';
    expect(describedBy.split(' ').map((id) => document.getElementById(id)?.textContent)).toContain('Bad value');
    expect(screen.getByText('5 characters')).toBeTruthy();
  });
});

describe('TextInput (single line)', () => {
  it('is an input with the same assistance settings, bound and length-limited', async () => {
    render(TextInput, { id: 't', label: 'Name', value: '', multiline: false, maxlength: 5, error: 'Bad value' });
    const box = screen.getByLabelText<HTMLInputElement>('Name');
    expect(box.tagName).toBe('INPUT');
    expect(box.type).toBe('text');
    expect(box.getAttribute('spellcheck')).toBe('false');
    expect(box.getAttribute('autocomplete')).toBe('off');
    expect(box.maxLength).toBe(5);
    expect(box.getAttribute('aria-invalid')).toBe('true');
    await fireEvent.input(box, { target: { value: 'abc' } });
    expect(box.value).toBe('abc');
  });
});

describe('CheckboxField', () => {
  it('links an error to the checkbox', () => {
    render(CheckboxField, { id: 'c', label: 'Strict', checked: false, error: 'Must be ticked' });
    const box = screen.getByRole('checkbox', { name: 'Strict' });
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(box.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Must be ticked');
  });

  it('has no error text by default', () => {
    render(CheckboxField, { id: 'c', label: 'Strict', checked: true });
    expect(screen.getByRole('checkbox', { name: 'Strict' }).getAttribute('aria-invalid')).toBeNull();
  });
});

describe('SecretInput', () => {
  it('is a password field with a reveal toggle and never mirrors the value into an attribute', async () => {
    const { container } = render(SecretInput, { id: 'key', label: 'Key', value: '' });
    const field = screen.getByLabelText('Key');
    expect(field.getAttribute('type')).toBe('password');
    expect(field.getAttribute('autocomplete')).toBe('off');
    await fireEvent.input(field, { target: { value: 'TOPSECRET' } });
    const reveal = screen.getByRole('button', { name: 'Show Key' });
    expect(reveal.getAttribute('aria-pressed')).toBe('false');
    await fireEvent.click(reveal);
    const shown = screen.getByLabelText('Key');
    expect(shown.tagName).toBe('TEXTAREA');
    expect((shown as HTMLTextAreaElement).value).toBe('TOPSECRET');
    expect(screen.getByRole('button', { name: 'Hide Key' }).getAttribute('aria-pressed')).toBe('true');
    expect(container.innerHTML).not.toContain('TOPSECRET');
  });
});

describe('ModeTabs', () => {
  it('marks the active tab and moves with the arrow keys', async () => {
    const modes = [
      { id: 'encode', label: 'Encode' },
      { id: 'decode', label: 'Decode' },
    ];
    const onchange = vi.fn();
    render(ModeTabs, { modes, active: 'encode', panelId: 'p', label: 'Modes', onchange });
    const encode = screen.getByRole('tab', { name: 'Encode' });
    expect(encode.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Decode' }).getAttribute('tabindex')).toBe('-1');
    await fireEvent.keyDown(encode, { key: 'ArrowRight' });
    expect(onchange).toHaveBeenCalledWith('decode');
  });
});

describe('OutputPane', () => {
  it('shows the text read-only with copy, download and a wrap toggle', async () => {
    render(OutputPane, { id: 'out', label: 'Output', text: 'aGk=', filename: 'tooly-output.txt' });
    const box = screen.getByLabelText<HTMLTextAreaElement>('Output');
    expect(box.readOnly).toBe(true);
    expect(box.value).toBe('aGk=');
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
    const wrap = screen.getByRole('button', { name: 'Wrap lines' });
    expect(wrap.getAttribute('aria-pressed')).toBe('true');
    expect(box.getAttribute('wrap')).toBe('soft');
    await fireEvent.click(wrap);
    expect(box.getAttribute('wrap')).toBe('off');
  });

  it('starts wrapped by default, and unwrapped when asked to; the toggle works both ways', async () => {
    render(OutputPane, { id: 'out', label: 'Output', text: 'a', filename: 'x.txt', wrap: false });
    const box = screen.getByLabelText<HTMLTextAreaElement>('Output');
    const toggle = screen.getByRole('button', { name: 'Wrap lines' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(box.getAttribute('wrap')).toBe('off');
    await fireEvent.click(toggle);
    expect(box.getAttribute('wrap')).toBe('soft');
  });

  it('shows only the first 200 kB of an output above 2 MB, with a notice', () => {
    const text = 'x'.repeat(2 * 1024 * 1024 + 1);
    render(OutputPane, { id: 'out', label: 'Output', text, filename: 'tooly-output.txt' });
    expect(screen.getByLabelText<HTMLTextAreaElement>('Output').value).toHaveLength(200 * 1024);
    expect(screen.getByText(/Only the first 200 kB are shown/)).toBeTruthy();
  });

  it('marks stale output', () => {
    render(OutputPane, { id: 'out', label: 'Output', text: 'old', filename: 'x.txt', stale: true });
    expect(screen.getByText('Outdated: this output belongs to an earlier input.')).toBeTruthy();
    expect(screen.getByLabelText('Output').closest('[data-stale="true"]')).not.toBeNull();
  });
});

describe('CopyButton', () => {
  it('writes to the clipboard and announces the result', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const announce = vi.fn();
    render(CopyButton, { props: { text: () => 'aGk=' }, context: toolContextEntries({}, announce) });
    await fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => {
      expect(announce).toHaveBeenCalledWith('Copied to the clipboard.');
    });
    expect(writeText).toHaveBeenCalledWith('aGk=');
  });

  it('announces a failure', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('denied')) },
      configurable: true,
    });
    const announce = vi.fn();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(CopyButton, { props: { text: () => 'x' }, context: toolContextEntries({ locale: 'de' }, announce) });
    await fireEvent.click(screen.getByRole('button', { name: 'Kopieren' }));
    await waitFor(() => {
      expect(announce).toHaveBeenCalledWith(
        'Kopieren fehlgeschlagen. Markieren Sie den Text und kopieren Sie ihn selbst.',
      );
    });
  });
});

describe('DownloadButton', () => {
  it('downloads through a Blob URL with the fixed file name and revokes it', async () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => 'blob:x');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(`${this.download} ${this.href}`);
    });
    render(DownloadButton, { content: () => new Uint8Array([1, 2]), filename: 'decoded.bin' });
    await fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(clicked).toEqual(['decoded.bin blob:x']);
    const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
    expect(blob.type).toBe('application/octet-stream');
    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:x');
    expect(document.querySelector('a[download]')).toBeNull();
    vi.useRealTimers();
  });

  it('saves a Blob with its bytes and the type given', async () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => 'blob:y');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const clip = new Blob([new Uint8Array([7, 8, 9])], { type: 'video/webm;codecs=vp9' });
    render(DownloadButton, { content: () => clip, filename: 'clip.webm', type: 'video/webm' });
    await fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    const saved = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
    expect(saved.type).toBe('video/webm');
    expect([...new Uint8Array(await saved.arrayBuffer())]).toEqual([7, 8, 9]);
    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:y');
    vi.useRealTimers();
  });
});

describe('FileDrop', () => {
  it('reads a file with arrayBuffer and reports it', async () => {
    const onfile = vi.fn();
    render(FileDrop, { id: 'f', label: 'File', maxBytes: 10, onfile });
    const file = new File([new Uint8Array([104, 105])], 'hi.txt', { type: 'text/plain' });
    await fireEvent.change(screen.getByLabelText(/File/, { selector: 'input' }), { target: { files: [file] } });
    await waitFor(() => {
      expect(onfile).toHaveBeenCalledOnce();
    });
    expect(onfile.mock.calls[0]?.[0]).toMatchObject({ name: 'hi.txt', type: 'text/plain', size: 2 });
    expect([...(onfile.mock.calls[0]?.[0] as { data: Uint8Array }).data]).toEqual([104, 105]);
  });

  it('refuses a file over the limit before reading it', async () => {
    const onfile = vi.fn();
    render(FileDrop, { id: 'f', label: 'File', maxBytes: 1, onfile });
    const file = new File([new Uint8Array([1, 2])], 'big.bin');
    const read = vi.spyOn(file, 'arrayBuffer');
    await fireEvent.change(screen.getByLabelText(/File/, { selector: 'input' }), { target: { files: [file] } });
    expect(await screen.findByText('This file is larger than 1 bytes. Choose a smaller file.')).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
    expect(onfile).not.toHaveBeenCalled();
  });

  it('shows an error given by the tool next to the control', () => {
    render(FileDrop, { id: 'f', label: 'File', maxBytes: 10, onfile: vi.fn(), error: 'Not an image' });
    const input = screen.getByLabelText(/File/, { selector: 'input' });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('f-error')?.textContent).toBe('Not an image');
  });

  it('accepts a dropped file', async () => {
    const onfile = vi.fn();
    const { container } = render(FileDrop, { id: 'f', label: 'File', maxBytes: 10, onfile });
    const zone = container.querySelector('[data-dropzone]');
    const file = new File(['a'], 'a.txt');
    await fireEvent.drop(zone as Element, { dataTransfer: { files: [file] } });
    await waitFor(() => {
      expect(onfile).toHaveBeenCalledOnce();
    });
  });
});

describe('ApiExample', () => {
  const encode = mode('codec', 'encode');

  it('is hidden when the API is disabled', () => {
    const { container } = render(ApiExample, {
      props: { toolSlug: 'codec', mode: encode },
      context: toolContextEntries({ apiEnabled: false }),
    });
    expect(container.querySelector('details')).toBeNull();
  });

  it('is a collapsed "Use via API" section built from the example, linking to the docs', () => {
    const { container } = render(ApiExample, {
      props: { toolSlug: 'codec', mode: encode },
      context: toolContextEntries({ apiEnabled: true }),
    });
    const details = container.querySelector('details');
    expect(details?.open).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toContain('Use via API');
    expect(details?.textContent).toContain(`${location.origin}/api/v1/codec/encode`);
    expect(screen.getByRole('link', { name: 'API documentation' }).getAttribute('href')).toBe('/api/docs');
  });

  it('is hidden for a mode with api: false, and for server modes without server tools', () => {
    const { container, unmount } = render(ApiExample, {
      props: { toolSlug: 'codec', mode: { ...encode, api: false } },
      context: toolContextEntries({ apiEnabled: true }),
    });
    expect(container.querySelector('details')).toBeNull();
    unmount();
    const server = render(ApiExample, {
      props: { toolSlug: 'dns-lookup', mode: { id: 'lookup', example: {}, runsOn: 'server' } },
      context: toolContextEntries({ apiEnabled: true, serverTools: false }),
    });
    expect(server.container.querySelector('details')).toBeNull();
  });
});
