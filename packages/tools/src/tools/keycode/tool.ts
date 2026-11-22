import { implementTool, withRun } from '../../contract.ts';
import { keycodeSpec as spec, watchModeSpec } from './schema.ts';

// Nothing to compute: the UI listens to the keyboard itself. The mode exists so the tool has a page, a name and a
// place in the catalogue.
const watch = withRun(watchModeSpec, () => ({}));

export const keycodeTool = implementTool(spec, [watch]);
