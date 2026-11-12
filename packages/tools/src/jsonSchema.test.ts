import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { bytes } from './contract.ts';
import { toolJsonSchema } from './jsonSchema.ts';

describe('toolJsonSchema', () => {
  it('describes bytes() as Base64 text and keeps picklists and defaults', () => {
    const schema = v.object({
      data: bytes(),
      kind: v.picklist(['a', 'b']),
      flag: v.optional(v.boolean(), false),
    });
    const json = toolJsonSchema(schema, 'input') as { properties: Record<string, Record<string, unknown>> };
    expect(json.properties['data']).toEqual({ type: 'string', contentEncoding: 'base64' });
    expect(json.properties['kind']).toMatchObject({ enum: ['a', 'b'] });
    expect(json.properties['flag']).toMatchObject({ type: 'boolean', default: false });
    expect(json).not.toHaveProperty('$schema');
  });

  it('turns a dropped check into a description and only allows bigint as output', () => {
    const checked = v.pipe(
      v.string(),
      v.check(() => true, 'must be fine'),
    );
    expect(toolJsonSchema(checked, 'input')).toMatchObject({ description: 'must be fine' });
    expect(toolJsonSchema(v.bigint(), 'output')).toMatchObject({ type: 'string' });
    expect(() => toolJsonSchema(v.bigint(), 'input')).toThrow();
  });
});
