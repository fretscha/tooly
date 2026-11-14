import { describe, expect, it } from 'vitest';
import { diffJson } from '../diff/json.ts';
import { convertFormat, validateFormat, type FormatId, type OutputFormatId } from './format.ts';

/**
 * Error messages, codes and fields never echo received values (project rule). Every input below carries a marker in
 * a key, name, anchor, tag, directive, escape or number; no part of an error may contain any of it.
 */
const MARKER = /ZQ|98765/;

interface Seen {
  failed: boolean;
  texts: string[];
}

function convertErrors(from: FormatId, to: OutputFormatId, text: string, seen: Seen): void {
  try {
    convertFormat({ from, to, text, indent: 2 });
  } catch (error) {
    const { message, code, field } = error as { message: string; code?: string; field?: string };
    seen.failed = true;
    seen.texts.push(message, code ?? '', field ?? '');
  }
}

function readerErrors(format: FormatId, text: string): Seen {
  const seen: Seen = { failed: false, texts: [] };
  const result = validateFormat(format, text);
  if (!result.valid) {
    seen.failed = true;
    seen.texts.push(...result.errors.map((error) => error.message));
  }
  convertErrors(format, format === 'json' ? 'yaml' : 'json', text, seen);
  return seen;
}

function expectNoEcho(seen: Seen): void {
  expect(seen.failed, 'the input must be refused, or the test proves nothing').toBe(true);
  for (const text of seen.texts) {
    expect(text).not.toMatch(MARKER);
  }
}

describe('error messages never echo the input', () => {
  it.each([
    ['a duplicate key through an alias', '&k ZQXMARK: 1\n*k : 2'],
    ['a duplicate key', 'ZQXMARK: 1\nZQXMARK: 2'],
    ['keys that collide once written as strings', '987654321987: a\n"987654321987": b'],
    ['an unresolved alias', 'a: *ZQXMARK'],
    ['an unknown local tag', 'a: !ZQXMARK 1'],
    ['an unknown global tag', 'a: !!ZQXMARK x'],
    ['an unknown tag on a collection', '!ZQXMARK {a: 1}'],
    ['an unknown directive', '%ZQXMARK x\n---\na: 1'],
    ['repeated anchors and a tag', 'a: &ZQXMARK 1\nb: &ZQXMARK 2\nc: !ZQXMARK 3'],
    ['a bad escape', 'a: "\\xZQXMARK"'],
    ['a bad plain start', 'a: `ZQXMARK'],
  ])('YAML: %s', (_name, text) => {
    expectNoEcho(readerErrors('yaml', text));
  });

  it.each([
    ['a repeated table', '[ZQXMARK]\n[ZQXMARK]'],
    ['a bare value', 'ZQXMARK = ZQXMARK_v'],
    ['a bad escape', 'a = "\\qZQXMARK"'],
    ['a duplicate key', 'ZQXMARK = 1\nZQXMARK = 2'],
    ['a bad number', 'a = 1ZQXMARK'],
    ['a bad hex number', 'a = 0xZQXMARK'],
    ['a dotted key over a value', 'a.ZQXMARK = 1\na = 2'],
    ['an integer beyond 64 bits', 'a = 98765987659876598765'],
  ])('TOML: %s', (_name, text) => {
    expectNoEcho(readerErrors('toml', text));
  });

  it.each([
    ['a mismatched end tag', '<ZQXMARK></b>'],
    ['an attribute without quotes', '<a ZQXMARK=1/>'],
    ['an end tag that closes nothing open', '<a></ZQXMARK>'],
    ['an attribute without a value', '<a ZQXMARK/>'],
    ['a bad character reference', '<a>&#ZQXMARK;</a>'],
    ['an entity declaration', '<!DOCTYPE r [<!ENTITY ZQXMARK "x">]><r/>'],
    ['a duplicate attribute', '<a ZQXMARK="1" ZQXMARK="2"/>'],
    ['an unclosed element', '<a><ZQXMARK>'],
  ])('XML: %s', (_name, text) => {
    expectNoEcho(readerErrors('xml', text));
  });

  it.each([
    ['an element name', '{"ZQX MARK":1}'],
    ['an attribute name', '{"r":{"@_ZQX MARK":1}}'],
  ])('XML writer: %s', (_name, text) => {
    const seen: Seen = { failed: false, texts: [] };
    convertErrors('json', 'xml', text, seen);
    expectNoEcho(seen);
  });

  it.each([
    ['a duplicate key', '{"ZQXMARK":1,"ZQXMARK":2}'],
    ['a bare word', '{"a": ZQXMARK}'],
    ['a bad escape', '{"a":"x\\qZQXMARK"}'],
    ['a bad unicode escape', '["\\uZQXM"]'],
    ['a word after a value', '[1 ZQXMARK]'],
    ['an unfinished number', '[987654321987.x]'],
    ['an unfinished exponent', '[987654321987e]'],
  ])('JSON reader and JSON diff: %s', (_name, text) => {
    expectNoEcho(readerErrors('json', text));
    for (const [before, after] of [
      [text, '{}'],
      ['{}', text],
    ]) {
      const seen: Seen = { failed: false, texts: [] };
      try {
        diffJson({ before: before ?? '', after: after ?? '' });
      } catch (error) {
        const { message, code, field } = error as { message: string; code?: string; field?: string };
        seen.failed = true;
        seen.texts.push(message, code ?? '', field ?? '');
      }
      expectNoEcho(seen);
    }
  });
});
