import { GIT_CHEAT_SHEET } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { gitCheatSheetSpec as spec, listModeSpec } from './schema.ts';

export const gitCheatSheetTool = implementTool(spec, [
  withRun(listModeSpec, () => ({ entries: [...GIT_CHEAT_SHEET] })),
]);
