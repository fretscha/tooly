import { ToolError } from '../errors.ts';

const INVALID = 'The command has an open quote or ends with a backslash.';
function fail(): never {
  throw new ToolError('invalid-command', INVALID, { field: 'command' });
}

const BLANK_IN_EXPANSION =
  'An unquoted $(...), $((...)), ${...} or backtick expression with spaces is one shell word, which a Compose file ' +
  'cannot express. Quote it or remove the spaces.';
const OPEN_EXPANSION = 'The command has a $(, ${ or backtick expression that is never closed.';
const PARENTHESIS = 'The command has an unquoted parenthesis, which a Compose file cannot express. Quote it.';

const BLANK = new Set([' ', '\t', '\n', '\r']);
// What a backslash keeps inside double quotes; before any other character it stays a backslash.
const DOUBLE_ESCAPES = new Set(['"', '\\', '$', '`']);

/**
 * A word as the shell would hand it over, and the same word as it must be written into a Compose file.
 *
 * Compose interpolates `$VAR` in its own files, so a `$` that the shell kept literal (inside single quotes, or after a
 * backslash) must be written as `$$` there, while a `$` the shell would have expanded is left as typed and Compose's
 * interpolation is the nearest equivalent. `compose` is built together with `text`, so a word can be cut at `=` or
 * `:` in either form without losing track of which dollars are literal: `$$` contains neither character.
 */
export interface Word {
  text: string;
  compose: string;
  /**
   * The shell would run a command inside this word: a `$(` or a backtick outside single quotes and not after a
   * backslash. Compose runs no commands, and `compose` alone cannot tell such a backtick from a literal one.
   */
  substitution: boolean;
  /**
   * Where in `compose` each such `$(` or backtick starts. A word can hold a live substitution next to a literal one
   * (`'`pwd`'"$(pwd)"`), and only the live one may be read as the working directory.
   */
  live: number[];
  /** The shell would end the command inside this word: an unquoted, unescaped `;`, `|` or `&&`. */
  operator: boolean;
}

// An unquoted `$(...)`, `${...}` or backtick pair is one word to the shell however many blanks it holds; cutting it at
// the blanks would put its pieces into the service (a service named `pwd`). Quoted ones never reach this check.
// Returns where the expression ends, so that its closing character is not read as the start of another one.
function refuseBlanksInExpansion(command: string, start: number): number {
  const backtick = command[start] === '`';
  const open = command[start + 1] === '{' ? '{' : '(';
  const close = open === '{' ? '}' : ')';
  let depth = 0;
  for (let at = start + (backtick ? 1 : 2); at < command.length; at += 1) {
    const char = command.charAt(at);
    if (backtick ? char === '`' : char === close && depth === 0) return at;
    if (BLANK.has(char)) throw new ToolError('invalid-command', BLANK_IN_EXPANSION, { field: 'command' });
    if (!backtick && char === open) depth += 1;
    if (!backtick && char === close) depth -= 1;
  }
  throw new ToolError('invalid-command', OPEN_EXPANSION, { field: 'command' });
}

// A `$` that the shell would not expand (no name, brace, parenthesis or special parameter follows) is a literal one.
const EXPANDS = /[A-Za-z0-9_{(@*#?!$-]/;

const literal = (text: string): string => text.replaceAll('$', '$$$$');

/**
 * POSIX shell words with their Compose form. An unquoted `#` that starts a word begins a comment up to the end of the
 * line, as in a shell, because pasted commands often end in one. `$'...'` (ANSI-C quoting) is refused: its escapes
 * are not read here, so the word would be wrong.
 */
export function splitWordsDetailed(command: string): Word[] {
  const words: Word[] = [];
  let text = '';
  let compose = '';
  let substitution = false;
  let live: number[] = [];
  let operator = false;
  let checkedUntil = -1;
  let inWord = false;
  let i = 0;
  const length = command.length;

  // A line continuation is a backslash and a line break (Windows or Unix) at `at`; returns its length, else 0.
  const continuation = (at: number): number => {
    if (command[at + 1] === '\n') return 2;
    return command[at + 1] === '\r' && command[at + 2] === '\n' ? 3 : 0;
  };
  const add = (chars: string): void => {
    text += chars;
    compose += chars;
  };
  // A character the shell reads with its meaning (unquoted or inside double quotes) at `at`.
  const addActive = (at: number): void => {
    const char = command.charAt(at);
    if (char === '`' || (char === '$' && command[at + 1] === '(')) {
      substitution = true;
      live.push(compose.length);
    }
    // `$$` is the shell's process id, so its second dollar belongs to the first.
    if (char === '$' && !EXPANDS.test(command.charAt(at + 1)) && command[at - 1] !== '$') addLiteral(char);
    else add(char);
  };
  const addLiteral = (chars: string): void => {
    text += chars;
    compose += literal(chars);
  };

  while (i < length) {
    const char = command[i] as string;
    if (char === "'") {
      const end = command.indexOf("'", i + 1);
      if (end < 0) fail();
      addLiteral(command.slice(i + 1, end));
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
            addLiteral(next);
            i += 2;
          } else {
            add('\\');
            i += 1;
          }
          continue;
        }
        addActive(i);
        i += 1;
      }
    } else if (char === '\\') {
      if (i + 1 >= length) fail();
      const skip = continuation(i);
      if (skip > 0) {
        i += skip;
      } else {
        addLiteral(command.charAt(i + 1));
        inWord = true;
        i += 2;
      }
    } else if (BLANK.has(char)) {
      if (inWord) words.push({ text, compose, substitution, live, operator });
      text = '';
      compose = '';
      substitution = false;
      live = [];
      operator = false;
      inWord = false;
      i += 1;
    } else if (char === '#' && !inWord) {
      const end = command.indexOf('\n', i);
      i = end < 0 ? length : end;
    } else {
      if (char === '$' && command[i + 1] === "'") fail();
      if (i > checkedUntil && ((char === '$' && (command[i + 1] === '(' || command[i + 1] === '{')) || char === '`')) {
        checkedUntil = refuseBlanksInExpansion(command, i);
      }
      // A parenthesis outside an expression is shell syntax (a subshell or a function), which no Compose service holds.
      if ((char === '(' || char === ')') && i > checkedUntil) {
        throw new ToolError('invalid-command', PARENTHESIS, { field: 'command' });
      }
      if (char === ';' || char === '|' || (char === '&' && command[i + 1] === '&')) operator = true;
      addActive(i);
      inWord = true;
      i += 1;
    }
  }
  if (inWord) words.push({ text, compose, substitution, live, operator });
  return words;
}

/**
 * POSIX shell words: single quotes, double quotes with `\"`, `\\`, `\$` and `` \` ``, a backslash before any other
 * character outside quotes, backslash-newline as nothing. No expansion of `$`, `~` or globs.
 */
export function splitWords(command: string): string[] {
  return splitWordsDetailed(command).map((word) => word.text);
}
