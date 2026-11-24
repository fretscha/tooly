import { ToolError, type DnsResolver } from '@tooly/core';
import { createFixedDeps } from '@tooly/tools/testing';
import { bytes, createRegistry, defineMode, defineTool, registry as realRegistry } from '@tooly/tools';
import type { Registry } from '@tooly/tools';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import type { CliIo } from './io.ts';
import { runCli } from './run.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
const enc = new TextEncoder();
const dec = new TextDecoder();

const fixtureTool = defineTool({
  slug: 'fx',
  name: 'Fixture',
  description: 'Test fixture.',
  category: 'text',
  keywords: [],
  aliases: [{ slug: 'fx-five', mode: 'echo', params: { n: '5', flag: 'true' } }],
  modes: [
    defineMode({
      id: 'echo',
      title: 'Echo',
      input: v.object({
        n: v.number(),
        flag: v.optional(v.boolean(), false),
        tags: v.optional(v.array(v.string()), []),
        meta: v.optional(v.record(v.string(), v.string())),
        label: v.optional(v.string()),
      }),
      output: v.object({ n: v.number(), flag: v.boolean(), tags: v.array(v.string()) }),
      runsOn: 'browser',
      example: { n: 1 },
      run: ({ n, flag, tags, meta, label }) => ({ n, flag, tags, meta, label }),
    }),
    defineMode({
      id: 'boom',
      title: 'Throws',
      input: v.object({ label: v.optional(v.string()) }),
      output: v.object({}),
      runsOn: 'browser',
      example: {},
      run: () => {
        throw new Error('kaboom');
      },
    }),
    defineMode({
      id: 'big',
      title: 'Bigint and bytes',
      input: v.object({}),
      output: v.object({ n: v.bigint(), data: bytes() }),
      runsOn: 'browser',
      example: {},
      run: () => ({ n: 12_345_678_901_234_567_890n, data: PNG }),
    }),
    defineMode({
      id: 'vault',
      title: 'Secret mode',
      input: v.object({ token: v.pipe(v.string(), v.minLength(100)), note: v.optional(v.string()) }),
      output: v.object({ text: v.string() }),
      runsOn: 'browser',
      secret: true,
      example: { token: 'x'.repeat(100) },
      run: ({ token }) => ({ text: token }),
    }),
    defineMode({
      id: 'plain',
      title: 'Plain mode with a password field',
      input: v.object({ password: v.string() }),
      output: v.object({ text: v.string() }),
      runsOn: 'browser',
      example: { password: 'p' },
      run: ({ password }) => ({ text: password }),
    }),
    defineMode({
      id: 'two',
      title: 'Two text fields',
      input: v.object({ a: v.string(), b: v.string() }),
      output: v.object({ text: v.string() }),
      runsOn: 'browser',
      example: { a: 'a', b: 'b' },
      run: ({ a, b }) => ({ text: `${a}|${b}` }),
    }),
    defineMode({
      id: 'lines',
      title: 'A list of strings',
      input: v.object({ count: v.optional(v.pipe(v.number(), v.minValue(-10), v.maxValue(10)), 0) }),
      output: v.object({ ids: v.array(v.string()) }),
      runsOn: 'browser',
      example: {},
      run: ({ count }) => ({ ids: count < 0 ? [] : ['a', 'b'] }),
    }),
    defineMode({
      id: 'lone-number',
      title: 'A lone number',
      input: v.object({}),
      output: v.object({ n: v.number() }),
      runsOn: 'browser',
      example: {},
      run: () => ({ n: 7 }),
    }),
    defineMode({
      id: 'web-only',
      title: 'Exists only in the web app',
      input: v.object({}),
      output: v.object({}),
      runsOn: 'browser',
      api: false,
      example: {},
      run: () => {
        throw new Error('the CLI must not run a mode with api: false');
      },
    }),
    defineMode({
      id: 'quiet',
      title: 'Text that ends in a newline',
      input: v.object({}),
      output: v.object({ text: v.string() }),
      runsOn: 'browser',
      example: {},
      run: () => ({ text: 'line\n' }),
    }),
  ],
});

const fixtureRegistry = createRegistry([...realRegistry.tools, fixtureTool]);

interface RunOptions {
  stdin?: string | Uint8Array;
  files?: Record<string, Uint8Array>;
  tty?: boolean;
  maxInputBytes?: number;
  registry?: Registry;
  dns?: DnsResolver;
}

async function run(argv: string[], options: RunOptions = {}) {
  const files: Record<string, Uint8Array> = { ...options.files };
  const chunks: Uint8Array[] = [];
  let err = '';
  const io: CliIo = {
    stdin: () =>
      Promise.resolve(
        typeof options.stdin === 'string' ? enc.encode(options.stdin) : (options.stdin ?? new Uint8Array()),
      ),
    stdout: (chunk) => chunks.push(typeof chunk === 'string' ? enc.encode(chunk) : chunk),
    stderr: (text) => {
      err += text;
    },
    readFile: (path) => {
      const file = files[path];
      return file ? Promise.resolve(file) : Promise.reject(new Error(`ENOENT: ${path}`));
    },
    writeFile: (path, data) => {
      files[path] = data;
      return Promise.resolve();
    },
    stdoutIsTTY: options.tty ?? false,
  };
  const code = await runCli(argv, {
    registry: options.registry ?? fixtureRegistry,
    deps: createFixedDeps(options.dns ? { dns: options.dns } : {}),
    io,
    ...(options.maxInputBytes === undefined ? {} : { maxInputBytes: options.maxInputBytes }),
  });
  const outBytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const c of chunks) {
    outBytes.set(c, offset);
    offset += c.length;
  }
  return { code, out: dec.decode(outBytes), outBytes, err, files };
}

describe('brief examples', () => {
  it('encodes a flag value, and stdin via -', async () => {
    expect(await run(['codec', 'encode', '--codec', 'base64', '--text', 'hi'])).toMatchObject({
      code: 0,
      out: 'aGk=\n',
    });
    expect(await run(['codec', 'encode', '--codec', 'base64', '--text', '-'], { stdin: 'hi' })).toMatchObject({
      code: 0,
      out: 'aGk=\n',
    });
  });

  it('runs an alias that supplies its params', async () => {
    expect(await run(['url-encoder', '--text', 'a b'])).toMatchObject({ code: 0, out: 'a%20b\n' });
  });

  it('reads a bytes field from @file and writes binary output with --out', async () => {
    expect(await run(['file-base64', 'encode', '--data', '@/x.png'], { files: { '/x.png': PNG } })).toMatchObject({
      code: 0,
      out: 'iVBORw==\n',
    });
    const d = await run(['file-base64', 'decode', '--text', 'iVBORw==', '--out', '/y.bin']);
    expect(d.files['/y.bin']).toEqual(PNG);
    expect(d.out).toBe('');
  });

  it('refuses a mode that only works in the web app, and still runs a mode that has an API', async () => {
    expect(await run(['fx', 'web-only'])).toEqual(
      expect.objectContaining({
        code: 2,
        out: '',
        err: 'error [browser-only]: This mode only works in the web app.\n',
      }),
    );
    expect(await run(['stopwatch', 'run'], { registry: realRegistry })).toMatchObject({
      code: 2,
      err: expect.stringContaining('[browser-only]') as unknown,
    });
    expect(await run(['chronometer'], { registry: realRegistry })).toMatchObject({ code: 2, out: '' });
    expect(await run(['codec', 'encode', '--codec', 'base64', '--text', 'hi'])).toMatchObject({ code: 0 });
  });

  it('still shows the help of a mode that only works in the web app', async () => {
    expect(await run(['fx', 'web-only', '--help'])).toMatchObject({ code: 0, err: '' });
  });

  describe('a mode that only works in the web app is marked, with one wording everywhere', () => {
    const NOTE = '(web app only)';

    it('marks it in the tool help, the missing-mode message and the list, and leaves other modes unmarked', async () => {
      const help = await run(['fx', '--help']);
      expect(help.out).toContain(`  web-only  Exists only in the web app ${NOTE}`);
      expect(help.out).not.toMatch(/ {2}echo .*web app only/);

      const missing = await run(['fx']);
      expect(missing.err).toContain(`web-only ${NOTE}`);
      expect(missing.err).not.toMatch(/echo \(web app only\)/);

      const listed = await run(['list'], { registry: fixtureRegistry });
      expect(listed.out).toContain(`  web-only  Exists only in the web app ${NOTE}`);
    });

    it('marks it in the help of the mode itself', async () => {
      const r = await run(['fx', 'web-only', '--help']);
      expect(r.code).toBe(0);
      expect(r.out).toContain(`tooly fx web-only: Exists only in the web app ${NOTE}`);
      expect(r.out).toContain('The CLI cannot run this mode');
      expect((await run(['fx', 'echo', '--help'])).out).not.toContain('web app only');
    });

    it('marks the real stopwatch and keeps `list --json` unchanged apart from its api field', async () => {
      const real = await run(['stopwatch', 'run', '--help'], { registry: realRegistry });
      expect(real.out).toContain(`tooly stopwatch run: `);
      expect(real.out).toContain(NOTE);
      expect((await run(['chronometer', '--help'], { registry: realRegistry })).out).toContain(NOTE);
      const json = JSON.parse((await run(['list', '--json'], { registry: realRegistry })).out) as Array<{
        slug: string;
        modes: Array<Record<string, unknown>>;
      }>;
      expect(json.find((t) => t.slug === 'stopwatch')?.modes[0]).toMatchObject({ id: 'run', api: false });
      expect(JSON.stringify(json)).not.toContain('web app only');
    });
  });

  it('exits 2 for a value the schema rejects', async () => {
    expect((await run(['codec', 'encode', '--codec', 'rot13', '--text', 'x'])).code).toBe(2);
  });

  it('exits 3 with the stable code for a ToolError', async () => {
    expect(await run(['codec', 'decode', '--codec', 'base64', '--text', 'a$b'])).toMatchObject({
      code: 3,
      out: '',
      err: expect.stringContaining('[invalid-base64]') as unknown,
    });
  });

  it('exits 2 for an unknown tool', async () => {
    const r = await run(['nope', 'x']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('error [unknown-tool]');
    expect(r.err).toContain('tooly list');
    expect(r.out).toBe('');
  });

  it('lists flags with allowed values in --help', async () => {
    const r = await run(['codec', 'encode', '--help']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/--codec .*base64url/s);
  });

  it('lists tools in list --json', async () => {
    const r = await run(['list', '--json']);
    expect((JSON.parse(r.out) as Array<{ slug: string }>).map((t) => t.slug)).toContain('dns-lookup');
  });
});

describe('contract: --json <example> --json-output equals mode.run(example)', () => {
  // Same rules the CLI documents: bytes as standard Base64, bigint as a decimal string.
  const serialise = (value: unknown) =>
    JSON.stringify(
      value,
      (_key, item: unknown) =>
        item instanceof Uint8Array
          ? Buffer.from(item).toString('base64')
          : typeof item === 'bigint'
            ? item.toString()
            : item,
      2,
    ) + '\n';
  const toJsonForm = (value: unknown): unknown => {
    if (value instanceof Uint8Array) return Buffer.from(value).toString('base64');
    if (Array.isArray(value)) return value.map(toJsonForm);
    if (typeof value === 'object' && value !== null) {
      return Object.fromEntries(Object.entries(value).map(([k, item]) => [k, toJsonForm(item)]));
    }
    return value;
  };
  const dns: DnsResolver = { resolve: (name, type) => Promise.resolve([`${type}:${name}`]) };
  // A mode that ignores Deps (RSA key generation uses WebCrypto's own entropy) gives a different result on every run,
  // so it can only be checked for shape. Every other mode is compared byte for byte. The server contract test
  // (`EXPECTED_RELAXED` in apps/server/src/test/contract.test.ts) relaxes more modes: its heavy modes run in the
  // worker pool with real randomness, while this test injects fixed deps in-process.
  const RANDOM_OUTPUT = new Set(['key-pair generate']);

  it('covers every mode of milestone 2D exactly, and leaves out the stopwatch', () => {
    const names = realRegistry.apiModes().map(({ tool, mode }) => `${tool.slug} ${mode.id}`);
    expect(names).not.toContain('stopwatch run');
    expect(RANDOM_OUTPUT).toEqual(new Set(['key-pair generate']));
    for (const slug of [
      'date-time',
      'cron',
      'eta',
      'units',
      'base',
      'roman',
      'math',
      'iban',
      'email-normalize',
      'phone',
    ]) {
      const modes = realRegistry.getTool(slug)?.modes ?? [];
      expect(modes.length, slug).toBeGreaterThan(0);
      for (const mode of modes) expect(names).toContain(`${slug} ${mode.id}`);
    }
  });

  it('covers every API mode of milestone 2E exactly, and the CLI refuses each of the six browser-only ones', async () => {
    const names = realRegistry.apiModes().map(({ tool, mode }) => `${tool.slug} ${mode.id}`);
    for (const slug of [
      'url',
      'user-agent',
      'meta-tags',
      'http-status',
      'mime',
      'safelink',
      'basic-auth',
      'markdown',
      'qr',
      'color',
      'svg-placeholder',
      'containers',
      'chmod',
      'git-cheat-sheet',
    ]) {
      const modes = realRegistry.getTool(slug)?.modes ?? [];
      expect(modes.length, slug).toBeGreaterThan(0);
      for (const mode of modes) expect(names).toContain(`${slug} ${mode.id}`);
    }
    const browserOnly = [
      ['keycode', 'watch'],
      ['device-info', 'show'],
      ['emoji', 'search'],
      ['benchmark', 'build'],
      ['rich-text', 'edit'],
      ['camera', 'record'],
    ] as const;
    for (const [slug, id] of browserOnly) {
      expect(names, `${slug} ${id} has no API`).not.toContain(`${slug} ${id}`);
      expect(await run([slug, id], { registry: realRegistry }), `${slug} ${id}`).toMatchObject({
        code: 2,
        out: '',
        err: expect.stringContaining('[browser-only]') as unknown,
      });
    }
  });

  for (const { tool, mode } of realRegistry.apiModes()) {
    it(`${tool.slug} ${mode.id}`, async () => {
      const deps = createFixedDeps({ dns });
      if (RANDOM_OUTPUT.has(`${tool.slug} ${mode.id}`)) {
        const argv = [tool.slug, mode.id, '--json', JSON.stringify(toJsonForm(mode.example)), '--json-output'];
        const r = await run(argv, { registry: realRegistry, dns });
        expect(r.err).toBe('');
        expect(r.code).toBe(0);
        const parsed: unknown = JSON.parse(r.out);
        expect(v.safeParse(mode.output, parsed).success).toBe(true);
        expect(parsed).toMatchObject({
          publicKey: expect.stringMatching(/^-----BEGIN PUBLIC KEY-----\n/) as unknown,
          privateKey: expect.stringMatching(/^-----BEGIN PRIVATE KEY-----\n/) as unknown,
        });
        // A listed mode must really be random, so a deterministic mode cannot hide in this set.
        const again = await run(argv, { registry: realRegistry, dns });
        expect(again.out).not.toBe(r.out);
        return;
      }
      const expected = serialise(await mode.run(v.parse(mode.input, mode.example), deps));
      const argv = [tool.slug, mode.id, '--json', JSON.stringify(toJsonForm(mode.example)), '--json-output'];
      const r = await run(argv, { registry: realRegistry, dns });
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
      expect(r.out).toBe(expected);
    });
  }
});

describe('command resolution', () => {
  it('prints usage for no arguments, --help and help', async () => {
    for (const argv of [[], ['--help'], ['help']]) {
      const r = await run(argv);
      expect(r, argv.join(' ')).toMatchObject({ code: 0, err: '' });
      expect(r.out).toContain('tooly list');
      expect(r.out).toContain('--json-output');
    }
  });

  it('prints the package version', async () => {
    expect(await run(['--version'])).toMatchObject({ code: 0, out: `${pkg.version}\n` });
  });

  it('lists the modes of a tool for `tooly <tool> --help`', async () => {
    const r = await run(['codec', '--help']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/encode/);
    expect(r.out).toMatch(/decode/);
  });

  it('asks for a mode when a tool is given alone, and rejects an unknown mode', async () => {
    const missing = await run(['codec']);
    expect(missing.code).toBe(2);
    expect(missing.err).toContain('encode');
    const unknown = await run(['codec', 'frobnicate']);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('[unknown-mode]');
  });

  it('expects no mode positional after an alias', async () => {
    expect((await run(['url-encoder', 'encode', '--text', 'a b'])).code).toBe(2);
  });
});

describe('aliases and flag precedence', () => {
  it('lets explicit flags override alias params', async () => {
    expect(await run(['url-encoder', '--codec', 'base64', '--text', 'hi'])).toMatchObject({ out: 'aGk=\n' });
  });

  it('lets --json override alias params and flags override --json', async () => {
    const r = await run(['fx-five', '--json', '{"n":7,"label":"j"}', '--label', 'f']);
    expect(JSON.parse(r.out)).toEqual({ n: 7, flag: true, tags: [], label: 'f' });
  });

  it('keeps alias params when nothing overrides them', async () => {
    expect(JSON.parse((await run(['fx-five'])).out)).toEqual({ n: 5, flag: true, tags: [] });
  });

  it('merges --json under explicit flags', async () => {
    const r = await run(['fx', 'echo', '--json', '{"n":1,"label":"from-json"}', '--n', '2']);
    expect(JSON.parse(r.out)).toEqual({ n: 2, flag: false, tags: [], label: 'from-json' });
  });

  it('rejects --json that is not an object', async () => {
    const r = await run(['fx', 'echo', '--json', '[1]']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('--json');
  });

  it('accepts --json - and --json @file', async () => {
    expect(JSON.parse((await run(['fx', 'echo', '--json', '-'], { stdin: '{"n":3}' })).out)).toMatchObject({ n: 3 });
    const r = await run(['fx', 'echo', '--json', '@/in.json'], { files: { '/in.json': enc.encode('{"n":4}') } });
    expect(JSON.parse(r.out)).toMatchObject({ n: 4 });
  });
});

describe('flag types', () => {
  it('coerces numbers and rejects non-numbers through the schema', async () => {
    expect(JSON.parse((await run(['fx', 'echo', '--n', '2.5'])).out)).toMatchObject({ n: 2.5 });
    const bad = await run(['fx', 'echo', '--n', 'abc']);
    expect(bad.code).toBe(2);
    expect(bad.err).toContain('--n:');
  });

  it('supports --flag, --flag true|false and --no-flag', async () => {
    const flag = async (...args: string[]) =>
      (JSON.parse((await run(['fx', 'echo', '--n', '1', ...args])).out) as { flag: boolean }).flag;
    expect(await flag('--flag')).toBe(true);
    expect(await flag('--flag', 'true')).toBe(true);
    expect(await flag('--flag', 'false')).toBe(false);
    expect(await flag('--no-flag')).toBe(false);
    expect(await flag()).toBe(false);
  });

  it('takes arrays comma-separated or as a repeated flag', async () => {
    const tags = async (...args: string[]) =>
      (JSON.parse((await run(['fx', 'echo', '--n', '1', ...args])).out) as { tags: string[] }).tags;
    expect(await tags('--tags', 'a,b')).toEqual(['a', 'b']);
    expect(await tags('--tags', 'a', '--tags', 'b')).toEqual(['a', 'b']);
    const dns = await run(['dns-lookup', 'lookup', '--name', 'example.com', '--types', 'A,MX'], {
      registry: realRegistry,
      dns: { resolve: (_n, t) => Promise.resolve([t]) },
    });
    expect(JSON.parse(dns.out)).toMatchObject({ results: [{ type: 'A' }, { type: 'MX' }] });
  });

  it('takes objects as JSON strings', async () => {
    const r = await run(['fx', 'echo', '--n', '1', '--meta', '{"a":"b"}']);
    expect(JSON.parse(r.out)).toMatchObject({ meta: { a: 'b' } });
    expect((await run(['fx', 'echo', '--n', '1', '--meta', '{oops'])).code).toBe(2);
  });

  it('rejects a repeated single-valued flag', async () => {
    const r = await run(['fx', 'echo', '--n', '1', '--n', '2']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('--n');
  });

  it('rejects unknown flags and stray arguments, naming the flag but never a value', async () => {
    const unknown = await run(['codec', 'encode', '--bogus', 'SECRETVALUE']);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('--bogus');
    expect(unknown.err).not.toContain('SECRETVALUE');
    const stray = await run(['codec', 'encode', 'SECRETVALUE']);
    expect(stray.code).toBe(2);
    expect(stray.err).not.toContain('SECRETVALUE');
    const missingValue = await run(['codec', 'encode', '--text']);
    expect(missingValue.code).toBe(2);
  });

  it('lists every missing or invalid field on its own line', async () => {
    const r = await run(['codec', 'encode']);
    expect(r.code).toBe(2);
    expect(r.out).toBe('');
    const lines = r.err.trimEnd().split('\n');
    expect(lines[0]).toMatch(/^error \[invalid-input\]: /);
    expect(lines.slice(1).some((l) => l.startsWith('  --codec: '))).toBe(true);
    expect(lines.slice(1).some((l) => l.startsWith('  --text: '))).toBe(true);
  });

  it('caps the issue list at 20 lines', async () => {
    const many = createRegistry([
      defineTool({
        slug: 'many',
        name: 'Many',
        description: 'x',
        category: 'text',
        keywords: [],
        aliases: [],
        modes: [
          defineMode({
            id: 'run',
            title: 'Run',
            input: v.object(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`f${String(i)}`, v.string()]))),
            output: v.object({}),
            runsOn: 'browser',
            example: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`f${String(i)}`, 'x'])),
            run: () => ({}),
          }),
        ],
      }),
    ]);
    const r = await run(['many', 'run'], { registry: many });
    expect(
      r.err
        .trimEnd()
        .split('\n')
        .filter((l) => l.startsWith('  --')),
    ).toHaveLength(20);
  });
});

describe('value sources', () => {
  it('reads a text field from a file as UTF-8', async () => {
    const r = await run(['codec', 'encode', '--codec', 'base64', '--text', '@/t.txt'], {
      files: { '/t.txt': enc.encode('hi') },
    });
    expect(r).toMatchObject({ code: 0, out: 'aGk=\n' });
  });

  it('reads a bytes field from stdin as raw bytes', async () => {
    const r = await run(['file-base64', 'encode', '--data', '-'], { stdin: PNG });
    expect(r).toMatchObject({ code: 0, out: 'iVBORw==\n' });
  });

  it('allows only one field to read stdin', async () => {
    const r = await run(['fx', 'two', '--a', '-', '--b', '-'], { stdin: 'x' });
    expect(r.code).toBe(2);
    expect(r.err).toContain('stdin');
    expect(r.out).toBe('');
  });

  it('treats @@x as the literal @x and an empty value as the empty string', async () => {
    expect(await run(['fx', 'two', '--a', '@@x', '--b', ''])).toMatchObject({ code: 0, out: '@x|\n' });
  });

  it('rejects invalid UTF-8 in a text field, from a file or stdin', async () => {
    const bad = new Uint8Array([0xff, 0xfe]);
    const fromFile = await run(['fx', 'two', '--a', '@/b', '--b', 'x'], { files: { '/b': bad } });
    expect(fromFile.code).toBe(2);
    expect(fromFile.err).toContain('--a');
    expect(fromFile.err).toContain('UTF-8');
    expect((await run(['fx', 'two', '--a', '-', '--b', 'x'], { stdin: bad })).code).toBe(2);
  });

  it('rejects a plain value for a bytes field', async () => {
    const r = await run(['file-base64', 'encode', '--data', 'plain']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('binary field: use @file or -');
    expect(r.err).not.toContain('plain');
  });

  it('reports a missing file without echoing anything but the flag', async () => {
    const r = await run(['fx', 'two', '--a', '@/nope', '--b', 'x']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('--a');
  });

  it('rejects stdin and file input above the cap before the schema sees it', async () => {
    const stdin = await run(['codec', 'encode', '--codec', 'base64', '--text', '-'], {
      stdin: '123456',
      maxInputBytes: 5,
    });
    expect(stdin.code).toBe(2);
    expect(stdin.err).toContain('--text');
    const file = await run(['codec', 'encode', '--codec', 'base64', '--text', '@/f'], {
      files: { '/f': enc.encode('123456') },
      maxInputBytes: 5,
    });
    expect(file.code).toBe(2);
    const ok = await run(['codec', 'encode', '--codec', 'base64', '--text', '-'], { stdin: '12345', maxInputBytes: 5 });
    expect(ok.code).toBe(0);
  });
});

describe('output rules', () => {
  it('adds exactly one trailing newline to a lone text field', async () => {
    expect((await run(['fx', 'quiet'])).out).toBe('line\n');
    expect((await run(['codec', 'encode', '--codec', 'base64', '--text', ''])).out).toBe('\n');
  });

  it('prints other output as 2-space JSON with a trailing newline', async () => {
    const r = await run(['fx', 'echo', '--n', '1']);
    expect(r.out).toBe(`${JSON.stringify({ n: 1, flag: false, tags: [] }, null, 2)}\n`);
  });

  it('writes binary output to stdout without --out and drops the other fields', async () => {
    const r = await run(['file-base64', 'decode', '--text', 'data:image/png;base64,iVBORw==']);
    expect(r.code).toBe(0);
    expect(r.outBytes).toEqual(PNG);
    expect(r.err).toBe('');
  });

  it('prints the other binary-output fields to stderr when --out is used', async () => {
    const r = await run(['file-base64', 'decode', '--text', 'data:image/png;base64,iVBORw==', '--out', '/y']);
    expect(r.files['/y']).toEqual(PNG);
    expect(r.err).toContain('mime: image/png');
    expect(r.out).toBe('');
  });

  it('refuses raw binary on a terminal', async () => {
    const r = await run(['file-base64', 'decode', '--text', 'iVBORw=='], { tty: true });
    expect(r.code).toBe(2);
    expect(r.err).toContain('binary output: use --out <path> or redirect stdout');
    expect(r.out).toBe('');
    const withOut = await run(['file-base64', 'decode', '--text', 'iVBORw==', '--out', '/y'], { tty: true });
    expect(withOut.code).toBe(0);
  });

  it('writes text and JSON to --out on non-binary modes', async () => {
    const text = await run(['codec', 'encode', '--codec', 'base64', '--text', 'hi', '--out', '/o.txt']);
    expect(text.out).toBe('');
    expect(dec.decode(text.files['/o.txt'])).toBe('aGk=\n');
    const json = await run(['fx', 'echo', '--n', '1', '--out', '/o.json']);
    expect(JSON.parse(dec.decode(json.files['/o.json']))).toMatchObject({ n: 1 });
  });

  it('prints bytes as Base64 and bigint as decimal strings with --json-output', async () => {
    const r = await run(['fx', 'big', '--json-output']);
    expect(JSON.parse(r.out)).toEqual({ n: '12345678901234567890', data: 'iVBORw==' });
    const text = await run(['codec', 'encode', '--codec', 'base64', '--text', 'hi', '--json-output']);
    expect(JSON.parse(text.out)).toEqual({ text: 'aGk=' });
    const file = await run(['file-base64', 'decode', '--text', 'iVBORw==', '--json-output'], { tty: true });
    expect(file.code).toBe(0);
    expect(JSON.parse(file.out)).toMatchObject({ data: 'iVBORw==' });
  });

  it('prints bigint and bytes as JSON even without --json-output', async () => {
    const r = await run(['fx', 'big']);
    expect(JSON.parse(r.out)).toEqual({ n: '12345678901234567890', data: 'iVBORw==' });
  });
});

describe('errors', () => {
  it('maps a ToolError to exit 3 and prints nothing on stdout', async () => {
    const r = await run(['codec', 'decode', '--codec', 'base64', '--text', 'a$b']);
    expect(r.code).toBe(3);
    expect(r.out).toBe('');
    expect(r.err).toMatch(/^error \[invalid-base64\]: .+\n$/);
  });

  it('reports an unexpected exception as error [internal] without a stack', async () => {
    const r = await run(['fx', 'boom']);
    expect(r.code).toBe(1);
    expect(r.out).toBe('');
    expect(r.err).toBe('error [internal]: kaboom\n');
  });

  it('adds the stack with --debug', async () => {
    const r = await run(['fx', 'boom', '--debug']);
    expect(r.code).toBe(1);
    expect(r.err).toContain('error [internal]: kaboom');
    expect(r.err).toMatch(/\n\s+at /);
  });

  it('reports a failing writeFile as internal', async () => {
    const io: CliIo = {
      stdin: () => Promise.resolve(new Uint8Array()),
      stdout: () => undefined,
      stderr: () => undefined,
      readFile: () => Promise.resolve(new Uint8Array()),
      writeFile: () => Promise.reject(new Error('disk full')),
      stdoutIsTTY: false,
    };
    const code = await runCli(['codec', 'encode', '--codec', 'base64', '--text', 'x', '--out', '/o'], {
      registry: fixtureRegistry,
      deps: createFixedDeps(),
      io,
    });
    expect(code).toBe(1);
  });

  it('does not echo input values in validation messages of secret fields', async () => {
    const r = await run(['fx', 'vault', '--token', 'hunter2hunter2']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('--token');
    expect(r.err).not.toContain('hunter2');
  });

  it('exposes ToolError for tool authors', () => {
    expect(new ToolError('x', 'y').code).toBe('x');
  });
});

describe('list', () => {
  it('prints one line per tool followed by its indented modes', async () => {
    const r = await run(['list'], { registry: realRegistry });
    expect(r.code).toBe(0);
    const lines = r.out.split('\n');
    const codec = lines.findIndex((l) => l.startsWith('codec  Codec — '));
    expect(codec).toBeGreaterThanOrEqual(0);
    expect(lines[codec + 1]).toBe('  encode  Encode');
    expect(r.out).toContain('  lookup  Lookup (server)');
  });

  it('prints the documented JSON shape', async () => {
    const r = await run(['list', '--json'], { registry: realRegistry });
    const tools = JSON.parse(r.out) as Array<Record<string, unknown>>;
    const codec = tools.find((t) => t['slug'] === 'codec');
    expect(codec).toMatchObject({
      slug: 'codec',
      name: 'Codec',
      category: 'encode',
      aliases: expect.arrayContaining(['url-encoder']) as unknown,
      modes: [
        { id: 'encode', title: 'Encode', runsOn: 'browser', api: true, secret: false },
        { id: 'decode', title: 'Decode', runsOn: 'browser', api: true, secret: false },
      ],
    });
    expect(Object.keys(codec ?? {}).sort()).toEqual(['aliases', 'category', 'description', 'modes', 'name', 'slug']);
  });
});

describe('help', () => {
  it('describes type, default, requirement and the @ / - conventions', async () => {
    const r = await run(['fx', 'echo', '--help']);
    expect(r.out).toMatch(/--n .*number/);
    expect(r.out).toMatch(/--flag .*boolean.*default: false/s);
    expect(r.out).toMatch(/--tags .*comma/s);
    expect(r.out).toMatch(/--meta .*JSON/s);
    expect(r.out).toContain('--json');
    expect(r.out).toContain('--out');
    expect(r.out).toContain('@@');
    expect(r.out).toContain('--json-output');
  });

  it('marks bytes fields as files', async () => {
    const r = await run(['file-base64', 'encode', '--help']);
    expect(r.out).toMatch(/--data .*(file|binary)/is);
  });

  it('warns about command-line secrets for secret modes and secret-named fields', async () => {
    const warning = 'Prefer @file or - for this value: command-line arguments are visible to other users.';
    expect((await run(['fx', 'vault', '--help'])).out).toContain(warning);
    expect((await run(['fx', 'plain', '--help'])).out).toContain(warning);
    expect((await run(['codec', 'encode', '--help'])).out).not.toContain(warning);
  });

  it('states that server-side modes make network requests', async () => {
    const r = await run(['dns-lookup', 'lookup', '--help'], { registry: realRegistry });
    expect(r.out).toContain('This mode makes network requests from your machine.');
    expect((await run(['codec', 'encode', '--help'])).out).not.toContain('network requests');
  });

  it('shows an alias with its default params', async () => {
    const r = await run(['url-encoder', '--help']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('codec=url');
  });

  it('runs server-side modes locally with the injected resolver', async () => {
    const r = await run(['dns-lookup', 'lookup', '--name', 'example.com', '--types', 'A'], {
      registry: realRegistry,
      dns: { resolve: () => Promise.resolve(['192.0.2.1']) },
    });
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ results: [{ type: 'A', records: ['192.0.2.1'] }] });
  });
});

describe('every registered field is reachable as a flag', () => {
  it('has no field that collides with a reserved flag', () => {
    const reserved = new Set(['json', 'out', 'json-output', 'help', 'debug']);
    for (const { tool, mode } of fixtureRegistry.apiModes()) {
      const entries = (mode.input as unknown as { entries?: Record<string, unknown> }).entries ?? {};
      for (const name of Object.keys(entries)) {
        expect(reserved.has(name), `${tool.slug}/${mode.id}.${name}`).toBe(false);
      }
    }
  });
});

describe('validation messages never echo input values', () => {
  it('prints no received value for non-secret fields', async () => {
    const enumField = await run(['codec', 'encode', '--codec', 'rot13', '--text', 'SECRETVAL']);
    expect(enumField.code).toBe(2);
    expect(enumField.err).not.toContain('rot13');
    expect(enumField.err).not.toContain('SECRETVAL');
    expect(enumField.err).toContain('  --codec: expected one of base64, base64url');
    const wrongType = await run(['codec', 'encode', '--codec', 'base64', '--json', '{"text":5}']);
    expect(wrongType.err).toContain('  --text: expected a string');
    expect(wrongType.err).not.toMatch(/\b5\b/);
    const bound = await run(['fx', 'lines', '--count', '99']);
    expect(bound.err).toContain('  --count: ');
    expect(bound.err).not.toContain('99');
    const missing = await run(['codec', 'encode']);
    expect(missing.err).toContain('  --text: is required');
  });

  it('keeps the schema author static message for custom checks', async () => {
    const r = await run(['file-base64', 'encode', '--data', '@/big'], {
      files: { '/big': new Uint8Array(1_048_577) },
    });
    expect(r.code).toBe(2);
    expect(r.err).toContain('The file must not be larger than 1,048,576 bytes');
  });

  it('prints no marker from a wrong-typed field of jwt sign and names the fields', async () => {
    const marker = 'MARKER-7f3a-SECRET';
    const json = JSON.stringify({ payload: `${marker}-as-string`, key: { k: marker }, alg: marker });
    const r = await run(['jwt', 'sign', '--json', json], { registry: realRegistry });
    expect(r.code).toBe(2);
    expect(r.err).not.toContain(marker);
    expect(r.err).toContain('  --payload: expected an object');
    expect(r.err).toContain('  --key: expected a string');
    expect(r.err).toContain('  --alg: expected one of HS256');
  });

  it('still prints nothing of a secret value', async () => {
    const r = await run(['fx', 'vault', '--token', 'hunter2hunter2']);
    expect(r.err).not.toContain('hunter2');
    expect(r.err).toContain('--token');
  });

  const SENTINEL = 'SENTINEL-VALUE-1234';
  for (const { tool, mode } of realRegistry.apiModes()) {
    const entries = (mode.input as unknown as { entries: Record<string, unknown> }).entries;
    for (const field of Object.keys(entries)) {
      it(`${tool.slug} ${mode.id}.${field}: a sentinel never reaches stderr`, async () => {
        const example = mode.example as Record<string, unknown>;
        const json = JSON.stringify({ ...(toJsonForm(example) as Record<string, unknown>), [field]: SENTINEL });
        const viaJson = await run([tool.slug, mode.id, '--json', json], { registry: realRegistry });
        expect(viaJson.err).not.toContain(SENTINEL);
        const viaFlag = await run(
          [tool.slug, mode.id, '--json', JSON.stringify(toJsonForm(example)), `--${field}`, SENTINEL],
          {
            registry: realRegistry,
          },
        );
        expect(viaFlag.err).not.toContain(SENTINEL);
      });
    }
  }

  function toJsonForm(value: unknown): unknown {
    if (value instanceof Uint8Array) return Buffer.from(value).toString('base64');
    if (Array.isArray(value)) return value.map(toJsonForm);
    if (typeof value === 'object' && value !== null) {
      return Object.fromEntries(Object.entries(value).map(([k, item]) => [k, toJsonForm(item)]));
    }
    return value;
  }
});

describe('values that start with a dash', () => {
  it('takes a dash-led token as the value unless it is a known flag', async () => {
    expect(JSON.parse((await run(['fx', 'echo', '--n', '-5'])).out)).toMatchObject({ n: -5 });
    expect(await run(['codec', 'encode', '--codec', 'base64', '--text', '-x'])).toMatchObject({ out: 'LXg=\n' });
    expect(await run(['codec', 'encode', '--codec', 'base64', '--text=-x'])).toMatchObject({ out: 'LXg=\n' });
    expect(await run(['codec', 'encode', '--codec', 'base64', '--text=--x'])).toMatchObject({ out: 'LS14\n' });
    expect(await run(['codec', 'encode', '--codec', 'base64', '--text', '--x'])).toMatchObject({ out: 'LS14\n' });
  });

  it('works for the global value options too', async () => {
    const r = await run(['fx', 'echo', '--n', '1', '--out', '-o.json']);
    expect(r.code).toBe(0);
    expect(r.files['-o.json']).toBeDefined();
  });

  it('refuses a known flag as a value and suggests the = form', async () => {
    const r = await run(['codec', 'encode', '--codec', 'base64', '--text', '--help']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('--text');
    expect(r.err).toContain('--text=<value>');
    expect(r.out).toBe('');
  });

  it('treats -- as the end of options and rejects what follows', async () => {
    const r = await run(['codec', 'encode', '--codec', 'base64', '--', '--text', 'x']);
    expect(r.code).toBe(2);
    expect(r.err).toContain('unexpected argument');
    expect(r.err).not.toContain('--text x');
    expect((await run(['codec', 'encode', '--codec', 'base64', '--text', 'x', '--'])).code).toBe(0);
  });

  it('documents both forms in --help', async () => {
    expect((await run(['codec', 'encode', '--help'])).out).toContain('--<field>=<value>');
  });
});

describe('output shapes', () => {
  it('prints a lone string field raw whatever its name', async () => {
    const r = await run(['fx', 'vault', '--token', 'x'.repeat(100)]);
    expect(r.out).toBe(`${'x'.repeat(100)}\n`);
  });

  it('prints a lone array of strings one element per line', async () => {
    expect((await run(['fx', 'lines'])).out).toBe('a\nb\n');
    expect((await run(['fx', 'lines', '--count', '-1'])).out).toBe('');
    expect((await run(['fx', 'lines', '--json-output'])).out).toBe(`${JSON.stringify({ ids: ['a', 'b'] }, null, 2)}\n`);
  });

  it('prints any other lone field as JSON', async () => {
    expect((await run(['fx', 'lone-number'])).out).toBe('{\n  "n": 7\n}\n');
  });

  it('prints one UUID per line for id generate', async () => {
    const r = await run(['id', 'generate', '--kind', 'uuid-v7'], { registry: realRegistry });
    expect(r.out).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}\n$/);
  });

  it('prints text normally when stdout is a terminal', async () => {
    expect(await run(['codec', 'encode', '--codec', 'base64', '--text', 'hi'], { tty: true })).toMatchObject({
      code: 0,
      out: 'aGk=\n',
    });
  });
});

describe('--debug is the parsed flag, not any argument', () => {
  it('shows no stack when --debug is only a flag value', async () => {
    const r = await run(['fx', 'boom', '--label=--debug']);
    expect(r.code).toBe(1);
    expect(r.err).toBe('error [internal]: kaboom\n');
  });
});

describe('edge cases', () => {
  it('rejects a bare @ and keeps @@@x as the literal @@x', async () => {
    const bare = await run(['fx', 'two', '--a', '@', '--b', 'x']);
    expect(bare.code).toBe(2);
    expect(await run(['fx', 'two', '--a', '@@@x', '--b', ''])).toMatchObject({ out: '@@x|\n' });
  });

  it('rejects an inline boolean value that is not a boolean', async () => {
    expect((await run(['fx', 'echo', '--n', '1', '--flag=maybe'])).code).toBe(2);
    expect((await run(['fx', 'echo', '--n', '1', '--flag', 'maybe'])).code).toBe(2);
  });

  it('refuses a registry where a tool slug equals an alias slug', () => {
    const clash = defineTool({ ...fixtureTool, slug: 'other', aliases: [{ slug: 'codec', mode: 'echo' }] });
    expect(() => createRegistry([...realRegistry.tools, clash])).toThrow(/collides with a tool slug/);
  });
});

describe('pdf-signature check', () => {
  const example = (realRegistry.getMode('pdf-signature', 'check')?.mode.example as { data: Uint8Array }).data;
  const check = (file: Uint8Array) =>
    run(['pdf-signature', 'check', '--data', '@/doc.pdf'], { files: { '/doc.pdf': file }, registry: realRegistry });

  it('prints the report of an intact file and exits 0', async () => {
    const r = await check(example);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({
      signatureCount: 1,
      summary: 'all-intact',
      signatures: [{ status: 'intact', signer: 'CN=Tooly Test Signer' }],
    });
  });

  // A changed file is what the tool reports on, not a failure of the command.
  it('prints the report of a tampered file and exits 0', async () => {
    const tampered = example.slice();
    tampered[20] = (tampered[20] as number) ^ 0x01;
    const r = await check(tampered);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ summary: 'problems', signatures: [{ status: 'digest-mismatch' }] });
  });

  it('exits non-zero with not-a-pdf for a file that is not a PDF', async () => {
    const r = await check(enc.encode('just some text'));
    expect(r).toMatchObject({ code: 3, out: '' });
    expect(r.err).toContain('[not-a-pdf]');
  });
});
