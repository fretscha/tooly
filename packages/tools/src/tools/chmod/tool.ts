import { chmod } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { chmodSpec as spec, calculateModeSpec } from './schema.ts';

const calculate = withRun(calculateModeSpec, (permissions) => chmod(permissions));

export const chmodTool = implementTool(spec, [calculate]);
