import { parseUserAgent } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { userAgentSpec as spec, parseModeSpec } from './schema.ts';

const parse = withRun(parseModeSpec, ({ userAgent }) => parseUserAgent(userAgent));

export const userAgentTool = implementTool(spec, [parse]);
