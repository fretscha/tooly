import { newTotpSecret, totpCodes, verifyTotp } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { generateModeSpec, newSecretModeSpec, otpSpec as spec, verifyModeSpec } from './schema.ts';

export const otpTool = implementTool(spec, [
  withRun(generateModeSpec, (input, deps) => totpCodes(input, deps)),
  withRun(verifyModeSpec, (input, deps) => verifyTotp(input, deps)),
  withRun(newSecretModeSpec, (_input, deps) => newTotpSecret(deps)),
]);
