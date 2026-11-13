import { diffJson, diffText } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { diffSpec as spec, jsonModeSpec, textModeSpec } from './schema.ts';

const text = withRun(textModeSpec, (input) => diffText(input));
const json = withRun(jsonModeSpec, (input) => diffJson(input));

export const diffTool = implementTool(spec, [text, json]);
