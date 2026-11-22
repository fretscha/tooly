import { describe, expect, it } from 'vitest';
import { basicAuthHeader } from './basic.ts';

describe('basicAuthHeader', () => {
  // Both tokens are examples of RFC 7617.
  it('encodes the UTF-8 bytes of username:password', () => {
    expect(basicAuthHeader({ username: 'Aladdin', password: 'open sesame' })).toEqual({
      header: 'Authorization: Basic QWxhZGRpbjpvcGVuIHNlc2FtZQ==',
      token: 'QWxhZGRpbjpvcGVuIHNlc2FtZQ==',
    });
    expect(basicAuthHeader({ username: 'test', password: '123£' }).token).toBe('dGVzdDoxMjPCow==');
  });

  it('encodes empty fields', () => {
    expect(basicAuthHeader({ username: '', password: '' }).token).toBe('Og==');
  });

  it('allows a colon in the password only', () => {
    expect(basicAuthHeader({ username: 'a', password: 'b:c' }).token).toBe('YTpiOmM=');
    expect(() => basicAuthHeader({ username: 'a:b', password: '' })).toThrow(
      expect.objectContaining({ code: 'invalid-username', field: 'username' }),
    );
  });

  it.each([
    ['username', { username: 'a\u0000b', password: '' }],
    ['password', { username: 'a', password: 'x\ny' }],
    ['password', { username: 'a', password: 'x\u007fy' }],
  ])('refuses a control character in %s', (field, input) => {
    expect(() => basicAuthHeader(input)).toThrow(expect.objectContaining({ code: 'invalid-characters', field }));
  });

  it('does not echo a credential in its message', () => {
    let thrown: unknown;
    try {
      basicAuthHeader({ username: 'a', password: 'hunter2\n' });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code: 'invalid-characters' });
    expect((thrown as Error).message).not.toContain('hunter2');
  });
});
