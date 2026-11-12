import { fileURLToPath } from 'node:url';
import { ToolError } from '@tooly/core';
import Piscina from 'piscina';
import type { WorkerResult, WorkerTask } from './worker.ts';

export class BusyError extends Error {
  constructor() {
    super('The server is busy.');
    this.name = 'BusyError';
  }
}

export interface RunLimits {
  maxOutputBytes: number;
}

export interface WorkerPool {
  /** Aborting `signal` terminates the thread running the call; the pool then replaces it. */
  run(toolSlug: string, modeId: string, input: unknown, signal: AbortSignal, limits?: RunLimits): Promise<unknown>;
  close(): Promise<void>;
}

export interface WorkerPoolOptions {
  /**
   * Module specifier or absolute file URL of a module that exports `registry`. Omit it to use the registry bundled
   * with the worker; a bare specifier cannot be resolved from a bundle that ships without node_modules.
   */
  registryModule?: string;
  maxThreads?: number;
}

/**
 * The worker sits next to the code that creates the pool: src/worker/worker.ts from source, dist/worker.js when the
 * server is bundled. The extension comes from this module's own URL rather than from an environment variable, so
 * nothing at runtime can redirect the pool to a different file.
 */
export function resolveWorkerUrl(moduleUrl: string): URL {
  if (moduleUrl.endsWith('.ts')) return new URL('./worker.ts', moduleUrl);
  if (moduleUrl.endsWith('.js')) return new URL('./worker.js', moduleUrl);
  throw new Error(`Cannot locate the worker thread script: unsupported module extension in ${moduleUrl}`);
}

const IDLE_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_THREADS = 2;
const DEFAULT_MAX_OUTPUT_BYTES = 8_388_608;
// Bounds a runaway mode so it cannot take the whole server down with it.
const MAX_OLD_GENERATION_MB = 256;
// Piscina's own maxQueue does not apply to calls that carry an AbortSignal (they go to a separate, unbounded skip
// queue), so admission is bounded here. Without a bound, calls pile up behind busy threads and each holds its input
// in memory until its timeout; shedding load with BusyError lets clients retry instead.
const QUEUED_CALLS_PER_THREAD = 2;

export function createWorkerPool(options: WorkerPoolOptions): WorkerPool {
  const maxThreads = Math.max(1, options.maxThreads ?? DEFAULT_MAX_THREADS);
  const piscina = new Piscina<WorkerTask, WorkerResult>({
    filename: fileURLToPath(resolveWorkerUrl(import.meta.url)),
    // Equal to maxThreads on purpose: piscina only replaces a removed (aborted or crashed) worker up to minThreads,
    // so with a lower minimum, calls waiting behind it would sit until their own timeout.
    minThreads: maxThreads,
    maxThreads,
    idleTimeout: IDLE_TIMEOUT_MS,
    resourceLimits: { maxOldGenerationSizeMb: MAX_OLD_GENERATION_MB },
    workerData: { registryModule: options.registryModule ?? null },
  });

  const capacity = maxThreads * (1 + QUEUED_CALLS_PER_THREAD);
  let inFlight = 0;

  return {
    async run(toolSlug, modeId, input, signal, limits) {
      if (inFlight >= capacity) throw new BusyError();
      inFlight++;
      let result: WorkerResult;
      try {
        result = await piscina.run(
          { toolSlug, modeId, input, maxOutputBytes: limits?.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES },
          { signal },
        );
      } finally {
        inFlight--;
      }
      if (result.ok) return result.output;
      if (result.error.kind === 'tool') {
        const { code, message, field } = result.error;
        throw new ToolError(code, message, field === undefined ? {} : { field });
      }
      const error = new Error(result.error.message);
      error.name = result.error.name;
      error.stack = result.error.stack;
      throw error;
    },
    async close() {
      await piscina.close({ force: true });
    },
  };
}
