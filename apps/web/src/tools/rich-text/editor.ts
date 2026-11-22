import { Editor, Extension } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';

export type EditorCommand =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'paragraph'
  | 'bulletList'
  | 'orderedList'
  | 'blockquote'
  | 'codeBlock'
  | 'horizontalRule'
  | 'undo'
  | 'redo';

export interface EditorHandle {
  command(name: EditorCommand): void;
  /**
   * Whether the selection is in the mark or block a command sets; for undo and redo, whether there is something to
   * do.
   */
  isActive(name: EditorCommand): boolean;
  destroy(): void;
}

/**
 * The most plain text one paste or drop may carry. A megabyte in two-character lines is 500,000 paragraphs and froze
 * the page for over three seconds. The limit is set by measuring to an answered click: 100,000 characters of the worst
 * shape (two-character lines into a paragraph) answer in 0.9 s, 150,000 in 1.3 s.
 */
export const MAX_PASTE_TEXT = 100_000;

export interface EditorOptions {
  /** The accessible name of the editing area. */
  label?: string;
  /** The id of the element that describes the editing area (the hint about leaving it with Escape). */
  describedBy?: string;
  /** Called after every transaction (typing, selection, formatting), so a toolbar can read `isActive` again. */
  onState?: () => void;
  /** Called when a paste or drop was refused for its size. */
  onPasteRefused?: () => void;
  /** Called when Escape is pressed in the editing area, so the page can move focus out of it. */
  onEscape?: () => void;
}

/**
 * The editor only knows the nodes and marks of this list, and everything it is given (typed, pasted, dropped, set) is
 * parsed through that schema: a tag, attribute or style it does not know is dropped before it reaches the DOM. Link
 * and underline are off because the tool offers neither, and the trailing node is off because it would add an empty
 * paragraph after every list, quote and code block to the HTML shown; the gap cursor still lets the caret leave a
 * block at the end. The kit's other defaults (hard break, history) stay.
 */
const KIT = StarterKit.configure({ link: false, underline: false, trailingNode: false });

// The kit's list items bind Tab to nesting an item under the one before it, and let go where that is impossible, so
// Tab alone could keep a keyboard user in a list for a few presses. Escape always hands focus to the page.
const leaveWithEscape = (onEscape: () => void) =>
  Extension.create({
    name: 'leaveWithEscape',
    addKeyboardShortcuts: () => ({
      Escape: () => {
        onEscape();
        return true;
      },
    }),
  });

/**
 * The editor never reads HTML from outside. A paste or a drop from outside the editor inserts the `text/plain` flavour
 * and nothing else: the HTML flavour is not read, not parsed and not handed to ProseMirror, so no parser, schema or
 * hook ever sees it. It has to run before ProseMirror's own handlers (`handleDOMEvents`), because its `handlePaste`
 * and `handleDrop` props run after the clipboard has been parsed. `view.pasteText` is ProseMirror's own plain-text
 * path: it builds one paragraph per line (several line breaks in a row count as one) from DOM nodes it creates, one
 * text node in a code block, and goes through undo like typed text. A bare event is passed on, so the kit's paste hooks
 * (they read the clipboard of the event) find none.
 */
function insertPlainText(view: EditorView, text: string, onRefused: (() => void) | undefined): void {
  if (text.length > MAX_PASTE_TEXT) {
    onRefused?.();
    return;
  }
  // A bare event, not the clipboard event: the kit's paste hooks read the clipboard of the event they are given.
  if (text !== '') view.pasteText(text, new Event('paste') as ClipboardEvent);
}

function handlePaste(view: EditorView, event: ClipboardEvent, onRefused: (() => void) | undefined): boolean {
  event.preventDefault();
  insertPlainText(view, event.clipboardData?.getData('text/plain') ?? '', onRefused);
  return true;
}

function handleDrop(view: EditorView, event: DragEvent, onRefused: (() => void) | undefined): boolean {
  // A drag that started inside the editor carries a slice of the document and no HTML that is read: ProseMirror's own
  // handling moves it.
  if (view.dragging) return false;
  event.preventDefault();
  const text = event.dataTransfer?.getData('text/plain') ?? '';
  if (text === '') return true;
  if (text.length > MAX_PASTE_TEXT) {
    onRefused?.();
    return true;
  }
  const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!at) return true;
  view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(at.pos))));
  insertPlainText(view, text, onRefused);
  return true;
}

type Run = (editor: Editor) => boolean;

const chain = (editor: Editor) => editor.chain().focus();

const COMMANDS: Record<EditorCommand, Run> = {
  bold: (e) => chain(e).toggleBold().run(),
  italic: (e) => chain(e).toggleItalic().run(),
  strike: (e) => chain(e).toggleStrike().run(),
  code: (e) => chain(e).toggleCode().run(),
  heading1: (e) => chain(e).toggleHeading({ level: 1 }).run(),
  heading2: (e) => chain(e).toggleHeading({ level: 2 }).run(),
  heading3: (e) => chain(e).toggleHeading({ level: 3 }).run(),
  paragraph: (e) => chain(e).setParagraph().run(),
  bulletList: (e) => chain(e).toggleBulletList().run(),
  orderedList: (e) => chain(e).toggleOrderedList().run(),
  blockquote: (e) => chain(e).toggleBlockquote().run(),
  codeBlock: (e) => chain(e).toggleCodeBlock().run(),
  horizontalRule: (e) => chain(e).setHorizontalRule().run(),
  undo: (e) => chain(e).undo().run(),
  redo: (e) => chain(e).redo().run(),
};

const ACTIVE: Record<EditorCommand, Run> = {
  bold: (e) => e.isActive('bold'),
  italic: (e) => e.isActive('italic'),
  strike: (e) => e.isActive('strike'),
  code: (e) => e.isActive('code'),
  heading1: (e) => e.isActive('heading', { level: 1 }),
  heading2: (e) => e.isActive('heading', { level: 2 }),
  heading3: (e) => e.isActive('heading', { level: 3 }),
  paragraph: (e) => e.isActive('paragraph'),
  bulletList: (e) => e.isActive('bulletList'),
  orderedList: (e) => e.isActive('orderedList'),
  blockquote: (e) => e.isActive('blockquote'),
  codeBlock: (e) => e.isActive('codeBlock'),
  // A rule has no content to be "inside" of.
  horizontalRule: () => false,
  undo: (e) => e.can().undo(),
  redo: (e) => e.can().redo(),
};

/**
 * Mounts the editor in `element`. `onChange` gets `getHTML()` after every change of the content; nothing renders that
 * string a second time.
 */
export function createEditor(
  element: HTMLElement,
  onChange: (html: string) => void,
  options: EditorOptions = {},
): EditorHandle {
  const editor = new Editor({
    element,
    extensions: [KIT, ...(options.onEscape ? [leaveWithEscape(options.onEscape)] : [])],
    // The stylesheet is editor.css, bundled with the page: an injected <style> element would need a CSP hash.
    injectCSS: false,
    // Paste rules (the kit's Markdown-like rules for bold, italic, strike and code) run on every match of the text a
    // paste inserts, and their cost and memory grow with the square of the matches: 4,000 `a` runs (16 KB) took 6 s.
    // Pasted text is inserted as the text it is. Input rules, which run on one typed character at a time, stay.
    enablePasteRules: false,
    editorProps: {
      handleDOMEvents: {
        paste: (view, event) => handlePaste(view, event, options.onPasteRefused),
        drop: (view, event) => handleDrop(view, event, options.onPasteRefused),
      },
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        ...(options.label ? { 'aria-label': options.label } : {}),
        ...(options.describedBy ? { 'aria-describedby': options.describedBy } : {}),
      },
    },
    onUpdate: ({ editor: updated }) => {
      onChange(updated.getHTML());
    },
    onTransaction: () => {
      options.onState?.();
    },
  });
  // A click in the empty area below the last block lands on the editing area's container, and the browser would put
  // ProseMirror's selection between the blocks, where no toolbar command can act: the caret goes to the end of the
  // text instead.
  const clickBelowText = (event: MouseEvent): void => {
    if (event.target !== element) return;
    event.preventDefault();
    editor.commands.focus('end');
  };
  element.addEventListener('mousedown', clickBelowText);
  return {
    command: (name) => {
      COMMANDS[name](editor);
    },
    isActive: (name) => ACTIVE[name](editor),
    destroy: () => {
      element.removeEventListener('mousedown', clickBelowText);
      editor.destroy();
    },
  };
}
