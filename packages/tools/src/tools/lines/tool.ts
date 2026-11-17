import { convertLines } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { convertModeSpec, linesSpec as spec } from './schema.ts';

export const linesTool = implementTool(spec, [withRun(convertModeSpec, (input) => ({ text: convertLines(input) }))]);
