import { parseArgs } from 'node:util';
import type { ModeDef } from '@tooly/tools';
import { toolJsonSchema, type JsonObject } from '@tooly/tools/json-schema';

/** A problem with how the command was invoked (exit 2). Messages name flags, never their values. */
export class UsageError extends Error {
  readonly code: string;
  readonly lines: string[];

  constructor(code: string, message: string, lines: string[] = []) {
    super(message);
    this.name = 'UsageError';
    this.code = code;
    this.lines = lines;
  }
}

export type FieldKind = 'string' | 'number' | 'boolean' | 'array' | 'object' | 'bytes' | 'other';

export interface FieldSpec {
  name: string;
  kind: FieldKind;
  required: boolean;
  /** Allowed values of a picklist field, or of an array field's items. */
  allowed?: string[];
  default?: unknown;
  description?: string;
  secret: boolean;
}

/** Flags the CLI itself owns; a mode field with one of these names could not be addressed. */
export const RESERVED_FLAGS = ['json', 'out', 'json-output', 'help', 'debug'] as const;

const SECRET_FIELD_NAMES = new Set(['key', 'secret', 'token', 'password']);

export function isSecretField(mode: ModeDef, name: string): boolean {
  return mode.secret === true || SECRET_FIELD_NAMES.has(name);
}

function allowedOf(schema: JsonObject): string[] | undefined {
  return Array.isArray(schema['enum']) ? (schema['enum'] as unknown[]).map(String) : undefined;
}

function kindOf(schema: JsonObject, isBinary: boolean): FieldKind {
  if (isBinary || schema['contentEncoding'] === 'base64') return 'bytes';
  switch (schema['type']) {
    case 'string':
      return 'string';
    case 'number':
    case 'integer':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'array':
      return 'array';
    case 'object':
      return 'object';
    default:
      return 'other';
  }
}

/** Derived from the same JSON Schema as the OpenAPI document, so flags and API describe a mode identically. */
export function describeFields(mode: ModeDef): FieldSpec[] {
  const schema = toolJsonSchema(mode.input, 'input');
  const properties = (schema['properties'] ?? {}) as Record<string, JsonObject>;
  const required = new Set((schema['required'] ?? []) as string[]);
  return Object.entries(properties).map(([name, property]) => {
    const kind = kindOf(property, mode.binary?.input === name);
    const allowed = allowedOf(kind === 'array' ? ((property['items'] ?? {}) as JsonObject) : property);
    const description = property['description'];
    return {
      name,
      kind,
      required: required.has(name),
      ...(allowed ? { allowed } : {}),
      ...('default' in property ? { default: property['default'] } : {}),
      ...(typeof description === 'string' ? { description } : {}),
      secret: isSecretField(mode, name),
    };
  });
}

type Token =
  | { kind: 'option'; name: string; rawName: string; value: string | undefined; index: number }
  | { kind: 'positional'; value: string; index: number }
  | { kind: 'option-terminator'; index: number };

export interface ParsedFlags {
  /** Raw string values per field, in command-line order. Booleans arrive as 'true' / 'false'. */
  values: Map<string, string[]>;
  json?: string;
  out?: string;
  jsonOutput: boolean;
  debug: boolean;
  help: boolean;
}

function isKnownFlag(arg: string, options: Record<string, unknown>): boolean {
  if (!arg.startsWith('--')) return false;
  const name = arg.slice(2).split('=')[0] ?? '';
  return name in options || (name.startsWith('no-') && name.slice(3) in options);
}

/**
 * node:util refuses `--count -5` as ambiguous. Negative numbers and dash-led text are ordinary input, so a value
 * option followed by a token that is not one of this command's flags is rewritten to the `--name=value` form.
 */
function bindDashValues(args: string[], options: Record<string, { type: string }>): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === '--') {
      out.push(...args.slice(i));
      break;
    }
    const next = args[i + 1];
    const takesValue = arg.startsWith('--') && !arg.includes('=') && options[arg.slice(2)]?.type === 'string';
    if (takesValue && next?.startsWith('-') === true && next !== '-' && next !== '--' && !isKnownFlag(next, options)) {
      out.push(`${arg}=${next}`);
      i++;
    } else {
      out.push(arg);
    }
  }
  return out;
}

/**
 * Flags are only known once the mode is resolved, so the option table is built per call. `node:util` does the
 * tokenising; a boolean may be followed by a literal `true`/`false`, which it reports as a stray positional.
 */
export function parseModeArgs(args: string[], fields: FieldSpec[]): ParsedFlags {
  const kinds = new Map(fields.map((f) => [f.name, f.kind] as const));
  const options: Record<string, { type: 'string' | 'boolean' }> = {
    json: { type: 'string' },
    out: { type: 'string' },
    'json-output': { type: 'boolean' },
    debug: { type: 'boolean' },
    help: { type: 'boolean' },
  };
  for (const field of fields) {
    options[field.name] = { type: field.kind === 'boolean' ? 'boolean' : 'string' };
  }

  let tokens: Token[];
  try {
    ({ tokens } = parseArgs({
      args: bindDashValues(args, options),
      options,
      allowPositionals: true,
      allowNegative: true,
      tokens: true,
    }));
  } catch (error) {
    // Node's first line names the flag; later lines are advice for scripts, not for this CLI.
    const message =
      error instanceof Error ? (error.message.split('\n')[0] ?? 'invalid arguments') : 'invalid arguments';
    const ambiguous = /^Option '(--[^']+)' argument is ambiguous/.exec(message);
    const flag = ambiguous?.[1];
    throw new UsageError(
      'usage',
      flag === undefined
        ? message
        : `${flag} needs a value but is followed by another flag; write ${flag}=<value> to pass a value that looks like a flag`,
    );
  }

  const parsed: ParsedFlags = { values: new Map(), jsonOutput: false, debug: false, help: false };
  const seen = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token?.kind === 'positional') {
      throw new UsageError('usage', `unexpected argument at position ${String(token.index + 1)}`);
    }
    if (token?.kind !== 'option') continue;
    const name = token.name;
    const negated = token.rawName.startsWith('--no-') && name !== token.rawName.slice(2);
    let value = token.value;
    if (options[name]?.type === 'boolean') {
      const next = tokens[i + 1];
      if (!negated && next?.kind === 'positional' && (next.value === 'true' || next.value === 'false')) {
        value = next.value;
        i++;
      } else {
        value = negated ? 'false' : 'true';
      }
    }
    if (value === undefined) {
      throw new UsageError('usage', `--${name} needs a value`);
    }
    const repeatable = kinds.get(name) === 'array';
    if (seen.has(name) && !repeatable) {
      throw new UsageError('usage', `--${name} was given more than once`);
    }
    seen.add(name);
    switch (name) {
      case 'json':
        parsed.json = value;
        break;
      case 'out':
        parsed.out = value;
        break;
      case 'json-output':
        parsed.jsonOutput = value === 'true';
        break;
      case 'debug':
        parsed.debug = value === 'true';
        break;
      case 'help':
        parsed.help = value === 'true';
        break;
      default:
        parsed.values.set(name, [...(parsed.values.get(name) ?? []), value]);
    }
  }
  return parsed;
}
