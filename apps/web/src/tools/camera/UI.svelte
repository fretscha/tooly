<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { m } from '../../paraglide/messages.js';
  import DownloadButton from '../../components/DownloadButton.svelte';
  import ToolFrame from '../../components/ToolFrame.svelte';
  import { logWarning } from '../../lib/log.ts';
  import { getToolEnv } from '../../lib/toolContext.ts';
  import type { ToolUiProps } from '../types.ts';
  import {
    MAX_RECORDING_BYTES,
    MAX_RECORDING_MS,
    TIMESLICE_MS,
    browserMedia,
    captureFrame,
    classifyError,
    extensionOf,
    pickMimeType,
    type CameraError,
    type MediaSource,
  } from './media.ts';

  interface Timer {
    setTimeout(run: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  }
  interface ObjectUrls {
    create(blob: Blob): string;
    revoke(url: string): void;
  }

  /**
   * The camera, the clock, the frame grabber and the object URLs are props so tests hand in fakes and never touch
   * hardware or real time; the defaults are the browser's own.
   */
  let {
    tool,
    media = browserMedia,
    timer = {
      setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
      clearTimeout: (handle: unknown) => {
        clearTimeout(handle as ReturnType<typeof setTimeout>);
      },
    },
    capture = captureFrame,
    urls = {
      create: (blob: Blob) => URL.createObjectURL(blob),
      revoke: (url: string) => {
        URL.revokeObjectURL(url);
      },
    },
  }: ToolUiProps & {
    media?: MediaSource;
    timer?: Timer;
    capture?: (video: HTMLVideoElement) => Promise<Blob>;
    urls?: ObjectUrls;
  } = $props();
  const { locale } = getToolEnv();

  // Read once: whether the page is secure and what the browser records do not change while it is open.
  // svelte-ignore state_referenced_locally
  const available = media.available;
  const mimeType = available ? pickMimeType((type) => media.supports(type)) : '';

  type Device = { id: string; label: string };
  type Phase = 'off' | 'starting' | 'on';

  let phase = $state<Phase>('off');
  let stream = $state.raw<MediaStream | undefined>();
  let sound = $state(false);
  let cameras = $state.raw<Device[]>([]);
  let microphones = $state.raw<Device[]>([]);
  let cameraId = $state('');
  let microphoneId = $state('');
  let recording = $state(false);
  let photo = $state.raw<{ url: string; blob: Blob } | undefined>();
  let clip = $state.raw<{ url: string; blob: Blob; extension: 'webm' | 'mp4'; type: string } | undefined>();

  let notice = $state.raw<{ text: string; error: boolean }>({ text: '', error: false });
  // A repeated message is identical text, which a live region does not announce again; a new node per message is.
  let notices = $state(0);
  function say(text: string, error = false): void {
    notice = { text, error };
    notices += 1;
  }

  let preview = $state<HTMLVideoElement | undefined>();
  let toggle = $state<HTMLButtonElement | undefined>();

  // Every request for a stream gets a number; a stream that arrives for an outdated number (the camera was stopped,
  // switched again or the page left meanwhile) is stopped at once, so its camera light goes off.
  let generation = 0;
  let destroyed = false;
  // The stream whose tracks the page holds; kept outside $state because it is bookkeeping, not display.
  let held: MediaStream | undefined;
  let heldListeners: AbortController | undefined;

  let recorder: MediaRecorder | undefined;
  let recorderListeners: AbortController | undefined;
  let chunks: Blob[] = [];
  let bytes = 0;
  let limit: unknown;
  let stopReason: 'user' | 'time' | 'size' | 'error' | 'ended' | 'stopped' = 'user';

  // A refusal while sound was asked for may be the microphone's: the browser does not say which device was refused.
  const errorText = (kind: CameraError, withSound: boolean): string => {
    const texts: Record<CameraError, () => string> = {
      unavailable: () => m.tool_camera_error_unavailable({}, { locale }),
      denied: () =>
        withSound ? m.tool_camera_error_denied_sound({}, { locale }) : m.tool_camera_error_denied({}, { locale }),
      'no-device': () => m.tool_camera_error_no_device({}, { locale }),
      'in-use': () => m.tool_camera_error_in_use({}, { locale }),
      failed: () => m.tool_camera_error_failed({}, { locale }),
    };
    return texts[kind]();
  };

  function stopTracks(target: MediaStream | undefined): void {
    for (const track of target?.getTracks() ?? []) track.stop();
  }

  function constraints(): MediaStreamConstraints {
    return {
      video: cameraId ? { deviceId: { exact: cameraId } } : true,
      audio: sound ? (microphoneId ? { deviceId: { exact: microphoneId } } : true) : false,
    };
  }

  function releaseStream(): void {
    heldListeners?.abort();
    heldListeners = undefined;
    stopTracks(held);
    held = undefined;
    stream = undefined;
  }

  async function open(): Promise<void> {
    generation += 1;
    const mine = generation;
    // The old tracks go first: some systems refuse to open a camera that this page still holds.
    releaseStream();
    phase = 'starting';
    let obtained: MediaStream;
    const asked = constraints();
    try {
      obtained = await media.getStream(asked);
    } catch (error) {
      if (mine !== generation || destroyed) return;
      logWarning('CameraRecorder', 'the camera could not be opened', error);
      // Before the selects vanish: a select that had the focus would drop it to the page.
      void keepFocus();
      phase = 'off';
      cameras = [];
      microphones = [];
      // The chosen device may be the one that failed, and its select is gone with the camera: the next start takes
      // whatever the browser offers first.
      cameraId = '';
      microphoneId = '';
      say(errorText(classifyError(error), asked.audio !== false), true);
      return;
    }
    if (mine !== generation || destroyed) {
      stopTracks(obtained);
      return;
    }
    held = obtained;
    heldListeners = new AbortController();
    for (const track of obtained.getTracks()) {
      track.addEventListener(
        'ended',
        () => {
          lost(obtained);
        },
        { signal: heldListeners.signal },
      );
    }
    stream = obtained;
    phase = 'on';
    cameraId = obtained.getVideoTracks()[0]?.getSettings().deviceId ?? cameraId;
    const audio = obtained.getAudioTracks()[0];
    if (audio) microphoneId = audio.getSettings().deviceId ?? microphoneId;
    say(m.tool_camera_started({}, { locale }));
    await listDevices(mine);
  }

  async function listDevices(mine: number): Promise<void> {
    try {
      const devices = await media.listDevices();
      if (mine !== generation || destroyed) return;
      // Before permission a browser gives empty labels; a device is then named by its place in the list.
      const named = (kind: 'videoinput' | 'audioinput', generic: (n: number) => string): Device[] =>
        devices
          .filter((device) => device.kind === kind)
          .map((device, index) => ({ id: device.id, label: device.label || generic(index + 1) }));
      cameras = named('videoinput', (n) => m.tool_camera_camera_n({ n }, { locale }));
      microphones = named('audioinput', (n) => m.tool_camera_microphone_n({ n }, { locale }));
    } catch (error) {
      logWarning('CameraRecorder', 'the devices could not be listed', error);
    }
  }

  /** The camera ended on its own (unplugged, access withdrawn): what was recorded is kept. */
  function lost(source: MediaStream): void {
    if (source !== held) return;
    if (recorder) endRecording(recorder, 'ended');
    generation += 1;
    releaseStream();
    phase = 'off';
    cameras = [];
    microphones = [];
    // The device may be gone for good: the next start takes whatever the browser offers first.
    cameraId = '';
    microphoneId = '';
    say(m.tool_camera_error_ended({}, { locale }), true);
    void keepFocus();
  }

  // A control that is disabled or removed under the keyboard focus would drop it to the page; the start button is
  // where the next step is.
  async function keepFocus(): Promise<void> {
    const focused = document.activeElement;
    await tick();
    if (focused instanceof HTMLElement && focused !== toggle && (!focused.isConnected || focused.matches(':disabled')))
      toggle?.focus();
  }

  function revoke(): void {
    if (photo) urls.revoke(photo.url);
    if (clip) urls.revoke(clip.url);
    photo = undefined;
    clip = undefined;
  }

  function discardRecording(): void {
    const current = recorder;
    recorder = undefined;
    recorderListeners?.abort();
    recorderListeners = undefined;
    timer.clearTimeout(limit);
    chunks = [];
    bytes = 0;
    recording = false;
    if (current && current.state !== 'inactive') {
      try {
        current.stop();
      } catch (error) {
        logWarning('CameraRecorder', 'the recorder did not stop', error);
      }
    }
  }

  /** Leaving the page and closing the tab: everything the page holds is let go. */
  function release(): void {
    generation += 1;
    discardRecording();
    releaseStream();
    revoke();
    phase = 'off';
    cameras = [];
    microphones = [];
    cameraId = '';
    microphoneId = '';
  }

  /**
   * The camera's tracks stop, so its light goes off; a recording in progress ends and is kept, and the photo and the
   * clip stay on the page until they are replaced or the page is left.
   */
  async function stopCamera(): Promise<void> {
    generation += 1;
    const keeping = recording && recorder !== undefined;
    if (recorder) endRecording(recorder, 'stopped');
    releaseStream();
    phase = 'off';
    cameras = [];
    microphones = [];
    cameraId = '';
    microphoneId = '';
    // With a recording, finish() says it once the clip is joined.
    if (!keeping) say(m.tool_camera_stopped({}, { locale }));
    await tick();
    toggle?.focus();
  }

  function startRecording(): void {
    if (!held || !mimeType || recorder) return;
    let created: MediaRecorder;
    try {
      created = media.createRecorder(held, mimeType);
    } catch (error) {
      logWarning('CameraRecorder', 'the recorder could not be created', error);
      say(m.tool_camera_error_recorder({}, { locale }), true);
      return;
    }
    const listeners = new AbortController();
    const { signal } = listeners;
    chunks = [];
    bytes = 0;
    created.addEventListener(
      'dataavailable',
      (event) => {
        if (recorder !== created || event.data.size === 0) return;
        chunks.push(event.data);
        bytes += event.data.size;
        if (bytes > MAX_RECORDING_BYTES) endRecording(created, 'size');
      },
      { signal },
    );
    created.addEventListener(
      'stop',
      () => {
        finish(created);
      },
      { signal },
    );
    created.addEventListener(
      'error',
      (event) => {
        logWarning('CameraRecorder', 'the recorder failed', (event as Event & { error?: unknown }).error);
        endRecording(created, 'error');
      },
      { signal },
    );
    try {
      created.start(TIMESLICE_MS);
    } catch (error) {
      listeners.abort();
      logWarning('CameraRecorder', 'the recorder did not start', error);
      say(m.tool_camera_error_recorder({}, { locale }), true);
      return;
    }
    recorder = created;
    recorderListeners = listeners;
    recording = true;
    stopReason = 'user';
    limit = timer.setTimeout(() => {
      endRecording(created, 'time');
    }, MAX_RECORDING_MS);
    say(m.tool_camera_recording_started({}, { locale }));
  }

  function endRecording(target: MediaRecorder, reason: typeof stopReason): void {
    if (recorder !== target || !recording) return;
    stopReason = reason;
    recording = false;
    timer.clearTimeout(limit);
    if (target.state === 'inactive') {
      finish(target);
      return;
    }
    try {
      // The last data and the "stop" event follow; finish() joins the clip then.
      target.stop();
    } catch (error) {
      logWarning('CameraRecorder', 'the recorder did not stop', error);
      finish(target);
    }
  }

  function finish(target: MediaRecorder): void {
    if (recorder !== target) return;
    recorder = undefined;
    recorderListeners?.abort();
    recorderListeners = undefined;
    recording = false;
    timer.clearTimeout(limit);
    const parts = chunks;
    chunks = [];
    bytes = 0;
    const reason = stopReason;
    if (parts.length === 0) {
      if (reason === 'stopped') say(m.tool_camera_stopped({}, { locale }));
      else if (reason !== 'ended') say(m.tool_camera_recording_empty({}, { locale }));
      return;
    }
    const type = (target.mimeType || mimeType).split(';')[0] ?? 'video/webm';
    const blob = new Blob(parts, { type });
    if (clip) urls.revoke(clip.url);
    clip = { url: urls.create(blob), blob, extension: extensionOf(type), type };
    if (reason === 'time') say(m.tool_camera_limit_time({}, { locale }));
    else if (reason === 'size') say(m.tool_camera_limit_size({ size: MAX_RECORDING_BYTES / 1_000_000 }, { locale }));
    else if (reason === 'error') say(m.tool_camera_error_recording({}, { locale }), true);
    else if (reason === 'user') say(m.tool_camera_recording_stopped({}, { locale }));
    else if (reason === 'stopped') say(m.tool_camera_stopped_with_clip({}, { locale }));
  }

  async function takePhoto(): Promise<void> {
    if (!preview || phase !== 'on') return;
    const mine = generation;
    try {
      const blob = await capture(preview);
      // The camera was stopped or switched meanwhile: a photo now would outlive the release.
      if (mine !== generation || destroyed) return;
      if (photo) urls.revoke(photo.url);
      photo = { url: urls.create(blob), blob };
      say(m.tool_camera_photo_taken({}, { locale }));
    } catch (error) {
      if (mine !== generation || destroyed) return;
      logWarning('CameraRecorder', 'the photo could not be taken', error);
      say(m.tool_camera_error_photo({}, { locale }), true);
    }
  }

  $effect(() => {
    if (preview) preview.srcObject = stream ?? null;
  });

  onMount(() => {
    const onPageHide = (): void => {
      release();
    };
    // A page restored from the back/forward cache was released on pagehide; its status must not claim otherwise.
    const onPageShow = (event: PageTransitionEvent): void => {
      if (event.persisted) say(m.tool_camera_stopped({}, { locale }));
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      destroyed = true;
      release();
    };
  });

  const on = $derived(phase !== 'off');
  const modes = $derived(tool.modes.map((mode) => ({ id: mode.id, label: mode.title })));
</script>

<ToolFrame slug="camera" {modes} mode="record" onmodechange={() => undefined}>
  <p class="text-base-content/70 text-sm">{m.tool_camera_intro({}, { locale })}</p>
  {#if !available}
    <p id="camera-unavailable" class="text-error">{m.tool_camera_error_unavailable({}, { locale })}</p>
  {/if}

  <div class="flex flex-wrap items-center gap-4">
    <button
      bind:this={toggle}
      type="button"
      class="btn btn-primary"
      disabled={!available}
      aria-describedby={available ? undefined : 'camera-unavailable'}
      onclick={() => {
        void (on ? stopCamera() : open());
      }}
    >
      {on ? m.tool_camera_stop({}, { locale }) : m.tool_camera_start({}, { locale })}
    </button>
    <label class="flex cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        class="checkbox checkbox-sm"
        checked={sound}
        disabled={recording}
        aria-describedby={recording ? 'camera-locked' : undefined}
        onchange={(event) => {
          sound = event.currentTarget.checked;
          if (phase !== 'off') void open();
        }}
      />
      <span>{m.tool_camera_sound({}, { locale })}</span>
    </label>
  </div>
  {#if phase === 'starting'}
    <p class="text-sm">{m.tool_camera_starting({}, { locale })}</p>
  {/if}

  {#if on && (cameras.length > 0 || (sound && microphones.length > 0))}
    <div class="grid gap-4 sm:grid-cols-2">
      {#if cameras.length > 0}
        <div class="flex min-w-0 flex-col gap-1">
          <label for="camera-device" class="text-sm font-medium">{m.tool_camera_camera({}, { locale })}</label>
          <select
            id="camera-device"
            class="select select-bordered w-full"
            value={cameraId}
            disabled={recording}
            aria-describedby={recording ? 'camera-locked' : undefined}
            onchange={(event) => {
              cameraId = event.currentTarget.value;
              void open();
            }}
          >
            {#each cameras as device (device.id)}
              <option value={device.id}>{device.label}</option>
            {/each}
          </select>
        </div>
      {/if}
      {#if sound && microphones.length > 0}
        <div class="flex min-w-0 flex-col gap-1">
          <label for="camera-microphone" class="text-sm font-medium">{m.tool_camera_microphone({}, { locale })}</label>
          <select
            id="camera-microphone"
            class="select select-bordered w-full"
            value={microphoneId}
            disabled={recording}
            aria-describedby={recording ? 'camera-locked' : undefined}
            onchange={(event) => {
              microphoneId = event.currentTarget.value;
              void open();
            }}
          >
            {#each microphones as device (device.id)}
              <option value={device.id}>{device.label}</option>
            {/each}
          </select>
        </div>
      {/if}
    </div>
  {/if}
  {#if recording}
    <p id="camera-locked" class="text-base-content/70 text-sm">{m.tool_camera_locked({}, { locale })}</p>
  {/if}

  <!-- Muted so the page never plays the microphone back into the room; the recording keeps the sound. -->
  <video
    bind:this={preview}
    class="bg-base-300 aspect-video w-full max-w-2xl rounded"
    hidden={!on}
    aria-label={m.tool_camera_preview({}, { locale })}
    muted
    autoplay
    playsinline
  ></video>

  <div class="flex flex-wrap items-center gap-2">
    <button
      type="button"
      class="btn"
      disabled={phase !== 'on'}
      aria-describedby={phase !== 'on' ? 'camera-needs-camera' : undefined}
      onclick={takePhoto}
    >
      {m.tool_camera_take_photo({}, { locale })}
    </button>
    <button
      type="button"
      class="btn"
      class:btn-error={recording}
      disabled={phase !== 'on' || !mimeType}
      aria-pressed={recording}
      aria-describedby={phase !== 'on' ? 'camera-needs-camera' : !mimeType ? 'camera-no-type' : undefined}
      onclick={() => {
        if (recording && recorder) endRecording(recorder, 'user');
        else startRecording();
      }}
    >
      {m.tool_camera_record({}, { locale })}
    </button>
    {#if recording}
      <span class="text-error text-sm">{m.tool_camera_recording({}, { locale })}</span>
    {/if}
  </div>
  {#if phase !== 'on'}
    <p id="camera-needs-camera" class="text-base-content/70 text-sm">{m.tool_camera_needs_camera({}, { locale })}</p>
  {:else if !mimeType}
    <p id="camera-no-type" class="text-base-content/70 text-sm">{m.tool_camera_no_recording_type({}, { locale })}</p>
  {/if}

  <p class="min-h-6 text-sm" role="status" aria-live="polite" data-testid="camera-status">
    {#key notices}<span class:text-error={notice.error}>{notice.text}</span>{/key}
  </p>

  {#if photo || clip}
    <div class="grid gap-4 lg:grid-cols-2">
      {#if photo}
        {@const current = photo}
        <section class="flex min-w-0 flex-col gap-2" aria-labelledby="camera-photo-heading">
          <h2 id="camera-photo-heading" class="text-lg font-semibold">{m.tool_camera_photo({}, { locale })}</h2>
          <img src={current.url} alt={m.tool_camera_photo_alt({}, { locale })} class="w-full rounded" />
          <DownloadButton
            class="btn btn-sm self-start"
            content={() => current.blob}
            filename="photo.png"
            type="image/png"
            label={m.tool_camera_download_photo({}, { locale })}
          />
        </section>
      {/if}
      {#if clip}
        {@const current = clip}
        <section class="flex min-w-0 flex-col gap-2" aria-labelledby="camera-clip-heading">
          <h2 id="camera-clip-heading" class="text-lg font-semibold">{m.tool_camera_clip({}, { locale })}</h2>
          <!-- A clip recorded a moment ago has no captions to offer; its sound is the user's own. -->
          <!-- svelte-ignore a11y_media_has_caption -->
          <video
            src={current.url}
            controls
            playsinline
            class="w-full rounded"
            aria-label={m.tool_camera_clip_label({}, { locale })}
          ></video>
          <DownloadButton
            class="btn btn-sm self-start"
            content={() => current.blob}
            filename="clip.{current.extension}"
            type={current.type}
            label={m.tool_camera_download_clip({}, { locale })}
          />
        </section>
      {/if}
    </div>
  {/if}
</ToolFrame>
