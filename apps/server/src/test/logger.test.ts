import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../logger.ts';

function capture() {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  return { lines, destination };
}

describe('createLogger', () => {
  it('writes JSON with an ISO timestamp', () => {
    const { lines, destination } = capture();
    createLogger({ level: 'info', destination }).info({ a: 1 }, 'hello');
    const entry = JSON.parse(lines[0] ?? '{}') as { time: string; msg: string; a: number };
    expect(entry.msg).toBe('hello');
    expect(entry.time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('redacts credentials', () => {
    const { lines, destination } = capture();
    createLogger({ level: 'info', destination }).info(
      {
        req: { headers: { authorization: 'Bearer SENTINEL-A', cookie: 'SENTINEL-B' } },
        token: 'SENTINEL-C',
        key: 'SENTINEL-D',
      },
      'x',
    );
    expect(lines.join('')).not.toMatch(/SENTINEL/);
  });

  it('respects the level', () => {
    const { lines, destination } = capture();
    createLogger({ level: 'warn', destination }).info('quiet');
    expect(lines).toHaveLength(0);
  });
});
