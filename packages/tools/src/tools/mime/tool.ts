import { listMime, mimeByExtension, mimeByType } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { byExtensionModeSpec, byTypeModeSpec, listModeSpec, mimeSpec as spec } from './schema.ts';

export const mimeTool = implementTool(spec, [
  withRun(byExtensionModeSpec, async ({ extension }) => ({ types: await mimeByExtension(extension) })),
  withRun(byTypeModeSpec, ({ type }) => mimeByType(type)),
  withRun(listModeSpec, ({ query }) => listMime(query)),
]);
