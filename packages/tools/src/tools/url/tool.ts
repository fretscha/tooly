import { parseUrl } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { parseModeSpec, urlSpec as spec } from './schema.ts';

export const urlTool = implementTool(spec, [withRun(parseModeSpec, ({ url }) => parseUrl(url))]);
