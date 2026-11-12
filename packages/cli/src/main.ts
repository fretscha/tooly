#!/usr/bin/env node
import { createDefaultDeps, registry } from '@tooly/tools';
import { createNodeDnsResolver } from '@tooly/tools/node';
import { parseDnsServers } from './dnsServers.ts';
import { createNodeIo } from './nodeIo.ts';
import { runCli } from './run.ts';

let servers;
try {
  servers = parseDnsServers(process.env['DNS_SERVERS']);
} catch (error) {
  process.stderr.write(`error [invalid-config]: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(2);
}

// `tooly list | head` closes the pipe early; that is the reader's choice, not an error.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

process.exitCode = await runCli(process.argv.slice(2), {
  registry,
  deps: createDefaultDeps({ dns: createNodeDnsResolver({ servers, timeoutMs: 5000 }) }),
  io: createNodeIo(),
});
