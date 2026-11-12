// Runs inside a worker thread, straight from TypeScript source via Node's type stripping: keep every module this
// file imports erasable (no enums, namespaces or parameter properties).
import { ToolError } from '@tooly/core';
import { createDefaultDeps, type Registry } from '@tooly/tools';
import { workerData } from 'piscina';
import { exceedsOutputLimit } from '../api/outputSize.ts';

export interface WorkerTask {
  toolSlug: string;
  modeId: string;
  input: unknown;
  maxOutputBytes: number;
}

export type WorkerResult =
  | { ok: true; output: unknown }
  | { ok: false; error: { kind: 'tool'; code: string; message: string; field?: string } }
  | { ok: false; error: { kind: 'internal'; name: string; message: string; stack: string } };

const { registryModule } = workerData as { registryModule: string };

let registryPromise: Promise<Registry> | undefined;
function loadRegistry(): Promise<Registry> {
  registryPromise ??= import(registryModule).then((m: { registry: Registry }) => m.registry);
  return registryPromise;
}

// Server-side modes are never heavy, so no DNS resolver is wired in here.
const deps = createDefaultDeps();

export default async function run(task: WorkerTask): Promise<WorkerResult> {
  try {
    const registry = await loadRegistry();
    const target = registry.getMode(task.toolSlug, task.modeId);
    if (!target) throw new Error(`unknown mode ${task.toolSlug}/${task.modeId}`);
    const output: unknown = await target.mode.run(task.input, deps);
    // Checked here so an oversized result is never structured-cloned across the thread boundary.
    if (exceedsOutputLimit(output, task.maxOutputBytes)) {
      return {
        ok: false,
        error: { kind: 'tool', code: 'output-too-large', message: 'The result is larger than the server allows.' },
      };
    }
    return { ok: true, output };
  } catch (error) {
    // Only plain data crosses the boundary: an Error's cause may wrap third-party objects.
    if (error instanceof ToolError) {
      return {
        ok: false,
        error: {
          kind: 'tool',
          code: error.code,
          message: error.message,
          ...(error.field === undefined ? {} : { field: error.field }),
        },
      };
    }
    const err = error instanceof Error ? error : new Error(String(error));
    return { ok: false, error: { kind: 'internal', name: err.name, message: err.message, stack: err.stack ?? '' } };
  }
}
