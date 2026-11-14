import { formatSql } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { sqlFormatSpec as spec, formatModeSpec } from './schema.ts';

const format = withRun(formatModeSpec, (input) => ({ text: formatSql(input) }));

export const sqlFormatTool = implementTool(spec, [format]);
