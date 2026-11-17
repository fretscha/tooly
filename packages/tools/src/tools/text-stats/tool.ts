import { countText } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { countModeSpec, textStatsSpec as spec } from './schema.ts';

export const textStatsTool = implementTool(spec, [withRun(countModeSpec, ({ text }) => countText(text))]);
