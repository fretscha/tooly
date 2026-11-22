import { implementTool, withRun } from '../../contract.ts';
import { richTextSpec as spec, editModeSpec } from './schema.ts';

// Nothing to compute: the editor on the page produces the HTML. The mode exists so the tool has a page, a name and a
// place in the catalogue.
const edit = withRun(editModeSpec, () => ({}));

export const richTextTool = implementTool(spec, [edit]);
