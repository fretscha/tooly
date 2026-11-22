/* eslint-disable @typescript-eslint/no-deprecated -- the legacy `keyCode` is what this page exists to show */
import { describe, expect, it } from 'vitest';
import { describeKey, type KeyLike } from './describeKey.ts';

const event = (over: Partial<KeyLike> = {}): KeyLike => ({
  key: 'a',
  code: 'KeyA',
  keyCode: 65,
  location: 0,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  repeat: false,
  ...over,
});

describe('describeKey', () => {
  it('describes a plain key as standard with no modifiers', () => {
    expect(describeKey(event())).toEqual({
      key: 'a',
      code: 'KeyA',
      keyCode: 65,
      location: 'standard',
      modifiers: [],
      repeat: false,
    });
  });

  it('names the left Shift key and lists the Shift modifier', () => {
    expect(
      describeKey(event({ key: 'Shift', code: 'ShiftLeft', keyCode: 16, location: 1, shiftKey: true })),
    ).toMatchObject({ location: 'left', modifiers: ['shift'] });
  });

  it('names the right side and the numpad', () => {
    expect(describeKey(event({ location: 2 })).location).toBe('right');
    expect(describeKey(event({ key: '1', code: 'Numpad1', keyCode: 97, location: 3 })).location).toBe('numpad');
  });

  it('lists all four modifiers in a fixed order', () => {
    expect(describeKey(event({ metaKey: true, shiftKey: true, altKey: true, ctrlKey: true })).modifiers).toEqual([
      'ctrl',
      'alt',
      'shift',
      'meta',
    ]);
  });

  it('counts an unknown location number as standard', () => {
    expect(describeKey(event({ location: 7 })).location).toBe('standard');
    expect(describeKey(event({ location: -1 })).location).toBe('standard');
  });

  it('shows an input method composition key as it comes', () => {
    expect(describeKey(event({ key: 'Process', code: 'KeyA', keyCode: 229 }))).toMatchObject({
      key: 'Process',
      keyCode: 229,
    });
  });

  it('keeps the repeat flag', () => {
    expect(describeKey(event({ repeat: true })).repeat).toBe(true);
  });

  it('survives an event without a key, as the browser sends for some autofill input', () => {
    const odd = { ...event(), key: undefined, code: undefined, keyCode: undefined } as unknown as KeyLike;
    expect(describeKey(odd)).toMatchObject({ key: '', code: '', keyCode: 0 });
  });
});
