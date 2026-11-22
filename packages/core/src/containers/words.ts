import { ToolError } from '../errors.ts';

const INVALID = 'The command has an open quote or ends with a backslash.';
function fail(): never {
  throw new ToolError('invalid-command', INVALID, { field: 'command' });
}

const BLANK = new Set([' ', '\t', '\n', '\r']);
// What a backslash keeps inside double quotes; before any other character it stays a backslash.
const DOUBLE_ESCAPES = new Set(['"', '\\', '$', '`']);

/**
 * POSIX shell words: single quotes, double quotes with `\"`, `\\`, `\$` and `` \` ``, a backslash before any other
 * character outside quotes, backslash-newline as nothing. No expansion of `$`, `~` or globs. An unquoted `#` that
 * starts a word begins a comment up to the end of the line, as in a shell, because pasted commands often end in one.
 */
export function splitWords(command: string): string[] {
  const words: string[] = [];
  let word = '';
  let inWord = false;
  let i = 0;
  const length = command.length;

  // A line continuation is a backslash and a line break (Windows or Unix) at `at`; returns its length, else 0.
  const continuation = (at: number): number => {
    if (command[at + 1] === '\n') return 2;
    return command[at + 1] === '\r' && command[at + 2] === '\n' ? 3 : 0;
  };

  while (i < length) {
    const char = command[i] as string;
    if (char === "'") {
      const end = command.indexOf("'", i + 1);
      if (end < 0) fail();
      word += command.slice(i + 1, end);
      inWord = true;
      i = end + 1;
    } else if (char === '"') {
      inWord = true;
      i += 1;
      for (;;) {
        if (i >= length) fail();
        const inner = command[i] as string;
        if (inner === '"') {
          i += 1;
          break;
        }
        if (inner === '\\') {
          const next = command[i + 1];
          if (next === undefined) fail();
          const skip = continuation(i);
          if (skip > 0) {
            i += skip;
          } else if (DOUBLE_ESCAPES.has(next)) {
            word += next;
            i += 2;
          } else {
            word += '\\';
            i += 1;
          }
          continue;
        }
        word += inner;
        i += 1;
      }
    } else if (char === '\\') {
      if (i + 1 >= length) fail();
      const skip = continuation(i);
      if (skip > 0) {
        i += skip;
      } else {
        word += command.charAt(i + 1);
        inWord = true;
        i += 2;
      }
    } else if (BLANK.has(char)) {
      if (inWord) words.push(word);
      word = '';
      inWord = false;
      i += 1;
    } else if (char === '#' && !inWord) {
      const end = command.indexOf('\n', i);
      i = end < 0 ? length : end;
    } else {
      word += char;
      inWord = true;
      i += 1;
    }
  }
  if (inWord) words.push(word);
  return words;
}
