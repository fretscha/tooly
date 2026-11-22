import { describe, expect, it } from 'vitest';
import { ToolError } from '../errors.ts';
import { decodeSafelink } from './safelink.ts';

const wrap = (host: string) =>
  `https://${host}/?url=https%3A%2F%2Fexample.org%2Fpath%3Fa%3D1%26b%3D2&data=05%7C01&sdata=abc&reserved=0`;

describe('decodeSafelink', () => {
  it('returns the wrapped URL, whatever the case of the host', () => {
    expect(decodeSafelink(wrap('eur01.safelinks.protection.outlook.com'))).toBe('https://example.org/path?a=1&b=2');
    expect(decodeSafelink(wrap('EUR01.SafeLinks.Protection.Outlook.com'))).toBe('https://example.org/path?a=1&b=2');
    expect(decodeSafelink(wrap('safelinks.protection.outlook.com'))).toBe('https://example.org/path?a=1&b=2');
  });

  it.each([
    wrap('safelinks.protection.outlook.com.evil.example'),
    wrap('xsafelinks.protection.outlook.com'),
    'https://eur01.safelinks.protection.outlook.com/?data=1',
    'https://eur01.safelinks.protection.outlook.com/?url=nonsense',
  ])('refuses %j as not a safelink', (text) => {
    expect(() => decodeSafelink(text)).toThrow(expect.objectContaining({ code: 'not-a-safelink', field: 'url' }));
  });

  it('refuses text that is not a URL', () => {
    expect(() => decodeSafelink('nonsense')).toThrow(expect.objectContaining({ code: 'invalid-url', field: 'url' }));
  });

  it('keeps no cause when the wrapped link is not a URL', () => {
    const wrapper = 'https://eur01.safelinks.protection.outlook.com/?url=hunter2%20nonsense';
    let thrown: unknown;
    try {
      decodeSafelink(wrapper);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ToolError);
    expect(thrown).toMatchObject({ code: 'not-a-safelink', field: 'url' });
    expect(thrown).not.toHaveProperty('cause');
  });
});
