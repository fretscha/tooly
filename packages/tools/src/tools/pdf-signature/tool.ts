import { checkPdfSignatures } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { checkModeSpec, pdfSignatureSpec as spec } from './schema.ts';

export const pdfSignatureTool = implementTool(spec, [withRun(checkModeSpec, ({ data }) => checkPdfSignatures(data))]);
