import { implementTool, withRun } from '../../contract.ts';
import { benchmarkSpec as spec, buildModeSpec } from './schema.ts';

// Nothing to compute: the UI does the arithmetic on what is typed into it. The mode exists so the tool has a page, a
// name and a place in the catalogue.
const build = withRun(buildModeSpec, () => ({}));

export const benchmarkTool = implementTool(spec, [build]);
