import type { ModeDef, ModeSpec, ToolSpec } from '@tooly/tools/contract';
import { createDefaultDeps } from '@tooly/tools/deps';
import { executeMode } from './executeMode.ts';
import { logWarning } from './log.ts';
import { failure, type RunResult } from './runResult.ts';
import { serverCall } from './serverCall.ts';
import { validateInput } from './validateInput.ts';

export type { RunFailure, RunResult } from './runResult.ts';

/** Plain build-time metadata of a server-side mode: the browser never loads a server tool's manifest. */
export interface ServerModeMeta {
  id: string;
  runsOn: 'server';
}

/** The part of a Worker the runner uses; tests substitute a fake. */
export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  addEventListener(type: 'message' | 'error' | 'messageerror', listener: (event: { data?: unknown }) => void): void;
}

export interface ModeRunner {
  run(toolSlug: string, modeId: string, input: unknown): Promise<RunResult>;
}

export const RUN_TIMEOUT_MS = 5000;

interface Slot {
  worker: WorkerLike;
  current?: { id: number; settle: (result: RunResult) => void };
}

function toResult(data: Record<string, unknown>): RunResult | undefined {
  if (data['ok'] === true) return { ok: true, output: data['output'] };
  const { code, message, field } = data;
  if (data['ok'] !== false || typeof code !== 'string' || typeof message !== 'string') return undefined;
  if (field !== undefined && typeof field !== 'string') return undefined;
  return failure(code, message, field);
}

/**
 * One worker per tool, created on first use and kept while idle. A new run for a tool whose worker is still busy
 * terminates that worker (the newest input wins; the old run resolves as "superseded"), a run over the time limit
 * is terminated and reported as "timeout", and a crashed worker is replaced on the next run.
 */
export function createModeRunner(options: { createWorker: () => WorkerLike; timeoutMs?: number }): ModeRunner {
  const timeoutMs = options.timeoutMs ?? RUN_TIMEOUT_MS;
  const slots = new Map<string, Slot>();
  let nextId = 1;

  const discard = (toolSlug: string, slot: Slot): void => {
    slot.worker.terminate();
    if (slots.get(toolSlug) === slot) slots.delete(toolSlug);
  };

  const open = (toolSlug: string): Slot => {
    const slot: Slot = { worker: options.createWorker() };
    const crashed = (): void => {
      logWarning('runMode', `the worker for ${toolSlug} crashed; it is recreated on the next run`);
      discard(toolSlug, slot);
      slot.current?.settle(failure('internal', 'The tool failed unexpectedly.'));
    };
    slot.worker.addEventListener('message', (event) => {
      const data = event.data as Record<string, unknown> | null | undefined;
      const current = slot.current;
      if (!current || !data || typeof data !== 'object' || data['id'] !== current.id) return;
      const result = toResult(data);
      if (result) {
        current.settle(result);
        return;
      }
      logWarning('runMode', `the worker for ${toolSlug} sent a malformed reply`);
      discard(toolSlug, slot);
      current.settle(failure('internal', 'The tool failed unexpectedly.'));
    });
    slot.worker.addEventListener('error', crashed);
    slot.worker.addEventListener('messageerror', crashed);
    slots.set(toolSlug, slot);
    return slot;
  };

  return {
    run(toolSlug, modeId, input) {
      const busy = slots.get(toolSlug);
      if (busy?.current) {
        discard(toolSlug, busy);
        busy.current.settle(failure('superseded', 'A newer run replaced this one.'));
      }
      return new Promise<RunResult>((resolve) => {
        let slot: Slot;
        try {
          slot = slots.get(toolSlug) ?? open(toolSlug);
        } catch (error) {
          logWarning('runMode', 'the worker could not be started', error);
          resolve(failure('internal', 'The tool could not be started.'));
          return;
        }
        const id = nextId++;
        const timer = setTimeout(() => {
          discard(toolSlug, slot);
          settle(failure('timeout', 'The tool took too long and was stopped.'));
        }, timeoutMs);
        const settle = (result: RunResult): void => {
          clearTimeout(timer);
          if (slot.current?.id === id) delete slot.current;
          resolve(result);
        };
        slot.current = { id, settle };
        try {
          slot.worker.postMessage({ id, tool: toolSlug, mode: modeId, input });
        } catch (error) {
          // Only a value that cannot be cloned gets here; the input came from the UI's own state.
          logWarning('runMode', 'the input could not be sent to the worker', error);
          settle(failure('internal', 'The tool failed unexpectedly.'));
        }
      });
    },
  };
}

let defaultRunner: ModeRunner | undefined;

function workerRunner(): ModeRunner {
  defaultRunner ??= createModeRunner({
    // This exact `new Worker(new URL(…, import.meta.url))` form is what Vite bundles as a separate worker entry.
    createWorker: () => new Worker(new URL('./modeWorker.ts', import.meta.url), { type: 'module' }),
  });
  return defaultRunner;
}

/** Loads a browser mode's implementation for running it on the main thread. */
export type InlineModeLoader = (toolSlug: string, modeId: string) => Promise<ModeDef | undefined>;

let inlineModeLoader: InlineModeLoader | undefined;

/**
 * Where browser modes come from when there is no Worker. The app sets none on purpose: loading implementations on
 * the main thread would ship their libraries a second time, outside the worker bundle, so a browser without module
 * workers gets an error instead. The web test setup (jsdom has no Worker) sets lib/browserModes.ts.
 */
export function setInlineModeLoader(loader: InlineModeLoader | undefined): void {
  inlineModeLoader = loader;
}

async function runInline(toolSlug: string, modeId: string, parsedInput: unknown): Promise<RunResult> {
  const mode = await inlineModeLoader?.(toolSlug, modeId);
  if (!mode) {
    logWarning('runMode', `no Worker and no inline implementation for ${toolSlug}/${modeId}`);
    return failure('internal', 'The tool could not be started.');
  }
  return await executeMode(mode, parsedInput, createDefaultDeps());
}

function isServerMode(mode: ModeSpec | ServerModeMeta): boolean {
  return mode.runsOn === 'server';
}

/**
 * Runs one mode and never throws or rejects. Browser modes are validated here against the spec (cheap, and field
 * errors need no worker round trip), then run in the worker, which alone loads the implementation. Server modes go
 * to the same-origin internal endpoint, which validates on its side.
 */
export async function runMode(
  tool: Pick<ToolSpec, 'slug'>,
  mode: ModeSpec | ServerModeMeta,
  rawInput: unknown,
): Promise<RunResult> {
  try {
    if (isServerMode(mode) || !('input' in mode)) return await serverCall(tool.slug, mode.id, rawInput);
    const parsed = validateInput(mode.input, rawInput);
    if (!parsed.ok) return parsed;
    if (typeof Worker === 'undefined') return await runInline(tool.slug, mode.id, parsed.value);
    return await workerRunner().run(tool.slug, mode.id, parsed.value);
  } catch (error) {
    logWarning('runMode', `running ${tool.slug}/${mode.id} failed`, error);
    return failure('internal', 'The tool failed unexpectedly.');
  }
}
