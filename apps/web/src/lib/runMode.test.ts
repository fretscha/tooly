import { defineModeSpec, withRun, type ModeSpec, type ToolSpec } from '@tooly/tools';
import { codecSpec, decodeModeSpec, encodeModeSpec } from '@tooly/tools/specs/codec';
import { encodeModeSpec as fileEncodeModeSpec, fileBase64Spec } from '@tooly/tools/specs/file-base64';
import { generateModeSpec, idSpec } from '@tooly/tools/specs/id';
import { jwtSpec, signModeSpec } from '@tooly/tools/specs/jwt';
import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadBrowserMode } from './browserModes.ts';
import { createModeRunner, runMode, setInlineModeLoader, type WorkerLike } from './runMode.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  // The web test setup installs this loader; a test that replaces it must not leak into the next one.
  setInlineModeLoader(loadBrowserMode);
});

describe('runMode for browser modes (inline: jsdom has no Worker)', () => {
  it('runs the mode from its spec and returns its output', async () => {
    expect(typeof globalThis.Worker).toBe('undefined');
    expect('run' in encodeModeSpec).toBe(false);
    expect(await runMode(codecSpec, encodeModeSpec, { codec: 'base64', text: 'hi' })).toEqual({
      ok: true,
      output: { text: 'aGk=' },
    });
  });

  it('returns the tool error code', async () => {
    expect(await runMode(codecSpec, decodeModeSpec, { codec: 'base64', text: 'a$b' })).toMatchObject({
      ok: false,
      code: 'invalid-base64',
    });
  });

  it('never touches the network for browser modes', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await runMode(codecSpec, encodeModeSpec, { codec: 'base64', text: 'hi' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('validates on the main thread and names the field without echoing the received value', async () => {
    const loader = vi.fn(loadBrowserMode);
    setInlineModeLoader(loader);
    const result = await runMode(codecSpec, encodeModeSpec, { codec: 'rot13-SECRETVALUE', text: 'x' });
    expect(result).toMatchObject({ ok: false, code: 'invalid-input', field: 'codec' });
    expect(JSON.stringify(result)).not.toContain('SECRETVALUE');
    expect(loader).not.toHaveBeenCalled();
  });

  it('words a wrong-typed secret-mode field by its expectation, never by the received value', async () => {
    const marker = 'MARKER-7f3a-SECRET';
    const result = await runMode(jwtSpec, signModeSpec, { payload: `${marker}-as-string`, key: 'k', alg: 'HS256' });
    expect(result).toMatchObject({ ok: false, code: 'invalid-input', field: 'payload', message: 'expected an object' });
    expect(JSON.stringify(result)).not.toContain(marker);
  });

  it('applies schema defaults before running (id generate count defaults to 1)', async () => {
    const result = await runMode(idSpec, generateModeSpec, { kind: 'uuid-v4' });
    expect(result.ok && (result.output as { ids: string[] }).ids).toHaveLength(1);
  });

  it('passes Uint8Array input through', async () => {
    expect(
      await runMode(fileBase64Spec, fileEncodeModeSpec, { data: new Uint8Array([104, 105]), dataUri: false }),
    ).toEqual({
      ok: true,
      output: { text: 'aGk=' },
    });
  });

  it('never rejects, even when a mode throws something that is not a ToolError', async () => {
    const brokenSpec = defineModeSpec({
      id: 'boom',
      title: 'Boom',
      input: v.object({}),
      output: v.object({}),
      runsOn: 'browser',
      example: {},
    });
    const broken = withRun(brokenSpec, () => {
      throw new TypeError('internal detail');
    });
    const tool: ToolSpec = { ...codecSpec, slug: 'broken', modes: [brokenSpec] };
    setInlineModeLoader(() => Promise.resolve(broken));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const result = await runMode(tool, brokenSpec, {});
    expect(result).toMatchObject({ ok: false, code: 'internal' });
    expect(JSON.stringify(result)).not.toContain('internal detail');
  });

  it('fails as internal when no inline loader is set, which is the case in the app', async () => {
    setInlineModeLoader(undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const mode: ModeSpec = encodeModeSpec;
    expect(await runMode(codecSpec, mode, { codec: 'base64', text: 'hi' })).toMatchObject({
      ok: false,
      code: 'internal',
    });
  });
});

describe('runMode for server modes', () => {
  it('delegates to the same-origin internal endpoint with plain metadata', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ name: 'example.com', results: [] }), {
        headers: { 'content-type': 'application/json' },
      }),
    );
    const meta = { id: 'lookup', runsOn: 'server' as const };
    const result = await runMode({ slug: 'dns-lookup' }, meta, { name: 'example.com', types: ['A'] });
    expect(result).toEqual({ ok: true, output: { name: 'example.com', results: [] } });
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/internal/tools/dns-lookup/lookup');
  });
});

type Listener = (event: { data?: unknown }) => void;

class FakeWorker implements WorkerLike {
  static created: FakeWorker[] = [];
  posted: Array<{ id: number; tool: string; mode: string; input: unknown }> = [];
  terminated = false;
  private listeners = new Map<string, Listener[]>();

  constructor() {
    FakeWorker.created.push(this);
  }
  postMessage(message: unknown): void {
    this.posted.push(message as FakeWorker['posted'][number]);
  }
  terminate(): void {
    this.terminated = true;
  }
  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string, data?: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ data });
  }
  reply(data: Record<string, unknown>): void {
    const last = this.posted.at(-1);
    this.emit('message', { id: last?.id, ...data });
  }
}

describe('createModeRunner (worker management)', () => {
  beforeEach(() => {
    FakeWorker.created = [];
  });
  const runner = () => createModeRunner({ createWorker: () => new FakeWorker(), timeoutMs: 5000 });

  it('posts tool, mode and input, and resolves with the worker reply', async () => {
    const r = runner();
    const pending = r.run('codec', 'encode', { codec: 'base64', text: 'hi' });
    const worker = FakeWorker.created[0];
    expect(worker?.posted[0]).toMatchObject({ tool: 'codec', mode: 'encode', input: { codec: 'base64', text: 'hi' } });
    worker?.reply({ ok: true, output: { text: 'aGk=' } });
    expect(await pending).toEqual({ ok: true, output: { text: 'aGk=' } });
  });

  it('reuses an idle worker for the next run of the same tool', async () => {
    const r = runner();
    const first = r.run('codec', 'encode', {});
    FakeWorker.created[0]?.reply({ ok: true, output: 1 });
    await first;
    const second = r.run('codec', 'encode', {});
    FakeWorker.created[0]?.reply({ ok: true, output: 2 });
    expect(await second).toEqual({ ok: true, output: 2 });
    expect(FakeWorker.created).toHaveLength(1);
  });

  it('latest input wins: a new run terminates the still-running one of the same tool', async () => {
    const r = runner();
    const first = r.run('format', 'convert', { text: 'old' });
    const second = r.run('format', 'convert', { text: 'new' });
    expect(FakeWorker.created[0]?.terminated).toBe(true);
    expect(await first).toMatchObject({ ok: false, code: 'superseded' });
    FakeWorker.created[1]?.reply({ ok: true, output: 'new' });
    expect(await second).toEqual({ ok: true, output: 'new' });
  });

  it('runs of different tools do not cancel each other', () => {
    const r = runner();
    void r.run('format', 'convert', {});
    void r.run('codec', 'encode', {});
    expect(FakeWorker.created.map((w) => w.terminated)).toEqual([false, false]);
  });

  it('terminates a run that exceeds the time limit and reports timeout; the next run gets a new worker', async () => {
    vi.useFakeTimers();
    const r = runner();
    const pending = r.run('format', 'validate', { text: 'huge' });
    vi.advanceTimersByTime(5000);
    expect(await pending).toMatchObject({ ok: false, code: 'timeout' });
    expect(FakeWorker.created[0]?.terminated).toBe(true);
    void r.run('format', 'validate', {});
    expect(FakeWorker.created).toHaveLength(2);
  });

  it('recreates a crashed worker and reports the crash without details', async () => {
    const r = runner();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const pending = r.run('codec', 'encode', {});
    FakeWorker.created[0]?.emit('error');
    expect(await pending).toMatchObject({ ok: false, code: 'internal' });
    void r.run('codec', 'encode', {});
    expect(FakeWorker.created).toHaveLength(2);
  });

  it('ignores replies for an earlier run id', async () => {
    const r = runner();
    const pending = r.run('codec', 'encode', {});
    const worker = FakeWorker.created[0];
    worker?.emit('message', { id: -1, ok: true, output: 'stale' });
    worker?.reply({ ok: false, code: 'invalid-base64', message: 'bad' });
    expect(await pending).toEqual({ ok: false, code: 'invalid-base64', message: 'bad' });
  });

  it('turns a malformed reply into an internal error instead of trusting it', async () => {
    const r = runner();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const pending = r.run('codec', 'encode', {});
    FakeWorker.created[0]?.reply({ ok: 'yes' });
    expect(await pending).toMatchObject({ ok: false, code: 'internal' });
  });
});
