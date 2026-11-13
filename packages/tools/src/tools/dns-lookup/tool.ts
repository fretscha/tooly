import { lookupDns, ToolError } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { dnsLookupSpec, lookupModeSpec } from './schema.ts';

export const dnsLookupTool = implementTool(dnsLookupSpec, [
  withRun(lookupModeSpec, async (parsed, deps) => {
    if (!deps.dns) {
      throw new ToolError('dns-unavailable', 'DNS lookups are not available in this environment.');
    }
    return await lookupDns(parsed, deps.dns);
  }),
]);
