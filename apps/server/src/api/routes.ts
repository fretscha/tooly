import { ToolError } from '@tooly/core';
import type { ModeDef, ToolDef } from '@tooly/tools';
import type { Context, Hono } from 'hono';
import type { AppDeps, AppEnv } from '../app.ts';
import { problem } from '../problem.ts';
import { BusyError, executeMode, OutputTooLargeError, TimeoutError, ValidationError } from './execute.ts';
import { truncateText } from './text.ts';
import { readInput, UnsupportedMediaTypeError, writeOutput } from './transport.ts';

type Target = { tool: ToolDef; mode: ModeDef };
type Outcome = 'ok' | 'validation' | 'tool-error' | 'timeout' | 'busy' | 'internal';

const RETRY_AFTER_SECONDS = '5';
const BUSY_RETRY_AFTER_SECONDS = '2';
const HEAVY_RETRY_AFTER_SECONDS = '1';
// A tool's own message can quote its input; cap it so a response never echoes a large body.
const MAX_DETAIL_LENGTH = 300;

function toolError(c: Context, code: string, message: string, field?: string): Response {
  return problem(c, 422, 'tool-error', truncateText(message, MAX_DETAIL_LENGTH), {
    code,
    ...(field === undefined ? {} : { field }),
  });
}

export interface RouteOptions {
  /** Tools whose calls answer 404 "disabled" (distinct from an unknown tool's "not-found"). */
  disabledTools?: ReadonlySet<string>;
  /** Called for heavy modes before any work; returns a release function, or undefined to refuse the call. */
  acquireHeavy?: (c: Context<AppEnv>) => (() => void) | undefined;
}

/** One parameterised route for every mode; the Map lookup is the only thing that decides what is callable. */
export function mountToolRoutes(
  app: Hono<AppEnv>,
  prefix: string,
  targets: Target[],
  d: AppDeps,
  options: RouteOptions = {},
): void {
  const byTool = new Map<string, Map<string, Target>>();
  for (const target of targets) {
    const modes = byTool.get(target.tool.slug) ?? new Map<string, Target>();
    modes.set(target.mode.id, target);
    byTool.set(target.tool.slug, modes);
  }
  const path = `${prefix}/:tool/:mode`;

  app.post(path, async (c) => {
    c.header('Cache-Control', 'no-cache');
    const toolSlug = c.req.param('tool') ?? '';
    if (options.disabledTools?.has(toolSlug)) {
      return problem(c, 404, 'disabled', 'This tool is disabled on this server.');
    }
    const target = byTool.get(toolSlug)?.get(c.req.param('mode') ?? '');
    if (!target) return problem(c, 404, 'not-found', 'No such resource.');
    const { tool, mode } = target;
    // Set up front so error responses for a secret mode are not cached either.
    if (mode.secret) c.header('Cache-Control', 'no-store');

    let release: (() => void) | undefined;
    if (mode.heavy && options.acquireHeavy) {
      release = options.acquireHeavy(c);
      if (!release) {
        c.header('Retry-After', HEAVY_RETRY_AFTER_SECONDS);
        return problem(c, 429, 'rate-limited', 'Too many concurrent heavy calls; wait for one to finish.');
      }
    }

    const started = performance.now();
    let outcome: Outcome = 'ok';
    try {
      const rawInput = await readInput(c, mode);
      const output = await executeMode(target, rawInput, {
        deps: d.deps,
        pool: d.pool,
        timeoutMs: d.config.callTimeoutMs,
        maxOutputBytes: d.config.maxOutputBytes,
      });
      return writeOutput(c, mode, output);
    } catch (error) {
      // Responses carry fixed text or the tool's own message; never an Error's cause, message or stack.
      if (error instanceof ValidationError) {
        outcome = 'validation';
        return problem(c, 400, 'validation', 'The input is invalid.', { errors: error.errors });
      }
      if (error instanceof UnsupportedMediaTypeError) {
        outcome = 'validation';
        return problem(c, 415, 'unsupported-media-type', 'The request content type is not supported.');
      }
      if (error instanceof OutputTooLargeError) {
        outcome = 'tool-error';
        return toolError(c, 'output-too-large', error.message);
      }
      if (error instanceof ToolError) {
        outcome = 'tool-error';
        return toolError(c, error.code, error.message, error.field);
      }
      if (error instanceof TimeoutError) {
        outcome = 'timeout';
        c.header('Retry-After', RETRY_AFTER_SECONDS);
        return problem(c, 503, 'timeout', 'The call took too long.');
      }
      if (error instanceof BusyError) {
        outcome = 'busy';
        c.header('Retry-After', BUSY_RETRY_AFTER_SECONDS);
        return problem(c, 503, 'busy', 'The server is busy; retry shortly.');
      }
      outcome = 'internal';
      throw error;
    } finally {
      // Every exit path frees the slot, or a failing call would lock its caller out of heavy modes.
      release?.();
      // Identifiers and timings only: anything derived from the input or output could leak user data.
      d.logger.info(
        {
          requestId: c.get('requestId'),
          tool: tool.slug,
          mode: mode.id,
          outcome,
          durationMs: Math.round(performance.now() - started),
          heavy: mode.heavy === true,
        },
        'tool call',
      );
    }
  });

  app.all(path, (c) => {
    c.header('Allow', 'POST');
    c.header('Cache-Control', 'no-cache');
    return problem(c, 405, 'method-not-allowed', 'Use POST.');
  });
}
