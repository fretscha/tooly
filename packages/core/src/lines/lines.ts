import { assertWithinLimit } from '../format/limits.ts';

export interface LinesOptions {
  trim: boolean;
  removeEmpty: boolean;
  lowercase: boolean;
  dedupe: boolean;
  sort: 'none' | 'asc' | 'desc';
  reverse: boolean;
  itemPrefix: string;
  itemSuffix: string;
  separator: string;
  listPrefix: string;
  listSuffix: string;
}

const LINE_BREAK = /\r\n|\n|\r/;

function split(text: string): string[] {
  if (text === '') {
    return [];
  }
  const pieces = text.split(LINE_BREAK);
  // The line break that ends the last line does not start another one.
  if (pieces.length > 1 && pieces[pieces.length - 1] === '') {
    pieces.pop();
  }
  return pieces;
}

/** Length of the finished list, summed from the parts so that the text is only built when it is allowed. */
function writtenLength(items: readonly string[], o: LinesOptions): number {
  let length = o.listPrefix.length + o.listSuffix.length;
  for (const item of items) {
    length += item.length;
  }
  length += items.length * (o.itemPrefix.length + o.itemSuffix.length);
  return length + Math.max(0, items.length - 1) * o.separator.length;
}

/**
 * Applies the steps in a fixed order: split, trim, remove empty, lower-case, de-duplicate, sort, reverse, wrap each
 * item, join, wrap the list. De-duplicating after the clean-up steps means "A" and " a" collapse when both are on.
 */
export function convertLines(input: { text: string } & LinesOptions): string {
  let items = split(input.text);
  if (input.trim) {
    items = items.map((item) => item.trim());
  }
  if (input.removeEmpty) {
    items = items.filter((item) => item !== '');
  }
  if (input.lowercase) {
    items = items.map((item) => item.toLocaleLowerCase('en'));
  }
  if (input.dedupe) {
    items = [...new Set(items)];
  }
  // Sorting and reversing only reorder, so the size is already known.
  assertWithinLimit(writtenLength(items, input));
  if (input.sort !== 'none') {
    const collator = new Intl.Collator('en', { numeric: true });
    items.sort(input.sort === 'asc' ? collator.compare : (a, b) => collator.compare(b, a));
  }
  if (input.reverse) {
    items.reverse();
  }
  const wrapped = items.map((item) => `${input.itemPrefix}${item}${input.itemSuffix}`);
  return `${input.listPrefix}${wrapped.join(input.separator)}${input.listSuffix}`;
}
