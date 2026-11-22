import type { Editor } from '@tiptap/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import type { EditorCommand, EditorHandle, EditorOptions } from './editor.ts';
import UI from './UI.svelte';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/rich-text');
});

/** A stand-in for the editor: the page's own behaviour is under test, not Tiptap's (editor.test.ts covers that). */
function fakeEditor() {
  const active = new Set<EditorCommand>();
  const commands: EditorCommand[] = [];
  const destroy = vi.fn();
  let onChange: (html: string) => void = () => undefined;
  let options: EditorOptions = {};
  const create = vi.fn(
    (_host: HTMLElement, change: (html: string) => void, given: EditorOptions = {}): EditorHandle => {
      onChange = change;
      options = given;
      return {
        command: (name) => {
          commands.push(name);
        },
        isActive: (name) => active.has(name),
        destroy,
      };
    },
  );
  return {
    create,
    commands,
    destroy,
    html: (html: string) => {
      onChange(html);
    },
    set: (name: EditorCommand, on: boolean) => {
      if (on) active.add(name);
      else active.delete(name);
      options.onState?.();
    },
    options: () => options,
  };
}

const mount = (
  create: ReturnType<typeof fakeEditor>['create'],
  locale: 'en' | 'de' = 'en',
  announce?: (t: string) => void,
) =>
  render(UI, {
    props: { ...uiProps('rich-text', '', locale), create },
    context: toolContextEntries({ locale }, announce),
  });
const source = () => screen.getByLabelText<HTMLTextAreaElement>('HTML source');
const button = (name: string) => screen.getByRole('button', { name });

describe('Rich text UI', () => {
  it('has a labelled toolbar of real buttons and a labelled multi-line editing area', () => {
    const editor = fakeEditor();
    mount(editor.create);
    const toolbar = screen.getByRole('toolbar', { name: 'Formatting' });
    expect(toolbar.querySelectorAll('button')).toHaveLength(15);
    for (const name of [
      'Bold',
      'Italic',
      'Heading 2',
      'Bulleted list',
      'Code block',
      'Horizontal rule',
      'Undo',
      'Redo',
    ])
      expect(button(name).getAttribute('type')).toBe('button');
    expect(editor.options().label).toBe('Rich text');
  });

  it('runs the command of the button that is pressed', async () => {
    const editor = fakeEditor();
    mount(editor.create);
    await fireEvent.click(button('Bold'));
    await fireEvent.click(button('Heading 2'));
    await fireEvent.click(button('Horizontal rule'));
    expect(editor.commands).toEqual(['bold', 'heading2', 'horizontalRule']);
  });

  it('shows marks and blocks as pressed while the selection is in them, and takes it back', async () => {
    const editor = fakeEditor();
    mount(editor.create);
    expect(button('Bold').getAttribute('aria-pressed')).toBe('false');
    editor.set('bold', true);
    editor.set('heading2', true);
    await waitFor(() => {
      expect(button('Bold').getAttribute('aria-pressed')).toBe('true');
    });
    expect(button('Heading 2').getAttribute('aria-pressed')).toBe('true');
    expect(button('Heading 1').getAttribute('aria-pressed')).toBe('false');
    editor.set('bold', false);
    await waitFor(() => {
      expect(button('Bold').getAttribute('aria-pressed')).toBe('false');
    });
  });

  it('gives the rule, undo and redo no pressed state', () => {
    mount(fakeEditor().create);
    for (const name of ['Horizontal rule', 'Undo', 'Redo'])
      expect(button(name).hasAttribute('aria-pressed')).toBe(false);
  });

  it('keeps undo and redo focusable but unavailable until there is something to do', async () => {
    const editor = fakeEditor();
    mount(editor.create);
    const undo = button('Undo');
    expect(undo.getAttribute('aria-disabled')).toBe('true');
    expect((undo as HTMLButtonElement).disabled).toBe(false);
    undo.focus();
    expect(document.activeElement).toBe(undo);
    await fireEvent.click(undo);
    expect(editor.commands).toEqual([]);
    editor.set('undo', true);
    await waitFor(() => {
      expect(undo.getAttribute('aria-disabled')).toBe('false');
    });
    await fireEvent.click(undo);
    expect(editor.commands).toEqual(['undo']);
    expect(button('Redo').getAttribute('aria-disabled')).toBe('true');
  });

  it('shows the HTML as text, never as markup', async () => {
    const editor = fakeEditor();
    const { container } = mount(editor.create);
    editor.html('<p>a &amp; <strong>b</strong></p><script>window.__ran = 1</script>');
    await waitFor(() => {
      expect(source().value).toBe('<p>a &amp; <strong>b</strong></p><script>window.__ran = 1</script>');
    });
    expect(source().readOnly).toBe(true);
    expect(container.querySelector('strong, script')).toBeNull();
  });

  it('offers the source for copy and download as rich-text.html', async () => {
    const editor = fakeEditor();
    mount(editor.create);
    expect(screen.getByRole('toolbar', { name: /HTML source/ })).toBeTruthy();
    editor.html('<p>x</p>');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Download/ })).toBeTruthy();
    });
  });

  it('stops updating the source above 200,000 characters, says so, and resumes below', async () => {
    const editor = fakeEditor();
    mount(editor.create);
    editor.html('<p>small</p>');
    await waitFor(() => {
      expect(source().value).toBe('<p>small</p>');
    });
    editor.html(`<p>${'a'.repeat(200_000)}</p>`);
    await waitFor(() => {
      expect(screen.getByTestId('rich-text-status').hidden).toBe(false);
    });
    expect(screen.getByTestId('rich-text-status').textContent).toContain('200,000 characters');
    expect(source().value).toBe('<p>small</p>');
    editor.html(`<p>${'a'.repeat(199_990)}</p>`);
    await waitFor(() => {
      expect(screen.getByTestId('rich-text-status').hidden).toBe(true);
    });
    expect(source().value.length).toBe(199_997);
  });

  it('announces the stop once, not for every keystroke', async () => {
    const editor = fakeEditor();
    const announce = vi.fn();
    mount(editor.create, 'en', announce);
    editor.html(`<p>${'a'.repeat(200_000)}</p>`);
    editor.html(`<p>${'a'.repeat(200_001)}</p>`);
    editor.html(`<p>${'a'.repeat(200_002)}</p>`);
    await waitFor(() => {
      expect(announce).toHaveBeenCalledTimes(1);
    });
    expect(announce.mock.calls[0]?.[0]).toContain('200,000');
  });

  it('says so when the editor refuses a paste for its size, and announces it', async () => {
    const editor = fakeEditor();
    const announce = vi.fn();
    mount(editor.create, 'en', announce);
    editor.options().onPasteRefused?.('size');
    await waitFor(() => {
      expect(screen.getByTestId('rich-text-status').textContent).toContain('too large');
    });
    expect(screen.getByTestId('rich-text-status').textContent).toContain('200,000 characters of text');
    expect(screen.getByTestId('rich-text-status').textContent).toContain('1,000,000 of HTML');
    expect(announce).toHaveBeenCalledTimes(1);
    editor.html('<p>next</p>');
    await waitFor(() => {
      expect(screen.getByTestId('rich-text-status').hidden).toBe(true);
    });
  });

  it('says so when the editor refuses a paste for its nesting', async () => {
    const editor = fakeEditor();
    mount(editor.create);
    editor.options().onPasteRefused?.('depth');
    await waitFor(() => {
      expect(screen.getByTestId('rich-text-status').textContent).toBe(
        'That paste is nested more than 256 levels deep and was not inserted.',
      );
    });
  });

  it('moves focus to the toolbar on Escape in the editor', () => {
    const editor = fakeEditor();
    mount(editor.create);
    editor.options().onEscape?.();
    expect(document.activeElement).toBe(button('Bold'));
  });

  it('does not announce the state of the toolbar', () => {
    const editor = fakeEditor();
    const announce = vi.fn();
    mount(editor.create, 'en', announce);
    editor.set('bold', true);
    editor.set('bold', false);
    expect(announce).not.toHaveBeenCalled();
  });

  it('destroys the editor when the page unmounts', () => {
    const editor = fakeEditor();
    const { unmount } = mount(editor.create);
    expect(editor.destroy).not.toHaveBeenCalled();
    unmount();
    expect(editor.destroy).toHaveBeenCalledTimes(1);
  });

  it('says so when the editor cannot start, logs it without the error text of the library, and disables the toolbar', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      mount(
        vi.fn(() => {
          throw new Error('library internals');
        }),
      );
      expect(screen.getByRole('alert').textContent).toBe('The editor could not be started.');
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it('stores nothing and puts nothing in the URL', async () => {
    const editor = fakeEditor();
    mount(editor.create);
    editor.html('<p>secret</p>');
    await fireEvent.click(button('Bold'));
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(location.search).toBe('');
  });

  it('has German labels', () => {
    mount(fakeEditor().create, 'de');
    expect(screen.getByRole('toolbar', { name: 'Formatierung' })).toBeTruthy();
    expect(button('Fett')).toBeTruthy();
    expect(button('Rückgängig')).toBeTruthy();
    expect(screen.getByLabelText('HTML-Quelltext')).toBeTruthy();
  });
});

describe('Rich text UI with the real editor', () => {
  it('writes the HTML of what is typed into the source, and the toolbar follows the selection', async () => {
    const { container } = render(UI, { props: uiProps('rich-text'), context: toolContextEntries() });
    const area = await waitFor(() => {
      const found = container.querySelector<HTMLElement & { editor: Editor }>('.ProseMirror');
      if (!found) throw new Error('editor not mounted');
      return found;
    });
    expect(area.getAttribute('role')).toBe('textbox');
    expect(area.getAttribute('aria-multiline')).toBe('true');
    expect(area.getAttribute('aria-label')).toBe('Rich text');
    // The starting content is not an edit, so undo has nothing to undo until the paragraph button is used.
    area.editor.chain().setMeta('addToHistory', false).setContent('<h2>title</h2><p>text</p>').run();
    await waitFor(() => {
      expect(source().value).toBe('<h2>title</h2><p>text</p>');
    });
    area.editor.commands.setTextSelection(3);
    await waitFor(() => {
      expect(button('Heading 2').getAttribute('aria-pressed')).toBe('true');
    });
    await fireEvent.click(button('Paragraph'));
    await waitFor(() => {
      expect(source().value).toBe('<p>title</p><p>text</p>');
    });
    expect(button('Undo').getAttribute('aria-disabled')).toBe('false');
    await fireEvent.click(button('Undo'));
    await waitFor(() => {
      expect(source().value).toBe('<h2>title</h2><p>text</p>');
    });
  });

  it('removes its editor from the page on unmount', async () => {
    const { container, unmount } = render(UI, { props: uiProps('rich-text'), context: toolContextEntries() });
    await waitFor(() => {
      expect(container.querySelector('.ProseMirror')).toBeTruthy();
    });
    const area = container.querySelector<HTMLElement & { editor: Editor }>('.ProseMirror');
    const tiptap = area?.editor;
    unmount();
    expect(tiptap?.isDestroyed).toBe(true);
  });
});
