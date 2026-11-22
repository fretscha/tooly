import * as micromarkModule from 'micromark';
import { ToolError } from '../errors.ts';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MAX_REFERENCE_UNITS, MAX_TABLE_CELLS, longestDefinitionOf, markdownToHtml } from './markdown.ts';

// A refused text must never reach `compile`, the step that writes the output: a test that wants to prove it counts the
// calls of the real function through a spy.
vi.mock('micromark', async (importOriginal) => {
  const actual = await importOriginal<typeof import('micromark')>();
  return { ...actual, compile: vi.fn(actual.compile) };
});

describe('markdownToHtml', () => {
  test.each([
    ['# Hi\n\nSome *text* and `code`.', '<h1>Hi</h1>\n<p>Some <em>text</em> and <code>code</code>.</p>'],
    [
      '| a | b |\n|---|---|\n| 1 | 2 |',
      '<table>\n<thead>\n<tr>\n<th>a</th>\n<th>b</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>1</td>\n<td>2</td>\n</tr>\n</tbody>\n</table>',
    ],
    [
      '- [ ] todo\n- [x] done',
      '<ul>\n<li><input type="checkbox" disabled="" /> todo</li>\n<li><input type="checkbox" disabled="" checked="" /> done</li>\n</ul>',
    ],
    ['~~gone~~ https://example.org', '<p><del>gone</del> <a href="https://example.org">https://example.org</a></p>'],
    [
      '<script>alert(1)</script>\n\n[x](javascript:alert(1)) ![i](data:text/html,x)',
      '&lt;script&gt;alert(1)&lt;/script&gt;\n<p><a href="">x</a> <img src="" alt="i" /></p>',
    ],
    ['<b>bold</b>', '<p>&lt;b&gt;bold&lt;/b&gt;</p>'],
    ['', ''],
  ])('%j', (markdown, html) => {
    expect(markdownToHtml(markdown)).toBe(html);
  });

  // These fail if either `allowDangerousHtml` or `allowDangerousProtocol` is switched on: the output is HTML source,
  // and whoever pastes it into a page must not get live markup or a script URL from it.
  describe('smuggled markup', () => {
    test.each([
      ['<img src=x onerror=alert(1)>', '&lt;img src=x onerror=alert(1)&gt;'],
      ['<div onclick="x()">hi</div>', '&lt;div onclick=&quot;x()&quot;&gt;hi&lt;/div&gt;'],
      [
        '<!-- c --><iframe src="//evil"></iframe>',
        '&lt;!-- c --&gt;&lt;iframe src=&quot;//evil&quot;&gt;&lt;/iframe&gt;',
      ],
    ])('escapes raw HTML %j', (markdown, html) => {
      const output = markdownToHtml(markdown);
      expect(output).toBe(html);
      expect(output).not.toMatch(/<(img|div|iframe|script)\b/i);
    });

    test.each([
      '[x](javascript:alert(1))',
      '[x](JavaScript:alert(1))',
      '[x](java&#115;cript:alert(1))',
      '[x](vbscript:msgbox(1))',
      '[x](data:text/html;base64,PHNjcmlwdD4=)',
      '[x][r]\n\n[r]: javascript:alert(1)',
      '![x](javascript:alert(1))',
    ])('gives an empty URL for %j', (markdown) => {
      const output = markdownToHtml(markdown);
      expect(output).toMatch(/(href|src)=""/);
      expect(output).not.toMatch(/javascript|vbscript|data:/i);
    });

    test('keeps the safe protocols', () => {
      expect(markdownToHtml('[a](https://example.org) [b](mailto:a@example.org) [c](/x)')).toBe(
        '<p><a href="https://example.org">a</a> <a href="mailto:a@example.org">b</a> <a href="/x">c</a></p>',
      );
    });

    test('escapes an attribute breakout in a link title and a URL', () => {
      const output = markdownToHtml('[x](https://e.org/"><script> "t\\"><script>")');
      expect(output).not.toContain('<script>');
    });
  });
});

const CAP = 20_000;
const fill = (unit: string, length: number): string => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);

// A table of `columns` columns followed by one-cell rows, which GFM pads to `columns` cells each.
function paddedTable(columns: number, delimiter = '-|', cell = 'a'): string {
  const head = `|${`${cell}|`.repeat(columns)}\n|${delimiter.repeat(columns)}\n`;
  return head + fill('a\n', CAP - head.length);
}

// One definition with a long destination, used as often as the rest of the cap allows.
function reference(definition: string, use: string): string {
  return `${definition}\n\n${fill(use, CAP - definition.length - 2)}`;
}

describe('bounds checked before parsing', () => {
  const parser = vi.mocked(micromarkModule.compile);
  beforeEach(() => {
    parser.mockClear();
  });

  const refusedTables: [string, string][] = [
    ['2,500 columns, one-cell rows', paddedTable(2_500)],
    ['2,500 columns, centred', paddedTable(2_500, ':-:|')],
    ['1,000 columns', paddedTable(1_000)],
    ['500 columns', paddedTable(500)],
    ['500 columns, centred, entities in the header', paddedTable(500, ':-:|', '&amp;é')],
    ['a table inside block quotes inside a list', paddedTable(400).replace(/^/gm, '- > ')],
  ];
  test.each(refusedTables)('refuses a table of %s as table-too-large, without parsing', (_name, markdown) => {
    expect(() => markdownToHtml(markdown.slice(0, CAP * 2))).toThrow(
      expect.objectContaining({ code: 'table-too-large', field: 'markdown' }),
    );
    expect(parser).not.toHaveBeenCalled();
  });

  const refusedReferences: [string, string][] = [
    ['a destination of 10,000 é', reference(`[a]: <${'é'.repeat(10_000)}>`, '[a] ')],
    ['a destination of 5,000 é', reference(`[a]: <${'é'.repeat(5_000)}>`, '[a] ')],
    ['a title of 10,000 &', reference(`[a]: /x "${'&'.repeat(10_000)}"`, '[a] ')],
    ['an image reference', reference(`[a]: <${'é'.repeat(10_000)}>`, '![a] ')],
    ['a collapsed reference', reference(`[a]: <${'é'.repeat(9_000)}>`, '[a][] ')],
    ['a full reference', reference(`[a]: <${'é'.repeat(9_000)}>`, '[x][a] ')],
    ['astral characters', reference(`[a]: <${'😀'.repeat(4_000)}>`, '[a] ')],
    ['a definition in a block quote', reference(`> [a]: <${'é'.repeat(9_000)}>`, '[a] ')],
  ];
  test.each(refusedReferences)('refuses %s as too-many-references, and never writes output', (_name, markdown) => {
    expect(() => markdownToHtml(markdown)).toThrow(
      expect.objectContaining({ code: 'too-many-references', field: 'markdown' }),
    );
    expect(parser).not.toHaveBeenCalled();
  });

  test('the messages name what to do and quote nothing', () => {
    const marker = 'SECRET-MARKER';
    const table = `|${`${marker}|`.repeat(2_000)}\n|${'-|'.repeat(2_000)}\n${'a\n'.repeat(500)}`;
    const refs = `[a]: <${marker.repeat(500)}>\n\n${'[a] '.repeat(2_000)}`;
    for (const markdown of [table, refs]) {
      let error: unknown;
      try {
        markdownToHtml(markdown);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(ToolError);
      expect((error as ToolError).message).not.toContain(marker);
      expect((error as ToolError).message.length).toBeGreaterThan(20);
    }
  });

  describe('the table bound: lines x (most pipes in a line + 1)', () => {
    // Lines of pipes only: the count is what is bounded, not whether a table is there.
    const pipes = (lines: number, perLine: number): string =>
      Array.from({ length: lines }, () => '|'.repeat(perLine)).join('\n');

    test('is 50,000', () => {
      expect(MAX_TABLE_CELLS).toBe(50_000);
    });
    test('accepts exactly the bound', () => {
      expect(() => markdownToHtml(pipes(500, 99))).not.toThrow();
      expect(parser).toHaveBeenCalledTimes(1);
    });
    test('refuses one line more', () => {
      expect(() => markdownToHtml(pipes(501, 99))).toThrow(expect.objectContaining({ code: 'table-too-large' }));
    });
    test('refuses one pipe more in the widest line', () => {
      expect(() => markdownToHtml(`${pipes(499, 99)}\n${'|'.repeat(100)}`)).toThrow(
        expect.objectContaining({ code: 'table-too-large' }),
      );
    });
    test.each(['\n', '\r\n', '\r'])('counts lines split by %j', (separator) => {
      const text = Array.from({ length: 501 }, () => '|'.repeat(99)).join(separator);
      expect(() => markdownToHtml(text)).toThrow(expect.objectContaining({ code: 'table-too-large' }));
    });
    test('counts an escaped pipe', () => {
      expect(() => markdownToHtml(Array.from({ length: 501 }, () => '\\|'.repeat(99)).join('\n'))).toThrow(
        expect.objectContaining({ code: 'table-too-large' }),
      );
    });
  });

  describe('the reference bound: every [ x the longest link reference definition', () => {
    // One definition of exactly `length` units, and a second block that only adds brackets.
    const definition = (length: number): string => `[a]: /x${'y'.repeat(length - 7)}`;
    const brackets = (total: number, length: number): string => `${definition(length)}\n\n${'['.repeat(total - 1)}`;

    test('is 1,000,000', () => {
      expect(MAX_REFERENCE_UNITS).toBe(1_000_000);
    });
    test('accepts exactly the bound', () => {
      expect(() => markdownToHtml(brackets(1_000, 1_000))).not.toThrow();
      expect(parser).toHaveBeenCalledTimes(1);
    });
    test('refuses one bracket more', () => {
      expect(() => markdownToHtml(brackets(1_001, 1_000))).toThrow(
        expect.objectContaining({ code: 'too-many-references' }),
      );
    });
    test('refuses one unit more in the definition', () => {
      expect(() => markdownToHtml(brackets(1_000, 1_001))).toThrow(
        expect.objectContaining({ code: 'too-many-references' }),
      );
    });
    test('does not count text without a definition, however many brackets', () => {
      expect(() => markdownToHtml(`${'x'.repeat(10_000)}\n\n${'['.repeat(5_000)}`)).not.toThrow();
      expect(() => markdownToHtml('['.repeat(20_000))).not.toThrow();
    });
  });

  // The bound reads the definition tokens micromark itself produces, so these pin the token name and what a token
  // spans, for the pinned release (markdownVersion.test.ts says to re-measure before an upgrade).
  describe('the longest definition, as micromark reads it', () => {
    test.each([
      ['no definition', 'a [b] c', 0],
      ['a plain definition', '[a]: /x', 7],
      ['a definition and its line break', '[a]: /x\n\n[a]', 7],
      ['a destination and a title', '[a]: /x "t"', 11],
      ['a multi-line title', '[a]: /x "t\nu"\n', 13],
      ['an angle destination', '[a]: <é é>', 10],
      ['a destination on the next line', '[a]:\n/x\n\n[a]', 7],
      ['a definition in a block quote (the longer of two)', '> [a]: /x\n> [b]: /yy', 8],
      ['a definition in a list item', '- [a]: /x\n- b', 7],
      ['an indented definition', '   [a]: /x', 7],
      ['the longer of two definitions', '[a]: /x\n[b]: /yy\n', 8],
      ['a footnote definition does not count', '[^a]: x\n    y\n\n[^a]', 0],
      ['a footnote definition beside a reference definition', '[^a]: x\n    y\n\n[a]: /z', 7],
      ['a destination of ideographic spaces on its own line', `[a]:\n${'\u3000'.repeat(10)}\n\n[a]`, 15],
    ] as const)('%s', (_name, markdown, expected) => {
      expect(longestDefinitionOf(markdown)).toBe(expected);
    });
  });

  // `\s` in JavaScript counts these as blank, micromark does not: a scan for blank lines took the definition below for
  // a short one and let 20,000 characters write 225 million.
  describe('whitespace that is not blank to micromark', () => {
    const NOT_BLANK = [
      ['U+3000', '\u3000'],
      ['a no-break space', '\u00a0'],
      ['a form feed', '\f'],
      ['a vertical tab', '\v'],
      ['U+FEFF', '\ufeff'],
      ['U+2028', '\u2028'],
    ] as const;
    const destination = (space: string): string => {
      const text = `[a]:\n${space.repeat(10_000)}\n\n`;
      return text + fill('[a] ', CAP - text.length);
    };
    const title = (space: string): string => {
      const text = `[a]: /x '${fill(`${'&'.repeat(200)}\n${space}\n`, 10_000)}'\n\n`;
      return text + fill('[a] ', CAP - text.length);
    };

    test.each(NOT_BLANK.filter(([, space]) => space !== '\f' && space !== '\v'))(
      'refuses a destination of %s, and never writes output',
      (_name, space) => {
        expect(() => markdownToHtml(destination(space))).toThrow(
          expect.objectContaining({ code: 'too-many-references', field: 'markdown' }),
        );
        expect(parser).not.toHaveBeenCalled();
      },
    );
    // A form feed and a vertical tab are control characters, which a raw destination may not hold: micromark reads no
    // definition, so the uses stay text and nothing is repeated.
    test.each(['\f', '\v'])('a destination of %j is no definition, and nothing is repeated', (space) => {
      const input = destination(space);
      expect(longestDefinitionOf(input)).toBe(0);
      expect(markdownToHtml(input).length).toBeLessThan(input.length * 2);
    });
    test.each(NOT_BLANK)('refuses a multi-line title split by %s, and never writes output', (_name, space) => {
      expect(() => markdownToHtml(title(space))).toThrow(
        expect.objectContaining({ code: 'too-many-references', field: 'markdown' }),
      );
      expect(parser).not.toHaveBeenCalled();
    });
  });

  test('refuses a result above MAX_WRITTEN_LENGTH after parsing', () => {
    parser.mockReturnValueOnce(() => 'x'.repeat(16_777_217));
    expect(() => markdownToHtml('a')).toThrow(expect.objectContaining({ code: 'output-too-large' }));
  });

  describe('honest documents still pass', () => {
    test('a table of 12 columns and 300 rows', () => {
      const row = (i: number) => `|${Array.from({ length: 12 }, (_, c) => `${String(i % 10)}${String(c)}`).join('|')}|`;
      const text = [row(0), `|${'-|'.repeat(12)}`, ...Array.from({ length: 300 }, (_, i) => row(i + 1))].join('\n');
      expect(text.length).toBeLessThan(CAP);
      const html = markdownToHtml(text);
      expect(html.match(/<tr>/g)).toHaveLength(301);
    });

    test('150 reference links and a block of 40 definitions', () => {
      const definitions = Array.from(
        { length: 40 },
        (_, i) => `[r${String(i)}]: https://example.org/page/${String(i)} "Title ${String(i)}"`,
      );
      const uses = Array.from({ length: 150 }, (_, i) => `[link][r${String(i % 40)}]`).join(' ');
      const html = markdownToHtml(`${uses}\n\n${definitions.join('\n')}\n`);
      expect(html).toContain('<a href="https://example.org/page/0" title="Title 0">link</a>');
    });

    // The documents the first bound refused: it counted every `[` against the whole block of definitions.
    const words = 'the quick brown fox jumps over the lazy dog and keeps going'.split(' ');
    const prose = (n: number): string => Array.from({ length: n }, (_, i) => words[i % words.length]).join(' ');
    const readme = (refsPerParagraph: number, definitions: number): string => {
      const out = ['# Project', ''];
      for (let p = 0; out.length < 330; p += 1) {
        out.push(`## Section ${String(p)}`, '');
        const refs = Array.from(
          { length: refsPerParagraph },
          (_, k) => `[ref ${String(k)}][r${String((p + k) % definitions)}]`,
        );
        out.push(
          `${prose(12)} [inline link](https://example.org/docs/${String(p)}) ${prose(6)} ${refs.join(' ')}.`,
          '',
        );
        out.push(`- [ ] task ${String(p)}`, `- [x] done ${String(p)}`, '');
      }
      for (let d = 0; d < definitions; d += 1) {
        out.push(`[r${String(d)}]: https://example.org/reference/page-${String(d)}.html "Reference ${String(d)}"`);
      }
      return out.join('\n');
    };
    const changelog = (versions: number): string => {
      const out = ['# Changelog', '', 'All notable changes to this project are documented in this file.', ''];
      for (let v = versions; v > 0; v -= 1) {
        const n = String(v);
        out.push(`## [1.${n}.0] - 2026-01-01`, '', '### Fixed', '');
        out.push(`- Fix the ${prose(5)} ([#${n}](https://github.com/org/repo/pull/${n}))`, '');
      }
      for (let v = versions; v > 0; v -= 1) {
        out.push(`[1.${String(v)}.0]: https://github.com/org/repo/compare/v1.${String(v - 1)}.0...v1.${String(v)}.0`);
      }
      return out.join('\n');
    };

    test.each([
      ['a README of about 370 lines and 40 definitions', readme(2, 40).slice(0, CAP)],
      ['a README of about 390 lines and 60 definitions', readme(2, 60).slice(0, CAP)],
      ['a changelog of 80 versions', changelog(80)],
    ])('%s', (_name, markdown) => {
      expect(markdown.length).toBeLessThanOrEqual(CAP);
      const html = markdownToHtml(markdown);
      expect(html).toContain('<h1>');
      expect(html).toContain('href="https://');
    });
  });
});
