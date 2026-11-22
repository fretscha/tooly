import { describe, expect, it } from 'vitest';
import { MAX_RECORDING_MS, classifyError, extensionOf, pickMimeType } from './media.ts';

describe('pickMimeType', () => {
  it('prefers VP9 with Opus in WebM', () => {
    expect(pickMimeType(() => true)).toBe('video/webm;codecs=vp9,opus');
  });

  it('falls back to plain WebM, then to MP4', () => {
    expect(pickMimeType((type) => type === 'video/webm' || type === 'video/mp4')).toBe('video/webm');
    expect(pickMimeType((type) => type === 'video/mp4')).toBe('video/mp4');
  });

  it('is empty when the browser records none of them', () => {
    expect(pickMimeType(() => false)).toBe('');
  });

  it('asks in order and stops at the first supported type', () => {
    const asked: string[] = [];
    pickMimeType((type) => {
      asked.push(type);
      return type === 'video/webm';
    });
    expect(asked).toEqual(['video/webm;codecs=vp9,opus', 'video/webm']);
  });
});

describe('extensionOf', () => {
  it.each([
    ['video/webm;codecs=vp9,opus', 'webm'],
    ['video/webm', 'webm'],
    ['video/mp4', 'mp4'],
    ['video/mp4;codecs=avc1', 'mp4'],
    ['VIDEO/MP4', 'mp4'],
    ['', 'webm'],
  ])('%s is saved as .%s', (type, extension) => {
    expect(extensionOf(type)).toBe(extension);
  });
});

describe('classifyError', () => {
  const named = (name: string) => new DOMException('detail', name);

  it.each([
    ['NotAllowedError', 'denied'],
    ['NotFoundError', 'no-device'],
    ['OverconstrainedError', 'no-device'],
    ['NotReadableError', 'in-use'],
    ['AbortError', 'failed'],
    ['SecurityError', 'failed'],
    ['TypeError', 'failed'],
  ])('%s is %s', (name, kind) => {
    expect(classifyError(named(name))).toBe(kind);
  });

  it('reads the name of a plain object too (OverconstrainedError is not a DOMException everywhere)', () => {
    expect(classifyError({ name: 'OverconstrainedError', constraint: 'deviceId' })).toBe('no-device');
  });

  it.each([[undefined], [null], ['NotAllowedError'], [42], [new Error('x')], [{ name: 7 }]])(
    'anything else is failed (%s)',
    (value) => {
      expect(classifyError(value)).toBe('failed');
    },
  );
});

it('stops a recording after ten minutes', () => {
  expect(MAX_RECORDING_MS).toBe(600_000);
});
