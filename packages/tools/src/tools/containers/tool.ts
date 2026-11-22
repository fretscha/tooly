import { runToCompose } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { containersSpec as spec, runToComposeModeSpec } from './schema.ts';

const runToComposeMode = withRun(runToComposeModeSpec, ({ command }) => runToCompose(command));

export const containersTool = implementTool(spec, [runToComposeMode]);
