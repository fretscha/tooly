import { generateMetaTags } from '@tooly/core';
import { implementTool, withRun } from '../../contract.ts';
import { metaTagsSpec as spec, generateModeSpec } from './schema.ts';

const generate = withRun(generateModeSpec, (input) => ({ text: generateMetaTags(input) }));

export const metaTagsTool = implementTool(spec, [generate]);
