import * as v from 'valibot';
import type { Deps } from './deps.ts';

export type RunsOn = 'browser' | 'server';
/** Runtime list so tooling (the `new-tool` generator) can validate a category without a second copy. */
export const CATEGORIES = [
  'data-formats',
  'encode',
  'crypto',
  'ids',
  'network',
  'text',
  'time',
  'numbers',
  'web',
  'devops',
  'validate',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Names of Uint8Array fields; lets generated UIs, the API and the CLI treat them as files. */
export interface BinarySpec {
  input?: string;
  output?: { field: string; mimeField: string };
}

export interface ModeDef<I = unknown, O = unknown> {
  id: string;
  title: string;
  input: v.GenericSchema<unknown, I>;
  output: v.GenericSchema<unknown, O>;
  run(input: I, deps: Deps): O | Promise<O>;
  /** Raw input that passes `input`; used by docs, the API tab and contract tests. */
  example: unknown;
  runsOn: RunsOn;
  /** Default true. */
  api?: boolean;
  /** Run in the worker pool on the server. */
  heavy?: boolean;
  /** Output is secret: no-store, never in URL/localStorage. */
  secret?: boolean;
  binary?: BinarySpec;
  urlFields?: string[];
  persistFields?: string[];
}

export interface Alias {
  slug: string;
  mode: string;
  params?: Record<string, string>;
}

export interface ToolDef {
  slug: string;
  name: string;
  description: string;
  category: Category;
  keywords: string[];
  aliases: Alias[];
  modes: ModeDef[];
}

export function defineMode<I, O>(def: ModeDef<I, O>): ModeDef<I, O> {
  return def;
}

export function defineTool(def: ToolDef): ToolDef {
  return def;
}

/** The only schema allowed for binary fields. */
export function bytes(): v.GenericSchema<Uint8Array, Uint8Array> {
  return v.instance(Uint8Array);
}

type AnySchema = v.GenericSchema;

/** Strips optional/nullable/default wrappers to reach the schema that decides the field's type. */
function unwrap(schema: AnySchema): AnySchema {
  let current = schema;
  while ('wrapped' in current) {
    current = current.wrapped as AnySchema;
  }
  return current;
}

function coerceValue(type: string, value: string): unknown {
  switch (type) {
    case 'number': {
      // Number('') is 0 and Number(' ') too; an empty field must stay invalid rather than become 0.
      const n = value.trim() === '' ? Number.NaN : Number(value);
      return Number.isNaN(n) ? value : n;
    }
    case 'boolean':
      return value === 'true' ? true : value === 'false' ? false : value;
    case 'array':
      return value === '' ? [] : value.split(',');
    default:
      return value;
  }
}

/**
 * URL parameters, alias params and CLI flags all arrive as strings. Values that cannot be converted
 * are passed through unchanged so the schema reports a field-level error instead of us guessing.
 */
export function coerceInput(mode: ModeDef, raw: Record<string, string>): Record<string, unknown> {
  const root = unwrap(mode.input);
  const entries = 'entries' in root ? (root.entries as Record<string, AnySchema>) : {};
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const field = Object.hasOwn(entries, key) ? entries[key] : undefined;
    result[key] = field ? coerceValue(unwrap(field).type, value) : value;
  }
  return result;
}
