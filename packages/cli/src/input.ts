import { coerceInput, type ModeDef } from '@tooly/tools';
import * as v from 'valibot';
import { UsageError, type FieldSpec, type ParsedFlags } from './args.ts';
import { InputTooLargeError, type CliIo } from './io.ts';

export interface InputSources {
  io: CliIo;
  maxInputBytes: number;
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Reads stdin at most once per invocation and enforces the size cap on every source. */
class ValueReader {
  private stdinUsedBy: string | undefined;
  private readonly sources: InputSources;

  constructor(sources: InputSources) {
    this.sources = sources;
  }

  private checked(flag: string, data: Uint8Array): Uint8Array {
    if (data.length > this.sources.maxInputBytes) throw tooLarge(flag, this.sources.maxInputBytes);
    return data;
  }

  async stdin(flag: string): Promise<Uint8Array> {
    if (this.stdinUsedBy !== undefined) {
      throw new UsageError(
        'usage',
        `${flag}: stdin (-) is already used by ${this.stdinUsedBy}; only one value can read it`,
      );
    }
    this.stdinUsedBy = flag;
    try {
      return this.checked(flag, await this.sources.io.stdin());
    } catch (error) {
      if (error instanceof InputTooLargeError) throw tooLarge(flag, this.sources.maxInputBytes);
      throw error;
    }
  }

  async file(flag: string, path: string): Promise<Uint8Array> {
    try {
      return this.checked(flag, await this.sources.io.readFile(path));
    } catch (error) {
      if (error instanceof UsageError) throw error;
      if (error instanceof InputTooLargeError) throw tooLarge(flag, this.sources.maxInputBytes);
      // The path is part of the value the user typed, so it stays out of the message.
      throw new UsageError('usage', `${flag}: cannot read the file given with @`);
    }
  }

  /** `-` is stdin, `@path` a file, `@@x` the literal `@x`; anything else is the value itself. */
  async text(flag: string, raw: string): Promise<string> {
    if (raw === '-') return decodeText(flag, await this.stdin(flag));
    if (raw.startsWith('@@')) return raw.slice(1);
    if (raw.startsWith('@')) return decodeText(flag, await this.file(flag, raw.slice(1)));
    return raw;
  }

  async binary(flag: string, raw: string): Promise<Uint8Array> {
    if (raw === '-') return this.stdin(flag);
    if (raw.startsWith('@') && !raw.startsWith('@@')) return this.file(flag, raw.slice(1));
    throw new UsageError('usage', `${flag}: binary field: use @file or -`);
  }
}

function tooLarge(flag: string, limit: number): UsageError {
  return new UsageError('input-too-large', `${flag}: input is larger than ${String(limit / (1024 * 1024))} MiB`);
}

function decodeText(flag: string, data: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    throw new UsageError('usage', `${flag}: the input is not valid UTF-8 text; binary data needs a binary field`);
  }
}

function parseJson(flag: string, text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new UsageError('usage', `${flag}: not valid JSON`);
  }
}

/** The API's JSON form carries bytes as Base64; the CLI accepts the same so `--json` takes the documented examples. */
function decodeJsonBytes(name: string, value: unknown): unknown {
  if (typeof value !== 'string') return value;
  if (value.length % 4 !== 0 || !BASE64.test(value)) {
    throw new UsageError('usage', `--json: field "${name}" must be Base64 text`);
  }
  return new Uint8Array(Buffer.from(value, 'base64'));
}

/**
 * Builds the raw input in precedence order: alias params, then `--json`, then explicit flags. Values are only
 * collected and converted here; the mode's schema is the single validator.
 */
export async function buildInput(
  mode: ModeDef,
  fields: FieldSpec[],
  flags: ParsedFlags,
  aliasParams: Record<string, string>,
  sources: InputSources,
): Promise<Record<string, unknown>> {
  const reader = new ValueReader(sources);
  const byName = new Map(fields.map((f) => [f.name, f]));
  const input: Record<string, unknown> = coerceInput(mode, aliasParams);

  if (flags.json !== undefined) {
    const parsed = parseJson('--json', await reader.text('--json', flags.json));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new UsageError('usage', '--json: must be a JSON object');
    }
    for (const [name, value] of Object.entries(parsed)) {
      if (name === '__proto__') continue; // assigning it would swap the object's prototype
      input[name] = byName.get(name)?.kind === 'bytes' ? decodeJsonBytes(name, value) : value;
    }
  }

  const strings: Record<string, string> = {};
  const direct: Record<string, unknown> = {};
  for (const [name, values] of flags.values) {
    const field = byName.get(name);
    const flag = `--${name}`;
    if (field?.kind === 'bytes') {
      direct[name] = await reader.binary(flag, values[0] ?? '');
      continue;
    }
    const resolved: string[] = [];
    for (const value of values) resolved.push(await reader.text(flag, value));
    if (field?.kind === 'object') {
      direct[name] = parseJson(flag, resolved[0] ?? '');
    } else {
      strings[name] = resolved.join(',');
    }
  }
  return { ...input, ...coerceInput(mode, strings), ...direct };
}

const MAX_ISSUES = 20;
const RECEIVED_SUFFIX = / but received .*$/s;

/** Valibot messages quote the rejected value; for secret fields that quote must not reach the terminal or a log. */
export function validate(mode: ModeDef, fields: FieldSpec[], input: Record<string, unknown>): unknown {
  const result = v.safeParse(mode.input, input);
  if (result.success) return result.output;
  const secret = new Set(fields.filter((f) => f.secret).map((f) => f.name));
  const lines = result.issues.slice(0, MAX_ISSUES).map((issue) => {
    const path = v.getDotPath(issue);
    const top = path?.split('.')[0] ?? '';
    const message = secret.has(top) ? issue.message.replace(RECEIVED_SUFFIX, '') : issue.message;
    return path === null ? `  input: ${message}` : `  --${path}: ${message}`;
  });
  const more = result.issues.length - lines.length;
  if (more > 0) lines.push(`  ... and ${String(more)} more`);
  throw new UsageError('invalid-input', 'the input is not valid', lines);
}
