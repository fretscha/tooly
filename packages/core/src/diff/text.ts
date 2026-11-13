import { OMIT_HEADERS, diffChars, diffLines, diffWords, diffWordsWithSpace, formatPatch, structuredPatch } from 'diff';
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

const LINE_PARTS = /[^\r\n]*(?:\r\n|\n|$)/g;

/** Collapses whitespace inside each line and trims it, keeping every line ending, so line numbers stay aligned. */
function collapseLines(text: string): string {
  return text.replace(LINE_PARTS, (line) => {
    const body = line.replace(/\r?\n$/, '');
    return `${body.replace(/\s+/g, ' ').trim()}${line.slice(body.length)}`;
  });
}

/** The diff of the collapsed texts, with each line shown as it was written (the new side for lines both share). */
function mapLinesBack(pieces: Piece[], before: string, after: string): Piece[] {
  const lines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const oldLines = lines(before);
  const newLines = lines(after);
  let oldAt = 0;
  let newAt = 0;
  return pieces.map((piece) => {
    const count = piece.count ?? 0;
    if (piece.added) {
      const value = newLines.slice(newAt, newAt + count).join('');
      newAt += count;
      return { ...piece, value };
    }
    if (piece.removed) {
      const value = oldLines.slice(oldAt, oldAt + count).join('');
      oldAt += count;
      return { ...piece, value };
    }
    const value = newLines.slice(newAt, newAt + count).join('');
    oldAt += count;
    newAt += count;
    return { ...piece, value };
  });
}

function tokenDiff(before: string, after: string, input: TextDiffInput): Piece[] | undefined {
  const options = { maxEditLength: MAX_EDIT_LENGTH };
  switch (input.granularity) {
    case 'line': {
      if (!input.ignoreWhitespace) {
        return diffLines(before, after, options);
      }
      // The package only trims lines; the brief's "ignore whitespace" also equates inner runs, so the lines are
      // collapsed first and the pieces are mapped back to the text as written.
      const pieces = diffLines(collapseLines(before), collapseLines(after), { ...options, ignoreWhitespace: true });
      return pieces && mapLinesBack(pieces, before, after);
    }
    case 'word':
      return (input.ignoreWhitespace ? diffWords : diffWordsWithSpace)(before, after, options);
    case 'char': {
      if (!input.ignoreWhitespace) {
        return diffChars(before, after, options);
      }
      return diffChars(squash(before), squash(after), options);
    }
  }
}

function squash(text: string): string {
  return text.replace(/\s+/g, ' ');
}

/** The patch is built from the collapsed lines when whitespace is ignored, so it agrees with the change list. */
function unifiedPatch(before: string, after: string, ignoreWhitespace: boolean): string {
  const [from, to] = ignoreWhitespace ? [collapseLines(before), collapseLines(after)] : [before, after];
  const patch = structuredPatch('before', 'after', from, to, undefined, undefined, {
    maxEditLength: MAX_EDIT_LENGTH,
    ignoreWhitespace,
  });
  if (patch === undefined) {
    throw tooLarge();
  }
  return patch.hunks.length === 0 ? '' : formatPatch(patch, OMIT_HEADERS);
}

export function diffText(input: TextDiffInput): TextDiffResult {
  const pieces = tokenDiff(input.before, input.after, input);
  if (pieces === undefined) {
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
  const unified = unifiedPatch(input.before, input.after, input.ignoreWhitespace);
  // Defence in depth: the inputs are bounded by the schema, but the writers always check before returning.
  if (length + unified.length > MAX_WRITTEN_LENGTH) {
    throw new ToolError('output-too-large', 'The comparison result is too large.');
  }
  return { changes, added, removed, unified };
}
