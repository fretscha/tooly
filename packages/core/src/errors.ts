export interface ToolErrorOptions {
  field?: string;
  cause?: unknown;
}

/** Stable, machine-readable failure for bad user input; `code` is part of the public API contract. */
export class ToolError extends Error {
  readonly code: string;
  readonly field: string | undefined;

  constructor(code: string, message: string, options: ToolErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ToolError';
    this.code = code;
    this.field = options.field;
  }
}
