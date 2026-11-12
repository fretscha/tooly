import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateIds, inspectId, type IdKind, type IdSource } from './ids.ts';

const allKinds: IdKind[] = ['uuid-v1', 'uuid-v4', 'uuid-v5', 'uuid-v6', 'uuid-v7', 'ulid', 'nanoid'];
const NS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const NOW = '2026-01-02T03:04:05.678Z';

// Core cannot import createFixedDeps from @tooly/tools, so this is a minimal seeded source (mulberry32; not secure).
function src(seed = 7): IdSource {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    now: () => new Date(NOW),
    randomBytes: (length) => Uint8Array.from({ length }, () => Math.floor(next() * 256)),
  };
}

function one(kind: IdKind): string {
  const [id] = generateIds({ kind, count: 1 }, src());
  if (id === undefined) {
    throw new Error(`no ${kind} generated`);
  }
  return id;
}

describe('generateIds', () => {
  it('is deterministic for a given source', () => {
    for (const kind of allKinds) {
      const options = { kind, count: 3, namespace: NS, name: 'x' };
      expect(generateIds(options, src())).toEqual(generateIds(options, src()));
    }
  });

  it('produces distinct ids within one call', () => {
    for (const kind of ['uuid-v1', 'uuid-v4', 'uuid-v6', 'uuid-v7', 'ulid', 'nanoid'] as const) {
      expect(new Set(generateIds({ kind, count: 1000 }, src())).size).toBe(1000);
    }
  });

  it('returns the requested count for every kind', () => {
    for (const kind of allKinds) {
      expect(generateIds({ kind, count: 2, namespace: NS, name: 'x' }, src())).toHaveLength(2);
    }
  });

  it('matches the RFC 4122 v5 example', () => {
    expect(generateIds({ kind: 'uuid-v5', count: 1, namespace: NS, name: 'example.com' }, src())).toEqual([
      'cfbff0d1-9375-5685-968c-48ce8b15ae17',
    ]);
  });

  it('uses nanoid default length 21', () => {
    for (const id of generateIds({ kind: 'nanoid', count: 5 }, src())) {
      expect(id).toMatch(/^[A-Za-z0-9_-]{21}$/);
    }
  });

  it('keeps time-ordered kinds sorted when the clock does not advance', () => {
    for (const kind of ['uuid-v7', 'ulid'] as const) {
      const ids = generateIds({ kind, count: 100 }, src());
      expect(ids).toEqual([...ids].sort());
    }
    for (const kind of ['uuid-v1', 'uuid-v6'] as const) {
      const times = generateIds({ kind, count: 100 }, src()).map((id) => inspectId(id).timestamp ?? '');
      expect(times).toEqual([...times].sort());
    }
  });

  it('reports stable error codes', () => {
    expect(() => generateIds({ kind: 'uuid-v5', count: 1 }, src())).toThrow(
      expect.objectContaining({ code: 'missing-namespace' }),
    );
    expect(() => generateIds({ kind: 'uuid-v5', count: 1, namespace: NS }, src())).toThrow(
      expect.objectContaining({ code: 'missing-name' }),
    );
    expect(() => generateIds({ kind: 'uuid-v5', count: 1, namespace: 'nope', name: 'x' }, src())).toThrow(
      expect.objectContaining({ code: 'invalid-namespace' }),
    );
    expect(() => generateIds({ kind: 'uuid-v4', count: 0 }, src())).toThrow(
      expect.objectContaining({ code: 'invalid-count' }),
    );
    expect(() => generateIds({ kind: 'uuid-v4', count: 1001 }, src())).toThrow(
      expect.objectContaining({ code: 'invalid-count' }),
    );
  });
});

describe('inspectId', () => {
  it('reads timestamps from uuid v1, v6, v7 and ulid', () => {
    for (const kind of ['uuid-v1', 'uuid-v6'] as const) {
      const id = one(kind);
      expect(inspectId(id)).toEqual({ kind: 'uuid', version: kind === 'uuid-v1' ? 1 : 6, timestamp: NOW });
    }
    expect(inspectId(one('uuid-v7'))).toEqual({
      kind: 'uuid',
      version: 7,
      timestamp: NOW,
    });
    expect(inspectId(one('ulid'))).toMatchObject({
      kind: 'ulid',
      timestamp: NOW,
    });
  });

  it('gives no timestamp for other uuid versions and accepts upper case', () => {
    expect(inspectId(one('uuid-v4'))).toEqual({ kind: 'uuid', version: 4 });
    expect(inspectId('CFBFF0D1-9375-5685-968C-48CE8B15AE17')).toEqual({ kind: 'uuid', version: 5 });
    const ulid = one('ulid');
    expect(inspectId(ulid.toLowerCase())).toMatchObject({ kind: 'ulid', timestamp: NOW });
  });

  it('returns unknown for other input, including out-of-range ulids', () => {
    expect(inspectId('nope')).toEqual({ kind: 'unknown' });
    expect(inspectId('')).toEqual({ kind: 'unknown' });
    expect(inspectId('ZZZZZZZZZZZZZZZZZZZZZZZZZZ')).toEqual({ kind: 'unknown' });
  });
});

describe('ambient time and entropy', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('generates ulids at the epoch deterministically', () => {
    const epoch = (seed: number): IdSource => ({ ...src(seed), now: () => new Date(0) });
    const first = generateIds({ kind: 'ulid', count: 3 }, epoch(7));
    expect(first).toEqual(generateIds({ kind: 'ulid', count: 3 }, epoch(7)));
    expect(first).toEqual([...first].sort());
    expect(inspectId(first[0] ?? '')).toMatchObject({ kind: 'ulid', timestamp: '1970-01-01T00:00:00.000Z' });
  });

  it('rejects unusable clocks for every time-based kind', () => {
    const clocks = [new Date(Number.NaN), new Date(-1), new Date(2 ** 48)];
    for (const kind of ['uuid-v1', 'uuid-v6', 'uuid-v7', 'ulid'] as const) {
      for (const clock of clocks) {
        expect(() => generateIds({ kind, count: 1 }, { ...src(), now: () => clock })).toThrow(
          expect.objectContaining({ code: 'invalid-time' }),
        );
      }
    }
  });

  it('never reaches Date.now or global crypto', () => {
    vi.spyOn(Date, 'now').mockImplementation(() => {
      throw new Error('ambient clock used');
    });
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(() => {
      throw new Error('ambient entropy used');
    });
    for (const kind of allKinds) {
      expect(generateIds({ kind, count: 2, namespace: NS, name: 'x' }, src())).toHaveLength(2);
    }
  });
});
