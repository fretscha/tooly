import { digestText, hmacText } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { digestModeSpec, hashSpec as spec, hmacModeSpec } from './schema.ts';

export const hashTool = implementTool(spec, [
  withRun(digestModeSpec, (input) => digestText(input)),
  withRun(hmacModeSpec, (input) => ({ mac: hmacText(input) })),
]);
