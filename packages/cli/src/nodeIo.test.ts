import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InputTooLargeError } from './io.ts';
import { createNodeIo } from './nodeIo.ts';

let dir = '';
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tooly-cli-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('createNodeIo readFile', () => {
  it('reads files up to the cap and rejects larger ones', async () => {
    const path = join(dir, 'f');
    await writeFile(path, '123456');
    expect(await createNodeIo(6).readFile(path)).toHaveLength(6);
    await expect(createNodeIo(5).readFile(path)).rejects.toBeInstanceOf(InputTooLargeError);
  });

  // /dev/zero reports size 0 and never ends: only a running total can stop it.
  it.skipIf(process.platform === 'win32')('stops reading an endless file at the cap', async () => {
    await expect(createNodeIo(1000).readFile('/dev/zero')).rejects.toBeInstanceOf(InputTooLargeError);
  });
});
