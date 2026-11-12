import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import type { DnsResolver } from '@tooly/core';
import { coerceInput, type ModeDef } from '../../contract.ts';
import { createFixedDeps } from '../../deps.ts';
import { createRegistry } from '../../registry.ts';
import { dnsLookupTool } from './tool.ts';

const fakeResolver: DnsResolver = {
  resolve(_name, type) {
    if (type === 'A') {
      return Promise.resolve(['93.184.216.34']);
    }
    if (type === 'MX') {
      return Promise.resolve(['10 mx.example.com']);
    }
    return Promise.reject(Object.assign(new Error('nope'), { code: 'ENODATA' }));
  },
};

const mode: ModeDef = dnsLookupTool.modes[0] as ModeDef;

describe('dns-lookup manifest', () => {
  it('passes registry validation and declares a server-side lookup mode', () => {
    expect(() => createRegistry([dnsLookupTool])).not.toThrow();
    expect(dnsLookupTool.slug).toBe('dns-lookup');
    expect(dnsLookupTool.category).toBe('network');
    expect(dnsLookupTool.aliases).toEqual([]);
    expect(dnsLookupTool.modes).toHaveLength(1);
    expect(mode).toMatchObject({ id: 'lookup', runsOn: 'server', urlFields: ['name', 'types'] });
    expect(mode.secret).toBeFalsy();
    expect(mode.heavy).toBeFalsy();
    expect(mode.persistFields).toBeUndefined();
  });

  it('example parses and runs with a resolver', async () => {
    const parsed = v.parse(mode.input, mode.example);
    const result = await mode.run(parsed, createFixedDeps({ dns: fakeResolver }));
    expect(() => v.parse(mode.output, result)).not.toThrow();
    expect(result).toEqual({
      name: 'example.com',
      results: [
        { type: 'A', records: ['93.184.216.34'] },
        { type: 'MX', records: ['10 mx.example.com'] },
      ],
    });
  });

  it('throws dns-unavailable without a resolver', async () => {
    const parsed = v.parse(mode.input, mode.example);
    await expect(Promise.resolve().then(() => mode.run(parsed, createFixedDeps()))).rejects.toMatchObject({
      code: 'dns-unavailable',
    });
  });

  it('defaults types to A and AAAA and bounds the input', () => {
    expect(v.parse(mode.input, { name: 'example.com' })).toEqual({ name: 'example.com', types: ['A', 'AAAA'] });
    expect(v.safeParse(mode.input, { name: '', types: ['A'] }).success).toBe(false);
    expect(v.safeParse(mode.input, { name: 'a'.repeat(254), types: ['A'] }).success).toBe(false);
    expect(v.safeParse(mode.input, { name: 'a.com', types: [] }).success).toBe(false);
    expect(v.safeParse(mode.input, { name: 'a.com', types: ['ANY'] }).success).toBe(false);
    expect(v.safeParse(mode.input, { name: 'a.com', types: Array(11).fill('A') }).success).toBe(false);
  });

  it('coerces a comma-separated types parameter', () => {
    expect(coerceInput(mode, { types: 'A,MX' })).toEqual({ types: ['A', 'MX'] });
  });
});

describe('main entry stays browser-safe', () => {
  it('has no node: import under src/index.ts or src/tools/', () => {
    const src = join(import.meta.dirname, '..', '..');
    const files = [join(src, 'index.ts')];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) {
          walk(path);
        } else if (path.endsWith('.ts') && !path.endsWith('.test.ts')) {
          files.push(path);
        }
      }
    };
    walk(join(src, 'tools'));
    const offenders = files.filter((f) =>
      /from\s+['"]node:|import\(\s*['"]node:|\.\/node\//.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
