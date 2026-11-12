#!/usr/bin/env node
import { createDefaultDeps, registry } from '@tooly/tools';
import { createNodeDnsResolver, parseDnsServers } from '@tooly/tools/node';
import { createNodeIo } from './nodeIo.ts';
import { runCli } from './run.ts';

// `tooly list | head` closes the pipe early; that is the reader's choice, not an error.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

function readDnsServers(): ReturnType<typeof parseDnsServers> | undefined {
  try {
    return parseDnsServers(process.env['DNS_SERVERS']);
  } catch (error) {
    // Not process.exit: that can cut off this message when stderr is a pipe.
    process.stderr.write(`error [invalid-config]: ${error instanceof Error ? error.message : String(error)}\n`);
    return undefined;
  }
}

const servers = readDnsServers();
if (servers === undefined) {
  process.exitCode = 2;
} else {
  process.exitCode = await runCli(process.argv.slice(2), {
    registry,
    deps: createDefaultDeps({ dns: createNodeDnsResolver({ servers, timeoutMs: 5000 }) }),
    io: createNodeIo(),
  });
}
