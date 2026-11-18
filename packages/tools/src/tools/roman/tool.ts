import { fromRoman, toRoman } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { fromRomanModeSpec, romanSpec as spec, toRomanModeSpec } from './schema.ts';

export const romanTool = implementTool(spec, [
  withRun(toRomanModeSpec, ({ value }) => ({ roman: toRoman(value) })),
  withRun(fromRomanModeSpec, ({ roman }) => ({ value: fromRoman(roman) })),
]);
