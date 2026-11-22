import { describe, expect, test, vi } from 'vitest';
import { ToolError } from '../errors.ts';
import { generateMetaTags } from './metatags.ts';

const tags = {
  title: '',
  description: '',
  url: '',
  image: '',
  imageAlt: '',
  siteName: '',
  locale: '',
  type: 'website' as const,
  twitterCard: 'summary' as const,
  twitterSite: '',
  twitterCreator: '',
};

describe('generateMetaTags', () => {
  test('writes only the two tags that are always there when everything is empty', () => {
    expect(generateMetaTags(tags)).toBe(
      '<meta property="og:type" content="website">\n<meta name="twitter:card" content="summary">',
    );
  });

  test('escapes each value where it is written', () => {
    expect(
      generateMetaTags({
        ...tags,
        title: 'Tom & "Jerry"',
        description: 'A <b>cat</b>',
        url: 'https://example.org/a?b=1&c=2',
      }),
    ).toBe(
      [
        '<title>Tom &amp; &quot;Jerry&quot;</title>',
        '<meta name="description" content="A &lt;b&gt;cat&lt;/b&gt;">',
        '<meta property="og:title" content="Tom &amp; &quot;Jerry&quot;">',
        '<meta property="og:description" content="A &lt;b&gt;cat&lt;/b&gt;">',
        '<meta property="og:type" content="website">',
        '<meta property="og:url" content="https://example.org/a?b=1&amp;c=2">',
        '<meta name="twitter:card" content="summary">',
        '<meta name="twitter:title" content="Tom &amp; &quot;Jerry&quot;">',
        '<meta name="twitter:description" content="A &lt;b&gt;cat&lt;/b&gt;">',
      ].join('\n'),
    );
  });

  test('writes every field, in order, with property for og: and name for the others', () => {
    expect(
      generateMetaTags({
        title: 'T',
        description: 'D',
        url: 'https://example.org/p',
        image: 'https://example.org/i.png',
        imageAlt: 'A',
        siteName: 'S',
        locale: 'en_US',
        type: 'article',
        twitterCard: 'summary_large_image',
        twitterSite: '@site',
        twitterCreator: '@me',
      }),
    ).toBe(
      [
        '<title>T</title>',
        '<meta name="description" content="D">',
        '<meta property="og:title" content="T">',
        '<meta property="og:description" content="D">',
        '<meta property="og:type" content="article">',
        '<meta property="og:url" content="https://example.org/p">',
        '<meta property="og:image" content="https://example.org/i.png">',
        '<meta property="og:image:alt" content="A">',
        '<meta property="og:site_name" content="S">',
        '<meta property="og:locale" content="en_US">',
        '<meta name="twitter:card" content="summary_large_image">',
        '<meta name="twitter:title" content="T">',
        '<meta name="twitter:description" content="D">',
        '<meta name="twitter:image" content="https://example.org/i.png">',
        '<meta name="twitter:image:alt" content="A">',
        '<meta name="twitter:site" content="@site">',
        '<meta name="twitter:creator" content="@me">',
      ].join('\n'),
    );
  });

  test('never lets a value close its attribute or tag', () => {
    const hostile = '"><script>alert(1)</script>';
    const fields = ['title', 'description', 'imageAlt', 'siteName', 'locale', 'twitterSite', 'twitterCreator'] as const;
    for (const field of fields) {
      const output = generateMetaTags({ ...tags, [field]: hostile });
      expect(output, field).not.toContain('<script>');
      expect(output, field).toContain('&quot;&gt;&lt;script&gt;');
      // One tag per line, each of them a complete tag or the title element.
      for (const line of output.split('\n')) expect(line, field).toMatch(/^(<title>[^<>"]*<\/title>|<meta [^<>]*>)$/);
    }
  });

  test('writes a URL that carries markup characters escaped, as typed otherwise', () => {
    const output = generateMetaTags({ ...tags, url: 'https://example.org/"><script>x</script>' });
    expect(output).not.toContain('<script>');
    expect(output).toContain('content="https://example.org/&quot;&gt;&lt;script&gt;x&lt;/script&gt;"');
    // Not normalised through the URL class: it would add the trailing slash and lower-case the host.
    expect(generateMetaTags({ ...tags, url: 'HTTPS://Example.ORG' })).toContain('content="HTTPS://Example.ORG"');
  });

  test('turns a line break inside a value into a space, so a tag stays on one line', () => {
    const output = generateMetaTags({ ...tags, title: 'one\ntwo\r\nthree\rfour\u2028five' });
    expect(output).toContain('<title>one two three four five</title>');
    expect(output.split('\n')).toHaveLength(5);
  });

  test('drops control characters', () => {
    expect(generateMetaTags({ ...tags, title: 'a\u0000b\u0007c' })).toContain('<title>abc</title>');
  });

  describe('invalid-url', () => {
    test.each([
      ['url', 'javascript:alert(1)'],
      ['url', 'example.org'],
      ['image', '/logo.png'],
      ['image', 'ftp://example.org/a.png'],
      ['image', 'data:image/png;base64,AAAA'],
      ['url', 'https://'],
      ['url', 'http://exa mple.org'],
      // The URL class is lenient: it reads these as http://e.org/, but they are not what was typed.
      ['url', 'https:e.org'],
      ['url', 'https:/e.org'],
      ['url', 'https:\\\\e.org'],
      ['url', 'HTTPS:e.org'],
      ['image', 'http:e.org/a.png'],
      // What is written must be what was validated: no whitespace or control character anywhere.
      // Three slashes or a backslash after the scheme: the URL class reads another host than the one typed.
      ['url', 'https:///e.org'],
      ['url', 'https://\\e.org'],
      ['url', 'http://\\e.org'],
      // What escapeValue would change or drop: the URL written must be the URL validated.
      ['url', 'https://e.org/a\u2028b'],
      ['url', 'https://e.org/a\u2029b'],
      ['url', 'https://e.org/a\x85b'],
      ['url', 'https://e.org/a\x9fb'],
      ['url', 'https://e.org/a\u00a0b'],
      ['url', 'https://e.org/a\u3000b'],
      ['url', 'https://e.org/a\u2003b'],
      ['url', 'https://e.org/a\ufeffb'],
      ['image', 'https://e.org/a\x01b.png'],
      ['url', 'https://e.org/ \u2028x'],
      ['url', 'https://e.org/a b'],
      ['url', ' https://e.org/'],
      ['url', 'https://e.org/ '],
      ['url', 'https://e.org/a\tb'],
      ['url', 'https://e.org/a\nb'],
      ['image', 'https://e.org/a\rb.png'],
      ['image', 'https://e.org/a\x00b.png'],
      ['image', 'https://e.org/a\x7fb.png'],
    ] as const)('refuses %s %j', (field, value) => {
      expect(() => generateMetaTags({ ...tags, [field]: value })).toThrow(
        expect.objectContaining({ code: 'invalid-url', field }),
      );
    });

    test.each(['http://e.org', 'HTTP://E.ORG/a?b=c#d', 'https://e.org:8080/a%20b', 'https://[::1]/'])(
      'accepts %s',
      (url) => {
        expect(generateMetaTags({ ...tags, url })).toContain(`content="${url}"`);
      },
    );

    test('does not echo the value and keeps no cause', () => {
      let error: unknown;
      try {
        generateMetaTags({ ...tags, url: 'SECRET-TOKEN-javascript:x' });
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(ToolError);
      expect(error).toMatchObject({ code: 'invalid-url' });
      expect((error as ToolError).message).not.toContain('SECRET');
      expect((error as ToolError).cause).toBeUndefined();
    });

    test('drops the error of the URL class, which carries the input', () => {
      const original = globalThis.URL;
      const spy = vi.fn(() => {
        throw new TypeError('Invalid URL: SECRET-TOKEN');
      });
      globalThis.URL = spy as unknown as typeof URL;
      let error: unknown;
      try {
        generateMetaTags({ ...tags, url: 'SECRET-TOKEN' });
      } catch (caught) {
        error = caught;
      } finally {
        globalThis.URL = original;
      }
      expect(spy).toHaveBeenCalled();
      expect(error).toMatchObject({ code: 'invalid-url' });
      expect((error as ToolError).message).not.toContain('SECRET');
      expect((error as ToolError).cause).toBeUndefined();
    });
  });
});
