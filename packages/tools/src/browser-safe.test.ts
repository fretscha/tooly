import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const toolsSrc = import.meta.dirname;
const coreEntry = resolve(toolsSrc, '..', '..', 'core', 'src', 'index.ts');

const NODE_BUILTINS = new Set(
  'fs dns crypto path os net tls child_process worker_threads buffer stream util url http https'.split(' '),
);
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g;

function resolveRelative(from: string, specifier: string): string | undefined {
  const base = resolve(dirname(from), specifier);
  return [base, `${base}.ts`, join(base, 'index.ts')].find((p) => p.endsWith('.ts') && existsSync(p));
}

/** Follows static and dynamic imports from the entry, through relative files and `@tooly/core`. */
function nodeImportsReachableFrom(entry: string): string[] {
  const seen = new Set<string>();
  const offenders: string[] = [];
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    for (const match of readFileSync(file, 'utf8').matchAll(SPECIFIER)) {
      const specifier = match[1] as string;
      if (specifier.startsWith('node:') || NODE_BUILTINS.has(specifier)) {
        offenders.push(`${file} imports ${specifier}`);
      } else if (specifier === '@tooly/core') {
        queue.push(coreEntry);
      } else if (specifier.startsWith('.')) {
        const target = resolveRelative(file, specifier);
        if (target && !target.endsWith('.test.ts') && !target.endsWith('.d.ts')) {
          queue.push(target);
        }
      }
    }
  }
  expect(seen.size).toBeGreaterThan(10); // guards against the walk silently visiting nothing
  return offenders;
}

describe('main entry stays light', () => {
  it('does not reach the JSON Schema converter, which has its own subpath', () => {
    const seen = new Set<string>();
    const queue = [join(toolsSrc, 'index.ts')];
    const packages: string[] = [];
    while (queue.length > 0) {
      const file = queue.pop() as string;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const match of readFileSync(file, 'utf8').matchAll(SPECIFIER)) {
        const specifier = match[1] as string;
        if (specifier.startsWith('.')) {
          const target = resolveRelative(file, specifier);
          if (target && !target.endsWith('.test.ts')) queue.push(target);
        } else if (specifier === '@tooly/core') {
          queue.push(coreEntry);
        } else {
          packages.push(specifier);
        }
      }
    }
    expect(packages).not.toContain('@valibot/to-json-schema');
    expect([...seen].some((f) => f.endsWith('jsonSchema.ts'))).toBe(false);
  });
});

describe('main entry is browser-safe', () => {
  it('reaches no Node builtin through its module graph, including @tooly/core', () => {
    expect(nodeImportsReachableFrom(join(toolsSrc, 'index.ts'))).toEqual([]);
  });
});
