import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { countTags, htmlShape } from './htmlShape.ts';
import { withoutInlineStyles } from './pastedHtml.ts';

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
 * for over three seconds; 200,000 characters of it (100,000 paragraphs) takes 0.8 s. HTML is allowed more characters
 * because it carries markup that the text does not; what bounds its cost is the number of tags (below).
 */
export const MAX_PASTE_TEXT = 200_000;
export const MAX_PASTE_HTML = 1_000_000;
/**
 * The browser's own HTML parser is quadratic in the number of tags once nesting passes its depth cap of 512 (measured
 * in the task report: 5,000 nested tags 46 ms, 20,000 about 0.8 s, 40,000 about 3 s), and a string says little about
 * how deep it nests (an unmatched end tag, a slash on a div and every comment form change it). The tags are counted on
 * the string, before anything is parsed, which bounds the parse whatever the nesting.
 */
export const MAX_PASTE_TAGS = 16_000;
/** After the parse: what ProseMirror then has to turn into a document (283 ms for a chain of 6,400 elements). */
export const MAX_PASTE_ELEMENTS = 20_000;
export const MAX_PASTE_DEPTH = 256;

export interface EditorOptions {
  /** The accessible name of the editing area. */
  label?: string;
  /** The id of the element that describes the editing area (the hint about leaving it with Escape). */
  describedBy?: string;
  /** Called after every transaction (typing, selection, formatting), so a toolbar can read `isActive` again. */
  onState?: () => void;
  /** Called when a paste or drop was refused for its size or nesting, before anything of it was parsed. */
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

function refuseLargePayload(event: Event, data: DataTransfer | null, onRefused: (() => void) | undefined): boolean {
  if (!data) return false;
  const html = data.getData('text/html');
  if (data.getData('text/plain').length > MAX_PASTE_TEXT || html.length > MAX_PASTE_HTML)
    return refuse(event, onRefused);
  if (countTags(html) > MAX_PASTE_TAGS) return refuse(event, onRefused);
  if (html !== '') {
    // The tree the browser makes of the string, parsed inertly, decides how much ProseMirror has to build.
    const { elements, depth } = htmlShape(withoutInlineStyles(html));
    if (elements > MAX_PASTE_ELEMENTS || depth > MAX_PASTE_DEPTH) return refuse(event, onRefused);
  }
  return false;
}

function refuse(event: Event, onRefused: (() => void) | undefined): true {
  event.preventDefault();
  onRefused?.();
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
