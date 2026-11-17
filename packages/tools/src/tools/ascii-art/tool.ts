import { drawAscii } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { asciiArtSpec as spec, drawModeSpec } from './schema.ts';

export const asciiArtTool = implementTool(spec, [
  withRun(drawModeSpec, async (input) => ({ text: await drawAscii(input) })),
]);
