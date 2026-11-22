import type { ModeSpec } from '@tooly/tools/contract';
import * as v from 'valibot';
import { fieldOptions, fieldSchemas } from './modeFields.ts';

/**
 * The schema-driven form of a mode: which control each input field gets, when the mode runs and how its output is
 * shown. Pure and main-thread safe; browser modes compute it from their spec, server modes at build time
 * (toolMeta.ts), and the e2e driver from the manifest, so all three agree.
 */

export type FieldKind = 'text' | 'textarea' | 'secret' | 'number' | 'boolean' | 'select' | 'multi-select' | 'file';

export interface FormField {
  name: string;
  kind: FieldKind;
  required: boolean;
  default?: unknown;
  options?: string[];
  min?: number;
  max?: number;
  maxLength?: number;
  /** Number fields only: true when the schema requires a whole number (`v.integer()`). */
  integer?: boolean;
}

export interface FormModel {
  modeId: string;
  run: 'live' | 'submit';
  fields: FormField[];
  output: 'text' | 'file' | 'result';
  /** Whether the text output pane starts with long lines wrapped (ui.outputWrap, default true). */
  wrapOutput: boolean;
  /** The output field that holds an SVG document, shown through an <img> (ui.imageField). */
  imageField?: string;
  /** With output 'file': the spec's names of the bytes field and its media-type field (binary.output). */
  file?: { field: string; mimeField: string };
}

type AnySchema = v.GenericSchema;
type Action = { kind: string; type: string; requirement?: unknown };

// A longer value is pasted content rather than a short setting, so it gets a multi-line box.
const SINGLE_LINE_MAX = 200;
const OPTIONAL_TYPES = new Set(['optional', 'exact_optional', 'nullish']);

function unwrap(schema: AnySchema): AnySchema {
  let current = schema;
  while ('wrapped' in current) current = current.wrapped as AnySchema;
  return current;
}

function action(schema: AnySchema, type: string): Action | undefined {
  const pipe = 'pipe' in schema ? (schema.pipe as Action[]) : [];
  return pipe.find((item) => item.kind === 'validation' && item.type === type);
}

/** The numeric requirement of a validation action in the field's pipe, e.g. max_length or min_value. */
function requirement(schema: AnySchema, type: string): number | undefined {
  const found = action(schema, type)?.requirement;
  return typeof found === 'number' ? found : undefined;
}

type Bounds = { [K in 'min' | 'max' | 'maxLength']?: number | undefined };

/** Copies only the bounds the schema declares, so an absent bound is an absent key. */
function withBounds(field: FormField, bounds: Bounds): FormField {
  const result = { ...field };
  for (const [key, value] of Object.entries(bounds) as Array<[keyof typeof bounds, number | undefined]>)
    if (value !== undefined) result[key] = value;
  return result;
}

function describeField(where: string, name: string, schema: AnySchema, mode: ModeSpec): FormField {
  const required = !OPTIONAL_TYPES.has(schema.type);
  const value: unknown = required ? undefined : v.getDefault(schema as v.OptionalSchema<AnySchema, unknown>);
  const base: FormField = { name, kind: 'text', required, ...(value === undefined ? {} : { default: value }) };
  const inner = unwrap(schema);
  const widget = mode.ui?.fields?.[name]?.widget;
  if (widget !== undefined && inner.type !== 'string') {
    throw new Error(`${where}: field "${name}" has the widget "${widget}", which only a string field can use`);
  }
  if (mode.binary?.input === name) {
    const maxLength = requirement(inner, 'max_length');
    if (maxLength === undefined) {
      throw new Error(`${where}: field "${name}" is a file without a size bound; add v.maxLength(bytes) to it`);
    }
    return { ...base, kind: 'file', maxLength };
  }
  const options = fieldOptions(inner);
  if (inner.type === 'picklist' && options) return { ...base, kind: 'select', options };
  if (inner.type === 'array' && options) return { ...base, kind: 'multi-select', options };
  switch (inner.type) {
    case 'string': {
      const maxLength = requirement(inner, 'max_length');
      const long = maxLength === undefined || maxLength > SINGLE_LINE_MAX;
      return withBounds({ ...base, kind: widget ?? (long ? 'textarea' : 'text') }, { maxLength });
    }
    case 'number':
      return withBounds(
        { ...base, kind: 'number', integer: action(inner, 'integer') !== undefined },
        { min: requirement(inner, 'min_value'), max: requirement(inner, 'max_value') },
      );
    case 'boolean':
      return { ...base, kind: 'boolean' };
    default:
      throw new Error(`${where}: field "${name}" has a ${inner.type} schema, which the form UI cannot render`);
  }
}

function outputKind(mode: ModeSpec): FormModel['output'] {
  if (mode.binary?.output) return 'file';
  const root = unwrap(mode.output);
  const entries = 'entries' in root ? (root.entries as Record<string, AnySchema>) : undefined;
  const names = entries ? Object.keys(entries) : [];
  const text = entries?.['text'];
  return names.length === 1 && text && unwrap(text).type === 'string' ? 'text' : 'result';
}

/** Throws an Error naming tool/mode/field for a schema the form cannot render. */
export function formModel(toolSlug: string, mode: ModeSpec): FormModel {
  const where = `${toolSlug}/${mode.id}`;
  if (!('entries' in unwrap(mode.input))) throw new Error(`${where}: the input is not an object schema`);
  const schemas = fieldSchemas(mode.input);
  const fields = Object.entries(schemas).map(([name, schema]) => describeField(where, name, schema, mode));
  // A hint for a field that does not exist is a typo or a leftover from a renamed field.
  for (const name of Object.keys(mode.ui?.fields ?? {}))
    if (!Object.hasOwn(schemas, name))
      throw new Error(`${where}: ui.fields names field "${name}", which is no input field`);
  const imageField = mode.ui?.imageField;
  if (imageField !== undefined) {
    const entries = unwrap(mode.output);
    const named = 'entries' in entries ? (entries.entries as Record<string, AnySchema>)[imageField] : undefined;
    if (!named || unwrap(named).type !== 'string')
      throw new Error(`${where}: ui.imageField names "${imageField}", which is no string output field`);
  }
  const output = outputKind(mode);
  // The image is part of the result view; the text pane and the file download show none, so the hint would do nothing.
  if (imageField !== undefined && output !== 'result')
    throw new Error(
      `${where}: ui.imageField is set, but this mode's output is shown as ${output === 'file' ? 'a file' : 'text'}, ` +
        'where no image appears',
    );
  const run = mode.ui?.run ?? (mode.secret || mode.runsOn === 'server' ? 'submit' : 'live');
  const file = mode.binary?.output;
  return {
    modeId: mode.id,
    run,
    fields,
    output,
    wrapOutput: mode.ui?.outputWrap ?? true,
    ...(imageField === undefined ? {} : { imageField }),
    ...(file ? { file: { field: file.field, mimeField: file.mimeField } } : {}),
  };
}

/** Message keys are identifiers (Paraglide compiles each to an export): hyphens become underscores. */
function identifier(value: string): string | undefined {
  const id = value.replaceAll('-', '_');
  return /^[A-Za-z0-9_]+$/.test(id) ? id : undefined;
}

function messageKey(slug: string, kind: 'field' | 'out' | 'option' | 'value', ...parts: string[]): string | undefined {
  const ids = [slug, ...parts].map(identifier);
  if (ids.some((id) => id === undefined)) return undefined;
  const [tool, ...rest] = ids as string[];
  return `tool_${tool ?? ''}_${kind}_${rest.join('_')}`;
}

/** The prefixes of one tool's form messages, so a page can pass exactly those to the browser. */
export function formMessagePrefixes(slug: string): string[] {
  return ['field', 'out', 'option', 'value'].map((kind) => `tool_${slug.replaceAll('-', '_')}_${kind}_`);
}

export interface FormLabels {
  field: (name: string) => string;
  output: (name: string) => string;
  option: (field: string, value: string) => string;
  /** Label of a string value of an output field (a code in a list); the raw value when there is no message. */
  value: (field: string, value: string) => string;
}

/** Labels from a tool's messages; a missing message falls back to the field name or raw value, never a crash. */
export function formLabels(slug: string, messages: Readonly<Record<string, string>>): FormLabels {
  const read = (key: string | undefined, fallback: string): string =>
    key !== undefined && Object.hasOwn(messages, key) ? (messages[key] ?? fallback) : fallback;
  return {
    field: (name) => read(messageKey(slug, 'field', name), name),
    output: (name) => read(messageKey(slug, 'out', name), name),
    option: (field, value) => read(messageKey(slug, 'option', field, value), value),
    value: (field, value) => read(messageKey(slug, 'value', field, value), value),
  };
}

/** Column names of an output field that is an array of objects (ResultView shows it as a table). */
function tableColumns(schema: AnySchema): string[] {
  const inner = unwrap(schema);
  return inner.type === 'array' && 'item' in inner ? Object.keys(fieldSchemas(inner.item as AnySchema)) : [];
}

/**
 * The field and output messages a form tool must have in every catalogue (option labels are optional). Table
 * columns are labelled with `out_` keys too, so they are required like top-level output fields.
 */
export function formMessageKeys(slug: string, mode: ModeSpec): string[] {
  const fields = formModel(slug, mode).fields.map((field) => messageKey(slug, 'field', field.name));
  const output = fieldSchemas(mode.output);
  const columns = Object.values(output).flatMap(tableColumns);
  const outputs = [...new Set([...Object.keys(output), ...columns])].map((name) => messageKey(slug, 'out', name));
  return [...fields, ...outputs].map((key) => key ?? '');
}

function fieldSchema(field: FormField): AnySchema {
  switch (field.kind) {
    case 'number': {
      const bounded = v.pipe(v.number(), v.minValue(field.min ?? -Infinity), v.maxValue(field.max ?? Infinity));
      return field.integer ? v.pipe(bounded, v.integer()) : bounded;
    }
    case 'boolean':
      return v.boolean();
    case 'select':
      return v.picklist(field.options ?? []);
    case 'multi-select':
      return v.array(v.picklist(field.options ?? []));
    case 'file':
      return v.instance(Uint8Array);
    default:
      return v.pipe(v.string(), v.maxLength(field.maxLength ?? Infinity));
  }
}

/**
 * An input schema rebuilt from a form model. Server modes have no spec in the browser; their URL and stored values
 * are re-validated against this before use, as browser modes' values are against the spec. The server validates the
 * actual run.
 */
export function formInputSchema(model: FormModel): AnySchema {
  // Defaults are kept: the URL leaves out values equal to a field's default.
  return v.object(
    Object.fromEntries(model.fields.map((field) => [field.name, v.optional(fieldSchema(field), field.default)])),
  );
}
