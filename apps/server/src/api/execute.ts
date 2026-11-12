import { ToolError } from '@tooly/core';
import type { Deps, ModeDef, ToolDef } from '@tooly/tools';
import * as v from 'valibot';
import type { WorkerPool } from '../worker/pool.ts';
import { exceedsOutputLimit } from './outputSize.ts';

const MAX_ISSUES = 20;
// Valibot messages quote the offending value; cap them so a large input is not reflected back.
const MAX_MESSAGE_LENGTH = 200;

export interface FieldError {
  field: string;
  message: string;
}

export class ValidationError extends Error {
  readonly errors: FieldError[];

  constructor(errors: FieldError[]) {
    super('The input is invalid.');
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

export class TimeoutError extends Error {
  constructor() {
    super('The call exceeded its time limit.');
    this.name = 'TimeoutError';
  }
}

export class OutputTooLargeError extends Error {
  constructor() {
    super('The result is larger than the server allows.');
    this.name = 'OutputTooLargeError';
  }
}

export class BusyError extends Error {
  constructor() {
    super('The server is busy.');
    this.name = 'BusyError';
  }
}

export interface ExecuteContext {
  deps: Deps;
  pool: WorkerPool;
  timeoutMs: number;
  maxOutputBytes: number;
}

const MAX_LOGGED_MESSAGE = 200;

/**
 * Unexpected errors end up in the logs, and their messages can quote request or response data (third-party
 * libraries do this). Keep what debugging needs, the error name and stack frames plus a short message, and for
 * secret modes drop the message entirely: a leaked token in a log is worse than a harder bug report.
 */
function sanitizeInternalError(error: unknown, secret: boolean): Error {
  const source = error instanceof Error ? error : new Error('non-error thrown');
  const message = secret ? '' : source.message.slice(0, MAX_LOGGED_MESSAGE);
  const sanitized = new Error(message);
  sanitized.name = source.name;
  const frames = (source.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line));
  sanitized.stack = [message === '' ? source.name : `${source.name}: ${message}`, ...frames].join('\n');
  return sanitized;
}

function truncate(message: string): string {
  return message.length > MAX_MESSAGE_LENGTH ? `${message.slice(0, MAX_MESSAGE_LENGTH)}…` : message;
}

export function parseInput(mode: ModeDef, rawInput: unknown): unknown {
  const result = v.safeParse(mode.input, rawInput);
  if (result.success) return result.output;
  throw new ValidationError(
    result.issues.slice(0, MAX_ISSUES).map((issue) => ({
      field: v.getDotPath(issue) ?? '',
      message: truncate(issue.message),
    })),
  );
}

export async function executeMode(
  target: { tool: ToolDef; mode: ModeDef },
  rawInput: unknown,
  ctx: ExecuteContext,
): Promise<unknown> {
  const { tool, mode } = target;
  const input = parseInput(mode, rawInput);

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, ctx.timeoutMs);
  const timedOut = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener('abort', () => {
      reject(new TimeoutError());
    });
  });

  // Aborting a heavy call terminates its thread; an inline call cannot be interrupted, only abandoned.
  const work: Promise<unknown> = mode.heavy
    ? ctx.pool.run(tool.slug, mode.id, input, controller.signal, { maxOutputBytes: ctx.maxOutputBytes })
    : Promise.resolve().then(() => mode.run(input, ctx.deps));
  // The losing side of the race must not become an unhandled rejection.
  work.catch(() => undefined);

  let output: unknown;
  try {
    output = await Promise.race([work, timedOut]);
  } catch (error) {
    if (
      error instanceof ToolError ||
      error instanceof TimeoutError ||
      error instanceof BusyError ||
      error instanceof ValidationError
    ) {
      throw error;
    }
    throw sanitizeInternalError(error, mode.secret === true);
  } finally {
    clearTimeout(timer);
  }

  if (exceedsOutputLimit(output, ctx.maxOutputBytes)) throw new OutputTooLargeError();

  const checked = v.safeParse(mode.output, output);
  if (!checked.success) {
    // A bug in the tool, not in the request: surfaces as a 500 and is logged by the shell.
    // Paths and expectations only: an issue's message and received value quote the output, which may be secret.
    const issues = checked.issues.map((issue) => ({ path: v.getDotPath(issue) ?? '', expected: issue.expected }));
    throw new Error(`${tool.slug}/${mode.id}: output does not match its schema: ${JSON.stringify(issues)}`);
  }
  return checked.output;
}
