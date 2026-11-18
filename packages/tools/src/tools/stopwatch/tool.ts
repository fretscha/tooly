import { implementTool, withRun } from '../../contract.ts';
import { stopwatchSpec as spec, runModeSpec } from './schema.ts';

// Nothing to compute: the UI keeps the time itself. The mode exists so the tool has a page, a name and a place in the
// catalogue.
const run = withRun(runModeSpec, () => ({}));

export const stopwatchTool = implementTool(spec, [run]);
