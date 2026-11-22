import { implementTool, withRun } from '../../contract.ts';
import { cameraSpec as spec, recordModeSpec } from './schema.ts';

// Nothing to compute: the UI works with the camera itself. The mode exists so the tool has a page, a name and a place
// in the catalogue.
const record = withRun(recordModeSpec, () => ({}));

export const cameraTool = implementTool(spec, [record]);
