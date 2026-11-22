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

/** Hints for the generic form UI of the web app; tools with a custom UI ignore them. */
export interface ModeUi {
  /**
   * 'live' runs 150 ms after a change; 'submit' runs on a button. Default: 'submit' for secret and server modes,
   * else 'live'.
   */
  run?: 'live' | 'submit';
  fields?: Record<string, { widget?: 'textarea' | 'secret' }>;
  /**
   * Whether the output pane starts with long lines wrapped. Default: true. Set false for preformatted output such as
   * FIGlet art, which is unreadable once its lines are broken; the pane then scrolls sideways, and the reader's
   * "Wrap lines" toggle still works both ways.
   */
  outputWrap?: boolean;
  /**
   * Names a string output field that holds a complete SVG document. The form shows it through an <img> with a data:
   * URL (where scripts in the SVG never run), offers it as a download, and still shows its source as text.
   */
  imageField?: string;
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
  ui?: ModeUi;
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

/**
 * A mode without its implementation: schemas and metadata only. The browser's main thread works from specs, so a
 * tool's libraries load once, in the worker, instead of a second time with the UI.
 */
export type ModeSpec<I = unknown, O = unknown> = Omit<ModeDef<I, O>, 'run'>;

export interface ToolSpec extends Omit<ToolDef, 'modes'> {
  modes: ModeSpec[];
}

export function defineMode<I, O>(def: ModeDef<I, O>): ModeDef<I, O> {
  return def;
}

export function defineTool(def: ToolDef): ToolDef {
  return def;
}

export function defineModeSpec<I, O>(spec: ModeSpec<I, O>): ModeSpec<I, O> {
  return spec;
}

export function defineToolSpec(spec: ToolSpec): ToolSpec {
  return spec;
}

export function withRun<I, O>(spec: ModeSpec<I, O>, run: ModeDef<I, O>['run']): ModeDef<I, O> {
  return { ...spec, run };
}

/** Throws when `modes` does not carry exactly the spec's mode ids in order, each with the spec's own schemas. */
export function implementTool(spec: ToolSpec, modes: ModeDef[]): ToolDef {
  const expected = spec.modes.map((mode) => mode.id);
  const actual = modes.map((mode) => mode.id);
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) {
    throw new Error(`${spec.slug}: modes [${actual.join(', ')}] do not match the spec's [${expected.join(', ')}]`);
  }
  spec.modes.forEach((specMode, index) => {
    const mode = modes[index];
    // The main thread validates with the spec, the worker and server with the manifest; one schema object keeps
    // them from drifting.
    if (mode && (mode.input !== specMode.input || mode.output !== specMode.output)) {
      throw new Error(`${spec.slug}: modes: "${mode.id}" must reuse the spec's input and output schemas`);
    }
  });
  return { ...spec, modes };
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

const PLAIN_DECIMAL = /^-?(0|[1-9]\d*)(\.\d+)?$/;

function coerceValue(type: string, value: string): unknown {
  switch (type) {
    case 'number': {
      // Number() also accepts hex, exponents, whitespace and Infinity; only plain decimals are meant to come from
      // URLs and flags. "-0" stays a string because it would silently become 0.
      if (value === '-0' || !PLAIN_DECIMAL.test(value)) return value;
      return Number(value);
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
export function coerceInput(mode: ModeSpec, raw: Record<string, string>): Record<string, unknown> {
  const root = unwrap(mode.input);
  const entries = 'entries' in root ? (root.entries as Record<string, AnySchema>) : {};
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const field = Object.hasOwn(entries, key) ? entries[key] : undefined;
    result[key] = field ? coerceValue(unwrap(field).type, value) : value;
  }
  return result;
}
