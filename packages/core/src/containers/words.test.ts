import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { splitWords, splitWordsDetailed } from './words.ts';

const invalid = expect.objectContaining({ code: 'invalid-command', field: 'command' }) as unknown;

describe('splitWords', () => {
  test('quotes, escapes, line continuations and the empty word', () => {
    expect(splitWords(`a 'b c' "d \\"e\\" $f" g\\ h \\\n i ''`)).toEqual(['a', 'b c', 'd "e" $f', 'g h', 'i', '']);
  });

  test('an open quote or a trailing backslash is invalid', () => {
    for (const text of [`a 'b`, 'a "b', 'a \\', 'a "b\\']) expect(() => splitWords(text), text).toThrow(invalid);
  });

  test('the errors do not carry the command', () => {
    expect(() => splitWords(`run 'SECRETWORD`)).toThrow(
      expect.objectContaining({
        code: 'invalid-command',
        message: expect.not.stringContaining('SECRETWORD') as unknown,
      }) as unknown,
    );
  });

  test('double quotes keep a backslash before any other character, and drop a continuation', () => {
    expect(splitWords('"a\\nb" "c\\\\d" "e\\$f" "g\\`h" "i\\\nj"')).toEqual(['a\\nb', 'c\\d', 'e$f', 'g`h', 'ij']);
  });

  test('single quotes take everything literally', () => {
    expect(splitWords(`'a\\b' '$HOME' 'x"y'`)).toEqual(['a\\b', '$HOME', 'x"y']);
  });

  test('a backslash before any character outside quotes keeps the character', () => {
    expect(splitWords('a\\nb \\$x \\"q')).toEqual(['anb', '$x', '"q']);
  });

  test('nothing is expanded', () => {
    expect(splitWords('$HOME $(id) `id` *.txt ~/x ${A}')).toEqual(['$HOME', '$(id)', '`id`', '*.txt', '~/x', '${A}']);
  });

  test('adjacent quoted and plain parts form one word', () => {
    expect(splitWords(`a"b"'c'd`)).toEqual(['abcd']);
  });

  test('tabs, newlines and carriage returns separate words, and a Windows line continuation joins', () => {
    expect(splitWords('a\tb\nc\r\nd \\\r\n e')).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  test('an unquoted # that starts a word is a comment up to the end of the line', () => {
    expect(splitWords('a b # c d\ne')).toEqual(['a', 'b', 'e']);
    expect(splitWords('#only a comment')).toEqual([]);
  });

  test('a # inside a word, or quoted or escaped, is literal', () => {
    expect(splitWords(`a#b '#c' "#d" \\#e x'#'`)).toEqual(['a#b', '#c', '#d', '#e', 'x#']);
  });

  test('empty and blank text have no words', () => {
    expect(splitWords('')).toEqual([]);
    expect(splitWords('  \n\t ')).toEqual([]);
  });

  test('single-quoting each word and joining gives the list back', () => {
    const word = fc.string({ unit: 'binary' }).filter((text) => !text.includes('\0'));
    fc.assert(
      fc.property(fc.array(word), (words) => {
        const line = words.map((text) => `'${text.replaceAll("'", `'\\''`)}'`).join(' ');
        expect(splitWords(line)).toEqual(words);
      }),
    );
  });
});

describe('splitWordsDetailed', () => {
  test('compose doubles the dollars the shell kept literal and leaves the others', () => {
    const words = splitWordsDetailed(`'a$b' "c\\$d" e\\$f "g$h" i$j '$$'`);
    expect(words.map((word) => word.text)).toEqual(['a$b', 'c$d', 'e$f', 'g$h', 'i$j', '$$']);
    expect(words.map((word) => word.compose)).toEqual(['a$$b', 'c$$d', 'e$$f', 'g$h', 'i$j', '$$$$']);
  });

  test('a word holds a substitution when the shell would run $( or a backtick in it', () => {
    const words = splitWordsDetailed(
      '$(a) "x$(b)" `c` "`d`" \'$(e)\' \'`f`\' \\$\\(g\\) \\`h\\` "\\$(i)" "\\`j\\`" k$ l\\(',
    );
    expect(words.map((word) => word.substitution)).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  test('a lone dollar the shell keeps literal is written as two dollars', () => {
    const words = splitWordsDetailed('"$"x "a$" $ "$b" "${c}" "$(d)" "$$"');
    expect(words.map((word) => word.compose)).toEqual(['$$x', 'a$$', '$$', '$b', '${c}', '$(d)', '$$']);
  });

  test('a word holds an operator when the shell would end the command in it', () => {
    const words = splitWordsDetailed(`&& a;b x|y || ; ';' "&&" \\; \\| a\\&\\& & a&b "a;b"`);
    expect(words.map((word) => word.operator)).toEqual([
      true,
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  test('$ and a single quote together is invalid, inside double quotes it is plain text', () => {
    expect(() => splitWordsDetailed(`a $'b'`)).toThrow(invalid);
    expect(splitWords(`"$'b'"`)).toEqual([`$'b'`]);
  });
});
