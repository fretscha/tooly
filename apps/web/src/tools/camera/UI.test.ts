import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toolContextEntries } from '../../lib/toolContext.ts';
import { uiProps } from '../testSupport.ts';
import { MAX_RECORDING_BYTES, MAX_RECORDING_MS, TIMESLICE_MS, type MediaSource } from './media.ts';
import UI from './UI.svelte';

class FakeTrack extends EventTarget {
  readyState: 'live' | 'ended' = 'live';
  readonly stop = vi.fn(() => {
    this.readyState = 'ended';
  });
  readonly kind: 'video' | 'audio';
  readonly deviceId: string;
  constructor(kind: 'video' | 'audio', deviceId: string) {
    super();
    this.kind = kind;
    this.deviceId = deviceId;
  }
  getSettings(): MediaTrackSettings {
    return { deviceId: this.deviceId };
  }
  /** What the browser does when the camera is unplugged or access is withdrawn. */
  end(): void {
    this.readyState = 'ended';
    this.dispatchEvent(new Event('ended'));
  }
}

class FakeStream {
  readonly tracks: FakeTrack[];
  constructor(constraints: MediaStreamConstraints) {
    const video = constraints.video;
    const audio = constraints.audio;
    const id = (value: unknown, fallback: string): string => {
      const wanted = (value as { deviceId?: { exact?: string } } | undefined)?.deviceId?.exact;
      return wanted ?? fallback;
    };
    this.tracks = [];
    if (video) this.tracks.push(new FakeTrack('video', id(video, 'cam-1')));
    if (audio) this.tracks.push(new FakeTrack('audio', id(audio, 'mic-1')));
  }
  getTracks(): FakeTrack[] {
    return [...this.tracks];
  }
  getVideoTracks(): FakeTrack[] {
    return this.tracks.filter((track) => track.kind === 'video');
  }
  getAudioTracks(): FakeTrack[] {
    return this.tracks.filter((track) => track.kind === 'audio');
  }
}

class FakeRecorder extends EventTarget {
  state: 'inactive' | 'recording' = 'inactive';
  timeslice: number | undefined;
  readonly stream: FakeStream;
  readonly mimeType: string;
  constructor(stream: FakeStream, mimeType: string) {
    super();
    this.stream = stream;
    this.mimeType = mimeType;
  }
  start(timeslice?: number): void {
    this.state = 'recording';
    this.timeslice = timeslice;
  }
  readonly stop = vi.fn(() => {
    this.state = 'inactive';
    // As a browser does: the last data, then "stop", after the call has returned.
    queueMicrotask(() => {
      this.emit(new Blob(['last']));
      this.dispatchEvent(new Event('stop'));
    });
  });
  emit(data: Blob): void {
    this.dispatchEvent(Object.assign(new Event('dataavailable'), { data }));
  }
}

interface Pending {
  constraints: MediaStreamConstraints;
  resolve: () => FakeStream;
  reject: (error: unknown) => void;
}

/** A camera that answers each request when the test says so, and remembers every stream it ever handed out. */
function fakeMedia(options: { available?: boolean; supports?: (type: string) => boolean; labels?: boolean } = {}) {
  const streams: FakeStream[] = [];
  const recorders: FakeRecorder[] = [];
  const pending: Pending[] = [];
  let autoAnswer = true;
  let failNext: Error | undefined;
  let recorderError: Error | undefined;
  const getStream = vi.fn((constraints: MediaStreamConstraints) => {
    if (failNext !== undefined) {
      const error = failNext;
      failNext = undefined;
      return Promise.reject(error);
    }
    return new Promise<MediaStream>((resolve, reject) => {
      const answer = (): FakeStream => {
        const stream = new FakeStream(constraints);
        streams.push(stream);
        resolve(stream as unknown as MediaStream);
        return stream;
      };
      if (autoAnswer) answer();
      else pending.push({ constraints, resolve: answer, reject });
    });
  });
  const listDevices = vi.fn(() =>
    Promise.resolve([
      { id: 'cam-1', kind: 'videoinput' as const, label: options.labels === false ? '' : 'Front camera' },
      { id: 'cam-2', kind: 'videoinput' as const, label: options.labels === false ? '' : 'Back camera' },
      { id: 'mic-1', kind: 'audioinput' as const, label: options.labels === false ? '' : 'Built-in microphone' },
    ]),
  );
  const createRecorder = vi.fn((stream: MediaStream, mimeType: string) => {
    if (recorderError !== undefined) throw recorderError;
    const recorder = new FakeRecorder(stream as unknown as FakeStream, mimeType);
    recorders.push(recorder);
    return recorder as unknown as MediaRecorder;
  });
  const media: MediaSource = {
    available: options.available ?? true,
    getStream,
    listDevices,
    createRecorder,
    supports: options.supports ?? (() => true),
  };
  return {
    media,
    getStream,
    listDevices,
    createRecorder,
    streams,
    recorders,
    pending,
    manual() {
      autoAnswer = false;
    },
    failWith(error: Error) {
      failNext = error;
    },
    recorderThrows(error: Error) {
      recorderError = error;
    },
    allTracks: () => streams.flatMap((stream) => stream.tracks),
  };
}

function fakeClock() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    timer: {
      setTimeout: (run: () => void, ms: number): number => {
        const id = next++;
        timers.set(id, { at: now + ms, run });
        return id;
      },
      clearTimeout: (id: unknown): void => {
        timers.delete(id as number);
      },
    },
    advance(ms: number): void {
      now += ms;
      for (const [id, entry] of [...timers]) {
        if (entry.at <= now) {
          timers.delete(id);
          entry.run();
        }
      }
    },
    pending: () => timers.size,
  };
}

function fakeUrls() {
  let next = 0;
  const created: string[] = [];
  const revoked: string[] = [];
  return {
    urls: {
      create: (): string => {
        next += 1;
        const url = `blob:page-${String(next)}`;
        created.push(url);
        return url;
      },
      revoke: (url: string): void => {
        revoked.push(url);
      },
    },
    created,
    revoked,
    live: () => created.filter((url) => !revoked.includes(url)),
  };
}

const PNG = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

function mount(options: Parameters<typeof fakeMedia>[0] = {}, extra: Record<string, unknown> = {}) {
  const camera = fakeMedia(options);
  const clock = fakeClock();
  const urls = fakeUrls();
  const capture = vi.fn<(video: HTMLVideoElement) => Promise<Blob>>(() => Promise.resolve(PNG));
  const view = render(UI, {
    props: {
      ...uiProps('camera'),
      media: camera.media,
      timer: clock.timer,
      urls: urls.urls,
      capture,
      ...extra,
    },
    context: toolContextEntries(),
  });
  return { ...view, camera, clock, urls, capture };
}

const button = (name: string) => screen.getByRole('button', { name });
const status = () => screen.getByTestId('camera-status');
const preview = () => screen.getByLabelText<HTMLVideoElement>('Camera preview', { selector: 'video' });
const settle = async () => {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve();
    await tick();
  }
};
const start = async () => {
  await fireEvent.click(button('Start camera'));
  await settle();
};
const allStopped = (tracks: FakeTrack[]) =>
  tracks.length > 0 && tracks.every((track) => track.stop.mock.calls.length > 0);

let clicked: string[];
let downloads: Blob[];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/camera');
  clicked = [];
  downloads = [];
  // The shared download helper makes its own short-lived URL; recorded here so the test can read the saved Blob.
  Object.assign(URL, {
    createObjectURL: vi.fn((blob: Blob) => {
      downloads.push(blob);
      return 'blob:download';
    }),
    revokeObjectURL: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(this.download);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Camera UI: privacy defaults', () => {
  it('asks for nothing until "Start camera" is pressed', async () => {
    const { camera } = mount();
    await settle();
    expect(camera.getStream).not.toHaveBeenCalled();
    expect(camera.listDevices).not.toHaveBeenCalled();
    expect(button('Start camera').hasAttribute('disabled')).toBe(false);
    expect(screen.queryByLabelText('Camera', { selector: 'select' })).toBeNull();
  });

  it('asks for the camera only, not the microphone, while "Record sound" is not ticked', async () => {
    const { camera } = mount();
    expect(screen.getByLabelText<HTMLInputElement>('Record sound').checked).toBe(false);
    await start();
    expect(camera.getStream).toHaveBeenCalledTimes(1);
    expect(camera.getStream).toHaveBeenCalledWith({ video: true, audio: false });
  });

  it('asks for the microphone when "Record sound" is ticked', async () => {
    const { camera } = mount();
    await fireEvent.click(screen.getByLabelText('Record sound'));
    await start();
    expect(camera.getStream).toHaveBeenCalledWith({ video: true, audio: true });
  });

  it('touches neither the URL nor storage', async () => {
    const { camera } = mount();
    await start();
    await fireEvent.click(button('Take photo'));
    await settle();
    await fireEvent.change(screen.getByLabelText('Camera', { selector: 'select' }), { target: { value: 'cam-2' } });
    await settle();
    expect(camera.streams).toHaveLength(2);
    expect(location.search).toBe('');
    expect(location.hash).toBe('');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});

describe('Camera UI: the camera', () => {
  it('shows the stream in a muted, inline preview and fills the device lists after starting', async () => {
    const { camera } = mount();
    await start();
    const video = preview();
    expect(video.srcObject).toBe(camera.streams[0]);
    expect(video.muted).toBe(true);
    expect(video.hasAttribute('playsinline')).toBe(true);
    const cameras = screen.getByLabelText<HTMLSelectElement>('Camera', { selector: 'select' });
    expect([...cameras.options].map((option) => option.textContent)).toEqual(['Front camera', 'Back camera']);
    expect(cameras.value).toBe('cam-1');
    expect(status().textContent).toBe('Camera started.');
  });

  it('names devices generically when the browser gives no labels', async () => {
    const { camera } = mount({ labels: false });
    await fireEvent.click(screen.getByLabelText('Record sound'));
    await start();
    expect(camera.listDevices).toHaveBeenCalled();
    const cameras = screen.getByLabelText<HTMLSelectElement>('Camera', { selector: 'select' });
    expect([...cameras.options].map((option) => option.textContent)).toEqual(['Camera 1', 'Camera 2']);
    const microphones = screen.getByLabelText<HTMLSelectElement>('Microphone', { selector: 'select' });
    expect([...microphones.options].map((option) => option.textContent)).toEqual(['Microphone 1']);
  });

  it('shows the microphone list only while "Record sound" is ticked', async () => {
    mount();
    await start();
    expect(screen.queryByLabelText('Microphone', { selector: 'select' })).toBeNull();
  });

  it('choosing another camera asks for a new stream with that device and stops the old tracks', async () => {
    const { camera } = mount();
    await start();
    const first = camera.streams[0];
    await fireEvent.change(screen.getByLabelText('Camera', { selector: 'select' }), { target: { value: 'cam-2' } });
    await settle();
    expect(camera.getStream).toHaveBeenLastCalledWith({ video: { deviceId: { exact: 'cam-2' } }, audio: false });
    expect(allStopped(first?.tracks ?? [])).toBe(true);
    expect(preview().srcObject).toBe(camera.streams[1]);
    expect(camera.streams[1]?.tracks.every((track) => track.stop.mock.calls.length === 0)).toBe(true);
  });

  it('ticking "Record sound" while the camera runs asks again with the microphone and stops the old tracks', async () => {
    const { camera } = mount();
    await start();
    await fireEvent.click(screen.getByLabelText('Record sound'));
    await settle();
    expect(camera.getStream).toHaveBeenLastCalledWith({ video: { deviceId: { exact: 'cam-1' } }, audio: true });
    expect(allStopped(camera.streams[0]?.tracks ?? [])).toBe(true);
    expect(camera.streams[1]?.getAudioTracks()).toHaveLength(1);
  });

  it('keeps working when the device list cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { camera } = mount();
    vi.mocked(camera.listDevices).mockRejectedValueOnce(new DOMException('x', 'NotAllowedError'));
    await start();
    expect(preview().srcObject).toBe(camera.streams[0]);
    expect(screen.queryByLabelText('Camera', { selector: 'select' })).toBeNull();
    expect(warn).toHaveBeenCalled();
  });
});

describe('Camera UI: photos', () => {
  it('"Take photo" shows the frame and offers it as a PNG download', async () => {
    const { capture, urls } = mount();
    await start();
    await fireEvent.click(button('Take photo'));
    await settle();
    expect(capture).toHaveBeenCalledWith(preview());
    const image = screen.getByRole<HTMLImageElement>('img', { name: 'The photo just taken' });
    expect(image.getAttribute('src')).toBe(urls.created[0]);
    expect(status().textContent).toBe('Photo taken.');
    await fireEvent.click(button('Download photo'));
    expect(clicked).toEqual(['photo.png']);
    expect(downloads[0]?.type).toBe('image/png');
  });

  it('a new photo revokes the URL of the one it replaces', async () => {
    const { urls } = mount();
    await start();
    await fireEvent.click(button('Take photo'));
    await settle();
    await fireEvent.click(button('Take photo'));
    await settle();
    expect(urls.created).toHaveLength(2);
    expect(urls.revoked).toEqual([urls.created[0]]);
    expect(screen.getByRole('img', { name: 'The photo just taken' }).getAttribute('src')).toBe(urls.created[1]);
  });

  it('says so when the frame cannot be captured, without an exception', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { capture } = mount();
    capture.mockRejectedValueOnce(new Error('no picture'));
    await start();
    await fireEvent.click(button('Take photo'));
    await settle();
    expect(status().textContent).toBe('The photo could not be taken. Wait until the preview shows a picture.');
    expect(screen.queryByRole('img')).toBeNull();
    expect(warn).toHaveBeenCalled();
  });

  it('a photo that is ready only after "Stop camera" is dropped, and no URL is made for it', async () => {
    const { capture, urls } = mount();
    let deliver: (blob: Blob) => void = () => undefined;
    capture.mockImplementationOnce(
      () =>
        new Promise<Blob>((resolve) => {
          deliver = resolve;
        }),
    );
    await start();
    await fireEvent.click(button('Take photo'));
    await settle();
    await fireEvent.click(button('Stop camera'));
    await settle();
    deliver(PNG);
    await settle();
    expect(urls.created).toEqual([]);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('a photo that fails only after "Stop camera" shows no photo error', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { capture } = mount();
    let fail: (error: Error) => void = () => undefined;
    capture.mockImplementationOnce(
      () =>
        new Promise<Blob>((_resolve, reject) => {
          fail = reject;
        }),
    );
    await start();
    await fireEvent.click(button('Take photo'));
    await settle();
    await fireEvent.click(button('Stop camera'));
    await settle();
    fail(new Error('gone'));
    await settle();
    expect(status().textContent).toBe('Camera stopped.');
    expect(warn).not.toHaveBeenCalled();
  });

  it('starts with the browser default device again after "Stop camera"', async () => {
    const { camera } = mount();
    await start();
    await fireEvent.change(screen.getByLabelText('Camera', { selector: 'select' }), { target: { value: 'cam-2' } });
    await settle();
    await fireEvent.click(button('Stop camera'));
    await settle();
    await start();
    expect(camera.getStream).toHaveBeenLastCalledWith({ video: true, audio: false });
  });

  it('takes photos in a browser that cannot record, where Record is disabled and says why', async () => {
    mount({ supports: () => false });
    await start();
    const record = button('Record');
    expect(record.hasAttribute('disabled')).toBe(true);
    const reason = document.getElementById(record.getAttribute('aria-describedby') ?? '');
    expect(reason?.textContent).toContain('This browser cannot record video');
    await fireEvent.click(button('Take photo'));
    await settle();
    expect(screen.getByRole('img', { name: 'The photo just taken' })).toBeTruthy();
  });
});

describe('Camera UI: recording', () => {
  it('"Record" then "Stop" offers the clip in a player and as a download, in time slices', async () => {
    const { camera, urls } = mount();
    await start();
    const record = button('Record');
    expect(record.getAttribute('aria-pressed')).toBe('false');
    await fireEvent.click(record);
    await settle();
    expect(record.getAttribute('aria-pressed')).toBe('true');
    expect(status().textContent).toBe('Recording started.');
    const recorder = camera.recorders[0];
    expect(camera.createRecorder).toHaveBeenCalledWith(camera.streams[0], 'video/webm;codecs=vp9,opus');
    expect(recorder?.timeslice).toBe(TIMESLICE_MS);
    recorder?.emit(new Blob(['first']));
    await fireEvent.click(record);
    await settle();
    expect(recorder?.stop).toHaveBeenCalledTimes(1);
    expect(record.getAttribute('aria-pressed')).toBe('false');
    const player = screen.getByLabelText<HTMLVideoElement>('The recorded clip', { selector: 'video' });
    expect(player.getAttribute('src')).toBe(urls.created[0]);
    expect(player.hasAttribute('controls')).toBe(true);
    expect(status().textContent).toBe('Recording stopped. The clip is ready to play and save.');
    await fireEvent.click(button('Download clip'));
    expect(clicked).toEqual(['clip.webm']);
    expect(downloads[0]?.type).toBe('video/webm');
    expect(await downloads[0]?.text()).toBe('firstlast');
  });

  it('the clip takes the type the recorder actually used, not the one asked for', async () => {
    const { camera } = mount();
    await start();
    await fireEvent.click(button('Record'));
    await settle();
    const recorder = camera.recorders[0];
    expect(recorder?.mimeType).toBe('video/webm;codecs=vp9,opus');
    Object.defineProperty(recorder, 'mimeType', { value: 'video/mp4;codecs=avc1' });
    await fireEvent.click(button('Record'));
    await settle();
    await fireEvent.click(button('Download clip'));
    expect(clicked).toEqual(['clip.mp4']);
    expect(downloads[0]?.type).toBe('video/mp4');
  });

  it('names the clip .mp4 where the browser records MP4', async () => {
    const { camera } = mount({ supports: (type) => type === 'video/mp4' });
    await start();
    await fireEvent.click(button('Record'));
    await settle();
    expect(camera.createRecorder).toHaveBeenCalledWith(camera.streams[0], 'video/mp4');
    await fireEvent.click(button('Record'));
    await settle();
    await fireEvent.click(button('Download clip'));
    expect(clicked).toEqual(['clip.mp4']);
    expect(downloads[0]?.type).toBe('video/mp4');
  });

  it('a new recording revokes the URL of the clip it replaces', async () => {
    const { urls } = mount();
    await start();
    for (let i = 0; i < 2; i += 1) {
      await fireEvent.click(button('Record'));
      await settle();
      await fireEvent.click(button('Record'));
      await settle();
    }
    expect(urls.created).toHaveLength(2);
    expect(urls.revoked).toEqual([urls.created[0]]);
  });

  it('stops by itself at the ten-minute limit and says so', async () => {
    const { camera, clock } = mount();
    await start();
    await fireEvent.click(button('Record'));
    await settle();
    clock.advance(MAX_RECORDING_MS - 1);
    await settle();
    expect(camera.recorders[0]?.stop).not.toHaveBeenCalled();
    clock.advance(1);
    await settle();
    expect(camera.recorders[0]?.stop).toHaveBeenCalledTimes(1);
    expect(button('Record').getAttribute('aria-pressed')).toBe('false');
    expect(status().textContent).toBe(
      'The recording stopped by itself at the limit of ten minutes. The clip is ready.',
    );
    expect(screen.getByLabelText('The recorded clip', { selector: 'video' })).toBeTruthy();
  });

  it('a recording stopped by hand cancels the ten-minute timer', async () => {
    const { clock } = mount();
    await start();
    await fireEvent.click(button('Record'));
    await settle();
    expect(clock.pending()).toBe(1);
    await fireEvent.click(button('Record'));
    await settle();
    expect(clock.pending()).toBe(0);
  });

  it('stops by itself when the recorded data passes the size cap, keeps the clip and says so', async () => {
    const { camera } = mount();
    await start();
    await fireEvent.click(button('Record'));
    await settle();
    const recorder = camera.recorders[0];
    const big = (size: number) => Object.defineProperty(new Blob(['x']), 'size', { value: size });
    recorder?.emit(big(MAX_RECORDING_BYTES - 10));
    await settle();
    expect(recorder?.stop).not.toHaveBeenCalled();
    recorder?.emit(big(11));
    await settle();
    expect(recorder?.stop).toHaveBeenCalledTimes(1);
    expect(status().textContent).toBe(
      'The recording stopped by itself: it reached the limit of 500 MB held in memory. The clip is ready.',
    );
    expect(screen.getByLabelText('The recorded clip', { selector: 'video' })).toBeTruthy();
  });

  it('a recorder that cannot be created shows a message, and the camera keeps running', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { camera } = mount();
    await start();
    camera.recorderThrows(new DOMException('x', 'NotSupportedError'));
    await fireEvent.click(button('Record'));
    await settle();
    expect(button('Record').getAttribute('aria-pressed')).toBe('false');
    expect(status().textContent).toBe('This browser could not record the camera.');
    expect(preview().srcObject).toBe(camera.streams[0]);
    expect(camera.streams[0]?.tracks.every((track) => track.readyState === 'live')).toBe(true);
    expect(warn).toHaveBeenCalled();
  });

  it('a recorder error ends the recording and keeps what was recorded', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { camera } = mount();
    await start();
    await fireEvent.click(button('Record'));
    await settle();
    const recorder = camera.recorders[0];
    recorder?.emit(new Blob(['part']));
    recorder?.dispatchEvent(new Event('error'));
    await settle();
    expect(button('Record').getAttribute('aria-pressed')).toBe('false');
    expect(status().textContent).toBe('The recording stopped because of an error. What was recorded is kept.');
    expect(screen.getByLabelText('The recorded clip', { selector: 'video' })).toBeTruthy();
    expect(warn).toHaveBeenCalled();
  });

  it('a camera that ends while recording (unplugged, access withdrawn) keeps the clip and stops every track', async () => {
    const { camera, urls } = mount();
    await fireEvent.click(screen.getByLabelText('Record sound'));
    await start();
    await fireEvent.click(button('Record'));
    await settle();
    camera.recorders[0]?.emit(new Blob(['part']));
    camera.streams[0]?.getVideoTracks()[0]?.end();
    await settle();
    expect(allStopped(camera.allTracks().filter((track) => track.kind === 'audio'))).toBe(true);
    expect(camera.allTracks().every((track) => track.readyState === 'ended')).toBe(true);
    expect(button('Start camera')).toBeTruthy();
    expect(screen.getByLabelText('The recorded clip', { selector: 'video' }).getAttribute('src')).toBe(urls.created[0]);
    expect(screen.getByTestId('camera-status').textContent).toBe(
      'The camera stopped: it was disconnected or access to it was withdrawn.',
    );
  });

  it('a camera that ends under a focused control moves the focus to "Start camera"', async () => {
    const { camera } = mount();
    await start();
    button('Take photo').focus();
    camera.streams[0]?.getVideoTracks()[0]?.end();
    await settle();
    expect(button('Take photo').hasAttribute('disabled')).toBe(true);
    expect(document.activeElement).toBe(button('Start camera'));
  });

  it('the camera choices cannot change while recording, and the page says why', async () => {
    mount();
    await start();
    await fireEvent.click(button('Record'));
    await settle();
    const cameras = screen.getByLabelText<HTMLSelectElement>('Camera', { selector: 'select' });
    expect(cameras.disabled).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Record sound').disabled).toBe(true);
    const reason = document.getElementById(cameras.getAttribute('aria-describedby') ?? '');
    expect(reason?.textContent).toContain('while recording');
  });
});

describe('Camera UI: releasing the camera', () => {
  it('"Stop camera" stops every track, keeps the photo and the clip usable, and keeps focus on the button', async () => {
    const { camera, urls } = mount();
    await start();
    await fireEvent.click(button('Take photo'));
    await settle();
    await fireEvent.click(button('Record'));
    await settle();
    await fireEvent.click(button('Record'));
    await settle();
    await fireEvent.change(screen.getByLabelText('Camera', { selector: 'select' }), { target: { value: 'cam-2' } });
    await settle();
    const stop = button('Stop camera');
    stop.focus();
    await fireEvent.click(stop);
    await settle();
    expect(allStopped(camera.allTracks())).toBe(true);
    expect(camera.streams).toHaveLength(2);
    expect(urls.created).toHaveLength(2);
    expect(urls.live()).toEqual(urls.created);
    expect(preview().srcObject).toBeNull();
    expect(document.activeElement).toBe(button('Start camera'));
    expect(status().textContent).toBe('Camera stopped.');
    expect(screen.getByRole('img', { name: 'The photo just taken' }).getAttribute('src')).toBe(urls.created[0]);
    const player = screen.getByLabelText('The recorded clip', { selector: 'video' });
    expect(player.getAttribute('src')).toBe(urls.created[1]);
    await fireEvent.click(button('Download clip'));
    await fireEvent.click(button('Download photo'));
    expect(clicked).toEqual(['clip.webm', 'photo.png']);
  });

  it('the camera button carries no warning about losing the photo or the clip', async () => {
    mount();
    await start();
    expect(button('Stop camera').hasAttribute('aria-describedby')).toBe(false);
    expect(screen.queryByText(/clears the photo/)).toBeNull();
  });

  it('"Stop camera" during a recording ends it and keeps the clip', async () => {
    const { camera, urls } = mount();
    await start();
    await fireEvent.click(button('Record'));
    await settle();
    camera.recorders[0]?.emit(new Blob(['part']));
    await fireEvent.click(button('Stop camera'));
    await settle();
    expect(camera.recorders[0]?.stop).toHaveBeenCalledTimes(1);
    expect(allStopped(camera.allTracks())).toBe(true);
    expect(urls.created).toHaveLength(1);
    expect(urls.live()).toEqual(urls.created);
    expect(screen.getByLabelText('The recorded clip', { selector: 'video' }).getAttribute('src')).toBe(urls.created[0]);
    expect(button('Record').getAttribute('aria-pressed')).toBe('false');
    expect(status().textContent).toBe('Camera stopped. The recording is kept: the clip is ready to play and save.');
    await fireEvent.click(button('Download clip'));
    expect(await downloads[0]?.text()).toBe('partlast');
  });

  it('a new photo or clip after "Stop camera" and a restart still revokes the one it replaces', async () => {
    const { urls } = mount();
    await start();
    await fireEvent.click(button('Take photo'));
    await settle();
    await fireEvent.click(button('Stop camera'));
    await settle();
    expect(urls.revoked).toEqual([]);
    await start();
    await fireEvent.click(button('Take photo'));
    await settle();
    expect(urls.revoked).toEqual([urls.created[0]]);
  });

  it('a back/forward cache restore after pagehide shows the camera off, with no stale status', async () => {
    const { camera } = mount();
    await start();
    await fireEvent.click(button('Record'));
    await settle();
    expect(status().textContent).toBe('Recording started.');
    window.dispatchEvent(new Event('pagehide'));
    await settle();
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    await settle();
    expect(status().textContent).toBe('Camera stopped.');
    expect(button('Start camera').hasAttribute('disabled')).toBe(false);
    expect(button('Record').getAttribute('aria-pressed')).toBe('false');
    expect(button('Record').hasAttribute('disabled')).toBe(true);
    expect(allStopped(camera.allTracks())).toBe(true);
  });

  it.each([
    [
      'unmount',
      (view: ReturnType<typeof mount>) => {
        view.unmount();
      },
    ],
    ['pagehide', () => window.dispatchEvent(new Event('pagehide'))],
  ])('%s stops every track and revokes every URL the page made', async (_name, leave) => {
    const view = mount();
    await start();
    await fireEvent.click(button('Take photo'));
    await settle();
    await fireEvent.click(button('Record'));
    await settle();
    await fireEvent.click(button('Record'));
    await settle();
    await fireEvent.click(button('Record'));
    await settle();
    leave(view);
    await settle();
    expect(allStopped(view.camera.allTracks())).toBe(true);
    expect(view.urls.created).toHaveLength(2);
    expect(view.urls.live()).toEqual([]);
    expect(view.camera.recorders[1]?.stop).toHaveBeenCalled();
    expect(view.clock.pending()).toBe(0);
  });

  it('pagehide leaves the page ready to start again', async () => {
    const { camera } = mount();
    await start();
    window.dispatchEvent(new Event('pagehide'));
    await settle();
    // A page shown fresh (not from the cache) gets a pageshow too; it changes nothing.
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
    await settle();
    expect(button('Start camera').hasAttribute('disabled')).toBe(false);
    await start();
    expect(camera.streams).toHaveLength(2);
    expect(preview().srcObject).toBe(camera.streams[1]);
  });

  it.each(['pagehide', 'pageshow'])('removes its %s listener on unmount', (type) => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const view = mount();
    const added = add.mock.calls.filter(([name]) => name === type).map(([, fn]) => fn);
    expect(added).toHaveLength(1);
    view.unmount();
    expect(remove.mock.calls.filter(([name]) => name === type).map(([, fn]) => fn)).toEqual(added);
  });

  it('a stream that arrives after "Stop camera" is stopped at once, not attached', async () => {
    const { camera } = mount();
    camera.manual();
    await fireEvent.click(button('Start camera'));
    await settle();
    await fireEvent.click(button('Stop camera'));
    await settle();
    const late = camera.pending[0]?.resolve();
    await settle();
    expect(allStopped(late?.tracks ?? [])).toBe(true);
    expect(preview().srcObject).toBeNull();
    expect(button('Start camera')).toBeTruthy();
    expect(camera.listDevices).not.toHaveBeenCalled();
  });

  it('a stream that arrives after unmount is stopped at once', async () => {
    const view = mount();
    view.camera.manual();
    await fireEvent.click(button('Start camera'));
    await settle();
    view.unmount();
    const late = view.camera.pending[0]?.resolve();
    await settle();
    expect(allStopped(late?.tracks ?? [])).toBe(true);
  });

  it('of two camera switches, the stream of the older one is stopped when it arrives last', async () => {
    const { camera } = mount();
    await start();
    camera.manual();
    const select = screen.getByLabelText('Camera', { selector: 'select' });
    await fireEvent.change(select, { target: { value: 'cam-2' } });
    await settle();
    await fireEvent.change(select, { target: { value: 'cam-1' } });
    await settle();
    const newer = camera.pending[1]?.resolve();
    await settle();
    const older = camera.pending[0]?.resolve();
    await settle();
    expect(preview().srcObject).toBe(newer);
    expect(allStopped(older?.tracks ?? [])).toBe(true);
    expect(newer?.tracks.every((track) => track.readyState === 'live')).toBe(true);
  });
});

describe('Camera UI: missing or refused hardware', () => {
  it('without a secure context the start button is disabled and the page says HTTPS or localhost is needed', () => {
    const { camera } = mount({ available: false });
    const startButton = button('Start camera');
    expect(startButton.hasAttribute('disabled')).toBe(true);
    const reason = document.getElementById(startButton.getAttribute('aria-describedby') ?? '');
    expect(reason?.textContent).toBe(
      'The camera can only be used on a secure page: open this site over HTTPS or on localhost.',
    );
    expect(camera.getStream).not.toHaveBeenCalled();
  });

  it.each([
    [
      'NotAllowedError',
      "Access to the camera was refused. Allow it in the browser's site settings, then press Start camera again.",
    ],
    ['NotFoundError', 'No camera (or microphone) was found that matches. Connect one, then press Start camera again.'],
    [
      'OverconstrainedError',
      'No camera (or microphone) was found that matches. Connect one, then press Start camera again.',
    ],
    ['NotReadableError', 'The camera or microphone is in use by another program, or the system would not start it.'],
    ['AbortError', 'The camera could not be started.'],
  ])('%s shows its own message, with no exception and no console error', async (name, text) => {
    const error = vi.spyOn(console, 'error');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { camera } = mount();
    camera.failWith(new DOMException('detail', name));
    await start();
    expect(status().textContent).toBe(text);
    expect(button('Start camera').hasAttribute('disabled')).toBe(false);
    expect(preview().srcObject ?? null).toBeNull();
    expect(error).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });

  it('after a failed camera switch, Start asks for the default camera, not the one that failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { camera } = mount();
    await start();
    camera.failWith(new DOMException('detail', 'OverconstrainedError'));
    await fireEvent.change(screen.getByLabelText('Camera', { selector: 'select' }), { target: { value: 'cam-2' } });
    await settle();
    expect(camera.getStream).toHaveBeenLastCalledWith({ video: { deviceId: { exact: 'cam-2' } }, audio: false });
    await start();
    expect(camera.getStream).toHaveBeenLastCalledWith({ video: true, audio: false });
    expect(preview().srcObject).toBe(camera.streams[1]);
  });

  it('after a failed microphone switch, Start asks for the default microphone', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { camera } = mount();
    await fireEvent.click(screen.getByLabelText('Record sound'));
    await start();
    camera.failWith(new DOMException('detail', 'NotReadableError'));
    await fireEvent.change(screen.getByLabelText('Microphone', { selector: 'select' }), {
      target: { value: 'mic-1' },
    });
    await settle();
    expect(button('Start camera')).toBeTruthy();
    await start();
    expect(camera.getStream).toHaveBeenLastCalledWith({ video: true, audio: true });
  });

  it('a failed switch moves the focus from the vanished select to "Start camera"', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { camera } = mount();
    await start();
    camera.failWith(new DOMException('detail', 'NotReadableError'));
    const select = screen.getByLabelText<HTMLSelectElement>('Camera', { selector: 'select' });
    select.focus();
    await fireEvent.change(select, { target: { value: 'cam-2' } });
    await settle();
    expect(select.isConnected).toBe(false);
    expect(document.activeElement).toBe(button('Start camera'));
  });

  it('a refusal while sound was asked for names the camera and the microphone', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { camera } = mount();
    await fireEvent.click(screen.getByLabelText('Record sound'));
    camera.failWith(new DOMException('detail', 'NotAllowedError'));
    await start();
    expect(status().textContent).toBe(
      "Access to the camera or the microphone was refused. Allow both in the browser's site settings, then press " +
        'Start camera again.',
    );
  });

  it('a failed camera switch leaves the camera off, with every track stopped', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { camera } = mount();
    await start();
    camera.failWith(new DOMException('detail', 'NotReadableError'));
    await fireEvent.change(screen.getByLabelText('Camera', { selector: 'select' }), { target: { value: 'cam-2' } });
    await settle();
    expect(allStopped(camera.allTracks())).toBe(true);
    expect(button('Start camera')).toBeTruthy();
  });
});

describe('Camera UI: announcements', () => {
  it('has its own polite live region before the first message', () => {
    mount();
    const region = status();
    expect(region.getAttribute('role')).toBe('status');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent).toBe('');
  });

  it('announces a repeated message again, by replacing the node', async () => {
    mount();
    await start();
    await fireEvent.click(button('Take photo'));
    await settle();
    const first = status().firstElementChild;
    expect(first?.textContent).toBe('Photo taken.');
    await fireEvent.click(button('Take photo'));
    await settle();
    expect(status().firstElementChild?.textContent).toBe('Photo taken.');
    expect(status().firstElementChild).not.toBe(first);
  });

  it('photo and record are disabled with the camera off, and say why', () => {
    mount();
    for (const name of ['Take photo', 'Record']) {
      const control = button(name);
      expect(control.hasAttribute('disabled')).toBe(true);
      const reason = document.getElementById(control.getAttribute('aria-describedby') ?? '');
      expect(reason?.textContent).toContain('Start the camera');
    }
  });
});
