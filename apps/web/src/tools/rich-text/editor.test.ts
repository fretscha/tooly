import type { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_PASTE_DEPTH,
  MAX_PASTE_HTML,
  MAX_PASTE_TAGS,
  MAX_PASTE_TEXT,
  createEditor,
  type EditorCommand,
  type EditorHandle,
} from './editor.ts';

/** Tiptap leaves its editor on the editing element, which is how a test sets content and selections by hand. */
const tiptapOf = (host: HTMLElement): Editor =>
  (host.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;

const mounted: EditorHandle[] = [];
function mount(content = '<p>hello world</p>') {
  const host = document.createElement('div');
  document.body.append(host);
  const changes: string[] = [];
  const onState = vi.fn();
  const onEscape = vi.fn();
  const onPasteRefused = vi.fn();
  const handle = createEditor(
    host,
    (html) => {
      changes.push(html);
    },
    { label: 'Rich text', describedBy: 'hint', onState, onEscape, onPasteRefused },
  );
  mounted.push(handle);
  const tiptap = tiptapOf(host);
  // The content is the starting point, not an edit: it is not in the undo history and not reported.
  tiptap.chain().setMeta('addToHistory', false).setContent(content, { emitUpdate: false }).run();
  return { host, handle, tiptap, changes, onState, onEscape, onPasteRefused };
}

afterEach(() => {
  for (const handle of mounted.splice(0)) handle.destroy();
  document.body.replaceChildren();
});

describe('commands change the HTML as their name says', () => {
  const cases: Array<[EditorCommand, string]> = [
    ['bold', '<p><strong>hello world</strong></p>'],
    ['italic', '<p><em>hello world</em></p>'],
    ['strike', '<p><s>hello world</s></p>'],
    ['code', '<p><code>hello world</code></p>'],
    ['heading1', '<h1>hello world</h1>'],
    ['heading2', '<h2>hello world</h2>'],
    ['heading3', '<h3>hello world</h3>'],
    ['bulletList', '<ul><li><p>hello world</p></li></ul>'],
    ['orderedList', '<ol><li><p>hello world</p></li></ol>'],
    ['blockquote', '<blockquote><p>hello world</p></blockquote>'],
    ['codeBlock', '<pre><code>hello world</code></pre>'],
  ];
  it.each(cases)('%s', (name, html) => {
    const { handle, tiptap } = mount();
    tiptap.commands.selectAll();
    handle.command(name);
    expect(tiptap.getHTML()).toBe(html);
  });

  it('horizontalRule adds a rule after the paragraph', () => {
    const { handle, tiptap } = mount();
    handle.command('horizontalRule');
    expect(tiptap.getHTML()).toContain('<hr>');
  });

  it('paragraph turns a heading back into a paragraph', () => {
    const { handle, tiptap } = mount('<h2>hello world</h2>');
    handle.command('paragraph');
    expect(tiptap.getHTML()).toBe('<p>hello world</p>');
  });

  it('a second use of a mark or block takes it off again', () => {
    const { handle, tiptap } = mount();
    tiptap.commands.selectAll();
    handle.command('bold');
    handle.command('bold');
    handle.command('bulletList');
    handle.command('bulletList');
    expect(tiptap.getHTML()).toBe('<p>hello world</p>');
  });

  it('reports every change of the content to onChange, not a change of the selection', () => {
    const { handle, tiptap, changes } = mount();
    tiptap.commands.selectAll();
    expect(changes).toEqual([]);
    handle.command('bold');
    expect(changes).toEqual(['<p><strong>hello world</strong></p>']);
  });
});

describe('undo and redo', () => {
  it('undo restores the content and redo brings the change back', () => {
    const { handle, tiptap } = mount();
    tiptap.commands.selectAll();
    handle.command('bold');
    handle.command('undo');
    expect(tiptap.getHTML()).toBe('<p>hello world</p>');
    handle.command('redo');
    expect(tiptap.getHTML()).toBe('<p><strong>hello world</strong></p>');
  });

  it('are active only when there is something to undo or redo', () => {
    const { handle, tiptap } = mount();
    expect(handle.isActive('undo')).toBe(false);
    expect(handle.isActive('redo')).toBe(false);
    tiptap.commands.selectAll();
    handle.command('bold');
    expect(handle.isActive('undo')).toBe(true);
    handle.command('undo');
    expect(handle.isActive('redo')).toBe(true);
  });
});

describe('isActive follows the selection', () => {
  it('for marks', () => {
    const { handle, tiptap } = mount('<p>plain <strong>bold</strong></p>');
    tiptap.commands.setTextSelection({ from: 2, to: 4 });
    expect(handle.isActive('bold')).toBe(false);
    tiptap.commands.setTextSelection({ from: 8, to: 10 });
    expect(handle.isActive('bold')).toBe(true);
    expect(handle.isActive('italic')).toBe(false);
  });

  it('for blocks, telling the heading levels apart', () => {
    const { handle, tiptap } = mount('<h2>title</h2><ul><li><p>item</p></li></ul>');
    tiptap.commands.setTextSelection(3);
    expect(handle.isActive('heading2')).toBe(true);
    expect(handle.isActive('heading1')).toBe(false);
    expect(handle.isActive('paragraph')).toBe(false);
    expect(handle.isActive('bulletList')).toBe(false);
    tiptap.commands.setTextSelection(tiptap.state.doc.content.size - 3);
    expect(handle.isActive('bulletList')).toBe(true);
    expect(handle.isActive('orderedList')).toBe(false);
  });

  it('tells the page after every transaction, so the toolbar can read it again', () => {
    const { tiptap, onState } = mount();
    onState.mockClear();
    tiptap.commands.setTextSelection({ from: 1, to: 3 });
    expect(onState).toHaveBeenCalled();
  });
});

describe('what the editor refuses to keep', () => {
  const HOSTILE =
    '<p>ok</p><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a><p style="position:fixed">y</p>';

  it('drops scripts, images, links, styles and handlers from content it is given', () => {
    const { tiptap } = mount(HOSTILE);
    const html = tiptap.getHTML();
    expect(html).toBe('<p>ok</p><p>x</p><p>y</p>');
    expect(html).not.toMatch(/script|<img|href|style|on\w+=/i);
  });

  it('keeps no link and no underline, because the tool has neither', () => {
    const { tiptap } = mount('<p><a href="https://example.org">link</a> <u>under</u></p>');
    expect(tiptap.getHTML()).toBe('<p>link under</p>');
    expect(tiptap.schema.marks['link']).toBeUndefined();
    expect(tiptap.schema.marks['underline']).toBeUndefined();
  });

  it('keeps pasted <b> tags as text when the paste is plain text', () => {
    const { tiptap } = mount('<p></p>');
    tiptap.commands.insertContent({ type: 'text', text: '<b>x</b>' });
    expect(tiptap.getHTML()).toBe('<p>&lt;b&gt;x&lt;/b&gt;</p>');
  });
});

/** jsdom has no ClipboardEvent; the editor only reads `clipboardData.getData`. */
function paste(host: HTMLElement, data: { text?: string; html?: string }): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (type: string) => (type === 'text/html' ? data.html : type === 'text/plain' ? data.text : '') ?? '',
    },
  });
  host.querySelector('.ProseMirror')?.dispatchEvent(event);
  return event;
}

describe('pasting', () => {
  it('takes the paste as the editor parses it, dropping style attributes and elements first', () => {
    const { host, tiptap } = mount('<p></p>');
    tiptap.commands.focus();
    paste(host, { html: '<style>p{color:red}</style><p style="color:red">styled <b style="x">bold</b></p>' });
    expect(tiptap.getHTML()).toBe('<p>styled <strong>bold</strong></p>');
    expect(tiptap.view.someProp('transformPastedHTML', (f) => f('<p style="a">b</p>', tiptap.view))).toBe('<p >b</p>');
  });

  it('refuses text above the limit, before parsing, and says so', () => {
    const { host, tiptap, onPasteRefused } = mount();
    const parse = vi.spyOn(tiptap.view.state.schema, 'text');
    const event = paste(host, { text: 'a'.repeat(MAX_PASTE_TEXT + 1) });
    expect(event.defaultPrevented).toBe(true);
    expect(onPasteRefused).toHaveBeenCalledTimes(1);
    expect(tiptap.getHTML()).toBe('<p>hello world</p>');
    expect(parse).not.toHaveBeenCalled();
  });

  it('refuses HTML above the limit', () => {
    const { host, tiptap, onPasteRefused } = mount();
    paste(host, { html: `<p>${'a'.repeat(MAX_PASTE_HTML)}</p>` });
    expect(onPasteRefused).toHaveBeenCalledTimes(1);
    expect(tiptap.getHTML()).toBe('<p>hello world</p>');
  });

  it('refuses a string with too many tags before the browser parses it', () => {
    const { host, tiptap, onPasteRefused } = mount('<p></p>');
    tiptap.commands.focus();
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');
    try {
      // The shapes that sent a browser's own parser into tens of seconds: whatever they do to the tree, the tags are
      // counted on the string, so none of them reaches the parser.
      const shapes = ['<div>', '<div/>', '<div></x>', '<rt>', '<ul/><li/>', '<!--><div>'];
      for (const shape of shapes) {
        const event = paste(host, { html: shape.repeat(MAX_PASTE_TAGS + 1), text: 'x' });
        expect(event.defaultPrevented, shape).toBe(true);
      }
      expect(onPasteRefused).toHaveBeenCalledTimes(shapes.length);
      expect(parse).not.toHaveBeenCalled();
      expect(tiptap.getText()).toBe('');
    } finally {
      parse.mockRestore();
    }
  });

  it('refuses a tree nested deeper than the limit, measured on the parsed document', () => {
    const { host, tiptap, onPasteRefused } = mount('<p></p>');
    tiptap.commands.focus();
    const nested = (depth: number) => '<blockquote>'.repeat(depth) + 'deep' + '</blockquote>'.repeat(depth);
    expect(paste(host, { html: nested(MAX_PASTE_DEPTH), text: 'deep' }).defaultPrevented).toBe(true);
    expect(onPasteRefused).toHaveBeenCalledTimes(1);
    expect(tiptap.getText()).toBe('');
    // ProseMirror also prevents the default of a paste it takes, so the refusal callback is the signal.
    paste(host, { html: nested(MAX_PASTE_DEPTH - 3), text: 'deep' });
    expect(onPasteRefused).toHaveBeenCalledTimes(1);
    expect(tiptap.getText()).toContain('deep');
  });

  it('takes an ordinary styled paste, with the styles dropped and nothing reported', () => {
    const { host, tiptap, onPasteRefused } = mount('<p></p>');
    tiptap.commands.focus();
    paste(host, { html: '<style>p{}</style><p style="color:red">styled <b style="x">bold</b></p>', text: 'x' });
    expect(onPasteRefused).not.toHaveBeenCalled();
    expect(tiptap.getHTML()).toBe('<p>styled <strong>bold</strong></p>');
  });

  it('takes a paste of exactly the limit', () => {
    const { host, tiptap, onPasteRefused } = mount('<p></p>');
    tiptap.commands.focus();
    paste(host, { text: 'a'.repeat(MAX_PASTE_TEXT) });
    expect(onPasteRefused).not.toHaveBeenCalled();
    expect(tiptap.getText()).toHaveLength(MAX_PASTE_TEXT);
  });

  it('refuses a drop above the limit in the same way', () => {
    const { host, tiptap, onPasteRefused } = mount();
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', {
      value: { getData: (type: string) => (type === 'text/plain' ? 'a'.repeat(MAX_PASTE_TEXT + 1) : '') },
    });
    host.querySelector('.ProseMirror')?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(onPasteRefused).toHaveBeenCalledTimes(1);
    expect(tiptap.getHTML()).toBe('<p>hello world</p>');
  });
});

describe('a click in the empty area below the text', () => {
  const mousedown = (target: Element): MouseEvent => {
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };

  it('puts the caret at the end of the last block, where the toolbar can act', () => {
    const { host, handle, tiptap } = mount('<p>first</p><p>last</p>');
    expect(mousedown(host).defaultPrevented).toBe(true);
    expect(tiptap.state.selection.from).toBe(tiptap.state.doc.content.size - 1);
    handle.command('bulletList');
    expect(tiptap.getHTML()).toBe('<p>first</p><ul><li><p>last</p></li></ul>');
  });

  it('leaves a click anywhere else to the browser', () => {
    const { host } = mount('<p>first</p>');
    const elsewhere = host.appendChild(document.createElement('span'));
    expect(mousedown(elsewhere).defaultPrevented).toBe(false);
  });

  it('stops listening when the editor is destroyed', () => {
    const { host, handle } = mount('<p>first</p>');
    handle.destroy();
    expect(() => mousedown(host)).not.toThrow();
  });
});

describe('the editing area', () => {
  it('is a labelled multi-line text box', () => {
    const { host } = mount();
    const area = host.querySelector('.ProseMirror');
    expect(area?.getAttribute('role')).toBe('textbox');
    expect(area?.getAttribute('aria-multiline')).toBe('true');
    expect(area?.getAttribute('aria-label')).toBe('Rich text');
    expect(area?.getAttribute('aria-describedby')).toBe('hint');
  });

  it('injects no style element: the stylesheet is the page own', () => {
    mount();
    expect(document.querySelectorAll('style')).toHaveLength(0);
  });

  it('Escape asks the page to take focus away', () => {
    const { host, onEscape } = mount();
    host.querySelector('.ProseMirror')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onEscape).toHaveBeenCalledTimes(1);
  });
});

describe('destroy', () => {
  it('removes the editor and stops reporting', () => {
    const { host, handle, tiptap, changes, onState } = mount();
    onState.mockClear();
    handle.destroy();
    expect(tiptap.isDestroyed).toBe(true);
    expect(host.querySelector('.ProseMirror')).toBeNull();
    expect(onState).not.toHaveBeenCalled();
    expect(changes).toEqual([]);
  });
});
