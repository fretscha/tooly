import {
  FILE_HEADERS_ONLY,
  diffChars,
  diffLines,
  diffWords,
  diffWordsWithSpace,
  formatPatch,
  type StructuredPatchHunk,
} from 'diff';
import { ToolError } from '../errors.ts';
import { MAX_WRITTEN_LENGTH } from '../format/limits.ts';

export interface TextChange {
  kind: 'equal' | 'added' | 'removed';
  text: string;
}

export interface TextDiffInput {
  before: string;
  after: string;
  granularity: 'line' | 'word' | 'char';
  ignoreWhitespace: boolean;
}

export interface TextDiffResult {
  changes: TextChange[];
  added: number;
  removed: number;
  unified: string;
}

/**
 * The diff walks an edit graph whose cost grows with the square of the edit length. Measured here, a limit of
 * 20,000 takes about 40 s to give up on two unrelated 30,000-line texts, far beyond the worker's 5 s stop; 4,000
 * takes under 2 s. The limit is counted in tokens (lines, words or characters), not in time, so the same input
 * gives the same answer on every machine.
 */
const MAX_EDIT_LENGTH = 4_000;

const TOO_LARGE = 'The texts differ too much to compare. Try a coarser granularity or smaller inputs.';

interface Piece {
  value: string;
  count?: number;
  added?: boolean;
  removed?: boolean;
}

function tooLarge(): ToolError {
  return new ToolError('diff-too-large', TOO_LARGE);
}

const collapse = (line: string): string => line.replace(/\s+/g, ' ').trim();

/**
 * Collapses whitespace inside each line and trims it, keeping every line ending, so line numbers stay aligned.
 * A lone carriage return is no line end, and the text before it on its line is kept as written (what the regular
 * expression this replaces did; that expression retried from every character of such a line, which is quadratic).
 */
export function collapseLines(text: string): string {
  const parts: string[] = [];
  let start = 0;
  for (;;) {
    let end = start;
    while (end < text.length && text.charCodeAt(end) !== 13 && text.charCodeAt(end) !== 10) {
      end++;
    }
    const body = text.slice(start, end);
    if (end === text.length) {
      parts.push(collapse(body));
      return parts.join('');
    }
    if (text.charCodeAt(end) === 10) {
      parts.push(collapse(body), '\n');
      start = end + 1;
    } else if (text.charCodeAt(end + 1) === 10) {
      parts.push(collapse(body), '\r\n');
      start = end + 2;
    } else {
      parts.push(body, '\r');
      start = end + 1;
    }
  }
}

const splitLines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** A line piece that also remembers the old side's text, which the patch uses for lines both sides share. */
interface LinePiece extends Piece {
  oldValue: string;
}

/**
 * Line diff of the texts as written. With ignoreWhitespace the lines are compared collapsed, and the pieces are
 * mapped back to the real lines: the change list shows the new side of shared lines, the patch the old side.
 */
function lineDiffPieces(before: string, after: string, ignoreWhitespace: boolean): LinePiece[] | undefined {
  const options = { maxEditLength: MAX_EDIT_LENGTH };
  if (!ignoreWhitespace) {
    return diffLines(before, after, options)?.map((piece) => ({ ...piece, oldValue: piece.value }));
  }
  // The package only trims lines; inner runs of whitespace must count as equal too, so lines are collapsed first.
  const pieces = diffLines(collapseLines(before), collapseLines(after), { ...options, ignoreWhitespace: true });
  if (!pieces) {
    return undefined;
  }
  const oldLines = splitLines(before);
  const newLines = splitLines(after);
  let oldAt = 0;
  let newAt = 0;
  return pieces.map((piece) => {
    const count = piece.count;
    const oldValue = oldLines.slice(oldAt, oldAt + count).join('');
    const newValue = newLines.slice(newAt, newAt + count).join('');
    if (!piece.added) oldAt += count;
    if (!piece.removed) newAt += count;
    return { ...piece, value: piece.removed ? oldValue : newValue, oldValue };
  });
}

function tokenDiff(input: TextDiffInput, lines: LinePiece[] | undefined): Piece[] | undefined {
  const { before, after } = input;
  const options = { maxEditLength: MAX_EDIT_LENGTH };
  switch (input.granularity) {
    case 'line':
      return lines;
    case 'word':
      return (input.ignoreWhitespace ? diffWords : diffWordsWithSpace)(before, after, options);
    case 'char':
      return diffChars(before, after, options);
  }
}

const CONTEXT_LINES = 3;
const NO_NEWLINE = '\\ No newline at end of file';

/** Unified patch of the original texts from line pieces (own hunk builder: the package only builds from strings). */
function unifiedPatch(pieces: readonly LinePiece[]): string {
  interface Entry {
    mark: ' ' | '-' | '+';
    line: string;
    oldNo: number;
    newNo: number;
  }
  const entries: Entry[] = [];
  let oldNo = 1;
  let newNo = 1;
  for (const piece of pieces) {
    const mark = piece.added ? '+' : piece.removed ? '-' : ' ';
    // Shared lines show the old side so the patch applies to the real "before" text.
    for (const line of splitLines(piece.added ? piece.value : piece.oldValue)) {
      entries.push({ mark, line, oldNo, newNo });
      if (mark !== '+') oldNo++;
      if (mark !== '-') newNo++;
    }
  }
  const changed = entries.flatMap((entry, index) => (entry.mark === ' ' ? [] : [index]));
  const hunks: StructuredPatchHunk[] = [];
  let at = 0;
  while (at < changed.length) {
    let last = changed[at] as number;
    const first = Math.max(0, last - CONTEXT_LINES);
    // Changes closer than two context blocks share one hunk.
    while (at + 1 < changed.length && (changed[at + 1] as number) - last <= 2 * CONTEXT_LINES) {
      at++;
      last = changed[at] as number;
    }
    at++;
    const slice = entries.slice(first, Math.min(entries.length, last + CONTEXT_LINES + 1));
    const oldLines = slice.filter((entry) => entry.mark !== '+').length;
    const newLines = slice.filter((entry) => entry.mark !== '-').length;
    const [head] = slice;
    // formatPatch itself moves the start of an empty side to the line before the hunk.
    hunks.push({
      oldStart: head?.oldNo ?? 1,
      oldLines,
      newStart: head?.newNo ?? 1,
      newLines,
      lines: slice.flatMap((entry) =>
        entry.line.endsWith('\n')
          ? [`${entry.mark}${entry.line.slice(0, -1)}`]
          : [`${entry.mark}${entry.line}`, NO_NEWLINE],
      ),
    });
  }
  if (hunks.length === 0) {
    return '';
  }
  return formatPatch(
    { oldFileName: 'before', newFileName: 'after', oldHeader: '', newHeader: '', hunks },
    FILE_HEADERS_ONLY,
  );
}

export function diffText(input: TextDiffInput): TextDiffResult {
  // Whitespace cannot be ignored inside a word or character comparison of the raw text without flattening it, so
  // for characters the option has no effect (the UI does not offer it there).
  const effective: TextDiffInput = {
    ...input,
    ignoreWhitespace: input.ignoreWhitespace && input.granularity !== 'char',
  };
  // The patch is always line based, whatever the granularity of the change list.
  const lines = lineDiffPieces(input.before, input.after, effective.ignoreWhitespace);
  const pieces = tokenDiff(effective, lines);
  if (pieces === undefined || lines === undefined) {
    throw tooLarge();
  }
  let added = 0;
  let removed = 0;
  let length = 0;
  const changes: TextChange[] = pieces.map((piece) => {
    const kind = piece.added ? 'added' : piece.removed ? 'removed' : 'equal';
    if (kind === 'added') added += piece.count ?? 0;
    if (kind === 'removed') removed += piece.count ?? 0;
    length += piece.value.length;
    return { kind, text: piece.value };
  });
  const unified = unifiedPatch(lines);
  // Defence in depth: the inputs are bounded by the schema, but the writers always check before returning.
  if (length + unified.length > MAX_WRITTEN_LENGTH) {
    throw new ToolError('output-too-large', 'The comparison result is too large.');
  }
  return { changes, added, removed, unified };
}
