import { listHttpStatus } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { httpStatusSpec as spec, listModeSpec } from './schema.ts';

export const httpStatusTool = implementTool(spec, [
  withRun(listModeSpec, ({ query }) => ({ entries: listHttpStatus(query) })),
]);
