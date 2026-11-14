import { analysePassword } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { analyseModeSpec, passwordStrengthSpec as spec } from './schema.ts';

export const passwordStrengthTool = implementTool(spec, [withRun(analyseModeSpec, (input) => analysePassword(input))]);
