import { explainCron } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { cronSpec as spec, explainModeSpec } from './schema.ts';

const explain = withRun(explainModeSpec, (input) => ({ description: explainCron(input) }));

export const cronTool = implementTool(spec, [explain]);
