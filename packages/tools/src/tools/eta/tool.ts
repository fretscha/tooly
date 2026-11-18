import { estimateEta } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { calculateModeSpec, etaSpec as spec } from './schema.ts';

export const etaTool = implementTool(spec, [
  withRun(calculateModeSpec, (input, deps) => estimateEta(input, deps.now())),
]);
