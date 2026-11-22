import { implementTool, withRun } from '../../contract.ts';
import { deviceInfoSpec as spec, showModeSpec } from './schema.ts';

// Nothing to compute: the UI reads the browser itself. The mode exists so the tool has a page, a name and a place in
// the catalogue.
const show = withRun(showModeSpec, () => ({}));

export const deviceInfoTool = implementTool(spec, [show]);
