import { decodeJwt, signJwt, verifyJwt } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { decodeModeSpec, jwtSpec, signModeSpec, verifyModeSpec } from './schema.ts';

export const jwtTool = implementTool(jwtSpec, [
  withRun(decodeModeSpec, ({ token }) => decodeJwt(token)),
  withRun(verifyModeSpec, (input, deps) => verifyJwt({ ...input, now: deps.now() })),
  withRun(signModeSpec, (input) => signJwt(input)),
]);
