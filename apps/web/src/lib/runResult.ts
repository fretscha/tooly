/**
 * The one result shape every tool run resolves to, whether it ran in the worker, inline or on the server. Runs
 * never throw: a UI only has to render `ok` or a failure.
 */
export interface RunSuccess {
  ok: true;
  output: unknown;
}

export interface RunFailure {
  ok: false;
  /**
   * A tool's own ToolError code (e.g. "invalid-base64"), or one of the transport codes below. UIs show localized
   * text for transport codes and the message for tool and validation errors.
   */
  code: string;
  message: string;
  field?: string;
  /** Seconds, for `rate-limited`. */
  retryAfter?: number;
}

export type RunResult = RunSuccess | RunFailure;

/** Codes produced by the runners themselves rather than by a tool. */
export const TRANSPORT_CODES = [
  'invalid-input',
  'invalid-request',
  'timeout',
  'superseded',
  'internal',
  'network',
  'disabled',
  'rate-limited',
  'busy',
  'forbidden',
  'server-error',
] as const;

export function failure(code: string, message: string, field?: string): RunFailure {
  return field === undefined ? { ok: false, code, message } : { ok: false, code, message, field };
}
