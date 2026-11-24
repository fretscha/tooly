import type { ToolDef } from '@tooly/tools';
import { m } from '../paraglide/messages.js';
import type { Locale } from './locale.ts';

/**
 * The optional note of a tool page (`tool_<slug>_page_note`): text the generic form cannot show next to a result,
 * such as what a verdict means and what the tool does not check. Read at build time, so the browser loads no
 * catalogue. The key has its own suffix because a custom UI may own a `tool_<slug>_note` message with inputs
 * (rich-text does), which would render here without them.
 */
export type NoteBlock = { kind: 'paragraph'; text: string } | { kind: 'list'; title: string; items: string[] };

const ITEM = /^- /;

/**
 * A note's blocks. Messages are plain strings, so the note keeps to two shapes: paragraphs separated by a blank line,
 * and lists, a block whose lines all start with "- " (after an optional first line as its title). The page renders
 * every block as text, never as markup.
 */
export function noteBlocks(text: string): NoteBlock[] {
  return text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => block !== '')
    .map((block): NoteBlock => {
      const lines = block.split('\n').map((line) => line.trim());
      const [first = '', ...rest] = lines;
      if (lines.every((line) => ITEM.test(line))) {
        return { kind: 'list', title: '', items: lines.map((line) => line.replace(ITEM, '')) };
      }
      if (rest.length > 0 && !ITEM.test(first) && rest.every((line) => ITEM.test(line))) {
        return { kind: 'list', title: first, items: rest.map((line) => line.replace(ITEM, '')) };
      }
      return { kind: 'paragraph', text: lines.join(' ') };
    });
}

type Message = (inputs?: Record<string, never>, options?: { locale?: Locale }) => string;

export function toolNote(tool: Pick<ToolDef, 'slug'>, locale: Locale): string | undefined {
  const candidate: unknown = (m as Record<string, unknown>)[`tool_${tool.slug.replaceAll('-', '_')}_page_note`];
  return typeof candidate === 'function' ? (candidate as Message)({}, { locale }) : undefined;
}
