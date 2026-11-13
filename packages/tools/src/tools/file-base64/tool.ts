import { decodeFile, encodeFile } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { decodeModeSpec, encodeModeSpec, fileBase64Spec } from './schema.ts';

export const fileBase64Tool = implementTool(fileBase64Spec, [
  withRun(encodeModeSpec, ({ data, mime, dataUri }) => ({
    text: encodeFile({ data, dataUri, ...(mime === undefined ? {} : { mime }) }),
  })),
  withRun(decodeModeSpec, ({ text }) => decodeFile(text)),
]);
