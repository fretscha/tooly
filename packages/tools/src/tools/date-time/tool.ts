import { convertDate } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { convertModeSpec, dateTimeSpec as spec } from './schema.ts';

export const dateTimeTool = implementTool(spec, [
  withRun(convertModeSpec, (input, deps) => convertDate(input, deps.now())),
]);
