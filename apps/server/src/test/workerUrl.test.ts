import { describe, expect, it } from 'vitest';
import { resolveWorkerUrl } from '../worker/pool.ts';

describe('resolveWorkerUrl', () => {
  it('points at the TypeScript worker next to pool.ts when running from source', () => {
    expect(resolveWorkerUrl('file:///repo/apps/server/src/worker/pool.ts').href).toBe(
      'file:///repo/apps/server/src/worker/worker.ts',
    );
  });

  it('points at worker.js next to the bundle when running from dist', () => {
    expect(resolveWorkerUrl('file:///app/dist/main.js').href).toBe('file:///app/dist/worker.js');
  });

  it('refuses an unknown module extension instead of guessing a path', () => {
    expect(() => resolveWorkerUrl('file:///app/dist/main.mjs')).toThrow(/unsupported module extension/i);
  });
});
