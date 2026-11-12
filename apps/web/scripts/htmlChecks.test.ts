// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkCss, checkHtml } from './htmlChecks.ts';

const FIXED =
  "default-src 'self';img-src 'self' data: blob:;font-src 'self';connect-src 'self';worker-src 'self' blob:;object-src 'none';base-uri 'self';form-action 'self'";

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
    ['a remote origin in the policy', page('').replace("connect-src 'self'", "connect-src 'self' https://api.example")],
    ['a placeholder in inline code', page('<script>"/__TOOLY_BASE__/x"</script>', '', [hash('"/__TOOLY_BASE__/x"')])],
  ])('rejects %s', (_label, html) => {
    expect(checkHtml(html).problems).not.toEqual([]);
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
