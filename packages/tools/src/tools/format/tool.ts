import { convertFormat, validateFormat } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { convertModeSpec, formatSpec, validateModeSpec } from './schema.ts';

export const formatTool = implementTool(formatSpec, [
  withRun(convertModeSpec, (input) => ({ text: convertFormat(input) })),
  withRun(validateModeSpec, ({ format, text }) => validateFormat(format, text)),
]);
