import { convertColor } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { colorSpec as spec, convertModeSpec } from './schema.ts';

const convert = withRun(convertModeSpec, ({ color }) => convertColor(color));

export const colorTool = implementTool(spec, [convert]);
