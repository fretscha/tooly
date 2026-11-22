/* eslint-disable @typescript-eslint/no-deprecated -- the legacy `keyCode` is what this page exists to show */
export type KeyLike = Pick<
  KeyboardEvent,
  'key' | 'code' | 'keyCode' | 'location' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'repeat'
>;

export interface KeyDescription {
  key: string;
  code: string;
  /** Deprecated, but still what most code written before `key` existed looks for. */
  keyCode: number;
  location: 'standard' | 'left' | 'right' | 'numpad';
  modifiers: Array<'ctrl' | 'alt' | 'shift' | 'meta'>;
  repeat: boolean;
}

const LOCATIONS: Record<number, KeyDescription['location']> = { 1: 'left', 2: 'right', 3: 'numpad' };

/** Reads an event field that a synthetic event (browser autofill sends keydowns without a key) may lack. */
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function describeKey(event: KeyLike): KeyDescription {
  const modifiers: KeyDescription['modifiers'] = [];
  if (event.ctrlKey) modifiers.push('ctrl');
  if (event.altKey) modifiers.push('alt');
  if (event.shiftKey) modifiers.push('shift');
  if (event.metaKey) modifiers.push('meta');
  return {
    key: text(event.key),
    code: text(event.code),
    keyCode: Number.isFinite(event.keyCode) ? event.keyCode : 0,
    location: LOCATIONS[event.location] ?? 'standard',
    modifiers,
    repeat: event.repeat,
  };
}
