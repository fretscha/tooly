import { decryptText, encryptText } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { decryptModeSpec, encryptModeSpec, encryptSpec as spec } from './schema.ts';

export const encryptTool = implementTool(spec, [
  withRun(encryptModeSpec, async (input, deps) => ({ ciphertext: await encryptText(input, deps) })),
  withRun(decryptModeSpec, (input) => decryptText(input)),
]);
