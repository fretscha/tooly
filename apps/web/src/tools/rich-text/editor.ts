import { Editor, Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, Selection } from '@tiptap/pm/state';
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
 * The most text the document may hold, in UTF-16 code units (a character outside the Basic Multilingual Plane, such as
 * most emoji, counts as two), with each line break inside a block counted as one. The cost that sets it is Chrome
 * placing the caret in one long line of text that alternates between right-to-left and left-to-right characters: it
 * grows with the square of the line's length. Measured to an answered click, a keystroke in such a line takes 0.75 s at
 * 25,000 units, 1.03 s at 30,000 and 2.6 s at 50,000 (docs/security-model.md has the table).
 */
export const MAX_DOCUMENT_TEXT = 25_000;

/**
 * The most blocks the document may hold, counting paragraphs, headings, code blocks and rules. Lists, list items and
 * quotes are not counted: each holds at least one paragraph of its own. The cost that sets it is a heading or code
 * block over a selection of every item of a list, which takes each item out of every list and quote around it: it
 * grows with the square of the items and with their depth (select-all and Heading 1 over 800 items 10 levels deep:
 * 0.81 s; 1,000 items: 1.23 s; 1,500 items 50 levels deep: 8 s). Select-all and a format crashed the page at 50,000.
 * Ordinary documents at the caps answer within about a second (1.0 to 1.3 s with mixed-direction text at all three
 * caps). A document of 800 paragraphs that each sit in their own chain of 10 quotes is the known exception: a
 * whole-document list or paragraph command took 3.4 to 4.3 s there, because wrapper nodes are not counted. The page
 * recovers and nothing is lost (docs/security-model.md has the figures).
 */
export const MAX_DOCUMENT_BLOCKS = 800;

/**
 * The deepest the document may nest lists and quotes. The depth of a block is the number of lists (bulleted or
 * numbered) and quotes around it; list items are not counted, as each sits in a list. A top-level paragraph is at 0, an
 * item of a top-level list at 1, an item of a list inside that item at 2. ProseMirror draws the document recursively:
 * 700 levels overflowed the browser's stack and left the editor unusable. Depth also multiplies the cost of turning
 * every item into a heading or code block (see MAX_DOCUMENT_BLOCKS), which is what sets 10.
 */
export const MAX_DOCUMENT_DEPTH = 10;

/**
 * The longest text, in raw characters, a paste or a drop may carry; anything longer is refused before a character of it
 * is counted. The count of the document's own characters skips line breaks, so ten megabytes of bare line breaks
 * passed it, and ProseMirror then threw "Maximum call stack size exceeded" building a paragraph for each. A million
 * characters is forty times the document's own cap: no text that fits the document is near it.
 */
export const MAX_PASTE_LENGTH = 1_000_000;

export type RefusalCause = 'paste' | 'edit' | 'nesting';

export interface EditorOptions {
  /** The accessible name of the editing area. */
  label?: string;
  /** The id of the element that describes the editing area (the hint about leaving it with Escape). */
  describedBy?: string;
  /** Called after every transaction (typing, selection, formatting), so a toolbar can read `isActive` again. */
  onState?: () => void;
  /**
   * Called when a change was refused because it would take the document past a cap: `nesting` when it would nest
   * lists or quotes too deep; otherwise for its size, `paste` for a paste or a drop, `edit` for anything else (typing,
   * Enter, a command).
   */
  onRefused?: (cause: RefusalCause) => void;
  /**
   * While it returns true, the HTML is serialised once the edits pause instead of after each one: the page shows none
   * of it then (its source pane is frozen), and serialising a large document on every keystroke is what costs.
   */
  deferChange?: () => boolean;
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

type OnRefused = EditorOptions['onRefused'];

interface DocumentSize {
  text: number;
  blocks: number;
  depth: number;
}

const LEVELS = new Set(['bulletList', 'orderedList', 'blockquote']);

// ProseMirror nodes are immutable and a transaction rebuilds only the path from the root to what it changed, so a size
// remembered per node is reused for every untouched list and quote: a keystroke recounts the top level only.
const sizes = new WeakMap<ProseMirrorNode, DocumentSize>();

function sizeOf(node: ProseMirrorNode): DocumentSize {
  // The content size of a textblock is exactly its text in UTF-16 units plus one per line break, without a walk.
  if (node.isTextblock) return { text: node.content.size, blocks: 1, depth: 0 };
  if (node.isLeaf) return { text: 0, blocks: node.isBlock ? 1 : 0, depth: 0 };
  const known = sizes.get(node);
  if (known) return known;
  const size = { text: 0, blocks: 0, depth: 0 };
  node.forEach((child) => {
    const inner = sizeOf(child);
    size.text += inner.text;
    size.blocks += inner.blocks;
    size.depth = Math.max(size.depth, inner.depth);
  });
  if (LEVELS.has(node.type.name)) size.depth += 1;
  sizes.set(node, size);
  return size;
}

/**
 * Every change of the document (typing, Enter, a paste or drop, a command, undo and redo, a drag inside the editor) is
 * a transaction, and each one passes `filterTransaction` before it is applied. One that takes a measure above its cap
 * and makes it larger is dropped whole; one that makes none larger (deleting, formatting, moving the selection) is
 * always let through, so a full document can still be edited down. A dropped transaction changes nothing, including
 * the undo history.
 *
 * An input-method composition that crosses the cap keeps its uncommitted part: a documented limitation, see "An IME
 * composition" in docs/security-model.md. Refusing a composition the input method still shows would fight the browser.
 */
const documentCap = (onRefused: OnRefused) =>
  Extension.create({
    name: 'documentCap',
    addProseMirrorPlugins: () => [
      new Plugin({
        key: new PluginKey('documentCap'),
        filterTransaction: (tr, state) => {
          if (!tr.docChanged) return true;
          const before = sizeOf(state.doc);
          const after = sizeOf(tr.doc);
          const tooLong = after.text > MAX_DOCUMENT_TEXT && after.text > before.text;
          const tooMany = after.blocks > MAX_DOCUMENT_BLOCKS && after.blocks > before.blocks;
          const tooDeep = after.depth > MAX_DOCUMENT_DEPTH && after.depth > before.depth;
          if (!tooLong && !tooMany && !tooDeep) return true;
          const event: unknown = tr.getMeta('uiEvent');
          onRefused?.(tooLong || tooMany ? (event === 'paste' || event === 'drop' ? 'paste' : 'edit') : 'nesting');
          return false;
        },
      }),
    ],
  });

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
 * The text a paste would add to the document, counted the way the document counts it, in one pass over the string
 * without copying it: outside a code block line breaks only separate paragraphs and add no text; in a code block they
 * are kept, with CR LF and a lone CR each becoming one LF. It stops counting once past the cap.
 */
function pastedText(text: string, inCode: boolean): number {
  let units = 0;
  for (let index = 0; index < text.length && units <= MAX_DOCUMENT_TEXT; index += 1) {
    const code = text.charCodeAt(index);
    const lineBreak = code === 10 || code === 13;
    if (!lineBreak) units += 1;
    else if (inCode && !(code === 13 && text.charCodeAt(index + 1) === 10)) units += 1;
  }
  return units;
}

/**
 * The editor never reads HTML from outside. A paste or a drop from outside the editor inserts the `text/plain` flavour
 * and nothing else: the HTML flavour is not read, not parsed and not handed to ProseMirror, so no parser, schema or
 * hook ever sees it. It has to run before ProseMirror's own handlers (`handleDOMEvents`), because its `handlePaste`
 * and `handleDrop` props run after the clipboard has been parsed. `view.pasteText` is ProseMirror's own plain-text
 * path: it builds one paragraph per line (several line breaks in a row count as one) from DOM nodes it creates, one
 * text node in a code block, and goes through undo like typed text. A bare event is passed on, so the kit's paste hooks
 * (they read the clipboard of the event) find none.
 */
function insertPlainText(view: EditorView, text: string, onRefused: OnRefused): void {
  // Text the whole document could not hold is refused before ProseMirror builds a slice of it, so a clipboard of ten
  // megabytes costs one pass over its characters. Anything else goes through the document cap like every other change.
  // The raw length comes first: it is the one measure a clipboard of bare line breaks cannot slip under.
  const inCode = view.state.selection.$from.parent.type.spec.code === true;
  if (text.length > MAX_PASTE_LENGTH || pastedText(text, inCode) > MAX_DOCUMENT_TEXT) {
    onRefused?.('paste');
    return;
  }
  // A bare event, not the clipboard event: the kit's paste hooks read the clipboard of the event they are given.
  if (text !== '') view.pasteText(text, new Event('paste') as ClipboardEvent);
}

function handlePaste(view: EditorView, event: ClipboardEvent, onRefused: OnRefused): boolean {
  event.preventDefault();
  insertPlainText(view, event.clipboardData?.getData('text/plain') ?? '', onRefused);
  return true;
}

function handleDrop(view: EditorView, event: DragEvent, onRefused: OnRefused): boolean {
  // A drag that started inside the editor carries a slice of the document and no HTML that is read: ProseMirror's own
  // handling moves it.
  if (view.dragging) return false;
  event.preventDefault();
  const text = event.dataTransfer?.getData('text/plain') ?? '';
  if (text === '') return true;
  // Before the pointer is mapped: counted as outside a code block, the least it could add.
  if (text.length > MAX_PASTE_LENGTH || pastedText(text, false) > MAX_DOCUMENT_TEXT) {
    onRefused?.('paste');
    return true;
  }
  const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!at) return true;
  view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(at.pos))));
  insertPlainText(view, text, onRefused);
  return true;
}

/** How long the edits must pause before deferred HTML is serialised. */
const CHANGE_PAUSE_MS = 500;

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
  let pending: ReturnType<typeof setTimeout> | undefined;
  const report = (): void => {
    pending = undefined;
    onChange(editor.getHTML());
  };
  // A change still waiting to be reported is reported before a refusal, so that it cannot reach the page after the
  // refusal and clear it (the page clears a refusal on each change).
  const refused = (cause: RefusalCause): void => {
    if (pending !== undefined) {
      clearTimeout(pending);
      report();
    }
    options.onRefused?.(cause);
  };
  const editor = new Editor({
    element,
    extensions: [KIT, documentCap(refused), ...(options.onEscape ? [leaveWithEscape(options.onEscape)] : [])],
    // The stylesheet is editor.css, bundled with the page: an injected <style> element would need a CSP hash.
    injectCSS: false,
    // Paste rules (the kit's Markdown-like rules for bold, italic, strike and code) run on every match of the text a
    // paste inserts, and their cost and memory grow with the square of the matches: 4,000 `a` runs (16 KB) took 6 s.
    // Pasted text is inserted as the text it is. Input rules, which run on one typed character at a time, stay.
    enablePasteRules: false,
    editorProps: {
      handleDOMEvents: {
        paste: (view, event) => handlePaste(view, event, refused),
        drop: (view, event) => handleDrop(view, event, refused),
      },
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        ...(options.label ? { 'aria-label': options.label } : {}),
        ...(options.describedBy ? { 'aria-describedby': options.describedBy } : {}),
      },
    },
    onUpdate: () => {
      clearTimeout(pending);
      if (options.deferChange?.()) pending = setTimeout(report, CHANGE_PAUSE_MS);
      else report();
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
      clearTimeout(pending);
      element.removeEventListener('mousedown', clickBelowText);
      editor.destroy();
    },
  };
}
