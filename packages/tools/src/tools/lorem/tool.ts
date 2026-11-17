import { generateLorem } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { generateModeSpec, loremSpec as spec } from './schema.ts';

export const loremTool = implementTool(spec, [
  withRun(generateModeSpec, (input, deps) => ({ text: generateLorem(input, deps) })),
]);
