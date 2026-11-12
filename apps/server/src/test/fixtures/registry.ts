// Imported by the worker thread as well: keep this file erasable TypeScript (no enums, namespaces or parameter properties).
import { existsSync, writeFileSync } from 'node:fs';
import { ToolError } from '@tooly/core';
import { bytes, createRegistry, defineMode, defineTool, registry as realRegistry } from '@tooly/tools';
import * as v from 'valibot';

const empty = v.object({});

export const fixtureTool = defineTool({
  slug: 'fixture',
  name: 'Fixture',
  description: 'Test-only modes that exercise the API transport, limits and worker pool.',
  category: 'validate',
  keywords: [],
  aliases: [],
  modes: [
    defineMode({
      id: 'echo',
      title: 'Echo',
      input: v.record(v.string(), v.unknown()),
      output: v.record(v.string(), v.unknown()),
      example: { a: 1 },
      runsOn: 'browser',
      run: (input) => input,
    }),
    defineMode({
      // Carries bytes and bigint through the worker thread in both directions.
      id: 'echo-heavy',
      title: 'Echo (worker)',
      input: v.object({ data: v.optional(bytes()), big: v.optional(v.bigint()), n: v.optional(v.number()) }),
      output: v.object({ data: v.optional(bytes()), big: v.optional(v.bigint()), n: v.optional(v.number()) }),
      example: { n: 1 },
      runsOn: 'browser',
      heavy: true,
      run: (input) => input,
    }),
    defineMode({
      // A synchronous loop: only terminating the thread can stop it.
      id: 'spin',
      title: 'Spin',
      input: empty,
      output: empty,
      example: {},
      runsOn: 'browser',
      heavy: true,
      run: () => {
        for (;;) {
          // busy
        }
      },
    }),
    defineMode({
      // Signals that it started and then blocks until the test creates the release file: lets a test hold a
      // worker thread for exactly as long as it needs, with no sleeps or wall-clock assumptions.
      id: 'hold',
      title: 'Hold a worker until released',
      input: v.object({ marker: v.string(), release: v.string() }),
      output: empty,
      example: { marker: 'm', release: 'r' },
      runsOn: 'browser',
      heavy: true,
      run: ({ marker, release }) => {
        writeFileSync(marker, '');
        const nap = new Int32Array(new SharedArrayBuffer(4));
        while (!existsSync(release)) Atomics.wait(nap, 0, 0, 5);
        return {};
      },
    }),
    defineMode({
      id: 'oom',
      title: 'Out of memory',
      input: empty,
      output: empty,
      example: {},
      runsOn: 'browser',
      heavy: true,
      run: () => {
        const hoard: number[][] = [];
        for (;;) {
          hoard.push(new Array<number>(1_000_000).fill(1));
        }
      },
    }),
    defineMode({
      id: 'boom',
      title: 'Boom',
      input: empty,
      output: empty,
      example: {},
      runsOn: 'browser',
      run: () => {
        throw new Error('SENTINEL-INTERNAL', { cause: new Error('SENTINEL-CAUSE') });
      },
    }),
    defineMode({
      id: 'secret-boom',
      title: 'Secret mode that fails in a worker',
      input: empty,
      output: empty,
      example: {},
      runsOn: 'browser',
      heavy: true,
      secret: true,
      run: () => {
        throw new Error('SENTINEL-SECRET-MSG');
      },
    }),
    defineMode({
      id: 'secret-boom-inline',
      title: 'Secret mode that fails inline',
      input: empty,
      output: empty,
      example: {},
      runsOn: 'browser',
      secret: true,
      run: () => {
        throw new Error('SENTINEL-SECRET-MSG');
      },
    }),
    defineMode({
      id: 'boom-long',
      title: 'Worker error with a long, multi-line message',
      input: empty,
      output: empty,
      example: {},
      runsOn: 'browser',
      heavy: true,
      run: () => {
        throw new Error(`${'L'.repeat(300)}\n    at forged (evil.js:1:1)`);
      },
    }),
    defineMode({
      id: 'bad-output-many',
      title: 'Output with many schema mismatches',
      input: empty,
      output: v.array(v.number()),
      example: {},
      runsOn: 'browser',
      run: () => Array.from({ length: 30 }, () => 'SENTINEL-BAD') as unknown as number[],
    }),
    defineMode({
      id: 'long-message',
      title: 'ToolError with a very long message',
      input: empty,
      output: empty,
      example: {},
      runsOn: 'browser',
      run: () => {
        throw new ToolError('long', 'm'.repeat(5000));
      },
    }),
    defineMode({
      id: 'many',
      title: 'Many fields to validate',
      input: v.object({ items: v.array(v.number()) }),
      output: empty,
      example: { items: [1] },
      runsOn: 'browser',
      run: () => ({}),
    }),
    defineMode({
      id: 'tool-fail',
      title: 'Tool failure',
      input: empty,
      output: empty,
      example: {},
      runsOn: 'browser',
      run: () => {
        throw new ToolError('bad-thing', 'SENTINEL-TOOLERR-MSG', {
          field: 'thing',
          cause: new Error('SENTINEL-CAUSE'),
        });
      },
    }),
    defineMode({
      id: 'bad-output',
      title: 'Bad output',
      input: empty,
      output: v.object({ n: v.number() }),
      example: {},
      runsOn: 'browser',
      run: () => ({ n: 'not a number' }) as unknown as { n: number },
    }),
    defineMode({
      id: 'secret-gen',
      title: 'Secret',
      input: empty,
      output: v.object({ value: v.string() }),
      example: {},
      runsOn: 'browser',
      secret: true,
      run: () => ({ value: 'shh' }),
    }),
    defineMode({
      id: 'secret-file',
      title: 'Secret file',
      input: empty,
      output: v.object({ data: bytes(), mime: v.string() }),
      example: {},
      runsOn: 'browser',
      secret: true,
      binary: { output: { field: 'data', mimeField: 'mime' } },
      run: () => ({ data: new Uint8Array([1, 2, 3]), mime: 'text/plain' }),
    }),
    defineMode({
      id: 'mime-out',
      title: 'File with caller-chosen mime',
      input: v.object({ mime: v.string() }),
      output: v.object({ data: bytes(), mime: v.string() }),
      example: { mime: 'image/png' },
      runsOn: 'browser',
      binary: { output: { field: 'data', mimeField: 'mime' } },
      run: ({ mime }) => ({ data: new Uint8Array([1, 2, 3]), mime }),
    }),
    defineMode({
      id: 'typed-out',
      title: 'Bytes and bigint in a JSON response',
      input: empty,
      output: v.object({ data: bytes(), big: v.bigint() }),
      example: {},
      runsOn: 'browser',
      run: () => ({ data: new Uint8Array([1, 2, 3]), big: 123n }),
    }),
    defineMode({
      id: 'fill',
      title: 'Large text',
      input: v.object({ n: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(10_000_000)) }),
      output: v.object({ text: v.string() }),
      example: { n: 3 },
      runsOn: 'browser',
      run: ({ n }) => ({ text: 'x'.repeat(n) }),
    }),
    defineMode({
      id: 'hidden',
      title: 'Not exposed over HTTP',
      input: empty,
      output: empty,
      example: {},
      runsOn: 'browser',
      api: false,
      run: () => ({}),
    }),
  ],
});

export const registry = createRegistry([...realRegistry.tools, fixtureTool]);
