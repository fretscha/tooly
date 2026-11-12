import type { ModeDef, Registry, ToolDef } from '@tooly/tools';
import { toJsonSchema } from '@valibot/to-json-schema';
import type * as v from 'valibot';

export interface OpenApiOptions {
  /** Server-side modes are only served when SERVER_TOOLS is on; the document must match what is served. */
  includeServerModes: boolean;
  version: string;
  /** Modes of these tool slugs answer 404 "disabled" and are therefore left out. */
  disabledTools?: string[];
}

export type JsonObject = Record<string, unknown>;

export interface OpenApiOperation {
  operationId: string;
  summary: string;
  description: string;
  tags: string[];
  requestBody: { required: true; content: Record<string, { schema: JsonObject; example?: unknown }> };
  parameters?: Array<{ name: string; in: 'query'; required: boolean; schema: JsonObject }>;
  responses: Record<string, { description: string; content: Record<string, { schema: JsonObject }> }>;
  'x-secret'?: true;
  'x-runs-on'?: 'server';
}

/** `servers` is deliberately absent: the document is base-path agnostic and the route that serves it adds the URL. */
export interface OpenApiDocument {
  openapi: '3.1.0';
  info: { title: string; version: string; description: string; license: { name: string; identifier: string } };
  tags: Array<{ name: string; description: string }>;
  security: Array<Record<string, string[]>>;
  paths: Record<string, { post: OpenApiOperation }>;
  components: { securitySchemes: Record<string, JsonObject>; schemas: Record<string, JsonObject> };
}

const BINARY = { type: 'string', format: 'binary' } as const;
const DECIMAL_STRING = { type: 'string', pattern: '^-?[0-9]+$' } as const;
const BASE64 = { type: 'string', contentEncoding: 'base64' } as const;

const PROBLEM_SCHEMA: JsonObject = {
  type: 'object',
  description: 'An RFC 9457 problem document.',
  required: ['type', 'title', 'status', 'detail'],
  properties: {
    type: { type: 'string', description: 'A stable identifier such as "urn:tooly:problem:validation".' },
    title: { type: 'string' },
    status: { type: 'integer' },
    detail: { type: 'string' },
    errors: {
      type: 'array',
      description: 'Field-level validation errors (status 400).',
      items: {
        type: 'object',
        required: ['field', 'message'],
        properties: { field: { type: 'string' }, message: { type: 'string' } },
      },
    },
    code: { type: 'string', description: "The tool's own stable error code (status 422)." },
    field: { type: 'string', description: 'The input field a tool error refers to (status 422).' },
  },
};

// Only statuses the routes really produce. 401 depends on the server's auth mode, which a static document cannot know.
const PROBLEM_RESPONSES: Array<[string, string]> = [
  ['400', 'The input is invalid. The `errors` member lists the offending fields.'],
  ['401', 'A valid bearer token is missing. Only returned when token auth is enabled on the server.'],
  ['404', 'No such tool or mode, or the tool is disabled on this server.'],
  ['405', 'Only POST is allowed on this path.'],
  ['413', 'The request body exceeds the server limit.'],
  ['415', 'The request content type is not supported for this mode.'],
  ['422', 'The tool rejected the input. `code` (and `field`, when known) say why.'],
  ['429', 'Too many requests, or too many concurrent heavy calls. See the Retry-After header.'],
  ['503', 'The call timed out or the server is busy. See the Retry-After header.'],
];

type Schema = Parameters<typeof toJsonSchema>[0];
type Side = 'input' | 'output';

function isBytesSchema(schema: unknown): boolean {
  const s = schema as { type?: string; class?: unknown };
  return s.type === 'instance' && s.class === Uint8Array;
}

function runConverter(schema: Schema, side: Side): JsonObject {
  const result: JsonObject = {
    ...toJsonSchema(schema, {
      target: 'draft-2020-12',
      typeMode: side,
      errorMode: 'throw',
      // Only Uint8Array instances have a known JSON form; any other instance schema still throws. A bigint can only
      // leave the API (as a decimal string); a JSON request cannot carry one, so as input it still throws.
      overrideSchema: ({ valibotSchema }) => {
        if (isBytesSchema(valibotSchema)) return { ...BASE64 };
        if (side === 'output' && valibotSchema.type === 'bigint') return { ...DECIMAL_STRING };
        return undefined;
      },
      // A custom predicate cannot be expressed in JSON Schema but only ever narrows the type, so it is kept out of
      // the schema and its message becomes the description. Any other unconvertible action still throws.
      overrideAction: ({ valibotAction, jsonSchema }) => {
        if (valibotAction.type !== 'check') return undefined;
        const { message } = valibotAction as { message?: unknown };
        // Without a message the dropped constraint would leave no trace at all, so that is refused.
        if (typeof message !== 'string') throw new Error('a check without a message cannot be described');
        return { ...jsonSchema, description: message };
      },
    }),
  };
  // The document is OpenAPI 3.1, whose default dialect is 2020-12.
  delete result['$schema'];
  if ('$defs' in result) throw new Error('definitions ($defs) are not supported: references would not resolve');
  return result;
}

function unwrap(schema: unknown): { entries?: Record<string, unknown> } {
  let current = schema as { wrapped?: unknown; entries?: Record<string, unknown> };
  while (current.wrapped !== undefined) current = current.wrapped as typeof current;
  return current;
}

function convert(schema: v.GenericSchema, side: Side, where: string): JsonObject {
  try {
    return runConverter(schema, side);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // Pinpoint the field so a manifest author knows what to change.
    let field = '';
    for (const [name, sub] of Object.entries(unwrap(schema).entries ?? {})) {
      try {
        runConverter(sub as Schema, side);
      } catch {
        field = `, field "${name}"`;
        break;
      }
    }
    throw new Error(`OpenAPI: cannot convert the ${side} schema of ${where}${field}: ${reason}`, { cause: error });
  }
}

/** Raw bytes have no JSON form; the JSON request carries them as Base64, exactly as the API accepts them. */
function jsonExample(value: unknown): unknown {
  if (value instanceof Uint8Array) return Buffer.from(value).toString('base64');
  if (Array.isArray(value)) return value.map(jsonExample);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonExample(item)]));
  }
  return value;
}

function problemResponses(): OpenApiOperation['responses'] {
  return Object.fromEntries(
    PROBLEM_RESPONSES.map(([status, description]) => [
      status,
      { description, content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } } },
    ]),
  );
}

function binaryInputRequest(
  jsonSchema: JsonObject,
  field: string,
  example: unknown,
): Pick<OpenApiOperation, 'requestBody' | 'parameters'> {
  const properties = (jsonSchema['properties'] as Record<string, JsonObject> | undefined) ?? {};
  const required = ((jsonSchema['required'] as string[] | undefined) ?? []).filter((name) => name !== field);
  const others = Object.fromEntries(Object.entries(properties).filter(([name]) => name !== field));
  const required_ = (name: string) => required.includes(name);
  // The limits of the file (from a dropped check) apply to every way of sending it, not just the JSON form.
  const note = (properties[field] as { description?: string } | undefined)?.description;
  const file = (): JsonObject => ({ ...BINARY, ...(note === undefined ? {} : { description: note }) });
  return {
    parameters: Object.entries(others).map(([name, schema]) => ({
      name,
      in: 'query' as const,
      required: required_(name),
      schema,
    })),
    requestBody: {
      required: true,
      content: {
        'application/octet-stream': { schema: file() },
        'multipart/form-data': {
          schema: {
            type: 'object',
            properties: { [field]: file(), ...others },
            required: [field, ...required],
          },
        },
        'application/json': { schema: jsonSchema, example },
      },
    },
  };
}

function buildOperation(tool: ToolDef, mode: ModeDef): OpenApiOperation {
  const where = `${tool.slug}/${mode.id}`;
  const inputSchema = convert(mode.input, 'input', where);
  const outputSchema = convert(mode.output, 'output', where);
  const example = jsonExample(mode.example);
  const outputSpec = mode.binary?.output;

  const request =
    mode.binary?.input === undefined
      ? { requestBody: { required: true as const, content: { 'application/json': { schema: inputSchema, example } } } }
      : binaryInputRequest(inputSchema, mode.binary.input, example);

  const success = outputSpec
    ? {
        description:
          `The decoded file as raw bytes, sent as an attachment. The actual Content-Type is the decoded media type ` +
          `(taken from "${outputSpec.mimeField}"), or application/octet-stream when it is unusable.`,
        content: { 'application/octet-stream': { schema: { ...BINARY } } },
      }
    : { description: 'The mode output.', content: { 'application/json': { schema: outputSchema } } };

  const description = mode.secret
    ? `${tool.description} The response is sent with Cache-Control: no-store.`
    : tool.description;

  return {
    operationId: `${tool.slug}_${mode.id}`,
    summary: mode.title,
    description,
    tags: [tool.name],
    ...request,
    responses: { '200': success, ...problemResponses() },
    ...(mode.secret ? { 'x-secret': true as const } : {}),
    ...(mode.runsOn === 'server' ? { 'x-runs-on': 'server' as const } : {}),
  };
}

/** Pure: the same registry and options always give the same JSON-serialisable document, in the same key order. */
export function buildOpenApi(registry: Registry, options: OpenApiOptions): OpenApiDocument {
  const disabled = new Set(options.disabledTools ?? []);
  const served = registry
    .apiModes()
    .filter(({ tool, mode }) => !disabled.has(tool.slug) && (options.includeServerModes || mode.runsOn !== 'server'));

  const paths: OpenApiDocument['paths'] = {};
  for (const { tool, mode } of served) {
    paths[`/api/v1/${tool.slug}/${mode.id}`] = { post: buildOperation(tool, mode) };
  }
  const servedTools = new Set(served.map(({ tool }) => tool.slug));

  return {
    openapi: '3.1.0',
    info: {
      title: 'Tooly API',
      version: options.version,
      description: 'Every Tooly tool mode as a JSON (or binary) HTTP call.',
      license: { name: 'MIT', identifier: 'MIT' },
    },
    tags: registry.tools
      .filter((tool) => servedTools.has(tool.slug))
      .map((tool) => ({ name: tool.name, description: tool.description })),
    security: [{ bearerAuth: [] }],
    paths,
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } },
      schemas: { Problem: PROBLEM_SCHEMA },
    },
  };
}
