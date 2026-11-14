import { generateRsaKeyPair } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { generateModeSpec, keyPairSpec as spec } from './schema.ts';

export const keyPairTool = implementTool(spec, [withRun(generateModeSpec, (input) => generateRsaKeyPair(input))]);
