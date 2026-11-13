import { decodeText, encodeText } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { codecSpec, decodeModeSpec, encodeModeSpec } from './schema.ts';

export const codecTool = implementTool(codecSpec, [
  withRun(encodeModeSpec, ({ codec, text }) => ({ text: encodeText(codec, text) })),
  withRun(decodeModeSpec, ({ codec, text }) => ({ text: decodeText(codec, text) })),
]);
