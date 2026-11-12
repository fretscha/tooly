import type { Deps } from '@tooly/tools/deps';
import type { ModeDef } from '@tooly/tools/contract';
import { logWarning } from './log.ts';
import { failure, type RunResult } from './runResult.ts';

interface ToolErrorLike {
  name: 'ToolError';
  code: string;
  message: string;
  field?: string | undefined;
}

/*
 * Duck-typed on purpose: importing ToolError from @tooly/core would pull the whole core barrel (including the DNS
 * module and its Unicode tables) into the worker bundle.
 */
function isToolError(error: unknown): error is ToolErrorLike {
  return (
    error instanceof Error &&
    error.name === 'ToolError' &&
    typeof (error as Partial<ToolErrorLike>).code === 'string' &&
    ((error as Partial<ToolErrorLike>).field === undefined || typeof (error as ToolErrorLike).field === 'string')
  );
}

/**
 * Runs an already validated input. Shared by the worker and the inline fallback so both report errors the same
 * way: a ToolError keeps its code, message and field; anything else is an internal error whose details stay in
 * the console (never shown, since they may quote the input).
 */
export async function executeMode(mode: ModeDef, parsedInput: unknown, deps: Deps): Promise<RunResult> {
  try {
    return { ok: true, output: await mode.run(parsedInput, deps) };
  } catch (error) {
    if (isToolError(error)) return failure(error.code, error.message, error.field);
    logWarning('executeMode', `mode ${mode.id} failed unexpectedly`, error instanceof Error ? error.name : undefined);
    return failure('internal', 'The tool failed unexpectedly.');
  }
}
