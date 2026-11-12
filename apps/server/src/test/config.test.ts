import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, redactConfig, startupWarnings } from '../config.ts';

const tools = ['codec', 'jwt'];
const HASH = 'a'.repeat(64);

describe('loadConfig', () => {
  it('applies defaults', () => {
    expect(loadConfig({}, tools)).toMatchObject({
      port: 8080,
      host: '0.0.0.0',
      basePath: '',
      apiEnabled: false,
      apiAuth: 'token',
      serverTools: false,
      maxBodyBytes: 1048576,
      maxOutputBytes: 8388608,
      callTimeoutMs: 5000,
      rateLimitPerMinute: 60,
      maxHeavyPerClient: 2,
      workerThreads: 4,
      allowedHosts: [],
      trustProxy: 0,
      dnsServers: ['1.1.1.1', '9.9.9.9'],
      defaultLocale: 'en',
      logLevel: 'info',
      toolsDisabled: [],
      customLinks: [],
    });
  });

  it('accepts HOST as an IP literal or localhost', () => {
    expect(loadConfig({ HOST: '127.0.0.1' }, tools).host).toBe('127.0.0.1');
    expect(loadConfig({ HOST: '::1' }, tools).host).toBe('::1');
    expect(loadConfig({ HOST: 'localhost' }, tools).host).toBe('localhost');
  });

  it.each(['example.com', '127.0.0.1:80', 'a b', '999.1.1.1', 'http://x'])('rejects HOST %j', (value) => {
    expect(() => loadConfig({ HOST: value }, tools)).toThrow(/HOST/);
  });

  it('normalises BASE_PATH', () => {
    expect(loadConfig({ BASE_PATH: 'tools/' }, tools).basePath).toBe('/tools');
    expect(loadConfig({ BASE_PATH: '/a/b//' }, tools).basePath).toBe('/a/b');
    expect(loadConfig({ BASE_PATH: '/' }, tools).basePath).toBe('');
  });

  it.each(['a b', '/a/../b', '/a?x', '/a#x', '/a//b', '/..'])('rejects BASE_PATH %j', (value) => {
    expect(() => loadConfig({ BASE_PATH: value }, tools)).toThrow(/BASE_PATH/);
  });

  it('parses booleans strictly and case-insensitively', () => {
    expect(loadConfig({ SERVER_TOOLS: 'TRUE' }, tools).serverTools).toBe(true);
    expect(loadConfig({ SERVER_TOOLS: '0' }, tools).serverTools).toBe(false);
    expect(() => loadConfig({ SERVER_TOOLS: 'yes' }, tools)).toThrow(/SERVER_TOOLS/);
  });

  it('parses bounded base-10 integers', () => {
    expect(loadConfig({ PORT: '3000' }, tools).port).toBe(3000);
    expect(loadConfig({ MAX_OUTPUT_BYTES: '1024' }, tools).maxOutputBytes).toBe(1024);
    for (const [name, value] of [
      ['PORT', '0'],
      ['PORT', '65536'],
      ['PORT', '0x10'],
      ['PORT', '80.5'],
      ['MAX_BODY_BYTES', '104857601'],
      ['MAX_OUTPUT_BYTES', '1023'],
      ['MAX_OUTPUT_BYTES', '104857601'],
      ['MAX_OUTPUT_BYTES', '1e6'],
      ['CALL_TIMEOUT_MS', '99'],
      ['RATE_LIMIT_PER_MIN', '0'],
      ['TRUST_PROXY', '11'],
      ['MAX_HEAVY_PER_CLIENT', '0'],
      ['MAX_HEAVY_PER_CLIENT', '65'],
    ] as const) {
      expect(() => loadConfig({ [name]: value }, tools), `${name}=${value}`).toThrow(new RegExp(name));
    }
  });

  it('parses MAX_HEAVY_PER_CLIENT within 1..64', () => {
    expect(loadConfig({ WORKER_THREADS: '64', MAX_HEAVY_PER_CLIENT: '63' }, tools).maxHeavyPerClient).toBe(63);
    expect(loadConfig({ MAX_HEAVY_PER_CLIENT: '1' }, tools).maxHeavyPerClient).toBe(1);
  });

  it('parses WORKER_THREADS within 1..64 with a default of 4', () => {
    expect(loadConfig({}, tools).workerThreads).toBe(4);
    expect(loadConfig({ WORKER_THREADS: '64' }, tools).workerThreads).toBe(64);
    for (const value of ['0', '65', 'x', '2.5']) {
      expect(() => loadConfig({ WORKER_THREADS: value }, tools), value).toThrow(/WORKER_THREADS/);
    }
  });

  it('keeps one caller from occupying the whole worker pool', () => {
    expect(() => loadConfig({ WORKER_THREADS: '4', MAX_HEAVY_PER_CLIENT: '4' }, tools)).toThrow(
      /MAX_HEAVY_PER_CLIENT.*WORKER_THREADS.*whole pool/s,
    );
    expect(() => loadConfig({ WORKER_THREADS: '2', MAX_HEAVY_PER_CLIENT: '2' }, tools)).toThrow(/MAX_HEAVY_PER_CLIENT/);
    expect(loadConfig({ WORKER_THREADS: '3', MAX_HEAVY_PER_CLIENT: '2' }, tools).maxHeavyPerClient).toBe(2);
    // One thread: the only safe cap is 1, and it is the default there.
    expect(loadConfig({ WORKER_THREADS: '1' }, tools).maxHeavyPerClient).toBe(1);
    expect(loadConfig({ WORKER_THREADS: '1', MAX_HEAVY_PER_CLIENT: '1' }, tools).maxHeavyPerClient).toBe(1);
    expect(() => loadConfig({ WORKER_THREADS: '1', MAX_HEAVY_PER_CLIENT: '2' }, tools)).toThrow(/MAX_HEAVY_PER_CLIENT/);
    // The default cap never exceeds the pool either.
    expect(loadConfig({ WORKER_THREADS: '2' }, tools).maxHeavyPerClient).toBe(1);
  });

  it('parses ALLOWED_HOSTS as lower-cased host[:port] values', () => {
    expect(
      loadConfig({ ALLOWED_HOSTS: 'Tools.Example.org, localhost:8080,10.0.0.1,[::1]:80, [2001:DB8::1]' }, tools)
        .allowedHosts,
    ).toEqual(['tools.example.org', 'localhost:8080', '10.0.0.1', '[::1]:80', '[2001:db8::1]']);
    for (const value of [
      'http://example.org',
      'a b',
      'example.org:0',
      'example.org:99999',
      'exa_mple.org',
      '-a.org',
      '::1',
      'a.org/x',
      ',',
    ]) {
      expect(() => loadConfig({ ALLOWED_HOSTS: value }, tools), value).toThrow(/ALLOWED_HOSTS/);
    }
  });

  it('includes allowedHosts, unchanged, in the redacted config', () => {
    expect(redactConfig(loadConfig({ ALLOWED_HOSTS: 'a.example' }, tools))).toMatchObject({
      allowedHosts: ['a.example'],
    });
  });

  it('warns about risky deployments at startup', () => {
    expect(startupWarnings(loadConfig({}, tools))).toEqual([]);
    const proxy = startupWarnings(loadConfig({ API_ENABLED: 'true', API_AUTH: 'none' }, tools));
    expect(proxy).toEqual([
      'TRUST_PROXY is 0: if this server runs behind a reverse proxy, all clients share one rate-limit key. Set TRUST_PROXY to the number of proxies in front.',
    ]);
    expect(startupWarnings(loadConfig({ API_ENABLED: 'true', API_AUTH: 'none', TRUST_PROXY: '1' }, tools))).toEqual([]);
    const rebinding = startupWarnings(loadConfig({ SERVER_TOOLS: 'true' }, tools));
    expect(rebinding).toHaveLength(1);
    expect(rebinding[0]).toMatch(/ALLOWED_HOSTS.*DNS rebinding/);
    expect(startupWarnings(loadConfig({ SERVER_TOOLS: 'true', ALLOWED_HOSTS: 'a.example' }, tools))).toEqual([]);
  });

  it('requires tokens when the API is enabled with token auth', () => {
    expect(() => loadConfig({ API_ENABLED: 'true' }, tools)).toThrow(/API_TOKENS/);
    expect(() => loadConfig({ API_ENABLED: 'true', API_TOKENS: 'not-a-hash' }, tools)).toThrow(/SHA-256/);
    expect(loadConfig({ API_ENABLED: 'true', API_AUTH: 'none' }, tools).apiTokenHashes).toEqual([]);
  });

  it('normalises token hashes and never echoes them in errors', () => {
    const upper = 'AB'.repeat(32);
    expect(loadConfig({ API_TOKENS: ` ${upper} , ,${HASH}` }, tools).apiTokenHashes).toEqual(['ab'.repeat(32), HASH]);
    try {
      loadConfig({ API_TOKENS: `SECRET-SENTINEL,${HASH}` }, tools);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as Error).message).not.toContain('SECRET-SENTINEL');
      expect((error as Error).message).toContain('API_TOKENS');
    }
  });

  it('rejects an unknown API_AUTH', () => {
    expect(() => loadConfig({ API_AUTH: 'basic' }, tools)).toThrow(/API_AUTH/);
  });

  it('validates tool lists', () => {
    expect(() => loadConfig({ TOOLS_DISABLED: 'nope' }, tools)).toThrow(/unknown tool "nope"/);
    expect(loadConfig({ TOOLS_DISABLED: 'jwt' }, tools).toolsDisabled).toEqual(['jwt']);
    expect(loadConfig({ TOOLS_ENABLED: 'codec' }, tools).toolsDisabled).toEqual(['jwt']);
    expect(() => loadConfig({ TOOLS_ENABLED: 'codec', TOOLS_DISABLED: 'jwt' }, tools)).toThrow(/TOOLS_ENABLED/);
  });

  it('validates CUSTOM_LINKS', () => {
    const ok = '[{"label":"Docs","url":"https://example.com/x"}]';
    expect(loadConfig({ CUSTOM_LINKS: ok }, tools).customLinks).toEqual([
      { label: 'Docs', url: 'https://example.com/x' },
    ]);
    expect(() => loadConfig({ CUSTOM_LINKS: '[{"label":"x","url":"javascript:alert(1)"}]' }, tools)).toThrow(/http/);
    expect(() => loadConfig({ CUSTOM_LINKS: '[{"label":"x","url":"/relative"}]' }, tools)).toThrow(/CUSTOM_LINKS/);
    expect(() => loadConfig({ CUSTOM_LINKS: 'not json' }, tools)).toThrow(/CUSTOM_LINKS/);
    expect(() => loadConfig({ CUSTOM_LINKS: '[{"label":"","url":"https://a.b"}]' }, tools)).toThrow(/CUSTOM_LINKS/);
    expect(() => loadConfig({ CUSTOM_LINKS: `[{"label":"${'x'.repeat(41)}","url":"https://a.b"}]` }, tools)).toThrow(
      /CUSTOM_LINKS/,
    );
    const many = JSON.stringify(Array.from({ length: 21 }, () => ({ label: 'x', url: 'https://a.b' })));
    expect(() => loadConfig({ CUSTOM_LINKS: many }, tools)).toThrow(/CUSTOM_LINKS/);
  });

  it('rejects explicitly set but empty tool lists', () => {
    for (const name of ['TOOLS_ENABLED', 'TOOLS_DISABLED']) {
      for (const value of [',', '  ', ' , ,']) {
        expect(() => loadConfig({ [name]: value }, tools), `${name}=${JSON.stringify(value)}`).toThrow(
          new RegExp(name),
        );
      }
    }
  });

  it('rejects CUSTOM_LINKS URLs with credentials or over 2048 characters', () => {
    const links = (url: string) => JSON.stringify([{ label: 'x', url }]);
    expect(() => loadConfig({ CUSTOM_LINKS: links('https://user:pass@example.com/') }, tools)).toThrow(/CUSTOM_LINKS/);
    expect(() => loadConfig({ CUSTOM_LINKS: links('https://user@example.com/') }, tools)).toThrow(/CUSTOM_LINKS/);
    expect(() => loadConfig({ CUSTOM_LINKS: links(`https://example.com/${'a'.repeat(2048)}`) }, tools)).toThrow(
      /CUSTOM_LINKS/,
    );
  });

  it('validates DEFAULT_LOCALE and LOG_LEVEL', () => {
    expect(loadConfig({ DEFAULT_LOCALE: 'de' }, tools).defaultLocale).toBe('de');
    expect(() => loadConfig({ DEFAULT_LOCALE: 'fr' }, tools)).toThrow(/DEFAULT_LOCALE/);
    expect(loadConfig({ LOG_LEVEL: 'debug' }, tools).logLevel).toBe('debug');
    expect(() => loadConfig({ LOG_LEVEL: 'loud' }, tools)).toThrow(/LOG_LEVEL/);
  });

  it('validates DNS_SERVERS', () => {
    expect(loadConfig({ DNS_SERVERS: 'system' }, tools).dnsServers).toBe('system');
    expect(loadConfig({ DNS_SERVERS: '8.8.8.8, 1.1.1.1:5353,[::1]:53,2001:db8::1' }, tools).dnsServers).toEqual([
      '8.8.8.8',
      '1.1.1.1:5353',
      '[::1]:53',
      '2001:db8::1',
    ]);
    for (const bad of ['dns.example.com', '8.8.8.8:99999', '[::1', '1.2.3.4:x']) {
      expect(() => loadConfig({ DNS_SERVERS: bad }, tools), bad).toThrow(/DNS_SERVERS/);
    }
  });

  it('defaults WEB_ROOT relative to the server package and does not require it to exist', () => {
    const config = loadConfig({}, tools);
    expect(config.webRoot).toMatch(/apps[\\/]web[\\/]dist$/);
    expect(loadConfig({ WEB_ROOT: '/nonexistent/x' }, tools).webRoot).toBe('/nonexistent/x');
  });

  it('collects every problem into one ConfigError', () => {
    try {
      loadConfig({ PORT: 'x', DEFAULT_LOCALE: 'fr', LOG_LEVEL: 'loud' }, tools);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const { problems, message } = error as ConfigError;
      expect(problems).toHaveLength(3);
      for (const name of ['PORT', 'DEFAULT_LOCALE', 'LOG_LEVEL']) {
        expect(message).toContain(name);
      }
    }
  });
});

describe('redactConfig', () => {
  it('replaces token hashes with a count', () => {
    const config = loadConfig({ API_TOKENS: HASH }, tools);
    const redacted = redactConfig(config);
    expect(JSON.stringify(redacted)).not.toContain(HASH);
    expect(redacted).not.toHaveProperty('apiTokenHashes');
    expect(redacted).toMatchObject({ apiTokenCount: 1, port: 8080 });
  });
});
