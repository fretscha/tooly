import { convertCase, numeronym, obfuscate, slugify } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import {
  caseModeSpec,
  numeronymModeSpec,
  obfuscateModeSpec,
  slugModeSpec,
  textTransformSpec as spec,
} from './schema.ts';

export const textTransformTool = implementTool(spec, [
  withRun(caseModeSpec, ({ text }) => convertCase(text)),
  withRun(slugModeSpec, (input) => ({ text: slugify(input) })),
  withRun(numeronymModeSpec, ({ text }) => ({ text: numeronym(text) })),
  withRun(obfuscateModeSpec, (input) => ({ text: obfuscate(input) })),
]);
