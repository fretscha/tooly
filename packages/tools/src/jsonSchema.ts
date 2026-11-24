import { toJsonSchema } from '@valibot/to-json-schema';
import type * as v from 'valibot';
import { codePointBound } from './maxCodePoints.ts';

export type JsonObject = Record<string, unknown>;
export type SchemaSide = 'input' | 'output';

const DECIMAL_STRING = { type: 'string', pattern: '^-?[0-9]+$' } as const;
const BASE64 = { type: 'string', contentEncoding: 'base64' } as const;

function isBytesSchema(schema: unknown): boolean {
  const s = schema as { type?: string; class?: unknown };
  return s.type === 'instance' && s.class === Uint8Array;
}

/**
 * The one JSON Schema derivation shared by the OpenAPI document and the CLI flag generator, so both describe a mode's
 * fields identically. Throws for anything without a JSON form.
 */
export function toolJsonSchema(schema: v.GenericSchema, side: SchemaSide): JsonObject {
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
        // The bound itself is the schema, and a reader needs no second sentence for it.
        const bound = codePointBound(valibotAction);
        if (bound !== undefined) return { ...jsonSchema, maxLength: bound };
        const { message } = valibotAction as { message?: unknown };
        // Without a message the dropped constraint would leave no trace at all, so that is refused.
        if (typeof message !== 'string') throw new Error('a check without a message cannot be described');
        return { ...jsonSchema, description: message };
      },
    }),
  };
  // OpenAPI 3.1's default dialect is 2020-12, so the explicit marker is redundant.
  delete result['$schema'];
  if ('$defs' in result) throw new Error('definitions ($defs) are not supported: references would not resolve');
  return result;
}
