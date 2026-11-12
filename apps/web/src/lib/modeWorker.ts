/**
 * Module worker that runs browser-side tool modes off the main thread, so a slow conversion or validation never
 * freezes the page (runMode.ts terminates it after the time limit). It only computes: no DOM, no storage, no
 * network (enforced by ESLint). Input arrives already validated on the main thread; it is parsed again here
 * because the schema also applies defaults and the message crossed a boundary.
 */
import { createDefaultDeps } from '@tooly/tools/deps';
import { loadBrowserMode } from './browserModes.ts';
import { executeMode } from './executeMode.ts';
import { failure, type RunResult } from './runResult.ts';
import { validateInput } from './validateInput.ts';

export interface WorkerRequest {
  id: number;
  tool: string;
  mode: string;
  input: unknown;
}
export type WorkerReply = RunResult & { id: number };

interface WorkerScope {
  postMessage(message: WorkerReply, transfer: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
}
const scope = globalThis as unknown as WorkerScope;

function isRequest(data: unknown): data is WorkerRequest {
  if (typeof data !== 'object' || data === null) return false;
  const r = data as Partial<WorkerRequest>;
  return typeof r.id === 'number' && typeof r.tool === 'string' && typeof r.mode === 'string';
}

// Decoded files can be a megabyte; moving their buffers avoids a second copy on the way back.
function transferables(result: RunResult): Transferable[] {
  if (!result.ok || typeof result.output !== 'object' || result.output === null) return [];
  return Object.values(result.output).flatMap((value) =>
    value instanceof Uint8Array && value.buffer instanceof ArrayBuffer ? [value.buffer] : [],
  );
}

async function handle(request: WorkerRequest): Promise<RunResult> {
  const mode = await loadBrowserMode(request.tool, request.mode);
  if (!mode) return failure('invalid-request', 'This mode does not run in the browser.');
  const parsed = validateInput(mode.input, request.input);
  if (!parsed.ok) return parsed;
  return executeMode(mode, parsed.value, createDefaultDeps());
}

scope.addEventListener('message', (event) => {
  const { data } = event;
  if (!isRequest(data)) return;
  void handle(data)
    .catch(() => failure('internal', 'The tool failed unexpectedly.'))
    .then((result) => {
      scope.postMessage({ ...result, id: data.id }, transferables(result));
    });
});
