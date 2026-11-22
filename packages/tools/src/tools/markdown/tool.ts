import { markdownToHtml } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { markdownSpec as spec, toHtmlModeSpec } from './schema.ts';

const toHtml = withRun(toHtmlModeSpec, ({ markdown }) => ({ text: markdownToHtml(markdown) }));

export const markdownTool = implementTool(spec, [toHtml]);
