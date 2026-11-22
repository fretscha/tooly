import { svgPlaceholder } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { svgPlaceholderSpec as spec, generateModeSpec } from './schema.ts';

const generate = withRun(generateModeSpec, (input) => svgPlaceholder(input));

export const svgPlaceholderTool = implementTool(spec, [generate]);
