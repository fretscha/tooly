import { convertBase } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { baseSpec as spec, convertModeSpec } from './schema.ts';

export const baseTool = implementTool(spec, [withRun(convertModeSpec, (input) => convertBase(input))]);
