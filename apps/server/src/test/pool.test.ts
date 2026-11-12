import { ToolError } from '@tooly/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorkerPool, type WorkerPool } from '../worker/pool.ts';
import { FIXTURE_REGISTRY_MODULE } from './fixtures/module.ts';

let pool: WorkerPool;
const never = new AbortController().signal;

beforeAll(() => {
  pool = createWorkerPool({ registryModule: FIXTURE_REGISTRY_MODULE, maxThreads: 2 });
});
afterAll(async () => {
  await pool.close();
});

describe('worker pool', () => {
  it('carries Uint8Array and bigint through the thread in both directions', async () => {
    const input = { data: new Uint8Array([1, 2, 255]), big: 2n ** 70n, n: 7 };
    const output = (await pool.run('fixture', 'echo-heavy', input, never)) as typeof input;
    expect(output.data).toBeInstanceOf(Uint8Array);
    expect(output.data).toEqual(input.data);
    expect(output.big).toBe(2n ** 70n);
    expect(output.n).toBe(7);
  });

  it('rethrows a ToolError with code and field but without its cause', async () => {
    const error = await pool.run('fixture', 'tool-fail', {}, never).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ToolError);
    expect(error).toMatchObject({ code: 'bad-thing', message: 'SENTINEL-TOOLERR-MSG', field: 'thing' });
    expect((error as ToolError).cause).toBeUndefined();
  });

  it('reports any other error as a plain Error carrying message and stack', async () => {
    const error = await pool.run('fixture', 'boom', {}, never).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(ToolError);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('SENTINEL-INTERNAL');
    expect((error as Error).stack).toContain('registry.ts');
    expect((error as Error).cause).toBeUndefined();
  });

  it('refuses an oversized result inside the worker', async () => {
    const error = await pool.run('fixture', 'fill', { n: 100 }, never, { maxOutputBytes: 50 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ToolError);
    expect((error as ToolError).code).toBe('output-too-large');
  });

  it('terminates a busy thread when the signal aborts and stays usable', async () => {
    const aborted = pool.run('fixture', 'spin', {}, AbortSignal.timeout(300));
    await expect(aborted).rejects.toBeInstanceOf(Error);
    expect(await pool.run('fixture', 'echo-heavy', { n: 1 }, never)).toEqual({ n: 1 });
  });

  it('survives a worker that exhausts its memory limit', async () => {
    const crashed = pool.run('fixture', 'oom', {}, AbortSignal.timeout(30_000));
    await expect(crashed).rejects.toBeInstanceOf(Error);
    expect(await pool.run('fixture', 'echo-heavy', { n: 2 }, never)).toEqual({ n: 2 });
  }, 40_000);
});
