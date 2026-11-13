import type { IssueRule } from '@tooly/tools/issues';
import { url } from './config.ts';
import { logWarning } from './log.ts';
import { failure, type RunFailure, type RunResult } from './runResult.ts';

/**
 * The only module in apps/web that calls fetch for tool work: modes with `runsOn: 'server'` POST to the
 * same-origin internal endpoint (no token; the server checks Sec-Fetch-Site/Origin). Every outcome maps to the
 * RunResult shape and nothing is thrown.
 */

export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
export const SERVER_TIMEOUT_MS = 15_000;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PROBLEM_PREFIX = 'urn:tooly:problem:';

// Fixed texts: the UI shows localized strings for these codes, so nothing a server says reaches the page here.
const FIXED: Record<string, string> = {
  disabled: 'This tool is disabled on this server.',
  'rate-limited': 'Too many requests; try again later.',
  timeout: 'The server took too long.',
  busy: 'The server is busy.',
  forbidden: 'The server refused the request.',
  'server-error': 'The server answered with an error.',
  network: 'The server could not be reached.',
  superseded: 'A newer request replaced this one.',
};

const RULES: readonly IssueRule[] = ['required', 'type', 'one-of', 'length', 'value', 'format', 'custom'];

const fixed = (code: string): RunFailure => failure(code, FIXED[code] ?? code);

const inFlight = new Map<string, AbortController>();

function mediaType(response: Response): string {
  return (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

/** Reads at most `limit` bytes; undefined when the body is larger, so a huge answer is never buffered whole. */
async function readCapped(response: Response, limit: number): Promise<string | undefined> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) return undefined;
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(joined);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function retryAfterSeconds(response: Response): number | undefined {
  const value = Number.parseInt(response.headers.get('retry-after') ?? '', 10);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

const str = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

function fromProblem(response: Response, problem: Record<string, unknown>): RunFailure {
  const type = str(problem['type']) ?? '';
  const kind = type.startsWith(PROBLEM_PREFIX) ? type.slice(PROBLEM_PREFIX.length) : '';
  switch (kind) {
    case 'tool-error':
      return failure(
        str(problem['code']) ?? 'tool-error',
        str(problem['detail']) ?? FIXED['server-error'] ?? '',
        str(problem['field']),
      );
    case 'validation': {
      const errors = Array.isArray(problem['errors']) ? (problem['errors'] as unknown[]) : [];
      const first = (errors[0] ?? {}) as Record<string, unknown>;
      const rule = RULES.find((known) => known === first['rule']);
      return failure('invalid-input', str(first['message']) ?? str(problem['detail']) ?? '', str(first['field']), {
        rule,
        expected: str(first['expected']),
      });
    }
    case 'rate-limited': {
      const seconds = retryAfterSeconds(response);
      return seconds === undefined ? fixed('rate-limited') : { ...fixed('rate-limited'), retryAfter: seconds };
    }
    case 'disabled':
    case 'timeout':
    case 'busy':
    case 'forbidden':
      return fixed(kind);
    default:
      return fixed('server-error');
  }
}

async function interpret(response: Response): Promise<RunResult> {
  const type = mediaType(response);
  const text = await readCapped(response, MAX_RESPONSE_BYTES);
  if (text === undefined) {
    logWarning('serverCall', 'refused a response larger than 2 MB');
    return fixed('server-error');
  }
  const body = type === 'application/json' || type === 'application/problem+json' ? parseJson(text) : undefined;
  if (response.ok && type === 'application/json' && body !== undefined) return { ok: true, output: body };
  if (!response.ok && type === 'application/problem+json' && typeof body === 'object' && body !== null)
    return fromProblem(response, body as Record<string, unknown>);
  return fixed('server-error');
}

export async function serverCall(toolSlug: string, modeId: string, input: unknown): Promise<RunResult> {
  if (!SLUG.test(toolSlug) || !SLUG.test(modeId)) return failure('invalid-request', 'Unknown tool or mode.');
  const key = `${toolSlug}/${modeId}`;
  inFlight.get(key)?.abort('superseded');
  const controller = new AbortController();
  inFlight.set(key, controller);
  const timer = setTimeout(() => {
    controller.abort('timeout');
  }, SERVER_TIMEOUT_MS);
  try {
    const response = await fetch(url(`/internal/tools/${toolSlug}/${modeId}`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });
    return await interpret(response);
  } catch (error) {
    if (controller.signal.aborted) return fixed(controller.signal.reason === 'timeout' ? 'timeout' : 'superseded');
    logWarning('serverCall', `${key} could not reach the server`, error);
    return fixed('network');
  } finally {
    clearTimeout(timer);
    if (inFlight.get(key) === controller) inFlight.delete(key);
  }
}
