import { describe, expect, it } from 'vitest';
import { nestingDepth, withoutInlineStyles } from './pastedHtml.ts';

describe('withoutInlineStyles', () => {
  it('leaves markup without styles untouched', () => {
    const html = '<p>one <strong class="x">two</strong></p><ul><li>a &amp; b</li></ul><!-- note -->';
    expect(withoutInlineStyles(html)).toBe(html);
  });

  it('drops style attributes, in any case, quoting and spacing', () => {
    expect(withoutInlineStyles('<p style="color:red">a</p>')).toBe('<p>a</p>');
    expect(withoutInlineStyles("<p STYLE='color:red' id=k>a</p>")).toBe('<p id=k>a</p>');
    expect(withoutInlineStyles('<p\n style\n=\n color:red >a</p>')).toBe('<p >a</p>');
    expect(withoutInlineStyles('<p/style=x>a</p>')).toBe('<p>a</p>');
    expect(withoutInlineStyles('<p style>a</p>')).toBe('<p>a</p>');
  });

  it('keeps the other attributes, including one that only mentions style', () => {
    expect(withoutInlineStyles('<p data-style="a" class="style" onclick="x()" style="y">a</p>')).toBe(
      '<p data-style="a" class="style" onclick="x()">a</p>',
    );
  });

  it('does not read a quoted value as markup', () => {
    expect(withoutInlineStyles('<p title="a > b" style="x">a</p>')).toBe('<p title="a > b">a</p>');
    expect(withoutInlineStyles('<p title=\'<p style="x">\'>a</p>')).toBe('<p title=\'<p style="x">\'>a</p>');
  });

  it('leaves text that merely looks like an attribute alone', () => {
    expect(withoutInlineStyles('<p>write style="x" and 1 < 2 and a<b</p>')).toBe(
      '<p>write style="x" and 1 < 2 and a<b</p>',
    );
  });

  it('drops style elements with their content, whatever their case', () => {
    expect(withoutInlineStyles('<p>a</p><style>p{color:red}</style><p>b</p>')).toBe('<p>a</p><p>b</p>');
    expect(withoutInlineStyles('<STYLE media=x>p{}</STYLE ><p>b</p>')).toBe('<p>b</p>');
    expect(withoutInlineStyles('<p>a</p><style>never closed')).toBe('<p>a</p>');
    expect(withoutInlineStyles('<svg><style>a{}</style></svg>')).toBe('<svg></svg>');
  });

  it('does not take a style attribute inside a comment for markup', () => {
    expect(withoutInlineStyles('<!-- <p style="x"> --><p>a</p>')).toBe('<!-- <p style="x"> --><p>a</p>');
  });

  it('copes with a tag that never ends', () => {
    expect(withoutInlineStyles('<p>a</p><p style="x')).toBe('<p>a</p><p');
    expect(withoutInlineStyles('<p>a</p><p id=1 style="x')).toBe('<p>a</p><p id=1');
    expect(withoutInlineStyles('<p title="open')).toBe('<p title="open');
    expect(withoutInlineStyles('<')).toBe('<');
  });

  it('handles a megabyte quickly enough to paste', () => {
    const html = '<p style="a">word </p>'.repeat(50_000);
    expect(withoutInlineStyles(html).length).toBe('<p>word </p>'.length * 50_000);
  });
});

describe('nestingDepth', () => {
  it('counts the deepest run of open elements', () => {
    expect(nestingDepth('')).toBe(0);
    expect(nestingDepth('plain text')).toBe(0);
    expect(nestingDepth('<div><div><span>a</span></div><div></div></div>')).toBe(3);
    expect(nestingDepth('<blockquote><blockquote>a</blockquote></blockquote><blockquote>b</blockquote>')).toBe(2);
  });

  it('does not count void elements, self-closed tags, comments, or text that only looks like a tag', () => {
    expect(nestingDepth('<div><br><hr><img src=x><input><div/>1 < 2 <!-- <div><div> --></div>')).toBe(1);
  });

  it('does not count elements whose end tag may be left out, so a long list of unclosed items is flat', () => {
    expect(nestingDepth('<ul>' + '<li>item'.repeat(10_000) + '</ul>')).toBe(1);
    expect(nestingDepth('<p>one<p>two<table><tr><td>a<td>b</table>')).toBe(1);
  });

  it('counts nested lists by their list elements', () => {
    expect(nestingDepth('<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li></ul>')).toBe(3);
  });

  it('ignores an end tag with nothing open, and reads a megabyte quickly', () => {
    expect(nestingDepth('</div></div><div>a</div>')).toBe(1);
    expect(nestingDepth('<div>'.repeat(150_000))).toBe(150_000);
  });
});
