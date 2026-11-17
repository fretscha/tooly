import { generateMacs, loadVendors, lookupVendor } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { generateModeSpec, lookupModeSpec, macSpec as spec } from './schema.ts';

export const macTool = implementTool(spec, [
  withRun(generateModeSpec, (input, deps) => ({ addresses: generateMacs(input, deps) })),
  withRun(lookupModeSpec, async ({ address }) => lookupVendor(address, await loadVendors())),
]);
