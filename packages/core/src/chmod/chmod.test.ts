import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { chmod, type Permissions } from './chmod.ts';

const none: Permissions = {
  ownerRead: false,
  ownerWrite: false,
  ownerExecute: false,
  groupRead: false,
  groupWrite: false,
  groupExecute: false,
  otherRead: false,
  otherWrite: false,
  otherExecute: false,
};

describe('chmod', () => {
  test('no permission at all', () => {
    expect(chmod(none)).toEqual({ octal: '000', symbolic: '---------', command: 'chmod 000 path' });
  });

  test('755 is rwxr-xr-x', () => {
    const permissions = {
      ...none,
      ownerRead: true,
      ownerWrite: true,
      ownerExecute: true,
      groupRead: true,
      groupExecute: true,
      otherRead: true,
      otherExecute: true,
    };
    expect(chmod(permissions)).toEqual({ octal: '755', symbolic: 'rwxr-xr-x', command: 'chmod 755 path' });
  });

  test('a partial set keeps the dashes in place', () => {
    expect(chmod({ ...none, ownerRead: true, ownerWrite: true, groupRead: true }).symbolic).toBe('rw-r-----');
  });

  test('every bit lands in its own place', () => {
    const bits: Array<[keyof Permissions, string, string]> = [
      ['ownerRead', '400', 'r--------'],
      ['ownerWrite', '200', '-w-------'],
      ['ownerExecute', '100', '--x------'],
      ['groupRead', '040', '---r-----'],
      ['groupWrite', '020', '----w----'],
      ['groupExecute', '010', '-----x---'],
      ['otherRead', '004', '------r--'],
      ['otherWrite', '002', '-------w-'],
      ['otherExecute', '001', '--------x'],
    ];
    for (const [key, octal, symbolic] of bits)
      expect(chmod({ ...none, [key]: true }), key).toMatchObject({ octal, symbolic });
  });

  test('the octal digits agree with the symbolic text for every combination', () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { minLength: 9, maxLength: 9 }), (flags) => {
        const keys = Object.keys(none) as Array<keyof Permissions>;
        const permissions = Object.fromEntries(keys.map((key, index) => [key, flags[index]])) as Permissions;
        const { octal, symbolic } = chmod(permissions);
        const fromSymbolic = [0, 3, 6].map((at) =>
          Array.from(symbolic.slice(at, at + 3)).reduce((sum, c, index) => sum + (c === '-' ? 0 : 4 >> index), 0),
        );
        expect(octal).toBe(fromSymbolic.join(''));
      }),
    );
  });
});
