import { evaluateMath } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { evaluateModeSpec, mathSpec as spec } from './schema.ts';

const evaluate = withRun(evaluateModeSpec, async ({ expression }) => ({ result: await evaluateMath(expression) }));

export const mathTool = implementTool(spec, [evaluate]);
