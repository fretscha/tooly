import { describe, expect, test } from 'vitest';
import { markdownToHtml } from './markdown.ts';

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
