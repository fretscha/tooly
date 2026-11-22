import type { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_DOCUMENT_BLOCKS,
  MAX_DOCUMENT_DEPTH,
  MAX_DOCUMENT_TEXT,
  MAX_PASTE_LENGTH,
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
  const onRefused = vi.fn();
  const handle = createEditor(
    host,
    (html) => {
      changes.push(html);
    },
    { label: 'Rich text', describedBy: 'hint', onState, onEscape, onRefused },
  );
  mounted.push(handle);
  const tiptap = tiptapOf(host);
  // The content is the starting point, not an edit: it is not in the undo history and not reported.
  tiptap.chain().setMeta('addToHistory', false).setContent(content, { emitUpdate: false }).run();
  return { host, handle, tiptap, changes, onState, onEscape, onRefused };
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

describe('while the page asks to defer the HTML (its source pane is frozen)', () => {
  it('serialises it once the edits pause, not after each one', () => {
    vi.useFakeTimers();
    try {
      const host = document.createElement('div');
      document.body.append(host);
      const changes: string[] = [];
      let defer = true;
      const handle = createEditor(host, (html) => changes.push(html), { deferChange: () => defer });
      mounted.push(handle);
      const tiptap = tiptapOf(host);
      const getHTML = vi.spyOn(tiptap, 'getHTML');
      tiptap.commands.insertContent('a');
      tiptap.commands.insertContent('b');
      tiptap.commands.insertContent('c');
      expect(getHTML).not.toHaveBeenCalled();
      expect(changes).toEqual([]);
      vi.advanceTimersByTime(1_000);
      expect(getHTML).toHaveBeenCalledTimes(1);
      expect(changes).toEqual(['<p>abc</p>']);
      defer = false;
      tiptap.commands.insertContent('d');
      expect(changes).toEqual(['<p>abc</p>', '<p>abcd</p>']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a pending change before a refusal, so the refusal is never cleared by an older change', () => {
    vi.useFakeTimers();
    try {
      const host = document.createElement('div');
      document.body.append(host);
      const events: string[] = [];
      const handle = createEditor(host, (html) => events.push(`change ${String(html.length)}`), {
        deferChange: () => true,
        onRefused: (cause) => events.push(`refused ${cause}`),
      });
      mounted.push(handle);
      const tiptap = tiptapOf(host);
      tiptap
        .chain()
        .setMeta('addToHistory', false)
        .setContent(`<p>${'a'.repeat(MAX_DOCUMENT_TEXT - 1)}</p>`, { emitUpdate: false })
        .run();
      tiptap.commands.setTextSelection(MAX_DOCUMENT_TEXT);
      tiptap.view.dispatch(tiptap.state.tr.insertText('b'));
      expect(events).toEqual([]);
      tiptap.view.dispatch(tiptap.state.tr.insertText('c'));
      expect(events).toEqual([`change ${String(MAX_DOCUMENT_TEXT + 7)}`, 'refused edit']);
      vi.advanceTimersByTime(1_000);
      expect(events).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops a pending serialisation when the editor is destroyed', () => {
    vi.useFakeTimers();
    try {
      const host = document.createElement('div');
      document.body.append(host);
      const changes: string[] = [];
      const handle = createEditor(host, (html) => changes.push(html), { deferChange: () => true });
      tiptapOf(host).commands.insertContent('a');
      handle.destroy();
      vi.advanceTimersByTime(1_000);
      expect(changes).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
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
    const { host, tiptap, onRefused } = mount('<p></p>');
    tiptap.commands.focus();
    const event = paste(host, {
      html: '<p style="color:red">styled <b>bold</b></p><script>1</script>',
      text: 'just text',
    });
    expect(event.defaultPrevented).toBe(true);
    expect(tiptap.getHTML()).toBe('<p>just text</p>');
    expect(onRefused).not.toHaveBeenCalled();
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

  it('refuses text longer than the whole document may be before handing it to ProseMirror', () => {
    const { host, tiptap, onRefused } = mount();
    const pasteText = vi.spyOn(tiptap.view, 'pasteText');
    try {
      const event = paste(host, { text: 'a'.repeat(MAX_DOCUMENT_TEXT + 1) });
      expect(event.defaultPrevented).toBe(true);
      expect(pasteText).not.toHaveBeenCalled();
    } finally {
      pasteText.mockRestore();
    }
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('paste');
    expect(tiptap.getHTML()).toBe('<p>hello world</p>');
  });
});

describe('the document cap', () => {
  /** What a keystroke produces: one transaction that inserts text at the selection. */
  const type = (tiptap: Editor, text: string): void => {
    tiptap.view.dispatch(tiptap.state.tr.insertText(text));
  };
  const lines = (count: number): string => '<p>a</p>'.repeat(count);
  const atTextCap = (): string => `<p>${'a'.repeat(MAX_DOCUMENT_TEXT)}</p>`;

  it('starts from a document of exactly both caps', () => {
    expect(mount(atTextCap()).tiptap.state.doc.textContent).toHaveLength(MAX_DOCUMENT_TEXT);
    expect(mount(lines(MAX_DOCUMENT_BLOCKS)).tiptap.state.doc.childCount).toBe(MAX_DOCUMENT_BLOCKS);
  });

  it('refuses one more character at the text cap, keeps the document, and says so as an edit', () => {
    const { tiptap, changes, onRefused } = mount(atTextCap());
    tiptap.commands.focus('end');
    const before = tiptap.state.doc;
    type(tiptap, 'b');
    expect(tiptap.state.doc).toBe(before);
    expect(changes).toEqual([]);
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('edit');
    // A line break inside a paragraph counts as one character of text.
    tiptap.commands.setHardBreak();
    expect(tiptap.state.doc).toBe(before);
  });

  it('still deletes and formats at the cap, and takes a character again once there is room', () => {
    const { handle, tiptap, onRefused } = mount(atTextCap());
    tiptap.commands.selectAll();
    handle.command('bold');
    handle.command('heading2');
    expect(tiptap.getHTML()).toBe(`<h2><strong>${'a'.repeat(MAX_DOCUMENT_TEXT)}</strong></h2>`);
    tiptap.view.dispatch(tiptap.state.tr.delete(1, 2));
    tiptap.commands.setTextSelection(1);
    type(tiptap, 'b');
    expect(tiptap.state.doc.textContent).toBe(`b${'a'.repeat(MAX_DOCUMENT_TEXT - 1)}`);
    expect(onRefused).not.toHaveBeenCalled();
  });

  it('takes text up to exactly the cap and refuses one unit more', () => {
    const { tiptap, onRefused } = mount('<p></p>');
    tiptap.commands.focus();
    type(tiptap, 'a'.repeat(MAX_DOCUMENT_TEXT - 1));
    type(tiptap, 'b');
    expect(tiptap.state.doc.textContent).toHaveLength(MAX_DOCUMENT_TEXT);
    expect(onRefused).not.toHaveBeenCalled();
    type(tiptap, 'c');
    expect(tiptap.state.doc.textContent).toHaveLength(MAX_DOCUMENT_TEXT);
    expect(onRefused).toHaveBeenCalledTimes(1);
  });

  it('counts a character outside the Basic Multilingual Plane as two units, as JavaScript strings do', () => {
    const fits = mount(`<p>${'a'.repeat(MAX_DOCUMENT_TEXT - 2)}</p>`);
    fits.tiptap.commands.focus('end');
    type(fits.tiptap, '\u{1F600}');
    expect(fits.tiptap.state.doc.textContent.endsWith('\u{1F600}')).toBe(true);
    const over = mount(`<p>${'a'.repeat(MAX_DOCUMENT_TEXT - 1)}</p>`);
    over.tiptap.commands.focus('end');
    type(over.tiptap, '\u{1F600}');
    expect(over.tiptap.state.doc.textContent).not.toContain('\u{1F600}');
    expect(over.onRefused).toHaveBeenCalledTimes(1);
  });

  it('takes a paste that fits and refuses one that does not as a whole', () => {
    const { host, tiptap, onRefused } = mount(`<p>${'a'.repeat(MAX_DOCUMENT_TEXT - 10)}</p>`);
    tiptap.commands.focus('end');
    paste(host, { text: 'b'.repeat(10) });
    expect(tiptap.state.doc.textContent).toHaveLength(MAX_DOCUMENT_TEXT);
    const before = tiptap.state.doc;
    paste(host, { text: 'c' });
    expect(tiptap.state.doc).toBe(before);
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('paste');
  });

  it('refuses a paste of more lines than there is room for as a whole, and takes one that fits', () => {
    const { host, tiptap, onRefused } = mount(lines(MAX_DOCUMENT_BLOCKS - 2));
    tiptap.commands.focus('end');
    const before = tiptap.state.doc;
    // The first line goes into the paragraph of the caret, each further line is a paragraph of its own.
    paste(host, { text: 'x\ny\nz\nw' });
    expect(tiptap.state.doc).toBe(before);
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('paste');
    paste(host, { text: 'x\ny\nz' });
    expect(tiptap.state.doc.childCount).toBe(MAX_DOCUMENT_BLOCKS);
    expect(tiptap.state.doc.textContent.endsWith('axyz')).toBe(true);
  });

  it('takes blocks up to exactly the cap and refuses Enter, a split list item and a rule beyond it', () => {
    const { handle, tiptap, onRefused } = mount(`${lines(MAX_DOCUMENT_BLOCKS - 2)}<ul><li><p>ab</p></li></ul>`);
    tiptap.commands.setTextSelection(tiptap.state.doc.content.size - 4);
    // The list item's paragraph is block number cap - 1; one split reaches the cap.
    expect(tiptap.commands.splitListItem('listItem')).toBe(true);
    expect(onRefused).not.toHaveBeenCalled();
    const before = tiptap.state.doc;
    tiptap.commands.splitListItem('listItem');
    tiptap.commands.splitBlock();
    handle.command('horizontalRule');
    expect(tiptap.state.doc).toBe(before);
    expect(onRefused).toHaveBeenCalledTimes(3);
    expect(onRefused.mock.calls.every(([cause]) => cause === 'edit')).toBe(true);
  });

  it('counts a rule as a block, so rules cannot pile up without limit', () => {
    const { handle, tiptap } = mount(lines(MAX_DOCUMENT_BLOCKS - 1));
    tiptap.commands.focus('end');
    handle.command('horizontalRule');
    const before = tiptap.state.doc;
    expect(before.textContent).toHaveLength(MAX_DOCUMENT_BLOCKS - 1);
    for (let index = 0; index < 3; index += 1) handle.command('horizontalRule');
    expect(tiptap.state.doc).toBe(before);
  });

  it('keeps the undo history intact after a refusal', () => {
    const { handle, tiptap } = mount(`<p>${'a'.repeat(MAX_DOCUMENT_TEXT - 1)}</p>`);
    tiptap.commands.focus('end');
    type(tiptap, 'b');
    type(tiptap, 'c');
    expect(tiptap.state.doc.textContent.endsWith('ab')).toBe(true);
    handle.command('undo');
    expect(tiptap.state.doc.textContent).toBe('a'.repeat(MAX_DOCUMENT_TEXT - 1));
    handle.command('redo');
    expect(tiptap.state.doc.textContent).toBe(`${'a'.repeat(MAX_DOCUMENT_TEXT - 1)}b`);
  });
});

describe('the nesting cap', () => {
  type Level = 'ul' | 'ol' | 'quote';
  /** `levels` from the outside in; every list level holds an item with a paragraph before the next level. */
  const nested = (levels: readonly Level[], deepest = '<p>z</p>'): string =>
    levels.reduceRight((inner, level) => {
      if (level === 'quote') return `<blockquote>${inner}</blockquote>`;
      return `<${level}><li><p>a</p>${inner}</li></${level}>`;
    }, deepest);
  const repeat = (pattern: readonly Level[], count: number): Level[] =>
    Array.from({ length: count }, (_, index) => pattern[index % pattern.length] as Level);
  /** A list of two items, x and y, as the deepest level: y can be nested under x by Tab. */
  const twoItems = '<ul><li><p>x</p></li><li><p>y</p></li></ul>';
  const atY = (tiptap: Editor): void => {
    let at = 0;
    tiptap.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === 'y') at = pos + 1;
    });
    tiptap.commands.setTextSelection(at);
  };

  it.each<[string, readonly Level[]]>([
    ['bulleted lists', ['ul']],
    ['numbered lists', ['ol']],
    ['quotes', ['quote']],
    ['quotes, bulleted and numbered lists mixed', ['quote', 'ul', 'ol']],
  ])('takes exactly the cap and refuses one level more: %s', (_name, pattern) => {
    const fits = mount(nested(repeat(pattern, MAX_DOCUMENT_DEPTH)));
    expect(fits.tiptap.state.doc.textContent.endsWith('z')).toBe(true);
    expect(fits.onRefused).not.toHaveBeenCalled();
    const over = mount(nested(repeat(pattern, MAX_DOCUMENT_DEPTH + 1)));
    expect(over.tiptap.getHTML()).toBe('<p></p>');
    expect(over.onRefused).toHaveBeenCalledExactlyOnceWith('nesting');
  });

  it('refuses nesting a list item one level deeper than the cap, and keeps the document and its history', () => {
    const { tiptap, handle, onRefused } = mount(nested(repeat(['ul'], MAX_DOCUMENT_DEPTH - 1), twoItems));
    atY(tiptap);
    tiptap.view.dispatch(tiptap.state.tr.insertText('!'));
    const before = tiptap.state.doc;
    expect(tiptap.commands.sinkListItem('listItem')).toBe(true);
    expect(tiptap.state.doc).toBe(before);
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('nesting');
    handle.command('undo');
    expect(tiptap.state.doc.textContent).not.toContain('!');
    handle.command('redo');
    expect(tiptap.state.doc).toEqual(before);
  });

  /** The deepest nesting in the document, counted as the editor counts it, by a plain walk. */
  const depthOf = (tiptap: Editor): number => {
    let deepest = 0;
    tiptap.state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return;
      const at = tiptap.state.doc.resolve(pos);
      let levels = 0;
      for (let depth = at.depth; depth > 0; depth -= 1)
        if (['bulletList', 'orderedList', 'blockquote'].includes(at.node(depth).type.name)) levels += 1;
      deepest = Math.max(deepest, levels);
    });
    return deepest;
  };

  it.each([
    ['a second paragraph of the deepest item', 1, '<ul><li><p>x</p><p>y</p></li></ul>'],
    ['a quote in the deepest item', 2, '<ul><li><p>x</p><blockquote><p>y</p></blockquote></li></ul>'],
  ])('refuses wrapping in a quote or a list one level deeper than the cap: %s', (_name, own, deepest) => {
    const { tiptap, onRefused } = mount(nested(repeat(['ul'], MAX_DOCUMENT_DEPTH - own), deepest));
    const levels = depthOf(tiptap);
    const before = tiptap.state.doc;
    atY(tiptap);
    expect(tiptap.commands.wrapIn('blockquote')).toBe(true);
    atY(tiptap);
    expect(tiptap.commands.wrapInList('bulletList')).toBe(true);
    // ProseMirror finds no numbered-list wrapping for a paragraph of a quote in a list item; where it does, the cap
    // refuses it like the others.
    atY(tiptap);
    tiptap.commands.wrapInList('orderedList');
    expect(tiptap.state.doc).toBe(before);
    expect(onRefused.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(onRefused.mock.calls.every(([cause]) => cause === 'nesting')).toBe(true);
    expect(levels).toBe(MAX_DOCUMENT_DEPTH);
  });

  it('never lets a toolbar command take the document past the cap', () => {
    // Each shape with the number of levels of its own, so that every document starts at exactly the cap.
    const shapes: Array<[number, string]> = [
      [1, '<ul><li><p>x</p><p>y</p></li></ul>'],
      [2, '<ul><li><p>x</p><blockquote><p>y</p></blockquote></li></ul>'],
      [1, '<blockquote><p>x</p><p>y</p></blockquote>'],
      [1, '<ol><li><p>x</p></li><li><p>y</p></li></ol>'],
    ];
    for (const [own, deepest] of shapes)
      for (const command of ['blockquote', 'bulletList', 'orderedList', 'codeBlock', 'heading1'] as const) {
        const { handle, tiptap } = mount(nested(repeat(['ul'], MAX_DOCUMENT_DEPTH - own), deepest));
        expect(depthOf(tiptap)).toBe(MAX_DOCUMENT_DEPTH);
        atY(tiptap);
        handle.command(command);
        handle.command(command);
        expect(depthOf(tiptap), `${command} in ${deepest}`).toBeLessThanOrEqual(MAX_DOCUMENT_DEPTH);
        handle.destroy();
      }
  });

  it('still types, splits and un-nests at the cap', () => {
    const { tiptap, onRefused } = mount(nested(repeat(['ul'], MAX_DOCUMENT_DEPTH - 1), twoItems));
    atY(tiptap);
    tiptap.view.dispatch(tiptap.state.tr.insertText('!'));
    expect(tiptap.commands.splitListItem('listItem')).toBe(true);
    tiptap.view.dispatch(tiptap.state.tr.insertText('w'));
    expect(tiptap.state.doc.textContent.endsWith('xy!w')).toBe(true);
    const before = tiptap.state.doc;
    expect(tiptap.commands.liftListItem('listItem')).toBe(true);
    expect(tiptap.state.doc).not.toBe(before);
    expect(onRefused).not.toHaveBeenCalled();
  });
});

describe('what a paste counts before it is handed to ProseMirror', () => {
  it('counts the text the document would hold, so line breaks between paragraphs do not count', () => {
    const { host, tiptap, onRefused } = mount('<p></p>');
    tiptap.commands.focus();
    // 600 lines of 40 letters with CRLF: 25,198 characters on the clipboard, 24,000 of text in the document.
    const text = `${'a'.repeat(40)}\r\n`.repeat(599) + 'a'.repeat(40);
    expect(text.length).toBeGreaterThan(MAX_DOCUMENT_TEXT);
    paste(host, { text });
    expect(onRefused).not.toHaveBeenCalled();
    expect(tiptap.state.doc.textContent).toHaveLength(24_000);
    expect(tiptap.state.doc.childCount).toBe(600);
  });

  it('counts line breaks as text in a code block, where they are kept', () => {
    const { host, handle, tiptap, onRefused } = mount('<p></p>');
    tiptap.commands.focus();
    handle.command('codeBlock');
    const pasteText = vi.spyOn(tiptap.view, 'pasteText');
    try {
      paste(host, { text: `${'a'.repeat(MAX_DOCUMENT_TEXT - 1)}\r\nb` });
      expect(pasteText).not.toHaveBeenCalled();
    } finally {
      pasteText.mockRestore();
    }
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('paste');
    paste(host, { text: `${'a'.repeat(MAX_DOCUMENT_TEXT - 2)}\r\nb` });
    expect(tiptap.state.doc.textContent).toHaveLength(MAX_DOCUMENT_TEXT);
  });
});

describe('the raw length of a paste', () => {
  // Bare line breaks add no text, so the count of the document's characters passes them; ProseMirror then builds a
  // paragraph or a call per line and overflows the stack on ten megabytes.
  it('refuses a clipboard of line breaks above the limit before counting or building anything', () => {
    const { host, tiptap, onRefused } = mount();
    // Stubbed: the unfixed code would build a million paragraphs here, which jsdom cannot do in a useful time. The
    // real ten megabytes are in the e2e spec.
    const pasteText = vi.spyOn(tiptap.view, 'pasteText').mockImplementation(() => undefined);
    try {
      const event = paste(host, { text: '\n'.repeat(MAX_PASTE_LENGTH + 1) });
      expect(event.defaultPrevented).toBe(true);
      expect(pasteText).not.toHaveBeenCalled();
    } finally {
      pasteText.mockRestore();
    }
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('paste');
    expect(tiptap.getHTML()).toBe('<p>hello world</p>');
  });

  it('takes a clipboard exactly at the limit on to the document cap, and refuses one character more', () => {
    const { host, tiptap, onRefused } = mount();
    const pasteText = vi.spyOn(tiptap.view, 'pasteText').mockImplementation(() => undefined);
    try {
      paste(host, { text: '\n'.repeat(MAX_PASTE_LENGTH) });
      expect(pasteText).toHaveBeenCalledTimes(1);
      expect(onRefused).not.toHaveBeenCalled();
      paste(host, { text: '\n'.repeat(MAX_PASTE_LENGTH + 1) });
      expect(pasteText).toHaveBeenCalledTimes(1);
      expect(onRefused).toHaveBeenCalledExactlyOnceWith('paste');
    } finally {
      pasteText.mockRestore();
    }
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

  it('refuses dropped text longer than the whole document may be, and says so', () => {
    const { host, onRefused } = mount();
    const event = drop(host, { text: 'a'.repeat(MAX_DOCUMENT_TEXT + 1) });
    expect(event.defaultPrevented).toBe(true);
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('paste');
  });

  it('refuses dropped text of more than the raw length limit, even when it is only line breaks', () => {
    const { host, onRefused } = mount();
    const event = drop(host, { text: '\n'.repeat(MAX_PASTE_LENGTH + 1) });
    expect(event.defaultPrevented).toBe(true);
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('paste');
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
