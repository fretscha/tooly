import { normalizeEmails } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { emailNormalizeSpec as spec, normalizeModeSpec } from './schema.ts';

const normalize = withRun(normalizeModeSpec, ({ emails }) => normalizeEmails(emails));

export const emailNormalizeTool = implementTool(spec, [normalize]);
