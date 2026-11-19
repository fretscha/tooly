import { checkIban } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { ibanSpec as spec, validateModeSpec } from './schema.ts';

const validate = withRun(validateModeSpec, ({ iban }) => checkIban(iban));

export const ibanTool = implementTool(spec, [validate]);
