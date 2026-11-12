import type { RunFailure, RunResult } from './runResult.ts';

export const RUN_DEBOUNCE_MS = 150;

export interface ToolRun<I> {
  /** The last successful output; kept while a newer run is pending or failed. */
  readonly output: unknown;
  readonly error: RunFailure | undefined;
  readonly pending: boolean;
  /** True when the shown output does not belong to the current input. */
  readonly stale: boolean;
  /** Runs after the debounce delay; a newer call replaces a waiting one. */
  schedule(input: I): void;
  /** Runs immediately (buttons, first load). */
  now(input: I): Promise<void>;
  /** Clears output and error and forgets pending runs (mode switch, emptied input). */
  reset(): void;
}

/**
 * Debounced, latest-wins run state for a tool UI, as runes. Each run gets a sequence number; a result that arrives
 * after a newer run started is dropped, so a slow early run can never overwrite a later answer.
 */
export function createToolRun<I>(
  execute: (input: I) => Promise<RunResult>,
  debounceMs: number = RUN_DEBOUNCE_MS,
): ToolRun<I> {
  let output = $state.raw<unknown>(undefined);
  let error = $state.raw<RunFailure | undefined>(undefined);
  let pending = $state(false);
  let sequence = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancelTimer = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  const now = async (input: I): Promise<void> => {
    cancelTimer();
    sequence += 1;
    const id = sequence;
    pending = true;
    const result = await execute(input);
    if (id !== sequence) return;
    pending = false;
    if (result.ok) {
      output = result.output;
      error = undefined;
    } else if (result.code !== 'superseded') {
      error = result;
    }
  };

  return {
    get output() {
      return output;
    },
    get error() {
      return error;
    },
    get pending() {
      return pending;
    },
    get stale() {
      return output !== undefined && (pending || error !== undefined);
    },
    schedule(input) {
      cancelTimer();
      pending = true;
      timer = setTimeout(() => {
        void now(input);
      }, debounceMs);
    },
    now,
    reset() {
      cancelTimer();
      sequence += 1;
      output = undefined;
      error = undefined;
      pending = false;
    },
  };
}
