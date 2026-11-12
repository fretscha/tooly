import { coerceInput, type ModeDef } from '@tooly/tools';
import type { Context } from 'hono';
import { ValidationError } from './execute.ts';

export class UnsupportedMediaTypeError extends Error {
  constructor() {
    super('The request content type is not supported.');
    this.name = 'UnsupportedMediaTypeError';
  }
}

const SAFE_MIME =
  /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*(;[a-z0-9!#$&*+.^_|~-]+=[a-z0-9!#$&*+.^_|~-]+)*$/i;
const MAX_MIME_LENGTH = 255;
const STANDARD_BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

type Schema = { type: string; wrapped?: unknown; entries?: Record<string, unknown> };

/** Names of the input object's fields, looking through optional/default wrappers like coerceInput does. */
function fieldNames(mode: ModeDef): Set<string> {
  let schema = mode.input as Schema;
  while (schema.wrapped !== undefined) schema = schema.wrapped as Schema;
  return new Set(Object.keys(schema.entries ?? {}));
}

function mediaType(c: Context): string {
  return (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rootError(message: string): ValidationError {
  return new ValidationError([{ field: '', message }]);
}

async function readJson(c: Context): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (text.trim() === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw rootError('The body is not valid JSON.');
  }
  if (!isPlainObject(parsed)) throw rootError('The body must be a JSON object.');
  return parsed;
}

function fieldError(field: string, message: string): ValidationError {
  return new ValidationError([{ field, message }]);
}

/** Only declared fields are taken from strings the client controls, so unknown keys are neither used nor echoed. */
function pickStrings(
  source: Iterable<[string, unknown]>,
  allowed: Set<string>,
  except: string,
): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const [key, value] of source) {
    if (key !== except && allowed.has(key) && typeof value === 'string' && !Object.hasOwn(picked, key)) {
      picked[key] = value;
    }
  }
  return picked;
}

// formData() is marked deprecated because it buffers an unbounded untrusted body. This route sits behind the
// MAX_BODY_BYTES cap (next task), so a streaming multipart parser would be a new dependency for a body of at most
// 1 MB. Calling it on the raw request, not through Hono's parseBody, avoids Hono caching the raw bytes and the
// parsed form as well: what stays alive is the parsed File plus the one copy made for the input field.
async function readMultipart(c: Context, mode: ModeDef, field: string): Promise<Record<string, unknown>> {
  let form: FormData;
  try {
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    form = await c.req.raw.formData();
  } catch {
    throw rootError('The multipart body is malformed.');
  }
  const parts = form.getAll(field);
  const file = parts[0];
  if (parts.length !== 1 || file === undefined || typeof file === 'string') {
    throw fieldError(field, `Send exactly one file part named "${field}".`);
  }
  const fields = coerceInput(mode, pickStrings(form.entries(), fieldNames(mode), field));
  return { ...fields, [field]: await file.bytes() };
}

async function readBinaryInput(c: Context, mode: ModeDef, field: string): Promise<unknown> {
  switch (mediaType(c)) {
    case 'application/octet-stream': {
      const fields = coerceInput(mode, pickStrings(Object.entries(c.req.query()), fieldNames(mode), field));
      return { ...fields, [field]: new Uint8Array(await c.req.arrayBuffer()) };
    }
    case 'multipart/form-data':
      return readMultipart(c, mode, field);
    case 'application/json': {
      const body = await readJson(c);
      const encoded = body[field];
      if (typeof encoded !== 'string') return body;
      if (!STANDARD_BASE64.test(encoded)) throw fieldError(field, 'Must be a standard Base64 string.');
      // A Buffer is a Uint8Array: no second copy of what may be a large payload.
      return { ...body, [field]: Buffer.from(encoded, 'base64') };
    }
    default:
      throw new UnsupportedMediaTypeError();
  }
}

export async function readInput(c: Context, mode: ModeDef): Promise<unknown> {
  if (mode.binary?.input !== undefined) return readBinaryInput(c, mode, mode.binary.input);
  if (mediaType(c) !== 'application/json') throw new UnsupportedMediaTypeError();
  return readJson(c);
}

function jsonReplacer(_key: string, value: unknown): unknown {
  if (value instanceof Uint8Array)
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64');
  if (typeof value === 'bigint') return value.toString();
  return value;
}

export function writeOutput(c: Context, mode: ModeDef, output: unknown): Response {
  const cacheControl = mode.secret ? 'no-store' : 'no-cache';
  const spec = mode.binary?.output;
  if (spec) {
    const result = output as Record<string, unknown>;
    const mime = result[spec.mimeField];
    const contentType =
      typeof mime === 'string' && mime.length <= MAX_MIME_LENGTH && SAFE_MIME.test(mime)
        ? mime
        : 'application/octet-stream';
    // Decoded bytes are attacker-chosen: they must never render or run in the app's origin.
    return c.body(result[spec.field] as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': contentType,
      'Content-Disposition': 'attachment; filename="download"',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox; frame-ancestors 'none'",
      'Cache-Control': cacheControl,
    });
  }
  return c.body(JSON.stringify(output, jsonReplacer), 200, {
    'Content-Type': 'application/json',
    'Cache-Control': cacheControl,
  });
}
