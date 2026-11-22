// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkCss, checkHtml } from './htmlChecks.ts';

const FIXED =
  "default-src 'self';img-src 'self' data: blob:;media-src 'self' blob:;font-src 'self';connect-src 'self';worker-src 'self' blob:;object-src 'none';base-uri 'self';form-action 'self'";

function hash(content: string): string {
  return `'sha256-${createHash('sha256').update(content).digest('base64')}'`;
}

function page(head: string, body = '', scriptHashes: string[] = []): string {
  const policy = `${FIXED}; script-src 'self' ${scriptHashes.join(' ')}; style-src 'self'`;
  return `<!doctype html><html><head><meta http-equiv="content-security-policy" content="${policy}">${head}</head><body>${body}</body></html>`;
}

describe('checkHtml', () => {
  it('accepts a clean page and an inline script covered by its hash', () => {
    const script = 'console.log(1)';
    const report = checkHtml(page(`<script>${script}</script><script src="/x/a.js"></script>`, '', [hash(script)]));
    expect(report.problems).toEqual([]);
    expect(report.scriptUrls).toEqual(['/x/a.js']);
  });

  it.each([
    ['an unhashed inline script', page('<script>alert(1)</script>')],
    ['an inline handler', page('', '<button onclick="x()">x</button>')],
    ['a style attribute', page('', '<p style="color:red">x</p>')],
    ['an external script', page('<script src="https://cdn.example/x.js"></script>')],
    ['a protocol-relative stylesheet', page('<link rel="stylesheet" href="//cdn.example/x.css">')],
    ['an integrity attribute', page('<script src="/a.js" integrity="sha256-x"></script>')],
    ['a missing policy', '<!doctype html><html><head></head><body></body></html>'],
    ['unsafe-inline', page('').replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")],
    ['a policy without media-src', page('').replace("media-src 'self' blob:;", '')],
    ['a media-src that allows data:', page('').replace("media-src 'self' blob:", "media-src 'self' data: blob:")],
    ['a remote origin in the policy', page('').replace("connect-src 'self'", "connect-src 'self' https://api.example")],
    ['a placeholder in inline code', page('<script>"/__TOOLY_BASE__/x"</script>', '', [hash('"/__TOOLY_BASE__/x"')])],
  ])('rejects %s', (_label, html) => {
    expect(checkHtml(html).problems).not.toEqual([]);
  });
});

describe('checkHtml ordering and URLs', () => {
  const policy = `${FIXED}; script-src 'self'; style-src 'self'`;
  const meta = `<meta http-equiv="content-security-policy" content="${policy}">`;
  const doc = (head: string, body = '') =>
    `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`;

  it('requires the CSP meta before every script, style and stylesheet', () => {
    expect(checkHtml(doc(`${meta}<script src="/__TOOLY_BASE__/a.js"></script>`)).problems).toEqual([]);
    expect(checkHtml(doc(`<script src="/__TOOLY_BASE__/a.js"></script>${meta}`)).problems).toContain(
      'the CSP meta must precede every <script>, <style> and stylesheet (found <script> before it)',
    );
    expect(checkHtml(doc(`<link rel="stylesheet" href="/__TOOLY_BASE__/a.css">${meta}`)).problems.join('\n')).toMatch(
      /found <link rel="stylesheet"> before it/,
    );
  });

  it('in a placeholder build, requires root-relative URLs to start with the placeholder', () => {
    const ok = doc(meta, '<a href="/__TOOLY_BASE__/codec">x</a><a href="#main">y</a><a href="codec">z</a>');
    expect(checkHtml(ok, { base: '/__TOOLY_BASE__' }).problems).toEqual([]);
    const bad = doc(meta, '<a href="/codec">x</a>');
    expect(checkHtml(bad, { base: '/__TOOLY_BASE__' }).problems).toContain(
      '<a href="/codec"> is root-relative but does not start with /__TOOLY_BASE__',
    );
    // A build for a real base (or "/") does not use the placeholder.
    expect(checkHtml(bad, { base: '' }).problems).toEqual([]);
  });

  it('checks root-relative URLs inside island props', () => {
    const island = (props: string) =>
      doc(meta, `<astro-island component-url="/__TOOLY_BASE__/_astro/a.js" props="${props}"></astro-island>`);
    const good = island('{&quot;indexUrl&quot;:[0,&quot;/__TOOLY_BASE__/search.json&quot;]}');
    expect(checkHtml(good, { base: '/__TOOLY_BASE__' }).problems).toEqual([]);
    const bad = island('{&quot;indexUrl&quot;:[0,&quot;/search.json&quot;]}');
    expect(checkHtml(bad, { base: '/__TOOLY_BASE__' }).problems).toContain(
      'island prop URL "/search.json" does not start with /__TOOLY_BASE__',
    );
  });

  it('flags javascript: URLs', () => {
    expect(checkHtml(doc(meta, '<a href=" JavaScript:alert(1)">x</a>')).problems).toContain(
      '<a href=" JavaScript:alert(1)"> is a javascript: URL',
    );
  });
});

describe('checkCss', () => {
  it('rejects remote imports and urls but allows local ones', () => {
    expect(checkCss('@import url("https://fonts.example/x.css");')).not.toEqual([]);
    expect(checkCss('a{background:url(//cdn.example/x.png)}')).not.toEqual([]);
    expect(checkCss('a{background:url(/__TOOLY_BASE__/x.png)} b{background:url(data:image/png;base64,AA)}')).toEqual(
      [],
    );
  });
});
