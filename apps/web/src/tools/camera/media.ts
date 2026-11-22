/**
 * The camera page's window on the browser's media APIs. The UI takes a `MediaSource` as a prop, so tests hand it a
 * fake camera and never touch real hardware.
 */
export interface MediaSource {
  /** A secure context with navigator.mediaDevices: the browser offers no camera to a plain-HTTP page. */
  available: boolean;
  getStream(constraints: MediaStreamConstraints): Promise<MediaStream>;
  listDevices(): Promise<Array<{ id: string; kind: 'videoinput' | 'audioinput'; label: string }>>;
  createRecorder(stream: MediaStream, mimeType: string): MediaRecorder;
  supports(mimeType: string): boolean;
}

export const browserMedia: MediaSource = {
  get available(): boolean {
    // The type says always there; a plain-HTTP page has none.
    const devices = navigator.mediaDevices as MediaDevices | undefined;
    return window.isSecureContext && devices !== undefined;
  },
  getStream: (constraints) => navigator.mediaDevices.getUserMedia(constraints),
  async listDevices() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.flatMap((device) =>
      device.kind === 'videoinput' || device.kind === 'audioinput'
        ? [{ id: device.deviceId, kind: device.kind, label: device.label }]
        : [],
    );
  },
  createRecorder: (stream, mimeType) => new MediaRecorder(stream, { mimeType }),
  supports: (mimeType) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mimeType),
};

const MIME_TYPES = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'];

/** The first of `video/webm;codecs=vp9,opus`, `video/webm`, `video/mp4` the browser supports, else `''`. */
export function pickMimeType(supports: (mimeType: string) => boolean): string {
  return MIME_TYPES.find((type) => supports(type)) ?? '';
}

export function extensionOf(mimeType: string): 'webm' | 'mp4' {
  return mimeType.toLowerCase().startsWith('video/mp4') ? 'mp4' : 'webm';
}

export type CameraError = 'unavailable' | 'denied' | 'no-device' | 'in-use' | 'failed';

/** By DOMException name; Chrome's OverconstrainedError is not a DOMException, so any object with a name counts. */
export function classifyError(error: unknown): CameraError {
  const name =
    typeof error === 'object' && error !== null && 'name' in error && typeof error.name === 'string' ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
      return 'denied';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'no-device';
    case 'NotReadableError':
      return 'in-use';
    default:
      return 'failed';
  }
}

export const MAX_RECORDING_MS = 600_000;

/**
 * The recorder hands over its data once a second, so the page can count what it holds while recording instead of
 * learning the size only at the end.
 */
export const TIMESLICE_MS = 1_000;

/**
 * Recorded chunks are held in memory until the clip is saved. Ten minutes at the bit rate Chrome picks for a
 * 720p camera (about 2.5 Mbit/s) is under 200 MB; a high-resolution camera can record several times that. 500 MB
 * leaves room for the ordinary case, and the page may also hold the joined clip next to the chunks, so the tab
 * stays well below the memory a browser grants it.
 */
export const MAX_RECORDING_BYTES = 500_000_000;

/** The preview's current frame as a PNG. */
export function captureFrame(video: HTMLVideoElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      reject(new Error('the preview has no picture yet'));
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      reject(new Error('the canvas has no 2D context'));
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('the frame could not be encoded'));
    }, 'image/png');
  });
}
