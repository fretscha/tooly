import { decodeSafelink } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { decodeModeSpec, safelinkSpec as spec } from './schema.ts';

export const safelinkTool = implementTool(spec, [withRun(decodeModeSpec, ({ url }) => ({ url: decodeSafelink(url) }))]);
