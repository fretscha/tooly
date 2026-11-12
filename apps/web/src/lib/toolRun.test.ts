import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunResult } from './runResult.ts';
import { createToolRun } from './toolRun.svelte.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function deferred() {
  const calls: Array<{ input: unknown; resolve: (r: RunResult) => void }> = [];
  const execute = (input: unknown) =>
    new Promise<RunResult>((resolve) => {
      calls.push({ input, resolve });
    });
  return { calls, execute };
}

describe('createToolRun', () => {
  it('debounces scheduled runs by 150 ms and runs only the latest input', async () => {
    const { calls, execute } = deferred();
    const run = createToolRun(execute);
    run.schedule('a');
    run.schedule('ab');
    expect(run.pending).toBe(true);
    await vi.advanceTimersByTimeAsync(149);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.map((c) => c.input)).toEqual(['ab']);
    calls[0]?.resolve({ ok: true, output: 'AB' });
    await vi.advanceTimersByTimeAsync(0);
    expect(run.output).toBe('AB');
    expect(run.pending).toBe(false);
    expect(run.stale).toBe(false);
  });

  it('keeps the last good output, marked stale, while pending and after a failure', async () => {
    const { calls, execute } = deferred();
    const run = createToolRun(execute);
    void run.now('good');
    calls[0]?.resolve({ ok: true, output: 'GOOD' });
    await vi.advanceTimersByTimeAsync(0);
    run.schedule('bad');
    expect(run.stale).toBe(true);
    await vi.advanceTimersByTimeAsync(150);
    calls[1]?.resolve({ ok: false, code: 'invalid-base64', message: 'Bad input' });
    await vi.advanceTimersByTimeAsync(0);
    expect(run.output).toBe('GOOD');
    expect(run.error).toMatchObject({ code: 'invalid-base64' });
    expect(run.stale).toBe(true);
  });

  it('ignores a result that arrives after a newer run started', async () => {
    const { calls, execute } = deferred();
    const run = createToolRun(execute);
    void run.now('first');
    void run.now('second');
    calls[1]?.resolve({ ok: true, output: 'SECOND' });
    await vi.advanceTimersByTimeAsync(0);
    calls[0]?.resolve({ ok: true, output: 'FIRST' });
    await vi.advanceTimersByTimeAsync(0);
    expect(run.output).toBe('SECOND');
  });

  it('never shows "superseded" as an error', async () => {
    const run = createToolRun(() => Promise.resolve({ ok: false, code: 'superseded', message: 'x' }));
    await run.now('x');
    expect(run.error).toBeUndefined();
  });

  it('reset clears output and error and drops pending runs', async () => {
    const { calls, execute } = deferred();
    const run = createToolRun(execute);
    run.schedule('x');
    run.reset();
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toHaveLength(0);
    expect(run.pending).toBe(false);
    expect(run.output).toBeUndefined();
  });
});
