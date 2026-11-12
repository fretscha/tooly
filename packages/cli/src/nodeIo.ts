import { readFile, stat, writeFile } from 'node:fs/promises';
import { InputTooLargeError, MAX_INPUT_BYTES, type CliIo } from './io.ts';

async function readStdin(limit: number): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    total += chunk.length;
    // Stop reading as soon as the cap is passed so a huge pipe is never buffered whole.
    if (total > limit) throw new InputTooLargeError(limit);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readLimited(path: string, limit: number): Promise<Uint8Array> {
  if ((await stat(path)).size > limit) throw new InputTooLargeError(limit);
  const data = await readFile(path);
  if (data.length > limit) throw new InputTooLargeError(limit);
  return data;
}

export function createNodeIo(limit: number = MAX_INPUT_BYTES): CliIo {
  return {
    stdin: () => readStdin(limit),
    stdout: (chunk) => void process.stdout.write(chunk),
    stderr: (text) => void process.stderr.write(text),
    readFile: (path) => readLimited(path, limit),
    writeFile: (path, data) => writeFile(path, data),
    stdoutIsTTY: process.stdout.isTTY,
  };
}
