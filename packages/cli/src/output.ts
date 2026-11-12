import type { ModeDef } from '@tooly/tools';
import { UsageError } from './args.ts';
import type { CliIo } from './io.ts';

const encoder = new TextEncoder();

/** Bytes as standard Base64 and bigint as decimal strings: the same JSON forms the HTTP API uses. */
export function toJson(value: unknown): string {
  return `${JSON.stringify(
    value,
    (_key, item: unknown) =>
      item instanceof Uint8Array
        ? Buffer.from(item).toString('base64')
        : typeof item === 'bigint'
          ? item.toString()
          : item,
    2,
  )}\n`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Uint8Array);
}

export interface EmitOptions {
  io: CliIo;
  out: string | undefined;
  jsonOutput: boolean;
}

async function deliver(options: EmitOptions, data: string | Uint8Array): Promise<void> {
  if (options.out !== undefined) {
    await options.io.writeFile(options.out, typeof data === 'string' ? encoder.encode(data) : data);
  } else {
    options.io.stdout(data);
  }
}

/** Decides how a mode's result is shown. Nothing is written until every refusal has been checked. */
export async function emit(mode: ModeDef, output: unknown, options: EmitOptions): Promise<void> {
  const binary = mode.binary?.output;
  if (!options.jsonOutput && binary && isRecord(output) && output[binary.field] instanceof Uint8Array) {
    const data = output[binary.field] as Uint8Array;
    if (options.out === undefined && options.io.stdoutIsTTY) {
      throw new UsageError('usage', 'binary output: use --out <path> or redirect stdout');
    }
    await deliver(options, data);
    if (options.out !== undefined) {
      // Metadata such as the media type would corrupt the byte stream on stdout, so it only appears alongside --out.
      for (const [key, value] of Object.entries(output)) {
        if (key !== binary.field) {
          options.io.stderr(`${key}: ${typeof value === 'string' ? value : toJson(value).trimEnd()}\n`);
        }
      }
    }
    return;
  }

  const entries = isRecord(output) ? Object.values(output) : [];
  const only = entries.length === 1 ? entries[0] : undefined;
  if (!options.jsonOutput && typeof only === 'string') {
    await deliver(options, only.endsWith('\n') ? only : `${only}\n`);
    return;
  }
  if (!options.jsonOutput && Array.isArray(only) && only.every((item) => typeof item === 'string')) {
    await deliver(options, only.map((item) => `${item}\n`).join(''));
    return;
  }
  await deliver(options, toJson(output));
}
