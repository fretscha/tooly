import { parsePhone } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { phoneSpec as spec, parseModeSpec } from './schema.ts';

const parse = withRun(parseModeSpec, (input) => parsePhone(input));

export const phoneTool = implementTool(spec, [parse]);
