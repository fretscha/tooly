/** Everything the CLI needs from the outside world; `runCli` touches nothing else. */
export interface CliIo {
  stdin: () => Promise<Uint8Array>;
  stdout: (chunk: string | Uint8Array) => void;
  stderr: (text: string) => void;
  readFile: (path: string) => Promise<Uint8Array>;
  writeFile: (path: string, data: Uint8Array) => Promise<void>;
  /** Raw binary on a terminal garbles it (and can trigger terminal escape sequences), so it is refused. */
  stdoutIsTTY: boolean;
}

/** The schemas' own caps are far smaller; this only stops an arbitrarily large file being buffered first. */
export const MAX_INPUT_BYTES = 64 * 1024 * 1024;

/** Thrown by a `CliIo` reader that stopped early because the input exceeded the cap. */
export class InputTooLargeError extends Error {
  readonly limit: number;

  constructor(limit: number) {
    super(`input is larger than ${String(limit)} bytes`);
    this.name = 'InputTooLargeError';
    this.limit = limit;
  }
}
