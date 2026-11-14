import { generateToken } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { generateModeSpec, tokenSpec as spec } from './schema.ts';

export const tokenTool = implementTool(spec, [
  withRun(generateModeSpec, (input, deps) => ({ token: generateToken(input, deps) })),
]);
