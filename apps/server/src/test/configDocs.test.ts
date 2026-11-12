import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.ts';

const configSource = readFileSync(new URL('../config.ts', import.meta.url), 'utf8');
const docs = readFileSync(new URL('../../../../docs/configuration.md', import.meta.url), 'utf8');

/** Every name passed to one of the readers in loadConfig (get, bool, int, oneOf, list). */
const readVariables = [...configSource.matchAll(/\b(?:get|bool|int|oneOf|list)\('([A-Z][A-Z0-9_]*)'/g)]
  .map((match) => match[1] ?? '')
  .sort();

/**
 * Every upper-case string literal in config.ts that looks like a variable name. It is wider than the reader list
 * above on purpose: a variable read through a new helper, or by direct env access, would still be found here.
 */
const literalNames = [
  ...new Set([...configSource.matchAll(/'([A-Z][A-Z0-9_]{2,})'/g)].map((match) => match[1] ?? '')),
].sort();

/** Rows of the reference table: | `NAME` | type | default | effect |. */
const rows = new Map(
  [...docs.matchAll(/^\| `([A-Z][A-Z0-9_]*)` \| ([^|]*) \| ([^|]*) \|/gm)].map((match) => [
    match[1] ?? '',
    { type: (match[2] ?? '').trim(), defaultValue: (match[3] ?? '').trim() },
  ]),
);

describe('docs/configuration.md', () => {
  it('lists exactly the environment variables that config.ts reads', () => {
    expect(readVariables.length).toBeGreaterThan(15);
    expect([...rows.keys()].sort()).toEqual([...new Set(readVariables)]);
  });

  it('documents every upper-case name that config.ts mentions as a string literal', () => {
    expect(literalNames).toEqual(expect.arrayContaining(readVariables));
    expect(literalNames.filter((name) => !rows.has(name))).toEqual([]);
  });

  it('documents the numeric defaults that loadConfig applies', () => {
    const config = loadConfig({}, []);
    const expected: Record<string, number> = {
      PORT: config.port,
      MAX_BODY_BYTES: config.maxBodyBytes,
      MAX_OUTPUT_BYTES: config.maxOutputBytes,
      CALL_TIMEOUT_MS: config.callTimeoutMs,
      RATE_LIMIT_PER_MIN: config.rateLimitPerMinute,
      TRUST_PROXY: config.trustProxy,
      WORKER_THREADS: config.workerThreads,
      MAX_HEAVY_PER_CLIENT: config.maxHeavyPerClient,
    };
    for (const [name, value] of Object.entries(expected)) {
      expect(rows.get(name)?.defaultValue, name).toContain(`\`${String(value)}\``);
    }
  });

  it('documents the boolean, enum and string defaults', () => {
    const config = loadConfig({}, []);
    expect(rows.get('API_ENABLED')?.defaultValue).toContain(`\`${String(config.apiEnabled)}\``);
    expect(rows.get('SERVER_TOOLS')?.defaultValue).toContain(`\`${String(config.serverTools)}\``);
    expect(rows.get('API_AUTH')?.defaultValue).toContain(`\`${config.apiAuth}\``);
    expect(rows.get('DEFAULT_LOCALE')?.defaultValue).toContain(`\`${config.defaultLocale}\``);
    expect(rows.get('LOG_LEVEL')?.defaultValue).toContain(`\`${config.logLevel}\``);
    expect(rows.get('HOST')?.defaultValue).toContain(`\`${config.host}\``);
    for (const server of config.dnsServers) expect(rows.get('DNS_SERVERS')?.defaultValue).toContain(server);
  });
});
