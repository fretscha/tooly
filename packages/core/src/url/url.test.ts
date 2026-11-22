import { describe, expect, it } from 'vitest';
import { parseUrl } from './url.ts';

describe('parseUrl', () => {
  it('splits a URL into the parts the platform reports, with decoded parameters in order', () => {
    expect(parseUrl(' https://user:p%40ss@example.org:8443/a/b?x=1&x=2&y=%C3%A9#frag ')).toEqual({
      protocol: 'https:',
      username: 'user',
      password: 'p%40ss',
      hostname: 'example.org',
      port: '8443',
      pathname: '/a/b',
      search: '?x=1&x=2&y=%C3%A9',
      hash: '#frag',
      origin: 'https://example.org:8443',
      params: [
        { key: 'x', value: '1' },
        { key: 'x', value: '2' },
        { key: 'y', value: 'é' },
      ],
    });
  });

  it('normalises case and drops a default port', () => {
    expect(parseUrl('HTTP://EXAMPLE.org:80/')).toMatchObject({
      protocol: 'http:',
      hostname: 'example.org',
      port: '',
      pathname: '/',
      params: [],
    });
  });

  it('writes an internationalised host as Punycode', () => {
    expect(parseUrl('https://bücher.example/').hostname).toBe('xn--bcher-kva.example');
  });

  it('reads a URL without an authority', () => {
    expect(parseUrl('mailto:a@example.org')).toMatchObject({
      hostname: '',
      pathname: 'a@example.org',
      origin: 'null',
    });
  });

  it.each(['example.org', 'http://', '//example.org', 'http://exa mple.org', '   '])('refuses %j', (text) => {
    expect(() => parseUrl(text)).toThrow(expect.objectContaining({ code: 'invalid-url', field: 'url' }));
  });

  it('does not echo the input in its message', () => {
    let thrown: unknown;
    try {
      parseUrl('http://exa mple.org');
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code: 'invalid-url' });
    expect((thrown as Error).message).not.toContain('mple');
  });
});
