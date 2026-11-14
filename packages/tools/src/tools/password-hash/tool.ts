import { hashPassword, verifyPassword } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { hashModeSpec, passwordHashSpec as spec, verifyModeSpec } from './schema.ts';

export const passwordHashTool = implementTool(spec, [
  withRun(hashModeSpec, (input, deps) => ({ hash: hashPassword(input, deps) })),
  withRun(verifyModeSpec, (input) => ({ matches: verifyPassword(input) })),
]);
