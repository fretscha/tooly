import { ToolError } from '@tooly/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registry as realRegistry } from '@tooly/tools';
import { createWorkerPool, type WorkerPool } from '../worker/pool.ts';
import { FIXTURE_REGISTRY_MODULE } from './fixtures/module.ts';
import { buildApp } from './helpers.ts';

let pool: WorkerPool;
const never = new AbortController().signal;

beforeAll(() => {
  pool = createWorkerPool({ registryModule: FIXTURE_REGISTRY_MODULE, maxThreads: 2 });
});
afterAll(async () => {
  await pool.close();
});

describe('worker pool', () => {
  it('carries Uint8Array and bigint through the thread in both directions', async () => {
    const input = { data: new Uint8Array([1, 2, 255]), big: 2n ** 70n, n: 7 };
    const output = (await pool.run('fixture', 'echo-heavy', input, never)) as typeof input;
    expect(output.data).toBeInstanceOf(Uint8Array);
    expect(output.data).toEqual(input.data);
    expect(output.big).toBe(2n ** 70n);
    expect(output.n).toBe(7);
  });

  it('rethrows a ToolError with code and field but without its cause', async () => {
    const error = await pool.run('fixture', 'tool-fail', {}, never).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ToolError);
    expect(error).toMatchObject({ code: 'bad-thing', message: 'SENTINEL-TOOLERR-MSG', field: 'thing' });
    expect((error as ToolError).cause).toBeUndefined();
  });

  it('reports any other error as a plain Error carrying message and stack', async () => {
    const error = await pool.run('fixture', 'boom', {}, never).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(ToolError);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('SENTINEL-INTERNAL');
    expect((error as Error).stack).toContain('registry.ts');
    expect((error as Error).cause).toBeUndefined();
  });

  it('refuses an oversized result inside the worker', async () => {
    const error = await pool.run('fixture', 'fill', { n: 100 }, never, { maxOutputBytes: 50 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ToolError);
    expect((error as ToolError).code).toBe('output-too-large');
  });

  it('terminates a busy thread when the signal aborts and stays usable', async () => {
    const aborted = pool.run('fixture', 'spin', {}, AbortSignal.timeout(300));
    await expect(aborted).rejects.toBeInstanceOf(Error);
    expect(await pool.run('fixture', 'echo-heavy', { n: 1 }, never)).toEqual({ n: 1 });
  });

  it('survives a worker that exhausts its memory limit', async () => {
    const crashed = pool.run('fixture', 'oom', {}, AbortSignal.timeout(30_000));
    await expect(crashed).rejects.toBeInstanceOf(Error);
    expect(await pool.run('fixture', 'echo-heavy', { n: 2 }, never)).toEqual({ n: 2 });
  }, 40_000);

  describe('YAML documents with very many values', () => {
    const convert = (from: string, to: string, text: string): Promise<unknown> =>
      pool.run('format', 'convert', { from, to, text, indent: 0 }, AbortSignal.timeout(60_000));

    it('refuses a long YAML list as a ToolError instead of exhausting the worker heap', async () => {
      const error = await convert('yaml', 'json', '- 1\n'.repeat(400_000)).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ToolError);
      expect(error).toMatchObject({ code: 'invalid-yaml' });
    }, 70_000);

    // Every `- ` opens a sequence; at 300,000 tokens this input exhausted the 256 MB heap in convert and validate.
    const nested = ('- '.repeat(50) + '1\n').repeat(5_882);
    const TOO_MANY = 'The document has more than 150000 values and separators; split it';

    it('refuses a nested block sequence in convert as a ToolError instead of exhausting the worker heap', async () => {
      const error = await convert('yaml', 'json', nested).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ToolError);
      expect(error).toMatchObject({ code: 'invalid-yaml', message: TOO_MANY });
    }, 70_000);

    it('reports a nested block sequence in validate as invalid instead of exhausting the worker heap', async () => {
      const result = await pool.run(
        'format',
        'validate',
        { format: 'yaml', text: nested },
        AbortSignal.timeout(60_000),
      );
      expect(result).toEqual({ valid: false, errors: [{ message: TOO_MANY }] });
    }, 70_000);

    it('refuses a long JSON list written as YAML as a ToolError', async () => {
      const error = await convert('json', 'yaml', '[' + '0,'.repeat(399_999) + '0]').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ToolError);
      expect(error).toMatchObject({ code: 'output-too-large' });
    }, 70_000);
  });

  describe('YAML documents with an error per token', () => {
    // The yaml library raised one error object per token (or per bad escape in the last input), with a stack trace
    // and a code frame each; every one of these exhausted the 256 MB heap in convert and validate.
    const inputs: [string, string][] = [
      ['stray ]', ']\n'.repeat(149_999)],
      ['stray }', '}\n'.repeat(149_999)],
      ['anchored sequences', '- &x - &y - &z 1\n'.repeat(21_428)],
      ['bad escapes in one string', `"${'\\q'.repeat(499_998)}"`],
      // The costliest shape found: about 216 MB, so it also guards the headroom below the heap limit.
      ['chains of empty mapping values', `${': '.repeat(8).trimEnd()}\n`.repeat(18_749)],
    ];
    // MAX_ERRORS in core.
    const MAX_ERRORS = 20;

    it.each(inputs)(
      'refuses %s in convert as invalid-yaml',
      async (_name, text) => {
        const error = await pool
          .run('format', 'convert', { from: 'yaml', to: 'json', text, indent: 0 }, AbortSignal.timeout(60_000))
          .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ToolError);
        expect(error).toMatchObject({ code: 'invalid-yaml' });
        // Refused by the token limit, the input would never reach the composer and the test would prove nothing.
        expect((error as ToolError).message).not.toContain('values and separators');
      },
      70_000,
    );

    it.each(inputs)(
      'reports %s in validate as invalid',
      async (_name, text) => {
        const result = (await pool.run(
          'format',
          'validate',
          { format: 'yaml', text },
          AbortSignal.timeout(60_000),
        )) as { valid: boolean; errors: unknown[] };
        expect(result.valid).toBe(false);
        expect(result.errors.length).toBeGreaterThan(0);
        expect(result.errors.length).toBeLessThanOrEqual(MAX_ERRORS);
      },
      70_000,
    );
  });

  describe('YAML documents with very many mapping keys', () => {
    // Each `? :` is a mapping used as a key, so every one is a distinct key. The library compared each new key with
    // all the earlier ones: 50,000 lines took about 12 s, past the time limit.
    const text = '? :\n'.repeat(50_000);

    it('answers convert with a ToolError inside the time limit', async () => {
      const started = performance.now();
      const error = await pool
        .run('format', 'convert', { from: 'yaml', to: 'json', text, indent: 0 }, AbortSignal.timeout(5_000))
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ToolError);
      expect(error).toMatchObject({ code: 'unrepresentable-value' });
      expect(performance.now() - started).toBeLessThan(5_000);
    }, 70_000);

    it('answers validate with a verdict inside the time limit', async () => {
      const result = await pool.run('format', 'validate', { format: 'yaml', text }, AbortSignal.timeout(5_000));
      expect(result).toEqual({ valid: true, errors: [] });
    }, 70_000);
  });

  describe('YAML document markers', () => {
    it('refuses a quarter of a million document markers as a ToolError', async () => {
      const text = '---\n'.repeat(250_000);
      const error = await pool
        .run('format', 'convert', { from: 'yaml', to: 'json', text, indent: 0 }, AbortSignal.timeout(60_000))
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ToolError);
      expect(error).toMatchObject({ code: 'invalid-yaml' });
    }, 70_000);
  });

  describe('with a single thread', () => {
    it('dispatches a queued call after the running one is aborted', async () => {
      const single = createWorkerPool({ registryModule: FIXTURE_REGISTRY_MODULE, maxThreads: 1 });
      try {
        const spinning = single.run('fixture', 'spin', {}, AbortSignal.timeout(300)).catch((e: unknown) => e);
        const started = performance.now();
        const queued = single.run('fixture', 'echo-heavy', { n: 3 }, AbortSignal.timeout(8000));
        expect(await queued).toEqual({ n: 3 });
        expect(performance.now() - started).toBeLessThan(5000);
        expect(await spinning).toBeInstanceOf(Error);
      } finally {
        await single.close();
      }
    }, 15_000);

    it('does not strand queued calls behind crashed workers', async () => {
      const single = createWorkerPool({ registryModule: FIXTURE_REGISTRY_MODULE, maxThreads: 1 });
      try {
        const started = performance.now();
        const crashes = await Promise.all(
          Array.from({ length: 3 }, () =>
            single.run('fixture', 'oom', {}, AbortSignal.timeout(20_000)).then(
              () => 'ok',
              () => 'failed',
            ),
          ),
        );
        expect(crashes).toEqual(['failed', 'failed', 'failed']);
        expect(performance.now() - started).toBeLessThan(15_000);
        expect(await single.run('fixture', 'echo-heavy', { n: 4 }, AbortSignal.timeout(8000))).toEqual({ n: 4 });
      } finally {
        await single.close();
      }
    }, 40_000);
  });
});

describe('bcrypt on the real registry', () => {
  let real: WorkerPool;
  beforeAll(() => {
    real = createWorkerPool({ registryModule: '@tooly/tools', maxThreads: 2 });
  });
  afterAll(async () => {
    await real.close();
  });

  it('keeps the health route responsive while two cost-14 hashes run', async () => {
    const { request } = buildApp(real, {}, realRegistry);
    const run = () =>
      real.run('password-hash', 'hash', { password: 'correct horse', cost: 14 }, AbortSignal.timeout(60_000));
    const hashes = [run(), run()];
    // Let both hashes reach their threads before the probe, so the probe measures a busy pool.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const started = performance.now();
    const res = await request('/healthz');
    const elapsed = performance.now() - started;
    expect(res.status).toBe(200);
    expect(elapsed).toBeLessThan(200);
    await Promise.all(hashes);
  }, 30_000);

  it('refuses a verify with cost 31 quickly, as cost-too-high', async () => {
    const hash = `$2b$31$${'a'.repeat(53)}`;
    const started = performance.now();
    const error = await real
      .run('password-hash', 'verify', { password: 'x', hash }, AbortSignal.timeout(10_000))
      .catch((e: unknown) => e);
    const elapsed = performance.now() - started;
    expect(error).toBeInstanceOf(ToolError);
    expect(error).toMatchObject({ code: 'cost-too-high' });
    expect(elapsed).toBeLessThan(200);
  });
});

describe('password strength on the real registry', () => {
  let real: WorkerPool;
  beforeAll(() => {
    real = createWorkerPool({ registryModule: '@tooly/tools', maxThreads: 2 });
  });
  afterAll(async () => {
    await real.close();
  });

  // zxcvbn's check is synchronous and takes close to a second for these 256-character passwords.
  // One per thread: every thread is busy while the health route is probed, and no check waits behind another. A check
  // that queues spends part of the server's time limit waiting, which on a loaded CI runner ended in 503 timeouts.
  const SLOW = ['1'.repeat(256), 'p4$$w0rd'.repeat(32)];

  it('keeps the health route responsive while slow analyses run through the API', async () => {
    const { post, request } = buildApp(real, {}, realRegistry);
    // Loads the dictionaries wherever the mode runs, so the timed part measures the checks only.
    expect((await post('/api/v1/password-strength/analyse', { password: 'warm up' })).status).toBe(200);
    const started = performance.now();
    const calls = SLOW.map((password) => post('/api/v1/password-strength/analyse', { password }));
    // A blocked event loop fires this timer only after the checks: the probe then starts late.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const res = await request('/healthz');
    const elapsed = performance.now() - started;
    expect(res.status).toBe(200);
    expect(elapsed).toBeLessThan(300);
    expect((await Promise.all(calls)).map((r) => r.status)).toEqual([200, 200]);
  }, 30_000);
});

describe('ascii art on the real registry', () => {
  let real: WorkerPool;
  beforeAll(() => {
    real = createWorkerPool({ registryModule: '@tooly/tools', maxThreads: 2 });
  });
  afterAll(async () => {
    await real.close();
  });

  // The costliest text the mode accepts (words of 50 characters, font lean, width 20): about 0.4 s of figlet each.
  const WORST = { text: `${'/'.repeat(50)}\n`.repeat(10).slice(0, 500), font: 'lean', width: 20 };

  it('keeps the health route responsive while the costliest drawings run through the API', async () => {
    const { post, request } = buildApp(real, {}, realRegistry);
    expect((await post('/api/v1/ascii-art/draw', { text: 'warm up', font: 'lean', width: 20 })).status).toBe(200);
    let finished = 0;
    const calls = Array.from({ length: 4 }, () =>
      post('/api/v1/ascii-art/draw', WORST).then((res) => {
        finished += 1;
        return res;
      }),
    );
    // Order, not time: a blocked event loop could answer the probe only after the drawings had finished.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const res = await request('/healthz');
    expect(res.status).toBe(200);
    expect(finished, 'the drawings were still running when the health route answered').toBe(0);
    expect((await Promise.all(calls)).map((r) => r.status)).toEqual([200, 200, 200, 200]);
  }, 30_000);
});

describe('regex on the real registry', () => {
  // One thread, so the call after the runaway one can only succeed if the stuck thread was terminated and replaced.
  let real: WorkerPool;
  beforeAll(() => {
    real = createWorkerPool({ registryModule: '@tooly/tools', maxThreads: 1 });
  });
  afterAll(async () => {
    await real.close();
  });

  const run = (pattern: string, text: string, signal: AbortSignal) =>
    real.run('regex', 'test', { pattern, flags: [], text }, signal);

  it('stops a runaway pattern at the time limit and serves the next call', async () => {
    const started = performance.now();
    const error = await run('(a+)+$', `${'a'.repeat(40)}!`, AbortSignal.timeout(5_000)).catch((e: unknown) => e);
    const elapsed = performance.now() - started;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe('AbortError');
    // No upper bound: a loaded or sleeping machine can stretch it, and the call below proves the thread was replaced.
    expect(elapsed).toBeGreaterThanOrEqual(4_900);
    await expect(run('b+', 'abbc', AbortSignal.timeout(10_000))).resolves.toMatchObject({ count: 1 });
  }, 30_000);

  it('refuses a result of groups that repeat the text, as a ToolError and not a crash', async () => {
    const error = await run('(?=(.*))', 'a'.repeat(100_000), AbortSignal.timeout(20_000)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ToolError);
    expect(error).toMatchObject({ code: 'output-too-large' });
    // The same thread still works.
    await expect(run('b+', 'abbc', AbortSignal.timeout(10_000))).resolves.toMatchObject({ count: 1 });
  }, 30_000);
});

describe('markdown on the real registry', () => {
  // One thread, so the call after a refused or stopped one can only succeed on a thread that is free or was replaced.
  let real: WorkerPool;
  beforeAll(() => {
    real = createWorkerPool({ registryModule: '@tooly/tools', maxThreads: 1 });
  });
  afterAll(async () => {
    await real.close();
  });

  const CAP = 20_000;
  const fill = (unit: string, length: number) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
  const run = (markdown: string, signal: AbortSignal) => real.run('markdown', 'to-html', { markdown }, signal);
  const next = () => expect(run('*a*', AbortSignal.timeout(10_000))).resolves.toEqual({ text: '<p><em>a</em></p>' });

  // 20,000 characters that GFM pads to 125 million characters: before the bound, the worker died of its 256 MB heap
  // ("Reached heap limit") and took the server process with it (exit code 134).
  const header = `|${'a|'.repeat(2_500)}\n|${'-|'.repeat(2_500)}\n`;
  const PADDED_TABLE = header + fill('a\n', CAP - header.length);
  // A 10,000-character destination of é (6 output characters each) used 5,000 times: 150 million characters.
  const definition = `[a]: <${'é'.repeat(10_000)}>\n\n`;
  const RE_ENCODED = definition + fill('[a] ', CAP - definition.length);

  it('refuses the padded table with a 422 and keeps answering', async () => {
    const { post, request } = buildApp(real, {}, realRegistry);
    const res = await post('/api/v1/markdown/to-html', { markdown: PADDED_TABLE });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: 'table-too-large', field: 'markdown' });
    expect((await request('/healthz')).status).toBe(200);
    await next();
  }, 30_000);

  it('refuses the re-encoded definition with a 422 and keeps answering', async () => {
    const { post } = buildApp(real, {}, realRegistry);
    const res = await post('/api/v1/markdown/to-html', { markdown: RE_ENCODED });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: 'too-many-references', field: 'markdown' });
    await next();
  }, 30_000);

  // A destination of U+3000 or no-break spaces on its own line: JavaScript calls such a line blank, micromark reads it
  // as the destination, and a scan for definitions that trusted `\s` let 20,000 characters write 225 million (the
  // worker died of its heap, and once in twenty runs the whole process with it).
  const spaces = (space: string) => {
    const text = `[a]:\n${space.repeat(10_000)}\n\n`;
    return text + fill('[a] ', CAP - text.length);
  };
  it.each([
    ['U+3000', '\u3000'],
    ['a no-break space', '\u00a0'],
  ])(
    'refuses a destination of %s with a 422 and keeps answering',
    async (_name, space) => {
      const { post } = buildApp(real, {}, realRegistry);
      const res = await post('/api/v1/markdown/to-html', { markdown: spaces(space) });
      expect(res.status).toBe(422);
      expect(await res.json()).toMatchObject({ code: 'too-many-references', field: 'markdown' });
      await next();
    },
    30_000,
  );

  // Empty list items stay cheap, but each item that holds a text is re-read by every container around it: this is
  // the slowest accepted input found (about 10 s with no time limit, scratchpad/2e/review8-*.ts). The limit of the
  // pool is what bounds it, as it does for math/evaluate.
  const SLOWEST = `${'- '.repeat(9_999)}a\n`;

  it('stops the slowest accepted text at the time limit and serves the next call', async () => {
    const error = await run(SLOWEST, AbortSignal.timeout(3_000)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe('AbortError');
    await next();
  }, 30_000);
});

describe('math on the real registry', () => {
  // One thread, so the call after a stopped or crashed one can only succeed on a replacement thread.
  let real: WorkerPool;
  beforeAll(() => {
    real = createWorkerPool({ registryModule: '@tooly/tools', maxThreads: 1 });
  });
  afterAll(async () => {
    await real.close();
  });

  const evaluate = (expression: string, signal: AbortSignal) =>
    real.run('math', 'evaluate', { expression }, signal).catch((e: unknown) => e);
  const validate = () =>
    real.run('format', 'validate', { format: 'json', text: '{"a": 1}' }, AbortSignal.timeout(10_000));

  // The slowest accepted expressions found (see the task report): the largest exact number tested for primality,
  // a hundred times over in a recursion. Each test takes over a second, so no machine finishes within the limit.
  const SLOW = 'f(n) = n > 0 ? isPrime(9007199254740881) + f(n - 1) : 0; f(100)';

  it('stops an expression that runs past the time limit and serves the next call', async () => {
    const error = await evaluate(SLOW, AbortSignal.timeout(5_000));
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe('AbortError');
    // The thread was terminated; only its replacement can answer this.
    await expect(validate()).resolves.toEqual({ valid: true, errors: [] });
  }, 30_000);

  // The reproduction that killed a thread (see the task report): 30 parameters, each handed down as a new unit of
  // the maximum 32 factors, down a recursion. A call opens 95 levels of nesting (7 for `?:`, 36 for the call with
  // its 31 arguments, 6 for `*`, 1 for a name, 31 parameters, 14 for the call itself) on top of the statements' 49,
  // so the cap of 4,000 lets 41 calls through: 49 + 95 * 41 = 3,944.
  const parameters = Array.from({ length: 30 }, (_, i) => `a${String(i)}`);
  const handedDown = (depth: number): string =>
    `x=cm;${'x=x*x;'.repeat(5)}f(n,${parameters.join(',')})=n>0?f(n-1,${parameters.map((name) => `${name}*1`).join(',')}):1;` +
    `f(${String(depth)},${parameters.map(() => 'x').join(',')})`;

  it('answers a recursion at the nesting cap with its result and keeps answering', async () => {
    // f(40, …) is 41 calls deep: f(40) down to f(0).
    const result = await evaluate(handedDown(40), AbortSignal.timeout(20_000));
    // A worker killed by its heap limit would surface as a plain Error here, not as a result.
    expect(result).toEqual({ result: '[1]' });
    await expect(validate()).resolves.toEqual({ valid: true, errors: [] });
  }, 30_000);

  it.each([41, 2_500, 3_000])(
    'refuses the same recursion started at %i as a ToolError and keeps answering',
    async (depth) => {
      // Without the cap, depth 2,500 took 247 MB of the thread's 256 MB heap and depth 3,000 killed the thread.
      const error = await evaluate(handedDown(depth), AbortSignal.timeout(20_000));
      expect(error).toBeInstanceOf(ToolError);
      expect(error).toMatchObject({ code: 'too-deep', field: 'expression' });
      await expect(validate()).resolves.toEqual({ valid: true, errors: [] });
    },
    30_000,
  );

  // The accepted expressions with the highest used heap in the task report's table of fix round 5, measured in a
  // worker with this pool's 256 MB limit: 65,536 units made and dropped one by one (104 MB at the peak, garbage
  // included); 2,760 new units of 32 factors alive at once in the argument lists of 23 calls (93 MB); and the shape
  // that killed a thread when its inner functions were closures, with them defined at the top level (101 MB).
  it.each([
    ['makes and drops as many units as the factor budget allows', 'g(n)=n>0?g(n-1)+g(n-1):isZero(1 cm);g(16)', '[0]'],
    [
      'keeps as many capped units alive as the nesting cap allows',
      `x=cm;${'x=x*x;'.repeat(5)}g(${Array.from({ length: 121 }, (_, i) => `p${i.toString(36)}`).join(',')})=1;` +
        `f(n)=n>0?g(${'x*1,'.repeat(120)}f(n-1)):1;f(23)`,
      '[1]',
    ],
    [
      'hands the results of a top-level function down a recursion, 160 times over',
      `g(y)=y;f(n,h,i,j,l,m,o,p,q,r,s)=n>0?f(n-1${',g(h)'.repeat(10)}):h;k(h)=f(68${',h'.repeat(10)});x=1;` +
        `${`x=${'k('.repeat(20)}x${')'.repeat(20)};`.repeat(8)}1`,
      '[1]',
    ],
  ])(
    'answers an expression that %s and keeps answering',
    async (_name, expression, result) => {
      expect(expression.length).toBeLessThanOrEqual(1_000);
      expect(await evaluate(expression, AbortSignal.timeout(20_000))).toEqual({ result });
      await expect(validate()).resolves.toEqual({ valid: true, errors: [] });
    },
    30_000,
  );

  it('refuses functions made inside a recursion as a ToolError and keeps answering', async () => {
    // As closures, each captured the arguments of the call that made it, and handing them on kept every finished
    // call alive: this expression killed the thread in 1.2 s. A function is now defined at the top level only.
    const expression =
      `f(n,h,i,j,l,m,o,p,q,r,s)=n>0?f(n-1${',(g(y)=h)'.repeat(10)}):h;k(h)=f(68${',h'.repeat(10)});x=1;` +
      `${`x=${'k('.repeat(20)}x${')'.repeat(20)};`.repeat(13)}1`;
    const error = await evaluate(expression, AbortSignal.timeout(20_000));
    expect(error).toBeInstanceOf(ToolError);
    expect(error).toMatchObject({ code: 'function-disabled', field: 'expression' });
    await expect(validate()).resolves.toEqual({ valid: true, errors: [] });
  }, 30_000);

  it('refuses a unit squared past the factor cap as a ToolError and keeps answering', async () => {
    // Without the cap this filled the 256 MB heap: mathjs never merges the factors of a unit product.
    const error = await evaluate('f(n, u) = n > 0 ? f(n - 1, u * u) : 1; f(21, cm)', AbortSignal.timeout(20_000));
    expect(error).toBeInstanceOf(ToolError);
    expect(error).toMatchObject({ code: 'too-large', field: 'expression' });
    await expect(validate()).resolves.toEqual({ valid: true, errors: [] });
  }, 30_000);

  it('refuses a recursion past the call budget as a ToolError and keeps answering', async () => {
    const error = await evaluate('f(n) = n > 0 ? f(n - 1) + f(n - 1) : 1; f(40)', AbortSignal.timeout(20_000));
    expect(error).toBeInstanceOf(ToolError);
    expect(error).toMatchObject({ code: 'too-large', field: 'expression' });
    await expect(validate()).resolves.toEqual({ valid: true, errors: [] });
  }, 30_000);
});

describe('pdf signature on the real registry', () => {
  // One thread, so the call after the hostile one is served by the thread that parsed it (or by its replacement, which
  // the 200 answers rule out: a crashed thread would fail its call).
  let real: WorkerPool;
  beforeAll(() => {
    real = createWorkerPool({ registryModule: '@tooly/tools', maxThreads: 1 });
  });
  afterAll(async () => {
    await real.close();
  });

  const example = (realRegistry.getMode('pdf-signature', 'check')?.mode.example as { data: Uint8Array }).data;
  const enc = new TextEncoder();

  /** A PDF with one signature dictionary whose /Contents gap holds `hex`; offsets are written with 10 digits. */
  function pdfWithContents(hex: string): Uint8Array {
    const pad = (n: number) => String(n).padStart(10, '0');
    const gap = `<${hex}>`;
    const suffix = ' >>\nendobj\n%%EOF\n';
    const head = (a: number, b: number, c: number) =>
      `%PDF-1.7\n1 0 obj\n<< /Type /Sig /SubFilter /ETSI.CAdES.detached /ByteRange [0 ${pad(a)} ${pad(b)} ${pad(c)}] /Contents `;
    const start = head(0, 0, 0).length;
    return enc.encode(head(start, start + gap.length, suffix.length) + gap + suffix);
  }

  /** `size` bytes: a PDF header and nothing that looks like a signature. */
  function unsignedPdf(size: number): Uint8Array {
    const file = new Uint8Array(size).fill(0x20);
    file.set(enc.encode('%PDF-1.7\n'));
    return file;
  }

  const octets = (request: ReturnType<typeof buildApp>['request']) => (body: Uint8Array) =>
    request('/api/v1/pdf-signature/check', {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body,
    });

  it('checks the example in the pool through the API', async () => {
    const res = await octets(buildApp(real, {}, realRegistry).request)(example);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      signatureCount: 1,
      summary: 'all-intact',
      signatures: [{ status: 'intact', signer: 'CN=Tooly Test Signer' }],
    });
  }, 30_000);

  // Deeper than the parser's limit: not checked (too-complex), and the worker survives.
  it('answers a CMS of 10,000 nested constructed headers with too-complex, and the thread serves the next call', async () => {
    const post = octets(buildApp(real, {}, realRegistry).request);
    const nested = await post(pdfWithContents('3080'.repeat(10_000)));
    expect(nested.status).toBe(200);
    expect(await nested.json()).toMatchObject({
      signatureCount: 1,
      summary: 'not-all-checked',
      signatures: [{ status: 'unsupported', detail: 'too-complex' }],
    });
    const next = await post(example);
    expect(next.status).toBe(200);
    expect(await next.json()).toMatchObject({ summary: 'all-intact' });
  }, 30_000);

  // The default MAX_BODY_BYTES is 1 MiB, so the largest unsigned file the API takes out of the box is just below it.
  it('answers a 900 KiB PDF without signatures through the API with signatureCount 0', async () => {
    const res = await octets(buildApp(real, {}, realRegistry).request)(unsignedPdf(900 * 1024));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ signatureCount: 0, summary: 'no-signatures', signatures: [], certificates: [] });
  }, 30_000);

  // A 10 MiB body needs MAX_BODY_BYTES raised, so the largest file the tool takes is run on the pool directly.
  it('answers a 10 MiB PDF without signatures in the pool with signatureCount 0', async () => {
    const report = await real.run(
      'pdf-signature',
      'check',
      { data: unsignedPdf(10_485_760) },
      AbortSignal.timeout(20_000),
    );
    expect(report).toEqual({ signatureCount: 0, summary: 'no-signatures', signatures: [], certificates: [] });
  }, 30_000);
});
