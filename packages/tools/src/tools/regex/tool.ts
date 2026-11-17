import { REGEX_CHEAT_SHEET, testRegex } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { cheatSheetModeSpec, regexSpec as spec, testModeSpec } from './schema.ts';

export const regexTool = implementTool(spec, [
  withRun(testModeSpec, (input) => testRegex(input)),
  withRun(cheatSheetModeSpec, () => ({ entries: [...REGEX_CHEAT_SHEET] })),
]);
