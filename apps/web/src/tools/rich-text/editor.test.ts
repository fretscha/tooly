import type { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_PASTE_TEXT, createEditor, type EditorCommand, type EditorHandle } from './editor.ts';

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

describe('pasting takes the plain text and nothing else', () => {
  it('inserts the text/plain flavour and ignores the text/html flavour', () => {
    const { host, tiptap, onPasteRefused } = mount('<p></p>');
    tiptap.commands.focus();
    const event = paste(host, {
      html: '<p style="color:red">styled <b>bold</b></p><script>1</script>',
      text: 'just text',
    });
    expect(event.defaultPrevented).toBe(true);
    expect(tiptap.getHTML()).toBe('<p>just text</p>');
    expect(onPasteRefused).not.toHaveBeenCalled();
  });

  it('inserts nothing, and prevents the browser default, when only text/html is on the clipboard', () => {
    const { host, tiptap } = mount('<p>keep</p>');
    tiptap.commands.focus();
    const event = paste(host, { html: '<p>html only</p><img src=x onerror=alert(1)>' });
    expect(event.defaultPrevented).toBe(true);
    expect(tiptap.getHTML()).toBe('<p>keep</p>');
  });

  it('never reads text/html, parses HTML, or hands it to ProseMirror', () => {
    const { host, tiptap } = mount('<p></p>');
    tiptap.commands.focus();
    const reads: string[] = [];
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        getData: (type: string) => {
          reads.push(type);
          return type === 'text/plain' ? 'x' : '<p>y</p>';
        },
      },
    });
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');
    try {
      host.querySelector('.ProseMirror')?.dispatchEvent(event);
      expect(reads).toEqual(['text/plain']);
      expect(parse).not.toHaveBeenCalled();
    } finally {
      parse.mockRestore();
    }
    // Tiptap installs an identity `transformPastedHTML` of its own; nothing here sets one, a clipboard parser, or a
    // paste or drop prop, and the handlers above never call a path that would reach them.
    const given = Object.keys(tiptap.options.editorProps);
    for (const hook of ['transformPastedHTML', 'clipboardParser', 'handlePaste', 'handleDrop'])
      expect(given, hook).not.toContain(hook);
  });

  it('keeps text that looks like markup as that text', () => {
    const { host, tiptap } = mount('<p></p>');
    tiptap.commands.focus();
    paste(host, { text: '<b>x</b> & <img src=x onerror=alert(1)>' });
    expect(tiptap.getHTML()).toBe('<p>&lt;b&gt;x&lt;/b&gt; &amp; &lt;img src=x onerror=alert(1)&gt;</p>');
  });

  it('inserts text that looks like Markdown literally: no paste rule turns it into marks', () => {
    const { host, tiptap } = mount('<p></p>');
    tiptap.commands.focus();
    paste(host, { text: '**a** *b* ~~c~~ `d`' });
    expect(tiptap.getHTML()).toBe('<p>**a** *b* ~~c~~ `d`</p>');
  });

  it('turns lines into paragraphs, and keeps them as lines in a code block', () => {
    const { host, handle, tiptap } = mount('<p></p>');
    tiptap.commands.focus();
    paste(host, { text: 'one\ntwo' });
    expect(tiptap.getHTML()).toBe('<p>one</p><p>two</p>');
    handle.command('codeBlock');
    paste(host, { text: 'a\n  b' });
    expect(tiptap.getHTML()).toContain('<pre><code>');
    expect(tiptap.getText()).toContain('a\n  b');
  });

  it('puts the text in a list item, and as one undo step', () => {
    const { host, handle, tiptap } = mount('<ul><li><p>item</p></li></ul>');
    tiptap.commands.focus('end');
    paste(host, { text: ' more' });
    expect(tiptap.getHTML()).toBe('<ul><li><p>item more</p></li></ul>');
    handle.command('undo');
    expect(tiptap.getHTML()).toBe('<ul><li><p>item</p></li></ul>');
  });

  it('refuses text above the limit, says so, and prevents the default', () => {
    const { host, tiptap, onPasteRefused } = mount();
    const event = paste(host, { text: 'a'.repeat(MAX_PASTE_TEXT + 1) });
    expect(event.defaultPrevented).toBe(true);
    expect(onPasteRefused).toHaveBeenCalledTimes(1);
    expect(tiptap.getHTML()).toBe('<p>hello world</p>');
  });

  it('takes text of exactly the limit', () => {
    const { host, tiptap, onPasteRefused } = mount('<p></p>');
    tiptap.commands.focus();
    paste(host, { text: 'a'.repeat(MAX_PASTE_TEXT) });
    expect(onPasteRefused).not.toHaveBeenCalled();
    expect(tiptap.getText()).toHaveLength(MAX_PASTE_TEXT);
  });
});

describe('dropping', () => {
  // jsdom has no layout, so ProseMirror cannot map the pointer to a position: the editor refuses the HTML and the
  // files before it asks for one, which is what is tested here. Inserting dropped text is covered in the e2e spec.
  const drop = (host: HTMLElement, transfer: { text?: string; html?: string; files?: number }): Event => {
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', {
      value: {
        getData: (type: string) =>
          (type === 'text/html' ? transfer.html : type === 'text/plain' ? transfer.text : '') ?? '',
        files: Array.from({ length: transfer.files ?? 0 }),
      },
    });
    Object.assign(event, { clientX: 5, clientY: 5 });
    host.querySelector('.ProseMirror')?.dispatchEvent(event);
    return event;
  };

  it('takes over a drop from outside, so no HTML is read, and inserts nothing for a file or HTML alone', () => {
    const { host, tiptap } = mount('<p>keep</p>');
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
    try {
      expect(drop(host, { html: '<p>x</p><img src=x onerror=alert(1)>' }).defaultPrevented).toBe(true);
      expect(drop(host, { files: 1 }).defaultPrevented).toBe(true);
    } finally {
      Reflect.deleteProperty(document, 'elementFromPoint');
    }
    expect(tiptap.getHTML()).toBe('<p>keep</p>');
  });

  it('refuses dropped text above the limit and says so', () => {
    const { host, onPasteRefused } = mount();
    const event = drop(host, { text: 'a'.repeat(MAX_PASTE_TEXT + 1) });
    expect(event.defaultPrevented).toBe(true);
    expect(onPasteRefused).toHaveBeenCalledTimes(1);
  });

  it('leaves ProseMirror its own drag of a selection inside the editor', () => {
    const { host, tiptap } = mount('<p>move me</p>');
    // `dragging` is what ProseMirror sets when a drag starts in the editor; the drop then uses its slice, not HTML.
    (tiptap.view as unknown as { dragging: unknown }).dragging = { slice: null, move: false };
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
    try {
      expect(drop(host, { html: '<p>x</p>' }).defaultPrevented).toBe(false);
    } finally {
      Reflect.deleteProperty(document, 'elementFromPoint');
      (tiptap.view as unknown as { dragging: unknown }).dragging = null;
    }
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
