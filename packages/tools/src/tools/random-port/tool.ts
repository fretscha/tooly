import { randomPort } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { generateModeSpec, randomPortSpec as spec } from './schema.ts';

export const randomPortTool = implementTool(spec, [
  withRun(generateModeSpec, (input, deps) => ({ port: randomPort(input, deps) })),
]);
