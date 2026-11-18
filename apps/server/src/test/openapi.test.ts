/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- the document is a deliberately untyped JSON tree here */
import { readFileSync } from 'node:fs';
import { bytes, createRegistry, defineMode, defineTool, registry } from '@tooly/tools';
import Ajv2020 from 'ajv/dist/2020.js';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { buildOpenApi } from '../api/openapi.ts';

const VERSION = '0.1.0';
const full = (): any => buildOpenApi(registry, { includeServerModes: true, version: VERSION });
const SNAPSHOT_URL = new URL('../../openapi.snapshot.json', import.meta.url);

function singleMode(mode: Parameters<typeof defineMode>[0]) {
  return createRegistry([
    defineTool({
      slug: 'probe',
      name: 'Probe',
      description: 'A probe tool.',
      category: 'validate',
      keywords: [],
      aliases: [],
      modes: [mode],
    }),
  ]);
}

describe('buildOpenApi', () => {
  it('describes one operation per API mode', () => {
    const doc = full();
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.info.version).toBe(VERSION);
    expect(doc.paths['/api/v1/codec/encode'].post.operationId).toBe('codec_encode');
    expect(doc.paths['/api/v1/file-base64/encode'].post.operationId).toBe('file-base64_encode');
    expect(Object.keys(doc.paths)).toHaveLength(registry.apiModes().length);
    expect(doc).not.toHaveProperty('servers');
  });

  it('leaves out the modes that exist only in the web app', () => {
    const paths = Object.keys(full().paths);
    expect(registry.getMode('stopwatch', 'run')?.mode.api).toBe(false);
    expect(paths.filter((path) => path.includes('/stopwatch/') || path.includes('/hidden'))).toEqual([]);
    expect(full().tags.map((tag: any) => tag.name)).not.toContain('Stopwatch');
  });

  it('puts the tool name in the tags and describes every tool at the top level', () => {
    const doc = full();
    const op = doc.paths['/api/v1/codec/encode'].post;
    expect(op.tags).toEqual(['Codec']);
    expect(op.summary).toBe('Encode');
    expect(op.description).toContain('Encode and decode text');
    // A tool whose modes all have api: false (the stopwatch) has no operation to tag, so it gets no tag either.
    expect(doc.tags).toHaveLength(
      registry.tools.filter((tool) => tool.modes.some((mode) => mode.api !== false)).length,
    );
    // The tags follow the registry order, so a tool sorted before codec must not break this.
    expect(doc.tags).toContainEqual({ name: 'Codec', description: expect.any(String) });
  });

  it('is JSON-serialisable and deterministic', () => {
    const doc = full();
    expect(JSON.parse(JSON.stringify(doc))).toEqual(doc);
    expect(JSON.stringify(full())).toBe(JSON.stringify(doc));
  });

  it('leaves server-side modes out unless they are served', () => {
    const without = buildOpenApi(registry, { includeServerModes: false, version: 'x' }) as any;
    expect(Object.keys(without.paths)).not.toContain('/api/v1/dns-lookup/lookup');
    const doc = full();
    expect(doc.paths['/api/v1/dns-lookup/lookup'].post['x-runs-on']).toBe('server');
    expect(without.tags.map((t: any) => t.name)).not.toContain('DNS lookup');
  });

  it('leaves out the modes of disabled tools', () => {
    const doc = buildOpenApi(registry, { includeServerModes: true, version: 'x', disabledTools: ['codec'] }) as any;
    expect(Object.keys(doc.paths).some((p) => p.startsWith('/api/v1/codec/'))).toBe(false);
    expect(doc.tags.map((t: any) => t.name)).not.toContain('Codec');
    expect(Object.keys(doc.paths)).toHaveLength(registry.apiModes().filter((m) => m.tool.slug !== 'codec').length);
  });

  it('shows defaults and optional fields from the input type', () => {
    const schema = full().paths['/api/v1/file-base64/encode'].post.requestBody.content['application/json'].schema;
    expect(schema.properties.dataUri.default).toBe(false);
    expect(schema.required).not.toContain('dataUri');
    expect(schema.required).not.toContain('mime');
  });

  it('adds the shared problem responses and the bearer scheme', () => {
    const doc = full();
    const responses = doc.paths['/api/v1/codec/encode'].post.responses;
    for (const status of ['400', '401', '404', '405', '413', '415', '422', '429', '503']) {
      expect(responses[status].content['application/problem+json'].schema).toEqual({
        $ref: '#/components/schemas/Problem',
      });
    }
    expect(responses['401'].description).toContain('when token auth is enabled');
    expect(responses['200'].content['application/json'].schema.properties.text.type).toBe('string');
    const problem = doc.components.schemas.Problem;
    expect(problem.required).toEqual(['type', 'title', 'status', 'detail']);
    expect(Object.keys(problem.properties)).toEqual(
      expect.arrayContaining(['type', 'title', 'status', 'detail', 'errors', 'code', 'field']),
    );
    expect(doc.components.securitySchemes.bearerAuth).toEqual({ type: 'http', scheme: 'bearer' });
    expect(doc.security).toEqual([{ bearerAuth: [] }]);
  });

  it('marks secret modes and says they are never cached', () => {
    const op = full().paths['/api/v1/jwt/sign'].post;
    expect(op['x-secret']).toBe(true);
    expect(op.description).toContain('Cache-Control: no-store');
    expect(full().paths['/api/v1/codec/encode'].post).not.toHaveProperty('x-secret');
  });

  describe('binary modes', () => {
    it('offers octet-stream, multipart and JSON for binary input', () => {
      const op = full().paths['/api/v1/file-base64/encode'].post;
      const content = op.requestBody.content;
      expect(Object.keys(content).sort()).toEqual([
        'application/json',
        'application/octet-stream',
        'multipart/form-data',
      ]);
      expect(content['application/octet-stream'].schema).toMatchObject({ type: 'string', format: 'binary' });
      expect(content['multipart/form-data'].schema.properties.data).toMatchObject({ type: 'string', format: 'binary' });
      expect(content['multipart/form-data'].schema.properties.mime.type).toBe('string');
      expect(content['application/json'].schema.properties.data).toMatchObject({
        type: 'string',
        contentEncoding: 'base64',
        description: expect.stringContaining('1,048,576'),
      });
      const query = op.parameters.map((p: any) => [p.name, p.in]);
      expect(query).toEqual([
        ['mime', 'query'],
        ['dataUri', 'query'],
      ]);
      expect(op.parameters.find((p: any) => p.name === 'dataUri').schema.default).toBe(false);
      expect(content['application/json'].example.data).toBe('iVBORw==');
    });

    it('sends binary output as an octet-stream attachment', () => {
      const ok = full().paths['/api/v1/file-base64/decode'].post.responses['200'];
      expect(ok.content).toEqual({ 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } });
      expect(ok.description).toMatch(/Content-Type.*decoded media type/s);
      expect(ok.description).toContain('attachment');
    });

    it('renders other bytes fields as Base64 strings', () => {
      const reg = singleMode(
        defineMode({
          id: 'echo',
          title: 'Echo',
          input: v.object({ blob: bytes() }),
          output: v.object({ blob: bytes() }),
          example: { blob: new Uint8Array([1, 2, 3]) },
          runsOn: 'browser',
          run: (i) => i,
        }),
      );
      const op = (buildOpenApi(reg, { includeServerModes: true, version: 'x' }) as any).paths['/api/v1/probe/echo']
        .post;
      expect(op.requestBody.content['application/json'].schema.properties.blob).toEqual({
        type: 'string',
        contentEncoding: 'base64',
      });
      expect(op.responses['200'].content['application/json'].schema.properties.blob).toEqual({
        type: 'string',
        contentEncoding: 'base64',
      });
      expect(op.requestBody.content['application/json'].example).toEqual({ blob: 'AQID' });
    });
  });

  it('describes bigint outputs as the decimal strings the API sends, and refuses bigint inputs', () => {
    const reg = (input: v.GenericSchema, output: v.GenericSchema) =>
      singleMode(
        defineMode({ id: 'big', title: 'Big', input, output, example: {}, runsOn: 'browser', run: () => ({}) }),
      );
    const doc = buildOpenApi(reg(v.object({}), v.object({ n: v.bigint() })), {
      includeServerModes: true,
      version: 'x',
    });
    const schema = (doc as any).paths['/api/v1/probe/big'].post.responses['200'].content['application/json'].schema;
    expect(schema.properties.n).toEqual({ type: 'string', pattern: '^-?[0-9]+$' });
    expect(() =>
      buildOpenApi(reg(v.object({ n: v.optional(v.bigint()) }), v.object({})), {
        includeServerModes: true,
        version: 'x',
      }),
    ).toThrow(/input schema of probe\/big, field "n"/);
  });

  it('refuses to drop a check that has no message, naming the field', () => {
    const reg = singleMode(
      defineMode({
        id: 'silent',
        title: 'Silent',
        input: v.object({
          name: v.pipe(
            v.string(),
            v.check((s) => s.length < 5),
          ),
        }),
        output: v.object({}),
        example: { name: 'a' },
        runsOn: 'browser',
        run: () => ({}),
      }),
    );
    expect(() => buildOpenApi(reg, { includeServerModes: true, version: 'x' })).toThrow(
      /input schema of probe\/silent, field "name"/,
    );
  });

  it('repeats the size note on every binary request form', () => {
    const content = full().paths['/api/v1/file-base64/encode'].post.requestBody.content;
    const note = 'The file must not be larger than 1,048,576 bytes (1 MiB).';
    expect(content['application/octet-stream'].schema.description).toBe(note);
    expect(content['multipart/form-data'].schema.properties.data.description).toBe(note);
    expect(content['application/json'].schema.properties.data.description).toBe(note);
  });

  it('fails loudly, naming tool, mode and field, for constructs that cannot be converted', () => {
    const reg = singleMode(
      defineMode({
        id: 'bad',
        title: 'Bad',
        input: v.object({ fine: v.string(), weird: v.custom<string>(() => true) }),
        output: v.object({}),
        example: { fine: 'a', weird: 'b' },
        runsOn: 'browser',
        run: () => ({}),
      }),
    );
    expect(() => buildOpenApi(reg, { includeServerModes: true, version: 'x' })).toThrow(
      /input schema of probe\/bad, field "weird"/,
    );
  });

  it('keeps every example valid against its own request schema', () => {
    // strict is off only for annotation keywords (contentEncoding) and the OpenAPI-only format "binary" that Ajv
    // does not know; the schemas themselves are checked fully.
    const ajv = new Ajv2020({ strict: false });
    const doc = full();
    for (const [path, item] of Object.entries<any>(doc.paths)) {
      const json = item.post.requestBody.content['application/json'];
      const validate = ajv.compile(json.schema);
      expect(validate(json.example), `${path}: ${JSON.stringify(validate.errors)}`).toBe(true);
    }
  });

  it('matches the committed snapshot', () => {
    const committed = JSON.parse(readFileSync(SNAPSHOT_URL, 'utf8')) as unknown;
    const current = JSON.parse(
      JSON.stringify(buildOpenApi(registry, { includeServerModes: true, version: readServerVersion() })),
    ) as unknown;
    expect(current, 'OpenAPI snapshot is out of date. Run "pnpm openapi:write" and commit the result.').toEqual(
      committed,
    );
  });
});

function readServerVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
  return pkg.version;
}
