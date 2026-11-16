import { convertIpv4, generateUla, rangeToCidr, subnetInfo } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { convertModeSpec, ipSpec as spec, rangeModeSpec, subnetModeSpec, ulaModeSpec } from './schema.ts';

export const ipTool = implementTool(spec, [
  withRun(subnetModeSpec, ({ cidr }) => subnetInfo(cidr)),
  withRun(rangeModeSpec, (input) => rangeToCidr(input)),
  withRun(convertModeSpec, ({ address }) => convertIpv4(address)),
  withRun(ulaModeSpec, (input, deps) => generateUla(input, deps)),
]);
