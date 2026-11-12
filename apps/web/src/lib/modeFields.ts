import * as v from 'valibot';

type AnySchema = v.GenericSchema;

/** Strips optional/nullable/default wrappers from the root, like coerceInput does. */
function unwrap(schema: AnySchema): AnySchema {
  let current = schema;
  while ('wrapped' in current) current = current.wrapped as AnySchema;
  return current;
}

/** The per-field schemas of a mode's input object; empty when the input is not an object schema. */
export function fieldSchemas(input: AnySchema | undefined): Record<string, AnySchema> {
  if (!input) return {};
  const root = unwrap(input);
  return 'entries' in root ? (root.entries as Record<string, AnySchema>) : {};
}

export function fieldDefaults(input: AnySchema | undefined): Record<string, unknown> {
  const defaults: Record<string, unknown> = {};
  for (const [name, schema] of Object.entries(fieldSchemas(input))) {
    const value: unknown = v.getDefault(schema as v.OptionalSchema<AnySchema, unknown>);
    if (value !== undefined) defaults[name] = value;
  }
  return defaults;
}

/**
 * Keeps the allowed fields whose value passes that field's own schema. URL parameters and stored settings are
 * untrusted: one bad value is dropped on its own instead of discarding the rest.
 */
export function pickValidFields(
  input: AnySchema | undefined,
  values: Record<string, unknown>,
  allowed: readonly string[],
): Record<string, unknown> {
  const schemas = fieldSchemas(input);
  const picked: Record<string, unknown> = {};
  for (const name of allowed) {
    const schema = Object.hasOwn(schemas, name) ? schemas[name] : undefined;
    if (!schema || !Object.hasOwn(values, name) || values[name] === undefined) continue;
    const result = v.safeParse(schema, values[name]);
    if (result.success) picked[name] = result.output;
  }
  return picked;
}

/** Allowed values of a picklist field, or of an array of picklist values; undefined for other fields. */
export function fieldOptions(schema: AnySchema): string[] | undefined {
  let current = unwrap(schema);
  if (current.type === 'array' && 'item' in current) current = unwrap(current.item as AnySchema);
  if (current.type === 'picklist' && 'options' in current) return (current.options as unknown[]).map(String);
  return undefined;
}
