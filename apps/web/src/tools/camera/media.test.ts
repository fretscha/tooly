import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_RECORDING_MS, captureFrame, classifyError, extensionOf, pickMimeType } from './media.ts';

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

describe('captureFrame', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const video = (width: number, height: number) =>
    ({ videoWidth: width, videoHeight: height }) as unknown as HTMLVideoElement;

  it('refuses a preview that has no picture yet, without touching a canvas', async () => {
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    await expect(captureFrame(video(0, 0))).rejects.toThrow('the preview has no picture yet');
    expect(getContext).not.toHaveBeenCalled();
  });

  it('draws the frame at its own size and encodes it as PNG', async () => {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    const png = new Blob(['png'], { type: 'image/png' });
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
      callback: BlobCallback,
    ) {
      callback(png);
    });
    const source = video(640, 480);
    await expect(captureFrame(source)).resolves.toBe(png);
    expect(drawImage).toHaveBeenCalledWith(source, 0, 0, 640, 480);
    expect(toBlob.mock.calls[0]?.[1]).toBe('image/png');
  });

  it('rejects when the browser cannot encode the frame', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback: BlobCallback) => {
      callback(null);
    });
    await expect(captureFrame(video(640, 480))).rejects.toThrow('the frame could not be encoded');
  });
});
