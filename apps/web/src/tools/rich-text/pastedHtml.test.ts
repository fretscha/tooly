import { describe, expect, it } from 'vitest';
import { withoutInlineStyles } from './pastedHtml.ts';

describe('withoutInlineStyles', () => {
  it('leaves markup without styles untouched', () => {
    const html = '<p>one <strong class="x">two</strong></p><ul><li>a &amp; b</li></ul><!-- note -->';
    expect(withoutInlineStyles(html)).toBe(html);
  });

  it('drops style attributes, in any case, quoting and spacing, leaving one space where each was', () => {
    expect(withoutInlineStyles('<p style="color:red">a</p>')).toBe('<p >a</p>');
    expect(withoutInlineStyles("<p STYLE='color:red' id=k>a</p>")).toBe('<p  id=k>a</p>');
    expect(withoutInlineStyles('<p\n style\n=\n color:red >a</p>')).toBe('<p  >a</p>');
    expect(withoutInlineStyles('<p/style=x>a</p>')).toBe('<p >a</p>');
    expect(withoutInlineStyles('<p style>a</p>')).toBe('<p >a</p>');
  });

  it('never joins the two tokens around a removed attribute into a new tag name or attribute name', () => {
    expect(withoutInlineStyles('<scr style="x"ipt>a</script>')).toBe('<scr ipt>a</script>');
    expect(withoutInlineStyles('<im style="x"g src=x onerror="y">')).toBe('<im g src=x onerror="y">');
    expect(withoutInlineStyles('<sty style="x"le>p{}</style>')).toBe('<sty le>p{}</style>');
    expect(withoutInlineStyles('<p a="1"style="x"b="2">')).toBe('<p a="1" b="2">');
  });

  it('keeps the other attributes, including one that only mentions style', () => {
    expect(withoutInlineStyles('<p data-style="a" class="style" onclick="x()" style="y">a</p>')).toBe(
      '<p data-style="a" class="style" onclick="x()" >a</p>',
    );
  });

  it('does not read a quoted value as markup', () => {
    expect(withoutInlineStyles('<p title="a > b" style="x">a</p>')).toBe('<p title="a > b" >a</p>');
    expect(withoutInlineStyles('<p title=\'<p style="x">\'>a</p>')).toBe('<p title=\'<p style="x">\'>a</p>');
  });

  it('leaves text that merely looks like an attribute alone', () => {
    const text = '<p>write style="x" and 1 < 2 and a<b</p>';
    expect(withoutInlineStyles(text)).toBe(text);
  });

  it('drops style elements with their content, whatever their case, leaving a space', () => {
    expect(withoutInlineStyles('<p>a</p><style>p{color:red}</style><p>b</p>')).toBe('<p>a</p> <p>b</p>');
    expect(withoutInlineStyles('<STYLE media=x>p{}</STYLE ><p>b</p>')).toBe(' <p>b</p>');
    expect(withoutInlineStyles('<style>a{}</style/><p>b</p>')).toBe(' <p>b</p>');
    expect(withoutInlineStyles('<p>a</p><style>never closed')).toBe('<p>a</p> ');
    expect(withoutInlineStyles('<svg><style>a{}</style></svg>')).toBe('<svg> </svg>');
  });

  it('ends a style element only at </style followed by whitespace, a slash or >', () => {
    expect(withoutInlineStyles('<style></stylex><h1>inert</h1></style><p>b</p>')).toBe(' <p>b</p>');
    expect(withoutInlineStyles('<style></styled></style >x')).toBe(' x');
    expect(withoutInlineStyles('<style>a</style')).toBe(' ');
  });

  it('drops base elements, which a CSP reports for their address', () => {
    expect(withoutInlineStyles('<base href="https://example.org/"><p>a</p>')).toBe(' <p>a</p>');
    expect(withoutInlineStyles('<BASE target=_top/><p>a</p>')).toBe(' <p>a</p>');
    expect(withoutInlineStyles('<p>basement</p>')).toBe('<p>basement</p>');
  });

  it('reads comments as a browser does, so markup after one is not taken for its content', () => {
    expect(withoutInlineStyles('<!-- <p style="x"> --><p>a</p>')).toBe('<!-- <p style="x"> --><p>a</p>');
    expect(withoutInlineStyles('<!--><p style="x">a</p><!-- -->')).toBe('<!--><p >a</p><!-- -->');
    expect(withoutInlineStyles('<!---><p style="x">a</p>')).toBe('<!---><p >a</p>');
    expect(withoutInlineStyles('<!-- --!><p style="x">a</p><!-- -->')).toBe('<!-- --!><p >a</p><!-- -->');
    expect(withoutInlineStyles('<!-- never closed <p style="x">')).toBe('<!-- never closed <p style="x">');
  });

  it('copes with a tag that never ends', () => {
    expect(withoutInlineStyles('<p>a</p><p style="x')).toBe('<p>a</p><p ');
    expect(withoutInlineStyles('<p>a</p><p id=1 style="x')).toBe('<p>a</p><p id=1 ');
    expect(withoutInlineStyles('<p title="open')).toBe('<p title="open');
    expect(withoutInlineStyles('<')).toBe('<');
  });

  // No wall-clock assertion: a quadratic version needs minutes for these and fails the test's own timeout.
  it.each([
    ['style elements', '<style></style>'.repeat(66_665)],
    ['style elements never closed', '<style'.repeat(166_000)],
    ['unclosed style attributes', '<p style="'.repeat(100_000)],
    ['long attribute run', `<p ${'a=b '.repeat(249_000)}>`],
    ['base elements', '<base>'.repeat(160_000)],
    ['comments', '<!-->'.repeat(200_000)],
    ['paragraphs with styles', '<p style="a">word </p>'.repeat(45_000)],
  ])('is linear on a megabyte of %s', (_name, html) => {
    expect(withoutInlineStyles(html).length).toBeGreaterThan(0);
  });
});
