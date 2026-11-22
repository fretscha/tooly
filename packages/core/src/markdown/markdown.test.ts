import * as micromarkModule from 'micromark';
import { ToolError } from '../errors.ts';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MAX_REFERENCE_UNITS, MAX_TABLE_CELLS, markdownToHtml } from './markdown.ts';

// The bounds are checked before the parser runs, so a test that wants to prove "refused without parsing" counts the
// calls of the real function through a spy.
vi.mock('micromark', async (importOriginal) => {
  const actual = await importOriginal<typeof import('micromark')>();
  return { ...actual, micromark: vi.fn(actual.micromark) };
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
  const parser = vi.mocked(micromarkModule.micromark);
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
  test.each(refusedReferences)('refuses %s as too-many-references, without parsing', (_name, markdown) => {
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

  describe('the reference bound: [ x longest block that holds "]:"', () => {
    // One block of exactly `length` units that holds a definition, and a second one that only adds brackets.
    const block = (length: number): string => `[a]: /x${'y'.repeat(length - 7)}`;
    const brackets = (total: number, length: number): string => `${block(length)}\n\n${'['.repeat(total - 1)}`;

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
    test('refuses one unit more in the block', () => {
      expect(() => markdownToHtml(brackets(1_000, 1_001))).toThrow(
        expect.objectContaining({ code: 'too-many-references' }),
      );
    });
    test('does not count a block without "]:", however long', () => {
      expect(() => markdownToHtml(`${'x'.repeat(10_000)}\n\n${'['.repeat(5_000)}`)).not.toThrow();
    });
    test('a blank line, even one with spaces, ends the block', () => {
      const text = `[a]: /x\n   \n${'y'.repeat(9_000)}\n\n${'['.repeat(9_000)}`;
      expect(() => markdownToHtml(text)).not.toThrow();
    });
  });

  test('refuses a result above MAX_WRITTEN_LENGTH after parsing', () => {
    parser.mockReturnValueOnce('x'.repeat(16_777_217));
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
  });
});
