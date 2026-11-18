import { convertTemperature, percentage } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { percentageModeSpec, temperatureModeSpec, unitsSpec as spec } from './schema.ts';

export const unitsTool = implementTool(spec, [
  withRun(temperatureModeSpec, (input) => convertTemperature(input)),
  withRun(percentageModeSpec, (input) => ({ result: percentage(input) })),
]);
