import { basicAuthHeader } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { basicAuthSpec as spec, generateModeSpec } from './schema.ts';

export const basicAuthTool = implementTool(spec, [withRun(generateModeSpec, (input) => basicAuthHeader(input))]);
