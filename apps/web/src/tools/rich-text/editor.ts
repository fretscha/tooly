import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { nestingDepth, withoutInlineStyles } from './pastedHtml.ts';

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
 * What one paste or drop may carry. A megabyte of text in two-character lines is 500,000 paragraphs and froze the page
 * for over three seconds; 200,000 characters of it (100,000 paragraphs) takes 0.7 s, and the worst shape under these
 * limits, 125,000 one-character HTML paragraphs, about one second. HTML is allowed more because it carries markup that
 * the text does not.
 */
export const MAX_PASTE_TEXT = 200_000;
export const MAX_PASTE_HTML = 1_000_000;
/** Parsing time grows with the square of the nesting: 20,000 nested lists took 5.7 s, 500 levels take 20 ms. */
export const MAX_PASTE_DEPTH = 256;

export type PasteRefusal = 'size' | 'depth';

export interface EditorOptions {
  /** The accessible name of the editing area. */
  label?: string;
  /** Called after every transaction (typing, selection, formatting), so a toolbar can read `isActive` again. */
  onState?: () => void;
  /** Called when a paste or drop was refused for its size or nesting, before anything of it was parsed. */
  onPasteRefused?: (reason: PasteRefusal) => void;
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

function refuseLargePayload(
  event: Event,
  data: DataTransfer | null,
  onRefused: ((reason: PasteRefusal) => void) | undefined,
): boolean {
  if (!data) return false;
  const html = data.getData('text/html');
  const reason: PasteRefusal | undefined =
    data.getData('text/plain').length > MAX_PASTE_TEXT || html.length > MAX_PASTE_HTML
      ? 'size'
      : nestingDepth(html) > MAX_PASTE_DEPTH
        ? 'depth'
        : undefined;
  if (reason === undefined) return false;
  event.preventDefault();
  onRefused?.(reason);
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
    editorProps: {
      // Before ProseMirror's own handler, which parses the whole payload before any later hook could refuse it.
      handleDOMEvents: {
        paste: (_view, event) => refuseLargePayload(event, event.clipboardData, options.onPasteRefused),
        drop: (_view, event) => refuseLargePayload(event, event.dataTransfer, options.onPasteRefused),
      },
      transformPastedHTML: withoutInlineStyles,
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        ...(options.label ? { 'aria-label': options.label } : {}),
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
